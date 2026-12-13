import * as THREE from "three/webgpu";
import { createBars } from "./builds";
import type { SystemFactory } from "./context";
import { FLEE } from "./enemies";
import { ENEMIES, type EnemyType } from "./state";
import { CARD, screenPos } from "./hud/layout";

/** Bar height above the ground per enemy model. */
const BAR_HEIGHTS: Record<EnemyType, number> = { goblin: 1.3, wolf: 1.2, dweller: 0.85 };
const SPAWN_POP = 0.35;
const HIT_POP = 0.18;
/** Limb swing in radians at full walking speed. */
const SWING = 0.7;
/** The models are sized to their cells, which reads too small from the isometric camera next to builds. */
const ENEMY_SCALE = 1.35;
/** Overlay pixels kept clear at the screen edge for off-screen arrows. */
const EDGE = 44;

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
  // A red ground ring marks every enemy, since goblins otherwise blend into grass, worse at night.
  const ringGeometry = new THREE.RingGeometry(0.55, 0.78, 24).rotateX(-Math.PI / 2);
  const ringMaterial = new THREE.MeshBasicNodeMaterial({ color: "#ff3b30", transparent: true, opacity: 0.75, depthWrite: false });
  const rings = new Map<string, THREE.Mesh>();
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
        object.scale.setScalar(scale * ENEMY_SCALE);

        let ring = rings.get(e.id);
        if (!ring) {
          ring = new THREE.Mesh(ringGeometry, ringMaterial);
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

        const max = ENEMIES[e.type].hp;
        if (visible && e.hp < max && e.hp > 0) bars.show(e.id, e.pos, BAR_HEIGHTS[e.type], e.hp / max, ctx.camera);
      }
      bars.sweep();
      for (const id of poses.keys()) if (!state.enemies[id]) poses.delete(id);
      for (const [id, ring] of rings) {
        if (state.enemies[id]) continue;
        ctx.scene.remove(ring);
        rings.delete(id);
      }
      for (const [id, arrow] of arrows) {
        if (state.enemies[id]) continue;
        arrow.remove();
        arrows.delete(id);
      }
    },
    dispose() {
      offReplaced();
      bars.dispose();
      poses.clear();
      for (const ring of rings.values()) ctx.scene.remove(ring);
      rings.clear();
      ringGeometry.dispose();
      ringMaterial.dispose();
      for (const arrow of arrows.values()) arrow.remove();
      arrows.clear();
    },
  };
};
