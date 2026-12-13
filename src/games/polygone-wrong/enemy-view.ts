import * as THREE from "three/webgpu";
import { createBars } from "./builds";
import type { SystemFactory } from "./context";
import { FLEE } from "./enemies";
import { key, worldToCell } from "./hex";
import { ENEMIES, occupiedCells, type EnemyType } from "./state";
import { CARD, screenPos } from "./hud/layout";

/** Bar height above the ground per enemy model (before ENEMY_SCALE). */
const BAR_HEIGHTS: Record<EnemyType, number> = {
  goblin: 1.3,
  wolf: 1.2,
  dweller: 0.85,
  bat: 1.5,
  brute: 1.75,
  bomber: 1.15,
  spitter: 1.35,
  burrower: 1.0,
  shaman: 1.6,
  ogre: 2.1,
};
/** Per-type model scale on top of ENEMY_SCALE, so the boss and brutes read as big at a glance. */
const SIZE: Partial<Record<EnemyType, number>> = { ogre: 1.25 };
const SPAWN_POP = 0.35;
const HIT_POP = 0.18;
/** Limb swing in radians at full walking speed. */
const SWING = 0.7;
/** The models are sized to their cells, which reads too small from the isometric camera next to builds. */
const ENEMY_SCALE = 1.35;
/** Overlay pixels kept clear at the screen edge for off-screen arrows. */
const EDGE = 44;
/** How far a Burrower's body sinks while it is under a build. */
const BURROW_DEPTH = 0.55;
/** Seconds a spit gob flies, a blast grows, a heal ring spreads. */
const FX = { spit: 0.35, blast: 0.55, heal: 0.6 };

const LIMBS = [
  "body", "leg-l", "leg-r", "arm-l", "arm-r", "leg-fl", "leg-fr", "leg-bl", "leg-br", "tail", "loot",
  "wing-l", "wing-r", "head", "fuse", "drill", "staff",
] as const;

type Pose = {
  object: THREE.Object3D;
  /** Named GLB nodes with their rest pose; placeholders have none, so they only pop and bob as a whole. */
  nodes: Map<(typeof LIMBS)[number], { node: THREE.Object3D; restY: number; restScale: number }>;
  stride: number;
  last: { x: number; z: number };
  hp: number;
  age: number;
  hit: number;
  clock: number;
  /** Seconds since the last shot / heal, for recoil and staff raise. */
  action: number;
};

type Effect = { mesh: THREE.Mesh; age: number; life: number; update(t: number): void };

function easeOutBack(t: number) {
  const c = 1.7;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
}

/**
 * Enemy animation on the view's objects: walk cycles on the GLB limb nodes (bipeds, wolf, bat wings, burrower
 * drill), attack swings, spawn pop, hit pop, flee shrink-out, the Dweller's stolen carrot (`loot` node), a
 * Bomber's fizzing fuse, Burrowers sinking under builds, and hp bars once damaged. Also the night-threat
 * effects: spit gobs, bomb blasts, heal rings, and a red "!" over anything hunting the player.
 * Runs after `enemies.ts` so it sees this frame's positions and modes.
 */
