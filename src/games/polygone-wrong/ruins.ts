import type { SystemFactory } from "./context";
import { cellToPlot, cellToWorld, key, worldDistanceInCells } from "./hex";
import { popItem } from "./hud/layout";
import { registerInteractions, type Interaction } from "./interactions";
import { addItem } from "./inventory";
import { PLAYER, type ItemId } from "./state";
import { rollLoot } from "./worldgen";

/**
 * Ruins chests (placed by worldgen): "Open Chest" once for a loot bundle, after which the resource becomes
 * `chest-open` for good. The type swap is the whole record, so checkpoints need no extra state.
 */
export const createRuins: SystemFactory = (ctx) => {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const off = registerInteractions(() => {
    const { state } = ctx;
    const { player } = state;
    const out: Interaction[] = [];
    if (player.scene !== "overworld") return out;
    for (const r of Object.values(state.resources)) {
      if (r.type !== "chest") continue;
      const pos = cellToWorld(r.cell);
      if (worldDistanceInCells(pos, player.pos) > PLAYER.interactRange + 1) continue;
      const id = r.id;
      out.push({
        id,
        label: "Open Chest",
        pos,
        enabled: true,
        run() {
          const s = ctx.state;
          const chest = s.resources[id];
          if (!chest || chest.type !== "chest") return;
          chest.type = "chest-open";
          const biome = s.plots[key(cellToPlot(chest.cell).plot)]?.biome ?? "plains";
          const loot = rollLoot(s, biome);
          let delay = 0;
          for (const [item, n] of Object.entries(loot) as [ItemId, number][]) {
            addItem(s.player, item, n);
            // Staggered so each pickup gets its own "+N" pop instead of a stack of overlapping ones.
            const timer = setTimeout(() => {
              timers.delete(timer);
              popItem(ctx, item, n, pos);
            }, delay);
            timers.add(timer);
            delay += 180;
          }
          ctx.events.emit("ruins:looted", { id, loot });
        },
      });
    }
    return out;
  });
  return {
    update() {},
    dispose() {
      off();
      for (const t of timers) clearTimeout(t);
    },
  };
};
