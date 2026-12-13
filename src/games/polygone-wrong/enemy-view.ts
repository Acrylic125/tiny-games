import type * as THREE from "three/webgpu";
import { createBars } from "./builds";
import type { SystemFactory } from "./context";
import { FLEE } from "./enemies";
import { ENEMIES, type EnemyType } from "./state";

/** Bar height above the ground per enemy model. */
const BAR_HEIGHTS: Record<EnemyType, number> = { goblin: 1.3, wolf: 1.2, dweller: 0.85 };
const SPAWN_POP = 0.35;
const HIT_POP = 0.18;
/** Limb swing in radians at full walking speed. */
const SWING = 0.7;

const LIMBS = ["body", "leg-l", "leg-r", "arm-l", "arm-r", "leg-fl", "leg-fr", "leg-bl", "leg-br", "tail", "loot"] as const;

type Pose = {
  object: THREE.Object3D;
  /** Named GLB nodes with their rest y; placeholders have none, so they only pop and bob as a whole. */
  nodes: Map<(typeof LIMBS)[number], { node: THREE.Object3D; restY: number }>;
  stride: number;
  last: { x: number; z: number };
  hp: number;
  age: number;
  hit: number;
  clock: number;
};

function easeOutBack(t: number) {
  const c = 1.7;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
}

/**
 * Enemy animation on the view's objects: walk cycles on the GLB limb nodes, attack swings, spawn pop, hit
 * pop, flee shrink-out, the Dweller's stolen carrot (`loot` node), and hp bars once damaged.
 * Runs after `enemies.ts` so it sees this frame's positions and modes.
 */
export const createEnemyView: SystemFactory = (ctx) => {
  const bars = createBars(ctx.scene, "#e0674f");
  const poses = new Map<string, Pose>();
  const offReplaced = ctx.events.on("state:replaced", () => poses.clear());

  return {
    update(dt) {
      const state = ctx.state;
      const visible = state.scene === "overworld";
      for (const e of Object.values(state.enemies)) {
        const object = ctx.view.objectFor(e.id);
        if (!object) continue;
        let pose = poses.get(e.id);
        if (!pose || pose.object !== object) {
          const nodes: Pose["nodes"] = new Map();
          for (const name of LIMBS) {
            const node = object.getObjectByName(name);
            if (node) nodes.set(name, { node, restY: node.position.y });
          }
          pose = { object, nodes, stride: 0, last: { ...e.pos }, hp: e.hp, age: pose?.age ?? 0, hit: 0, clock: Math.random() * 10 };
          poses.set(e.id, pose);
        }

        const moved = Math.hypot(e.pos.x - pose.last.x, e.pos.z - pose.last.z);
        pose.last = { ...e.pos };
        const speed = dt > 0 ? moved / dt : 0;
        pose.stride += moved * 4.5;
        pose.clock += dt;
        pose.age += dt;
        if (e.hp < pose.hp) pose.hit = HIT_POP;
        pose.hp = e.hp;
        pose.hit = Math.max(0, pose.hit - dt);

        const walking = Math.min(1, speed / 2);
        const swing = Math.sin(pose.stride) * SWING * walking;
        const attacking = e.mode === "attack";
        const strike = Math.sin(pose.clock * 10);
        const n = (name: (typeof LIMBS)[number]) => pose.nodes.get(name);

        if (e.type === "wolf") {
          for (const [name, sign] of [["leg-fl", 1], ["leg-br", 1], ["leg-fr", -1], ["leg-bl", -1]] as const) {
            const leg = n(name);
            if (leg) leg.node.rotation.x = swing * sign;
          }
          const tail = n("tail");
          if (tail) tail.node.rotation.y = Math.sin(pose.clock * (attacking ? 14 : 6)) * 0.45;
          const body = n("body");
          if (body) body.node.rotation.x = attacking ? Math.max(0, strike) * 0.35 : 0;
        } else if (e.type === "goblin") {
          const legL = n("leg-l");
          const legR = n("leg-r");
          const armL = n("arm-l");
          const armR = n("arm-r");
          if (legL) legL.node.rotation.x = swing;
          if (legR) legR.node.rotation.x = -swing;
          if (armL) armL.node.rotation.x = -swing * 0.8;
          // The club arm winds up and swings down while attacking.
          if (armR) armR.node.rotation.x = attacking ? -1.3 + strike * 0.9 : swing * 0.8;
        }
        const body = n("body");
        if (body) body.node.position.y = body.restY + Math.abs(Math.sin(pose.stride)) * 0.06 * walking;
        if (e.type === "dweller" && body) body.node.rotation.z = Math.sin(pose.stride) * 0.18 * walking;
        const loot = n("loot");
        if (loot) loot.node.visible = e.carrying > 0;

        let scale = 1;
        if (pose.age < SPAWN_POP) scale = Math.max(0.01, easeOutBack(pose.age / SPAWN_POP));
        if (pose.hit > 0) scale *= 1 + (pose.hit / HIT_POP) * 0.25;
        if (e.mode === "flee" && e.timer < FLEE.fadeSeconds) scale *= Math.max(0.01, e.timer / FLEE.fadeSeconds);
        object.scale.setScalar(scale);

        const max = ENEMIES[e.type].hp;
        if (visible && e.hp < max && e.hp > 0) bars.show(e.id, e.pos, BAR_HEIGHTS[e.type], e.hp / max, ctx.camera);
      }
      bars.sweep();
      for (const id of poses.keys()) if (!state.enemies[id]) poses.delete(id);
    },
    dispose() {
      offReplaced();
      bars.dispose();
      poses.clear();
    },
  };
};
