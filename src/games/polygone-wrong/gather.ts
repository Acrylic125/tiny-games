import type { SystemFactory } from "./context";
import { cellToWorld, worldDistanceInCells } from "./hex";
import { popItem } from "./hud/layout";
import { registerInteractions, type Interaction } from "./interactions";
import { addItem, count } from "./inventory";
import { ITEMS, PLAYER, RESOURCES, type ResourceType } from "./state";
import { toolStats } from "./upgrades";

const VERB: Partial<Record<ResourceType, string>> = {
  tree: "Chop Tree",
  "stone-ore": "Mine Stone",
  "copper-ore": "Mine Copper",
  "iron-ore": "Mine Iron",
  pine: "Chop Pine",
  boulder: "Break Boulder",
  "clay-deposit": "Dig Clay",
  "berry-bush": "Pick Berries",
};

/** Living things regrow; rock and clay recover. */
const REGROWS: ReadonlySet<ResourceType> = new Set(["tree", "pine", "berry-bush"]);

function formatSeconds(s: number) {
  const whole = Math.ceil(s);
  if (whole < 60) return `${whole}s`;
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/**
 * Trees, ores, boulders, clay and berry bushes: hold interact with the right tool to gather (the tool is switched to automatically if it is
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
      if (gather.tool && count(player, gather.tool) === 0) {
        reason = `Needs a ${ITEMS[gather.tool].name}`;
      } else if (r.cooldown > 0) {
        reason = `${REGROWS.has(r.type) ? "Regrows" : "Recovers"} in ${formatSeconds(r.cooldown)}`;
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
          const slot = gather.tool ? p.hotbar.indexOf(gather.tool) : -1;
          if (slot !== -1) p.selected = slot;
          // Upgrades & economy: better tool tiers (crafted at a Workbench) gather faster and yield more.
          const tool = toolStats(p, gather.tool);
          const done = (progress.get(id) ?? 0) + (dt * tool.speed) / gather.seconds;
          if (done < 1) {
            progress.set(id, done);
            return done;
          }
          progress.delete(id);
          const amount = gather.amount * tool.yield;
          addItem(p, gather.item, amount);
          resource.cooldown = gather.regrow;
          popItem(ctx, gather.item, amount, pos);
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
