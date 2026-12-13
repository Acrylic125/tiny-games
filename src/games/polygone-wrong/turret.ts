import * as THREE from "three/webgpu";
import { buildCentre, createBars } from "./builds";
import type { SystemFactory } from "./context";
import {
  cellToWorld,
  rotationYaw,
  worldDistanceInCells,
  type World,
} from "./hex";
import { registerInteractions } from "./interactions";
import { count, removeItem } from "./inventory";
import { createOptionsPanel } from "./hud/options";
import { BUILDS, TURRET, type EnemyState, type GameState } from "./state";

/** Nearest live enemy within range of a turret at `from`, or null. Enemies only exist in the overworld. */
export function turretTarget(state: GameState, from: World) {
  let best: EnemyState | null = null;
  let bestDistance: number = TURRET.range;
  for (const e of Object.values(state.enemies)) {
    if (e.hp <= 0) continue;
    const d = worldDistanceInCells(from, e.pos);
    if (d <= bestDistance) {
      best = e;
      bestDistance = d;
    }
  }
  return best;
}

/** Moves stone from the player into the turret, up to `TURRET.maxAmmo`. Returns how much moved. */
export function loadAmmo(state: GameState, turretId: string) {
  const turret = state.builds[turretId];
  if (!turret) return 0;
  const amount = Math.min(
    count(state.player, "stone"),
    TURRET.maxAmmo - turret.ammo,
  );
  if (amount <= 0 || !removeItem(state.player, "stone", amount)) return 0;
  turret.ammo += amount;
  return amount;
}

/** Height and forward reach of the barrel's muzzle, matching turret.glb's `head` node. */
const MUZZLE = { y: 0.92, forward: 0.84 };
const PELLET_SPEED = 14;
/** Radians per second the head swivels toward its target. */
const TURN_SPEED = 8;
const ENEMY_CHEST = 0.45;

type Pellet = { mesh: THREE.Mesh; target: string; aim: THREE.Vector3 };

/**
 * Turrets fire a glowing pellet at the nearest enemy in range every `TURRET.interval` while they have ammo,
 * swivelling their `head` node to aim. Damage lands when the pellet arrives; kills delete the enemy and emit
 * `enemy:killed`. Also shows an ammo bar and registers the "Load stone" interaction.
 */
