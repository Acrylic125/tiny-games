import * as THREE from "three/webgpu";
import type { GameCtx, SystemFactory } from "./context";
import type { Events } from "./events";
import { cellToWorld, type World } from "./hex";
import { buildCells, type BuildState, type GameState } from "./state";
import { maxHp } from "./upgrades";

/**
 * Subtracts `amount` hp from a build. Returns true when this hit destroyed it, in which case the build is
 * already gone from `state.builds` and `build:destroyed` (plus `house:destroyed` for the house) has fired.
 */
export function damageBuild(
  state: GameState,
  events: Events,
  id: string,
  amount: number,
) {
  const build = state.builds[id];
  if (!build) return false;
  build.hp = Math.max(0, build.hp - amount);
  if (build.hp > 0) return false;
  delete state.builds[id];
  events.emit("build:destroyed", { id });
  if (build.type === "house") events.emit("house:destroyed", { id });
  return true;
}

/** Ground point at the middle of a build's footprint, for bars, prompts and aiming. */
export function buildCentre(build: BuildState): World {
  const cells = buildCells(build).map(cellToWorld);
  return {
    x: cells.reduce((sum, c) => sum + c.x, 0) / cells.length,
    z: cells.reduce((sum, c) => sum + c.z, 0) / cells.length,
  };
}

const BAR_WIDTH = 1.1;
const BAR_HEIGHT = 0.13;
const BAR_BORDER = 0.05;

/**
 * Small billboarded bars floating over entities, keyed by id. Call `show` for every bar wanted this frame,
 * then `sweep` to drop the rest. 3D rather than DOM so they move with the camera without a frame of lag.
 */
export function createBars(scene: THREE.Scene, fill: string) {
  // Anchored at the left edge so scaling x drains it toward the left.
  const geometry = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
  // Drawn over the models, since a bar hidden behind its own turret is useless.
  const backMaterial = new THREE.MeshBasicNodeMaterial({
    color: "#2b2320",
    depthTest: false,
    transparent: true,
    opacity: 0.85,
  });
  const fillMaterial = new THREE.MeshBasicNodeMaterial({
    color: fill,
    depthTest: false,
  });
  const bars = new Map<
    string,
    { group: THREE.Group; fill: THREE.Mesh; seen: boolean }
  >();

  return {
    show(
      id: string,
      pos: World,
      height: number,
      fraction: number,
      camera: THREE.Camera,
    ) {
      let bar = bars.get(id);
      if (!bar) {
        const group = new THREE.Group();
        const back = new THREE.Mesh(geometry, backMaterial);
        back.scale.set(
          BAR_WIDTH + BAR_BORDER * 2,
          BAR_HEIGHT + BAR_BORDER * 2,
          1,
        );
        back.position.x = -BAR_WIDTH / 2 - BAR_BORDER;
        back.renderOrder = 10;
        const front = new THREE.Mesh(geometry, fillMaterial);
        front.position.set(-BAR_WIDTH / 2, 0, 0.001);
        front.renderOrder = 11;
        group.add(back, front);
        scene.add(group);
        bar = { group, fill: front, seen: true };
        bars.set(id, bar);
      }
      bar.seen = true;
      bar.group.position.set(pos.x, height, pos.z);
      bar.group.quaternion.copy(camera.quaternion);
      bar.fill.scale.set(
        Math.max(0.0001, BAR_WIDTH * Math.min(1, fraction)),
        BAR_HEIGHT,
        1,
      );
      bar.fill.visible = fraction > 0;
    },
    sweep() {
      for (const [id, bar] of bars) {
        if (bar.seen) {
          bar.seen = false;
          continue;
        }
        scene.remove(bar.group);
        bars.delete(id);
      }
    },
    dispose() {
      for (const bar of bars.values()) scene.remove(bar.group);
      bars.clear();
      geometry.dispose();
      backMaterial.dispose();
      fillMaterial.dispose();
    },
  };
}

const BAR_HEIGHTS: Record<BuildState["type"], number> = {
  house: 3.4,
  turret: 2,
  wall: 1.2,
  "carrot-farm": 1.1,
  spikes: 0.9,
  ballista: 1.85,
  workbench: 1.4,
};

const POOF_SECONDS = 0.6;
/** Upgrade feedback: the model bounces for this long and throws gold sparks. */
const UPGRADE_POP_SECONDS = 0.45;
const UPGRADE_POP_SCALE = 0.22;

const LEVEL_NODE = /(?:^|-)lv-(\d+)(-up)?$/;

/**
 * Tier convention for build GLBs (and their placeholders): a node named `lv-N` (or `<prefix>-lv-N`) is shown
 * only at level N; `lv-N-up` is shown from level N on. Untagged nodes always show.
 */
