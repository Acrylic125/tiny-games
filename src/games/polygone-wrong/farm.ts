import type { SystemFactory } from "./context";
import type { GameState } from "./state";
import { farmStats } from "./upgrades";

/**
 * Advances every carrot farm by `dt` seconds; farms only grow in daylight, at their level's interval
 * (`FARM.levels`), and stop once `stored` reaches the level's capacity.
 */
export function growFarms(state: GameState, dt: number) {
  if (state.time.phase !== "day") return;
  for (const b of Object.values(state.builds)) {
    if (b.type !== "carrot-farm") continue;
    const { interval, capacity } = farmStats(b);
    if (b.stored >= capacity) {
      b.timer = 0;
      continue;
    }
    b.timer += dt;
    while (b.timer >= interval && b.stored < capacity) {
      b.timer -= interval;
      b.stored++;
    }
  }
}

/** The carrot-farm GLB has six carrot nodes; more stored carrots than that still show as six. */
const CARROT_NODES = 6;

/** Grows carrots on farms during the day and shows them on the model. Collecting is in `build-options.ts`. */
export const createFarms: SystemFactory = (ctx) => {
  return {
    update(dt) {
      growFarms(ctx.state, dt);
      for (const b of Object.values(ctx.state.builds)) {
        if (b.type !== "carrot-farm") continue;
        const object = ctx.view.objectFor(b.id);
        if (!object) continue;
        for (let i = 1; i <= CARROT_NODES; i++) {
          const carrot = object.getObjectByName(`carrot-${i}`);
          if (carrot) carrot.visible = i <= b.stored;
        }
      }
    },
    dispose() {},
  };
};