export const createTurrets: SystemFactory = (ctx) => {
  const bars = createBars(ctx.scene, "#e6d9bf");
  const pelletGeometry = new THREE.SphereGeometry(0.11, 8, 6);
  const pelletMaterial = new THREE.MeshBasicNodeMaterial({ color: "#ffd36b" });
  const pellets: Pellet[] = [];
  /** Head yaw relative to the turret body, kept here so the head eases between targets. */
  const headYaw = new Map<string, number>();

  const options = createOptionsPanel(ctx);
  const offInteractions = registerInteractions((c) => {
    const { state } = c;
    if (state.player.scene !== "overworld") return [];
    return Object.values(state.builds)
      .filter((b) => b.type === "turret")
      .map((b) => {
        const pos = cellToWorld(b.anchor);
        return {
          id: b.id,
          label: options.isOpen(b.id) ? "Close" : `Turret · ${b.ammo}/${TURRET.maxAmmo} ammo`,
          pos,
          enabled: true,
          run() {
            options.toggle(b.id, pos, () => turretOptions(c.state, b.id));
          },
        };
      });
  });

  function turretOptions(state: GameState, id: string) {
    const turret = state.builds[id];
    if (!turret) return null;
    const stone = count(state.player, "stone");
    let loadReason: string | undefined;
    if (turret.ammo >= TURRET.maxAmmo) {
      loadReason = "Full";
    } else if (stone === 0) {
      loadReason = "No stone";
    }
    return {
      title: "Turret",
      stats: [
        ["Health", `${Math.ceil(turret.hp)}/${BUILDS.turret.hp}`],
        ["Ammo", `${turret.ammo}/${TURRET.maxAmmo}`],
        ["Damage", `${TURRET.damage} every ${TURRET.interval}s`],
        ["Range", `${TURRET.range} cells`],
      ] satisfies [string, string][],
      options: [
        {
          label: "Load stone",
          detail: `+${Math.min(stone, TURRET.maxAmmo - turret.ammo)}`,
          enabled: loadReason === undefined,
          reason: loadReason,
          run() {
            loadAmmo(ctx.state, id);
          },
        },
        // Placeholder so the menu's shape is settled before upgrades exist.
        { label: "Upgrade", enabled: false, reason: "Coming soon", run() {} },
      ],
    };
  }

  function clearPellets() {
    for (const p of pellets) ctx.scene.remove(p.mesh);
    pellets.length = 0;
  }
  const offReplaced = ctx.events.on("state:replaced", () => {
    clearPellets();
    headYaw.clear();
  });

  return {
    update(dt) {
      const { state } = ctx;
      options.update();
      for (const b of Object.values(state.builds)) {
        if (b.type !== "turret") continue;
        const pos = cellToWorld(b.anchor);
        b.timer = Math.max(0, b.timer - dt);
        const target = turretTarget(state, pos);
        const bodyYaw = rotationYaw(b.rotation);
        let yaw = headYaw.get(b.id) ?? 0;
        if (target) {
          // Barrel points along the head's +z, so yaw is atan2(x, z) in the body's frame.
          const want =
            Math.atan2(target.pos.x - pos.x, target.pos.z - pos.z) - bodyYaw;
          const delta = Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw));
          yaw += Math.sign(delta) * Math.min(Math.abs(delta), TURN_SPEED * dt);
          headYaw.set(b.id, yaw);
        }
        const head = ctx.view.objectFor(b.id)?.getObjectByName("head");
        if (head) head.rotation.y = yaw;

        if (state.scene === "overworld") {
          bars.show(
            b.id,
            buildCentre(b),
            1.75,
            b.ammo / TURRET.maxAmmo,
            ctx.camera,
          );
        }

        if (!target || b.ammo <= 0 || b.timer > 0) continue;
        b.ammo--;
        b.timer = TURRET.interval;
        const world = bodyYaw + yaw;
        const mesh = new THREE.Mesh(pelletGeometry, pelletMaterial);
        mesh.position.set(
          pos.x + Math.sin(world) * MUZZLE.forward,
          MUZZLE.y,
          pos.z + Math.cos(world) * MUZZLE.forward,
        );
        // Pellets are only visible in the overworld but still fly (and hit) while the player is in a mine.
        mesh.visible = state.scene === "overworld";
        ctx.scene.add(mesh);
        pellets.push({
          mesh,
          target: target.id,
          aim: new THREE.Vector3(target.pos.x, ENEMY_CHEST, target.pos.z),
        });
      }
      bars.sweep();
      for (const id of headYaw.keys())
        if (!state.builds[id]) headYaw.delete(id);

      for (let i = pellets.length - 1; i >= 0; i--) {
        const p = pellets[i];
        const enemy = state.enemies[p.target];
        // Home on the live enemy; if it's gone, finish the flight to where it was and fizzle.
        if (enemy) p.aim.set(enemy.pos.x, ENEMY_CHEST, enemy.pos.z);
        p.mesh.visible = state.scene === "overworld";
        const step = PELLET_SPEED * dt;
        const remaining = p.mesh.position.distanceTo(p.aim);
        if (remaining > step) {
          p.mesh.position.lerp(p.aim, step / remaining);
          continue;
        }
        ctx.scene.remove(p.mesh);
        pellets.splice(i, 1);
        if (!enemy) continue;
        enemy.hp -= TURRET.damage;
        if (enemy.hp <= 0) {
          delete state.enemies[enemy.id];
          ctx.events.emit("enemy:killed", { id: enemy.id });
        }
      }
    },
    dispose() {
      options.dispose();
      offInteractions();
      offReplaced();
      clearPellets();
      bars.dispose();
      pelletGeometry.dispose();
      pelletMaterial.dispose();
    },
  };
};
