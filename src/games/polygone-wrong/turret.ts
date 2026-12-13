import * as THREE from "three/webgpu";
import { buildCentre, createBars } from "./builds";
import type { SystemFactory } from "./context";
import type { Events } from "./events";
import {
  cellToWorld,
  rotationYaw,
  worldDistanceInCells,
  type World,
} from "./hex";
import { count, removeItem } from "./inventory";
import {
  ATTACKERS,
  TURRET,
  type AttackerType,
  type BuildState,
  type EnemyState,
  type GameState,
} from "./state";
import { attackStats, isAttacker } from "./upgrades";

/** Nearest live enemy within `range` cells of `from`, or null. Enemies only exist in the overworld. */
export function turretTarget(
  state: GameState,
  from: World,
  range: number = TURRET.range,
) {
  let best: EnemyState | null = null;
  let bestDistance = range;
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

/** Subtracts hp; a kill deletes the enemy and emits `enemy:killed`. Shared by turrets, ballistas and traps. */
export function hurtEnemy(
  state: GameState,
  events: Events,
  enemy: EnemyState,
  amount: number,
) {
  enemy.hp -= amount;
  if (enemy.hp > 0) return false;
  delete state.enemies[enemy.id];
  events.emit("enemy:killed", { id: enemy.id });
  return true;
}

/**
 * Loads the attack build from the player's ammo item (stone for turrets, wood for ballistas), `shotsPerItem`
 * shots per item, up to its level's `maxAmmo`. Returns the shots added.
 */
export function loadAmmo(state: GameState, id: string) {
  const build = state.builds[id];
  if (!build || !isAttacker(build.type)) return 0;
  const { ammo: item, shotsPerItem } = ATTACKERS[build.type];
  const { maxAmmo } = attackStats(build.type, build.level);
  const items = Math.min(count(state.player, item), Math.ceil((maxAmmo - build.ammo) / shotsPerItem));
  if (items <= 0 || !removeItem(state.player, item, items)) return 0;
  const before = build.ammo;
  build.ammo = Math.min(maxAmmo, build.ammo + items * shotsPerItem);
  return build.ammo - before;
}

/** Muzzle height/reach per model, matching each GLB's `head` node; `twin` = lateral barrel offset at level 3. */
const MUZZLE: Record<AttackerType, { y: number; forward: number }> = {
  turret: { y: 0.92, forward: 0.84 },
  ballista: { y: 0.85, forward: 0.95 },
};
const TWIN_OFFSET = 0.17;
const PROJECTILE_SPEED: Record<AttackerType, number> = {
  turret: 14,
  ballista: 20,
};
const AMMO_BAR_HEIGHT: Record<AttackerType, number> = {
  turret: 1.75,
  ballista: 1.6,
};
/** Radians per second the head swivels toward its target. */
const TURN_SPEED = 8;
const ENEMY_CHEST = 0.45;

type Projectile = {
  mesh: THREE.Mesh;
  target: string;
  aim: THREE.Vector3;
  damage: number;
  speed: number;
};

/**
 * Turrets and ballistas fire at the nearest enemy in range every `interval` (per level, `ATTACKERS`) while
 * they have ammo, swivelling their `head` node to aim. Turrets fire glowing pellets (Twin Turrets alternate
 * barrels), ballistas fire wooden bolts. Damage lands on arrival. Also shows an ammo bar over each.
 * Loading and upgrading are in the build options panel (`build-options.ts`).
 */
export const createTurrets: SystemFactory = (ctx) => {
  const bars = createBars(ctx.scene, "#e6d9bf");
  const pelletGeometry = new THREE.SphereGeometry(0.11, 8, 6);
  const pelletMaterial = new THREE.MeshBasicNodeMaterial({ color: "#ffd36b" });
  // Along +z so `lookAt` points the bolt where it flies.
  const boltGeometry = new THREE.BoxGeometry(0.07, 0.07, 0.6);
  const boltMaterial = new THREE.MeshBasicNodeMaterial({ color: "#8a5530" });
  const projectiles: Projectile[] = [];
  /** Head yaw relative to the build body, kept here so the head eases between targets. */
  const headYaw = new Map<string, number>();
  /** Which barrel a Twin Turret fires next. */
  const barrel = new Map<string, number>();

  function clear() {
    for (const p of projectiles) ctx.scene.remove(p.mesh);
    projectiles.length = 0;
  }
  const offReplaced = ctx.events.on("state:replaced", () => {
    clear();
    headYaw.clear();
    barrel.clear();
  });

  function fire(
    b: BuildState,
    type: AttackerType,
    target: EnemyState,
    world: number,
    pos: World,
  ) {
    const muzzle = MUZZLE[type];
    let side = 0;
    if (type === "turret" && b.level >= 3) {
      side = barrel.get(b.id) === 1 ? -1 : 1;
      barrel.set(b.id, side === 1 ? 1 : 0);
    }
    const ballista = type === "ballista";
    const mesh = new THREE.Mesh(
      ballista ? boltGeometry : pelletGeometry,
      ballista ? boltMaterial : pelletMaterial,
    );
    mesh.position.set(
      pos.x + Math.sin(world) * muzzle.forward + Math.cos(world) * side * TWIN_OFFSET,
      muzzle.y,
      pos.z + Math.cos(world) * muzzle.forward - Math.sin(world) * side * TWIN_OFFSET,
    );
    // Projectiles are only visible in the overworld but still fly (and hit) while the player is in a mine.
    mesh.visible = ctx.state.scene === "overworld";
    ctx.scene.add(mesh);
    projectiles.push({
      mesh,
      target: target.id,
      aim: new THREE.Vector3(target.pos.x, ENEMY_CHEST, target.pos.z),
      damage: attackStats(type, b.level).damage,
      speed: PROJECTILE_SPEED[type],
    });
  }

  return {
    update(dt) {
      const { state } = ctx;
      for (const b of Object.values(state.builds)) {
        const type = b.type;
        if (!isAttacker(type)) continue;
        const stats = attackStats(type, b.level);
        const pos = cellToWorld(b.anchor);
        b.timer = Math.max(0, b.timer - dt);
        const target = turretTarget(state, pos, stats.range);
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
            AMMO_BAR_HEIGHT[type],
            b.ammo / stats.maxAmmo,
            ctx.camera,
          );
        }

        if (!target || b.ammo <= 0 || b.timer > 0) continue;
        b.ammo--;
        b.timer = stats.interval;
        fire(b, type, target, bodyYaw + yaw, pos);
      }
      bars.sweep();
      for (const id of headYaw.keys())
        if (!state.builds[id]) headYaw.delete(id);

      for (let i = projectiles.length - 1; i >= 0; i--) {
        const p = projectiles[i];
        const enemy = state.enemies[p.target];
        // Home on the live enemy; if it's gone, finish the flight to where it was and fizzle.
        if (enemy) p.aim.set(enemy.pos.x, ENEMY_CHEST, enemy.pos.z);
        p.mesh.visible = state.scene === "overworld";
        p.mesh.lookAt(p.aim);
        const step = p.speed * dt;
        const remaining = p.mesh.position.distanceTo(p.aim);
        if (remaining > step) {
          p.mesh.position.lerp(p.aim, step / remaining);
          continue;
        }
        ctx.scene.remove(p.mesh);
        projectiles.splice(i, 1);
        if (enemy) hurtEnemy(state, ctx.events, enemy, p.damage);
      }
    },
    dispose() {
      offReplaced();
      clear();
      bars.dispose();
      pelletGeometry.dispose();
      pelletMaterial.dispose();
      boltGeometry.dispose();
      boltMaterial.dispose();
    },
  };
};
