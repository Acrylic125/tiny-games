import type { SystemFactory } from "./context";
import type { Events } from "./events";
import { cellToWorld, worldDistanceInCells } from "./hex";
import { SPIKES, type GameState } from "./state";
import { hurtEnemy } from "./turret";
import { spikeDps } from "./upgrades";

/**
 * Every enemy within `SPIKES.radius` cells of a spike trap takes its level's dps. Traps stack, so a hedge of
 * spikes in front of a wall chews through anything that stops to break the wall.
 */
export function tickSpikes(state: GameState, events: Events, dt: number) {
  for (const b of Object.values(state.builds)) {
    if (b.type !== "spikes") continue;
    const pos = cellToWorld(b.anchor);
    const damage = spikeDps(b) * dt;
    for (const e of Object.values(state.enemies)) {
      if (e.hp > 0 && worldDistanceInCells(pos, e.pos) <= SPIKES.radius) hurtEnemy(state, events, e, damage);
    }
  }
}

/** Spikes jab up while something is in reach (the GLB's `stakes` node), so the damage reads on screen. */
export const createTraps: SystemFactory = (ctx) => {
  let clock = 0;
  return {
    update(dt) {
      clock += dt;
      tickSpikes(ctx.state, ctx.events, dt);
      for (const b of Object.values(ctx.state.builds)) {
        if (b.type !== "spikes") continue;
        const stakes = ctx.view.objectFor(b.id)?.getObjectByName("stakes");
        if (!stakes) continue;
        const pos = cellToWorld(b.anchor);
        const busy = Object.values(ctx.state.enemies).some((e) => worldDistanceInCells(pos, e.pos) <= SPIKES.radius);
        stakes.position.y = busy ? Math.abs(Math.sin(clock * 9)) * 0.12 : 0;
      }
    },
    dispose() {},
  };
};