export function showLevel(object: THREE.Object3D, level: number) {
  object.traverse((o) => {
    const match = LEVEL_NODE.exec(o.name);
    if (!match) return;
    const n = Number(match[1]);
    o.visible = match[2] ? level >= n : level === n;
  });
}

/** Hp bars on damaged builds and a puff of debris when one is destroyed. Destruction itself is `damageBuild`. */
export const createBuilds: SystemFactory = (ctx: GameCtx) => {
  const bars = createBars(ctx.scene, "#7bd15a");
  const debrisGeometry = new THREE.IcosahedronGeometry(0.18);
  const debrisMaterial = new THREE.MeshStandardNodeMaterial({
    color: "#d8cfc0",
    roughness: 1,
    flatShading: true,
  });
  const sparkMaterial = new THREE.MeshBasicNodeMaterial({ color: "#ffd75e" });
  const debris: { mesh: THREE.Mesh; velocity: THREE.Vector3; age: number }[] =
    [];
  /** Object last shown at each level, so tier nodes are only re-toggled when either changes. */
  const shownLevels = new Map<string, { object: THREE.Object3D; level: number }>();
  const pops = new Map<string, number>();

  function burst(x: number, z: number, material: THREE.Material, y: number) {
    for (let i = 0; i < 10; i++) {
      const mesh = new THREE.Mesh(debrisGeometry, material);
      mesh.position.set(x, y, z);
      const angle = (i / 10) * Math.PI * 2;
      const speed = 2 + Math.random() * 1.5;
      debris.push({
        mesh,
        velocity: new THREE.Vector3(
          Math.cos(angle) * speed,
          2.5 + Math.random() * 2,
          Math.sin(angle) * speed,
        ),
        age: 0,
      });
      ctx.scene.add(mesh);
    }
  }

  const offDestroyed = ctx.events.on("build:destroyed", ({ id }) => {
    // The view keeps the object until its next sync, so the build's last position is still readable here.
    const object = ctx.view.objectFor(id);
    if (object) burst(object.position.x, object.position.z, debrisMaterial, 0.4);
  });
  const offUpgraded = ctx.events.on("build:upgraded", ({ id }) => {
    const build = ctx.state.builds[id];
    if (!build) return;
    const centre = buildCentre(build);
    burst(centre.x, centre.z, sparkMaterial, 0.9);
    pops.set(id, 0);
  });

  function clearDebris() {
    for (const d of debris) ctx.scene.remove(d.mesh);
    debris.length = 0;
    pops.clear();
    shownLevels.clear();
  }
  const offReplaced = ctx.events.on("state:replaced", clearDebris);

  return {
    update(dt) {
      for (let i = debris.length - 1; i >= 0; i--) {
        const d = debris[i];
        d.age += dt;
        d.velocity.y -= 12 * dt;
        d.mesh.position.addScaledVector(d.velocity, dt);
        d.mesh.scale.setScalar(Math.max(0, 1 - d.age / POOF_SECONDS));
        if (d.age >= POOF_SECONDS) {
          ctx.scene.remove(d.mesh);
          debris.splice(i, 1);
        }
      }

      for (const b of Object.values(ctx.state.builds)) {
        const object = ctx.view.objectFor(b.id);
        if (!object) continue;
        const shown = shownLevels.get(b.id);
        if (shown?.object !== object || shown.level !== b.level) {
          showLevel(object, b.level);
          shownLevels.set(b.id, { object, level: b.level });
        }
        const pop = pops.get(b.id);
        if (pop === undefined) continue;
        const t = pop + dt;
        if (t >= UPGRADE_POP_SECONDS) {
          object.scale.setScalar(1);
          pops.delete(b.id);
          continue;
        }
        pops.set(b.id, t);
        object.scale.setScalar(1 + Math.sin((t / UPGRADE_POP_SECONDS) * Math.PI) * UPGRADE_POP_SCALE);
      }
      for (const id of shownLevels.keys()) if (!ctx.state.builds[id]) shownLevels.delete(id);

      if (ctx.state.scene === "overworld") {
        for (const b of Object.values(ctx.state.builds)) {
          const max = maxHp(b);
          if (b.hp >= max) continue;
          bars.show(
            b.id,
            buildCentre(b),
            BAR_HEIGHTS[b.type],
            b.hp / max,
            ctx.camera,
          );
        }
      }
      bars.sweep();
    },
    dispose() {
      offDestroyed();
      offUpgraded();
      offReplaced();
      clearDebris();
      bars.dispose();
      debrisGeometry.dispose();
      debrisMaterial.dispose();
      sparkMaterial.dispose();
    },
  };
};
