import type { SystemFactory } from "./context";
import { createDayNight } from "./daynight";
import { createEnemies } from "./enemies";
import { createEnemyView } from "./enemy-view";
import { createPlotStreaming } from "./streaming";
import { createPlayer } from "./player";
import { createGathering } from "./gather";
import { createMines } from "./mine";
import { createHud } from "./hud";
import { createCheckpoints } from "./checkpoints";
import { createBuilds } from "./builds";
import { createFarms } from "./farm";
import { createPlacement } from "./placement";
import { createTurrets } from "./turret";

/**
 * Every gameplay system, in update order. To add one, write `createX: SystemFactory` in its own module and
 * add it to the right slot below. Each runs `update(dt)` once per frame, after which the view syncs
 * `ctx.state` into the scene and the camera eases toward `ctx.rig.focus`.
 */
export const systems: SystemFactory[] = [
  // Input & player: movement, hunger, death, interact, touch controls, sets ctx.rig.focus.
  createPlayer,
  // World: lazy plot generation around the player.
  createPlotStreaming,
  // Day/night: advances state.time, emits day:dawn / day:dusk, tints ctx.lights, HUD clock.
  createDayNight,
  // Resources: cooldowns + gathering, entering/leaving mines via state.scene.
  createGathering, createMines,
  // Building: placement.ts, builds.ts, turret.ts, farm.ts.
  createPlacement, createBuilds, createTurrets, createFarms,
  // Combat: night spawning + enemy AI, then enemy animation / hp bars.
  createEnemies, createEnemyView,
  // Checkpoints: snapshots on day:dawn, restores by replacing ctx.state, pauses on loss.
  createCheckpoints,
  // HUD: vitals, hotbar, backpack, eating (reads state, renders into ctx.overlay).
  createHud,
];
