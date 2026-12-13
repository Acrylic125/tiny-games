import type { SystemFactory } from "./context";
import { createDayNight } from "./daynight";
import { createEnemies } from "./enemies";
import { createEnemyView } from "./enemy-view";
import { createNightView } from "./night-view";
import { createPlotStreaming } from "./streaming";
import { createPlayer } from "./player";
import { createGathering } from "./gather";
import { createMines } from "./mine";
import { createRuins } from "./ruins";
import { createHud } from "./hud";
import { createCheckpoints } from "./checkpoints";
import { createBuilds } from "./builds";
import { createFarms } from "./farm";
import { createPlacement } from "./placement";
import { createTurrets } from "./turret";
import { createBuildOptions } from "./build-options";
import { createTraps } from "./traps";
import { createFeedback } from "./feedback";
import { createObjectives } from "./objectives";
import { createJuice } from "./juice";
import { createAudio } from "./audio";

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
  // Terrain: ruins chests (ruins.ts).
  createRuins,
  // Building: placement.ts, builds.ts, turret.ts, farm.ts.
  createPlacement, createBuilds, createTurrets, createFarms,
  // Upgrades & economy: F options panel on every build (upgrade/repair/load/collect/craft), spike traps.
  createBuildOptions, createTraps,
  // Combat: night waves + enemy AI + loot, then enemy animation / hp bars, then wave markers, banners, boss bar, drops.
  createEnemies, createEnemyView, createNightView,
  // Checkpoints: snapshots on day:dawn, restores by replacing ctx.state, pauses on loss.
  createCheckpoints,
  // HUD: vitals, hotbar, backpack, eating (reads state, renders into ctx.overlay).
  createHud,
  // Fun & feel: feedback diffs this frame's state into events (last, so it sees every system's changes, and
  // after the HUD so juice can animate freshly rendered slots), then goals/hints, effects and sound react.
  createFeedback, createObjectives, createJuice, createAudio,
];
