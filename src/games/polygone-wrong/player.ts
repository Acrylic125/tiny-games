import * as THREE from "three/webgpu";
import type { SystemFactory } from "./context";
import { worldDistanceInCells } from "./hex";
import { createPrompt } from "./hud/prompt";
import { createInput } from "./input";
import { collectInteractions, type Interaction } from "./interactions";
import { createJoystick } from "./joystick";
import { ITEMS, PLAYER } from "./state";
import { eat, walk } from "./vitals";
import { walkMap } from "./walkable";

const CELL = Math.sqrt(3);
/** Per second; how quickly velocity reaches the stick's target. High = snappy, but not instant. */
const ACCEL = 16;
/** Per second; how quickly the body turns toward where it is going. */
const TURN = 14;
/** Radians of leg swing per cell walked: about two steps a cell. */
const STRIDE = Math.PI * 1.7;
const SLIDE_ANGLES = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2];

type Limbs = {
  root: THREE.Object3D;
  body?: THREE.Object3D;
  bodyY: number;
  legL?: THREE.Object3D;
  legR?: THREE.Object3D;
  armL?: THREE.Object3D;
  armR?: THREE.Object3D;
  hand?: THREE.Object3D;
  tool: THREE.Object3D | null;
  toolItem: string | null;
};

function shortestAngle(from: number, to: number) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/**
 * The player: screen-relative movement with collision, hunger/starvation per cell walked, death detection,
 * the interact loop (nearest interaction in range, press → run, hold → hold, release → release), the walk and
 * work animation on the player model's limbs, and the camera focus.
 */
