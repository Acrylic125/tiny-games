import type { SystemFactory } from "./context";
import { cellToWorld, worldDistanceInCells } from "./hex";
import { popItem } from "./hud/layout";
import { registerInteractions, type Interaction } from "./interactions";
import { addItem, count } from "./inventory";
import { ITEMS, PLAYER, RESOURCES, type ResourceType } from "./state";

const VERB: Partial<Record<ResourceType, string>> = {
  tree: "Chop Tree",
  "stone-ore": "Mine Stone",
  "copper-ore": "Mine Copper",
};

function formatSeconds(s: number) {
  const whole = Math.ceil(s);
  if (whole < 60) return `${whole}s`;
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/**
 * Trees and ores: hold interact with the right tool to gather (the tool is switched to automatically if it is
 * on the hotbar), then the resource rests until its cooldown runs out. Cooldowns tick for every resource in
 * every scene, so the overworld keeps regrowing while the player is down a mine.
 */
export const createGathering: SystemFactory = (ctx) => {
  /** Hold progress 0..1 per resource id. Transient: letting go starts over. */
  const progress = new Map<string, number>();

  const offProvider = registerInteractions(() => {
    const { state } = ctx;
    const { player } = state;
    const out: Interaction[] = [];
    for (const r of Object.values(state.resources)) {
      const gather = RESOURCES[r.type].gather;
      if (!gather || r.scene !== player.scene) continue;
      const pos = cellToWorld(r.cell);
      if (worldDistanceInCells(pos, player.pos) > PLAYER.interactRange + 1) continue;

      let reason: string | undefined;
      if (count(player, gather.tool) === 0) {
        reason = `Needs a ${ITEMS[gather.tool].name}`;
      } else if (r.cooldown > 0) {
        reason = `${r.type === "tree" ? "Regrows" : "Recovers"} in ${formatSeconds(r.cooldown)}`;
      }
      const id = r.id;
      out.push({
        id,
        label: VERB[r.type] ?? RESOURCES[r.type].name,
        pos,
        enabled: reason === undefined,
        reason,
        hold(dt) {
          const p = ctx.state.player;
          const resource = ctx.state.resources[id];
          if (!resource || resource.cooldown > 0) return null;
          const slot = p.hotbar.indexOf(gather.tool);
          if (slot !== -1) p.selected = slot;
          const done = (progress.get(id) ?? 0) + dt / gather.seconds;
          if (done < 1) {
            progress.set(id, done);
            return done;
          }
          progress.delete(id);
          addItem(p, gather.item);
          resource.cooldown = gather.regrow;
          popItem(ctx, gather.item, 1, pos);
          return null;
        },
        release() {
          progress.delete(id);
        },
      });
    }
    return out;
  });
  const offReplaced = ctx.events.on("state:replaced", () => progress.clear());

  return {
    update(dt) {
      for (const r of Object.values(ctx.state.resources)) {
        if (r.cooldown > 0) r.cooldown = Math.max(0, r.cooldown - dt);
      }
    },
    dispose() {
      offProvider();
      offReplaced();
    },
  };
};