export const createEnemyView: SystemFactory = (ctx) => {
  const bars = createBars(ctx.scene, "#e0674f");
  const poses = new Map<string, Pose>();
  // A red ground ring marks every enemy, since goblins otherwise blend into grass, worse at night.
  const ringGeometry = new THREE.RingGeometry(0.55, 0.78, 24).rotateX(-Math.PI / 2);
  const ringMaterial = new THREE.MeshBasicNodeMaterial({ color: "#ff3b30", transparent: true, opacity: 0.75, depthWrite: false });
  const bossRingMaterial = new THREE.MeshBasicNodeMaterial({ color: "#ffb020", transparent: true, opacity: 0.9, depthWrite: false });
  const rings = new Map<string, THREE.Mesh>();

  const gobGeometry = new THREE.IcosahedronGeometry(0.13, 0);
  const gobMaterial = new THREE.MeshBasicNodeMaterial({ color: "#9be15d" });
  const blastGeometry = new THREE.IcosahedronGeometry(1, 1);
  const blastMaterial = new THREE.MeshBasicNodeMaterial({ color: "#ffb347", transparent: true, depthWrite: false });
  const healGeometry = new THREE.RingGeometry(0.85, 1, 32).rotateX(-Math.PI / 2);
  const healMaterial = new THREE.MeshBasicNodeMaterial({ color: "#7dffb0", transparent: true, depthWrite: false });
  const effects: Effect[] = [];

  function addEffect(mesh: THREE.Mesh, life: number, update: Effect["update"]) {
    mesh.renderOrder = 2;
    ctx.scene.add(mesh);
    const effect = { mesh, age: 0, life, update };
    effects.push(effect);
    update(0);
  }

  const offShot = ctx.events.on("enemy:shot", ({ id, from, to }) => {
    const pose = poses.get(id);
    if (pose) pose.action = 0;
    const mesh = new THREE.Mesh(gobGeometry, gobMaterial);
    addEffect(mesh, FX.spit, (t) => {
      mesh.position.set(from.x + (to.x - from.x) * t, 0.7 + Math.sin(t * Math.PI) * 0.9, from.z + (to.z - from.z) * t);
    });
  });
  const offBlast = ctx.events.on("enemy:exploded", ({ pos, radius }) => {
    const mesh = new THREE.Mesh(blastGeometry, blastMaterial.clone());
    const world = radius * Math.sqrt(3);
    addEffect(mesh, FX.blast, (t) => {
      mesh.position.set(pos.x, 0.3, pos.z);
      mesh.scale.setScalar(Math.max(0.01, world * easeOutBack(Math.min(1, t * 1.6))));
      (mesh.material as THREE.MeshBasicNodeMaterial).opacity = 1 - t;
    });
  });
  const offHeal = ctx.events.on("enemy:healed", ({ id, pos }) => {
    const pose = poses.get(id);
    if (pose) pose.action = 0;
    const mesh = new THREE.Mesh(healGeometry, healMaterial.clone());
    const world = ENEMIES.shaman.range * Math.sqrt(3);
    addEffect(mesh, FX.heal, (t) => {
      mesh.position.set(pos.x, 0.05, pos.z);
      mesh.scale.setScalar(Math.max(0.01, world * t));
      (mesh.material as THREE.MeshBasicNodeMaterial).opacity = 0.8 * (1 - t);
    });
  });

  // Arrows on the screen edge point at enemies outside the view, so a night never feels empty.
  const arrows = new Map<string, HTMLDivElement>();
  function arrowFor(id: string) {
    let el = arrows.get(id);
    if (!el) {
      el = document.createElement("div");
      el.className = `${CARD} absolute left-0 top-0 grid h-9 w-9 place-items-center !rounded-full !border-[#ff3b30] !bg-[#fff1ef]`;
      el.innerHTML = `<svg viewBox="0 0 24 24" class="h-5 w-5"><path fill="#e0322a" d="M4 12 20 4l-4 8 4 8z"/></svg>`;
      ctx.overlay.appendChild(el);
      arrows.set(id, el);
    }
    return el;
  }
  // "!" over every enemy hunting the player, popping in when it locks on.
  const alerts = new Map<string, HTMLDivElement>();
  function alertFor(id: string) {
    let el = alerts.get(id);
    if (!el) {
      el = document.createElement("div");
      el.className =
        "absolute left-0 top-0 grid size-7 place-items-center rounded-full border-2 border-white bg-[#ff3b30] text-base font-black leading-none text-white shadow-[0_3px_0_#a3170f]";
      el.textContent = "!";
      ctx.overlay.appendChild(el);
      el.animate([{ scale: "0.2" }, { scale: "1.5", offset: 0.4 }, { scale: "1" }], { duration: 380, easing: "ease-out" });
      alerts.set(id, el);
    }
    return el;
  }

  const offReplaced = ctx.events.on("state:replaced", () => poses.clear());

  return {
    update(dt) {
      const state = ctx.state;
      const visible = state.scene === "overworld";
      const occupied = occupiedCells(state, "overworld");
      for (const e of Object.values(state.enemies)) {
        const object = ctx.view.objectFor(e.id);
        if (!object) continue;
        let pose = poses.get(e.id);
        if (!pose || pose.object !== object) {
          const nodes: Pose["nodes"] = new Map();
          for (const name of LIMBS) {
            const node = object.getObjectByName(name);
            if (node) nodes.set(name, { node, restY: node.position.y, restScale: node.scale.x });
          }
          pose = { object, nodes, stride: 0, last: { ...e.pos }, hp: e.hp, age: pose?.age ?? 0, hit: 0, clock: Math.random() * 10, action: 9 };
          poses.set(e.id, pose);
        }

        const moved = Math.hypot(e.pos.x - pose.last.x, e.pos.z - pose.last.z);
        pose.last = { ...e.pos };
        const speed = dt > 0 ? moved / dt : 0;
        pose.stride += moved * (e.type === "brute" || e.type === "ogre" ? 3 : 4.5);
        pose.clock += dt;
        pose.age += dt;
        pose.action += dt;
        if (e.hp < pose.hp) pose.hit = HIT_POP;
        pose.hp = e.hp;
        pose.hit = Math.max(0, pose.hit - dt);

        const walking = Math.min(1, speed / 2);
        const swing = Math.sin(pose.stride) * SWING * walking;
        const attacking = e.mode === "attack";
        const strike = Math.sin(pose.clock * (e.type === "ogre" || e.type === "brute" ? 6 : 10));
        const n = (name: (typeof LIMBS)[number]) => pose.nodes.get(name);
        const legL = n("leg-l");
        const legR = n("leg-r");
        const armL = n("arm-l");
        const armR = n("arm-r");
        const body = n("body");

        if (e.type === "wolf") {
          for (const [name, sign] of [["leg-fl", 1], ["leg-br", 1], ["leg-fr", -1], ["leg-bl", -1]] as const) {
            const leg = n(name);
            if (leg) leg.node.rotation.x = swing * sign;
          }
          const tail = n("tail");
          if (tail) tail.node.rotation.y = Math.sin(pose.clock * (attacking ? 14 : 6)) * 0.45;
          if (body) body.node.rotation.x = attacking ? Math.max(0, strike) * 0.35 : 0;
        } else {
          if (legL) legL.node.rotation.x = swing;
          if (legR) legR.node.rotation.x = -swing;
          if (armL) armL.node.rotation.x = -swing * 0.8;
          // Club/fist arm winds up and swings down while attacking.
          if (armR) armR.node.rotation.x = attacking ? -1.3 + strike * 0.9 : swing * 0.8;
          if (e.type === "brute" || e.type === "ogre") {
            if (armL) armL.node.rotation.x = attacking ? -1.3 - strike * 0.9 : -swing * 0.8;
          }
        }
        if (body) body.node.position.y = body.restY + Math.abs(Math.sin(pose.stride)) * 0.06 * walking;
        if (e.type === "dweller" && body) body.node.rotation.z = Math.sin(pose.stride) * 0.18 * walking;

        if (e.type === "bat") {
          const flap = Math.sin(pose.clock * 22) * 0.7;
          const wingL = n("wing-l");
          const wingR = n("wing-r");
          if (wingL) wingL.node.rotation.z = flap;
          if (wingR) wingR.node.rotation.z = -flap;
          if (body) body.node.position.y = body.restY + Math.sin(pose.clock * 5) * 0.12;
        }
        if (e.type === "spitter") {
          const head = n("head");
          // Rears back right after a shot.
          if (head) head.node.rotation.x = pose.action < 0.3 ? -0.6 * (1 - pose.action / 0.3) : Math.sin(pose.clock * 3) * 0.08;
        }
        if (e.type === "shaman") {
          const staff = n("staff");
          if (staff) staff.node.rotation.x = pose.action < 0.4 ? -0.9 * Math.sin((pose.action / 0.4) * Math.PI) : swing * 0.5;
        }
        if (e.type === "bomber") {
          const fuse = n("fuse");
          if (fuse) {
            const rate = e.mode === "fuse" ? 30 : 8;
            fuse.node.scale.setScalar(fuse.restScale * (1 + Math.abs(Math.sin(pose.clock * rate)) * (e.mode === "fuse" ? 1.4 : 0.4)));
          }
        }
        if (e.type === "burrower") {
          const drill = n("drill");
          if (drill) drill.node.rotation.z += dt * (8 + walking * 16);
          const under = occupied.has(key(worldToCell(e.pos.x, e.pos.z))) && e.mode !== "attack";
          if (body) body.node.position.y = body.restY - (under ? BURROW_DEPTH : 0) + Math.abs(Math.sin(pose.stride)) * 0.04;
        }
        const loot = n("loot");
        if (loot) loot.node.visible = e.carrying > 0;

        let scale = SIZE[e.type] ?? 1;
        if (pose.age < SPAWN_POP) scale *= Math.max(0.01, easeOutBack(pose.age / SPAWN_POP));
        if (pose.hit > 0) scale *= 1 + (pose.hit / HIT_POP) * 0.25;
        // A primed bomber swells and throbs, faster as the fuse runs down.
        if (e.mode === "fuse") scale *= 1 + 0.12 * Math.abs(Math.sin(pose.clock * (10 + (1 - e.timer / ENEMIES.bomber.cooldown) * 30)));
        if (e.mode === "flee" && e.timer < FLEE.fadeSeconds) scale *= Math.max(0.01, e.timer / FLEE.fadeSeconds);
        object.scale.setScalar(scale * ENEMY_SCALE);

        let ring = rings.get(e.id);
        if (!ring) {
          ring = new THREE.Mesh(ringGeometry, ENEMIES[e.type].boss ? bossRingMaterial : ringMaterial);
          ring.renderOrder = 1;
          ctx.scene.add(ring);
          rings.set(e.id, ring);
        }
        ring.visible = visible;
        ring.position.set(e.pos.x, 0.03, e.pos.z);
        ring.scale.setScalar(scale);

        const w = ctx.overlay.clientWidth;
        const h = ctx.overlay.clientHeight;
        const p = screenPos(ctx, e.pos, 0.5);
        const offscreen = visible && (p.x < 0 || p.x > w || p.y < 0 || p.y > h);
        if (offscreen) {
          const arrow = arrowFor(e.id);
          const x = Math.min(Math.max(p.x, EDGE), w - EDGE);
          const y = Math.min(Math.max(p.y, EDGE), h - EDGE);
          // The svg points left; turn it from the clamped spot toward the real one.
          const angle = Math.atan2(p.y - y, p.x - x) + Math.PI;
          arrow.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${ctx.rig.zoom}) rotate(${angle}rad)`;
        } else {
          arrows.get(e.id)?.remove();
          arrows.delete(e.id);
        }

        const height = BAR_HEIGHTS[e.type] * (SIZE[e.type] ?? 1);
        const hunting = visible && !offscreen && e.target === "player" && e.mode !== "flee";
        if (hunting) {
          const a = screenPos(ctx, e.pos, height + 0.45);
          alertFor(e.id).style.transform = `translate(${a.x}px, ${a.y}px) translate(-50%, -50%) scale(${ctx.rig.zoom})`;
        } else {
          alerts.get(e.id)?.remove();
          alerts.delete(e.id);
        }

        const max = ENEMIES[e.type].hp;
        if (visible && e.hp < max && e.hp > 0) bars.show(e.id, e.pos, height, e.hp / max, ctx.camera);
      }
      bars.sweep();

      for (let i = effects.length - 1; i >= 0; i--) {
        const fx = effects[i];
        fx.age += dt;
        fx.mesh.visible = visible;
        const t = Math.min(1, fx.age / fx.life);
        fx.update(t);
        if (t < 1) continue;
        ctx.scene.remove(fx.mesh);
        if (fx.mesh.material !== gobMaterial) (fx.mesh.material as THREE.Material).dispose();
        effects.splice(i, 1);
      }

      for (const id of poses.keys()) if (!state.enemies[id]) poses.delete(id);
      for (const [id, ring] of rings) {
        if (state.enemies[id]) continue;
        ctx.scene.remove(ring);
        rings.delete(id);
      }
      for (const map of [arrows, alerts]) {
        for (const [id, el] of map) {
          if (state.enemies[id]) continue;
          el.remove();
          map.delete(id);
        }
      }
    },
    dispose() {
      offReplaced();
      offShot();
      offBlast();
      offHeal();
      bars.dispose();
      poses.clear();
      for (const ring of rings.values()) ctx.scene.remove(ring);
      rings.clear();
      for (const fx of effects) {
        ctx.scene.remove(fx.mesh);
        if (fx.mesh.material !== gobMaterial) (fx.mesh.material as THREE.Material).dispose();
      }
      effects.length = 0;
      for (const g of [ringGeometry, gobGeometry, blastGeometry, healGeometry]) g.dispose();
      for (const m of [ringMaterial, bossRingMaterial, gobMaterial, blastMaterial, healMaterial]) m.dispose();
      for (const el of [...arrows.values(), ...alerts.values()]) el.remove();
      arrows.clear();
      alerts.clear();
    },
  };
};