export const createPlayer: SystemFactory = (ctx) => {
  const input = createInput();
  const joystick = ctx.touch ? createJoystick(ctx, input) : null;
  const prompt = createPrompt(ctx);
  const velocity = { x: 0, z: 0 };
  let phase = 0;
  let time = 0;
  let dead = false;
  let snap = true;
  let wasHeld = false;
  /** The interaction currently being held, kept so it can be released even after it leaves range. */
  let holding: Interaction | null = null;
  /** Set once a hold completes, so a still-held button doesn't immediately start the next one. */
  let holdSpent = false;
  let progress: number | null = null;
  let limbs: Limbs | null = null;
  let wobbling: THREE.Object3D | null = null;
  let struck = false;
  let lastHealth = ctx.state.player.health;
  /** Enemies lower health directly; walking hungry is the only other source, so a drop elsewhere is an enemy. */
  let lastHurt = "attacked";

  const resetMotion = () => {
    snap = true;
    velocity.x = 0;
    velocity.z = 0;
  };
  const offScene = ctx.events.on("scene:changed", resetMotion);
  const offReplaced = ctx.events.on("state:replaced", () => {
    resetMotion();
    stopHold();
    dead = false;
    lastHealth = ctx.state.player.health;
  });

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    ctx.rig.zoom *= Math.exp(-e.deltaY * 0.001);
  };
  ctx.canvas.addEventListener("wheel", onWheel, { passive: false });

  function stopHold() {
    holding?.release?.();
    holding = null;
    progress = null;
    if (wobbling) wobbling.rotation.z = 0;
    wobbling = null;
  }

  function findLimbs(root: THREE.Object3D): Limbs {
    const body = root.getObjectByName("body");
    return {
      root,
      body,
      bodyY: body?.position.y ?? 0,
      legL: root.getObjectByName("leg-l"),
      legR: root.getObjectByName("leg-r"),
      armL: root.getObjectByName("arm-l"),
      armR: root.getObjectByName("arm-r"),
      hand: root.getObjectByName("hand-r"),
      tool: null,
      toolItem: null,
    };
  }

  function move(dt: number) {
    const { player } = ctx.state;
    const stick = input.move();
    const dir = ctx.rig.screenToGround(stick.x, stick.y);
    const max = PLAYER.speed * CELL;
    const blend = 1 - Math.exp(-ACCEL * dt);
    velocity.x += (dir.x * max - velocity.x) * blend;
    velocity.z += (dir.z * max - velocity.z) * blend;

    const map = walkMap(ctx.state, player.scene);
    const from = { x: player.pos.x, z: player.pos.z };
    const step = { x: velocity.x * dt, z: velocity.z * dt };
    // Try the whole step, then the step turned progressively further aside (shortened to its forward share),
    // so the player slides along hex edges in any direction instead of stopping dead on a diagonal.
    const next = SLIDE_ANGLES.map((angle) => {
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      return { x: from.x + (step.x * cos - step.z * sin) * cos, z: from.z + (step.x * sin + step.z * cos) * cos };
    }).find((c) => map.canStand(c));
    // Starting somewhere blocked (a build placed on top of the player) must not trap them.
    if (next) {
      player.pos.x = next.x;
      player.pos.z = next.z;
    } else if (!map.canStand(from)) {
      player.pos.x += step.x;
      player.pos.z += step.z;
    } else {
      velocity.x = 0;
      velocity.z = 0;
    }

    const moved = worldDistanceInCells(from, player.pos);
    if (moved > 0) {
      const before = player.health;
      walk(player, moved);
      if (player.health < before) lastHurt = "starvation";
    }
    phase += moved * STRIDE;
    if (Math.hypot(stick.x, stick.y) > 0.05) {
      player.facing += shortestAngle(player.facing, Math.atan2(dir.x, dir.z)) * (1 - Math.exp(-TURN * dt));
    }
    return Math.hypot(stick.x, stick.y) > 0.05;
  }

  function interact(dt: number, wantsToMove: boolean) {
    const { player } = ctx.state;
    let target: Interaction | null = null;
    let best = PLAYER.interactRange;
    for (const i of dead ? [] : collectInteractions(ctx)) {
      const d = worldDistanceInCells(player.pos, i.pos);
      if (d <= best) {
        best = d;
        target = i;
      }
    }

    const held = input.interactHeld();
    const pressed = held && !wasHeld;
    wasHeld = held;
    if (!held) holdSpent = false;

    // Walking off, letting go, or the target changing all cancel a hold.
    if (holding && (!held || wantsToMove || holding.id !== target?.id)) stopHold();

    if (target && pressed) {
      if (!target.enabled) prompt.deny();
      if (target.enabled) target.run?.();
    }
    // F doubles as "use": with nothing in reach it eats the selected food, so one key covers both.
    const selected = player.hotbar[player.selected];
    if (!target && pressed && selected && ITEMS[selected].food > 0) eat(player, selected);
    if (target?.enabled && target.hold && held && !holdSpent && !wantsToMove) {
      holding = target;
      progress = target.hold(dt);
      if (progress === null) {
        holdSpent = true;
        stopHold();
      }
      player.facing += shortestAngle(player.facing, Math.atan2(target.pos.x - player.pos.x, target.pos.z - player.pos.z)) * (1 - Math.exp(-TURN * dt));
      const obj = ctx.view.objectFor(target.id);
      if (obj && holding) {
        wobbling = obj;
        // A knock on every swing of the arm (see animate), so the target feels hit rather than vibrating.
        obj.rotation.z = Math.max(0, Math.sin(time * 9 - 1.2)) ** 6 * 0.06;
      }
      // One `player:swing` per strike (the knock's peak) for sounds and chips; feedback.ts can't see holds.
      const striking = Math.sin(time * 9 - 1.2) > 0.97;
      if (striking && !struck && holding) ctx.events.emit("player:swing", { id: target.id });
      struck = striking;
    }

    prompt.update(target, progress);
    joystick?.setInteract(target !== null, target?.enabled ?? false, progress);
  }

  function animate(dt: number, speed: number) {
    const { player } = ctx.state;
    const root = ctx.view.objectFor("player");
    if (!root) return;
    if (limbs?.root !== root) limbs = findLimbs(root);
    const l = limbs;
    const s = Math.min(1, speed);
    const swing = Math.sin(phase);

    if (l.legL) l.legL.rotation.x = swing * 0.75 * s;
    if (l.legR) l.legR.rotation.x = -swing * 0.75 * s;
    if (l.armL) l.armL.rotation.x = -swing * 0.55 * s;
    if (l.armR) {
      let arm = swing * 0.55 * s;
      // Chop / mine: wind up overhead, strike forward-down. Negative x swings the arm forward and up.
      if (holding) arm = -1.55 - 0.85 * Math.cos(time * 9);
      l.armR.rotation.x += (arm - l.armR.rotation.x) * (1 - Math.exp(-30 * dt));
    }
    if (l.body) {
      l.body.position.y = l.bodyY + Math.abs(Math.sin(phase)) * 0.06 * s + Math.sin(time * 2.2) * 0.008;
      l.body.rotation.x = 0.14 * s;
    }
    if (dead) {
      root.rotation.z = Math.min(Math.PI / 2, root.rotation.z + dt * 6);
    } else {
      root.rotation.z = 0;
    }

    // The hand carries the selected hotbar item when it is a tool.
    const selected = player.hotbar[player.selected];
    const toolItem = selected && ITEMS[selected].tool ? selected : null;
    if (l.hand && toolItem !== l.toolItem) {
      if (l.tool) l.hand.remove(l.tool);
      l.tool = null;
      if (toolItem) {
        l.tool = ctx.assets.create(toolItem);
        // Handle (+Y) points forward out of the fist, so raising the arm raises the tool.
        l.tool.rotation.x = Math.PI / 2;
        l.tool.scale.setScalar(0.85);
        l.hand.add(l.tool);
      }
      l.toolItem = toolItem;
    }
  }

  return {
    update(dt) {
      time += dt;
      const { player } = ctx.state;
      if (player.health < lastHealth) lastHurt = "attacked";
      let wantsToMove = false;
      if (!dead) wantsToMove = move(dt);
      lastHealth = player.health;
      if (player.health <= 0 && !dead) {
        dead = true;
        stopHold();
        ctx.events.emit("player:died", { cause: lastHurt });
      }
      if (player.health > 0) dead = false;

      if (dead) {
        velocity.x = 0;
        velocity.z = 0;
      }
      interact(dt, wantsToMove);
      animate(dt, Math.hypot(velocity.x, velocity.z) / (PLAYER.speed * CELL));

      ctx.rig.focus.set(player.pos.x, 0, player.pos.z);
      if (snap) {
        ctx.rig.snap();
        snap = false;
      }
    },
    dispose() {
      stopHold();
      offScene();
      offReplaced();
      ctx.canvas.removeEventListener("wheel", onWheel);
      if (limbs?.tool) limbs.hand?.remove(limbs.tool);
      input.dispose();
      joystick?.dispose();
      prompt.dispose();
    },
  };
};
