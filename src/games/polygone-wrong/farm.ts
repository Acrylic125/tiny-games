import { buildCentre } from "./builds";
import type { SystemFactory } from "./context";
import { registerInteractions } from "./interactions";
import { addItem } from "./inventory";
import { FARM, type GameState } from "./state";

/** Advances every carrot farm by `dt` seconds; farms only grow in daylight. */
export function growFarms(state: GameState, dt: number) {
  if (state.time.phase !== "day") return;
  for (const b of Object.values(state.builds)) {
    if (b.type !== "carrot-farm") continue;
    b.timer += dt;
    while (b.timer >= FARM.interval) {
      b.timer -= FARM.interval;
      b.stored++;
    }
  }
}

/** The carrot-farm GLB has six carrot nodes; more stored carrots than that still show as six. */
const CARROT_NODES = 6;

/** Grows carrots on farms during the day, shows them on the model, and registers "Collect N carrots". */
export const createFarms: SystemFactory = (ctx) => {
  const offInteractions = registerInteractions((c) => {
    const { state } = c;
    if (state.player.scene !== "overworld") return [];
    return Object.values(state.builds)
      .filter((b) => b.type === "carrot-farm")
      .map((b) => {
        let label = "Carrots growing";
        let reason: string | undefined = "Not ripe yet";
        if (b.stored > 0) {
          label = `Collect ${b.stored} carrot${b.stored === 1 ? "" : "s"}`;
          reason = undefined;
        } else if (state.time.phase === "night") {
          reason = "Grows by day";
        }
        return {
          id: b.id,
          label,
          pos: buildCentre(b),
          enabled: b.stored > 0,
          reason,
          run() {
            const farm = c.state.builds[b.id];
            if (!farm || farm.stored <= 0) return;
            addItem(c.state.player, "carrot", farm.stored);
            farm.stored = 0;
          },
        };
      });
  });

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
    dispose: offInteractions,
  };
};
