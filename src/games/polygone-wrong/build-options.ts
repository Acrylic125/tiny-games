import type { SystemFactory } from "./context";
import { cellToWorld, worldDistanceInCells } from "./hex";
import { createOptionsPanel, type BuildOption } from "./hud/options";
import { popItem } from "./hud/layout";
import { registerInteractions } from "./interactions";
import { addItem, count } from "./inventory";
import {
  ATTACKERS,
  BUILDS,
  ITEMS,
  LEVELS,
  SPIKES,
  TOOLS,
  UNLOCK_HOUSE_LEVEL,
  buildCells,
  type BuildState,
  type GameState,
} from "./state";
import { loadAmmo } from "./turret";
import {
  attackStats,
  farmStats,
  isAttacker,
  levelDef,
  maxHp,
  repairBuild,
  repairInfo,
  spikeDps,
  toolName,
  toolUpgradeInfo,
  upgradeBuild,
  upgradeInfo,
  upgradeTool,
} from "./upgrades";

/** "5" or "5 → 6" when the next level changes it. */
function change(now: number | string, next: number | string | undefined) {
  return next === undefined || next === now ? `${now}` : `${now} → <b class="text-[#3f7f3c]">${next}</b>`;
}

function minutes(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
}

/** The footprint cell nearest the player, so big builds (the house) are reachable from any side. */
function nearestCell(build: BuildState, from: { x: number; z: number }) {
  let best = cellToWorld(build.anchor);
  let bestD = Infinity;
  for (const c of buildCells(build)) {
    const w = cellToWorld(c);
    const d = worldDistanceInCells(w, from);
    if (d < bestD) {
      best = w;
      bestD = d;
    }
  }
  return best;
}

/**
 * F on any build opens the options panel (`hud/options.ts`): stats with next-level previews, type actions
 * (load ammo, collect carrots, craft tool tiers at a Workbench), then Upgrade and Repair. A farm with carrots
 * waiting collects straight away on F, since that's the common case; F again (or an empty farm) opens it.
 */
export const createBuildOptions: SystemFactory = (ctx) => {
  const panel = createOptionsPanel(ctx);

  function upgradeAndRepair(state: GameState, b: BuildState) {
    const out: BuildOption[] = [];
    const up = upgradeInfo(state, b.id);
    if (up?.next) {
      out.push({
        label: `Upgrade → ${up.next.name}`,
        cost: up.next.cost ?? undefined,
        enabled: up.problem === null,
        reason: up.problem ?? undefined,
        detail: `Lv ${b.level + 1}`,
        run() {
          upgradeBuild(ctx.state, ctx.events, b.id);
        },
      });
    }
    const repair = repairInfo(state, b.id);
    if (repair && b.hp < maxHp(b)) {
      out.push({
        label: "Repair",
        detail: `+${repair.amount} hp`,
        cost: repair.cost,
        enabled: repair.problem === null,
        reason: repair.problem ?? undefined,
        run() {
          repairBuild(ctx.state, ctx.events, b.id);
        },
      });
    }
    return out;
  }

  function view(id: string) {
    const { state } = ctx;
    const b = state.builds[id];
    if (!b) return null;
    const levels = LEVELS[b.type];
    const next = levels[b.level] ?? null;
    const stats: [string, string][] = [
      ["Health", `${Math.ceil(b.hp)}/${change(maxHp(b), next?.hp)}`],
    ];
    const actions: BuildOption[] = [];
    const type = b.type;

    if (isAttacker(type)) {
      const now = attackStats(type, b.level);
      const after = next ? attackStats(type, b.level + 1) : undefined;
      const ammo = ATTACKERS[type].ammo;
      stats.push(
        ["Shots", `${b.ammo}/${change(now.maxAmmo, after?.maxAmmo)} (${ATTACKERS[type].shotsPerItem} per ${ITEMS[ammo].name.toLowerCase()})`],
        ["Damage", change(now.damage, after?.damage)],
        ["Fires every", `${change(now.interval, after?.interval)}s`],
        ["Range", `${change(now.range, after?.range)} cells`],
      );
      const have = count(state.player, ammo);
      let reason: string | undefined;
      if (b.ammo >= now.maxAmmo) {
        reason = "Full";
      } else if (have === 0) {
        reason = `No ${ITEMS[ammo].name.toLowerCase()}`;
      }
      actions.push({
        label: `Load ${ITEMS[ammo].name.toLowerCase()}`,
        detail: `+${Math.min(have * ATTACKERS[type].shotsPerItem, now.maxAmmo - b.ammo)} shots`,
        enabled: reason === undefined,
        reason,
        run() {
          loadAmmo(ctx.state, id);
        },
      });
    } else if (type === "carrot-farm") {
      const now = farmStats(b);
      const after = next ? farmStats({ ...b, level: b.level + 1 }) : undefined;
      stats.push(
        ["Stored", `${b.stored}/${change(now.capacity, after?.capacity)}`],
        ["One carrot per", `${change(minutes(now.interval), after && minutes(after.interval))} of day`],
      );
      actions.push({
        label: "Collect carrots",
        detail: `+${b.stored}`,
        enabled: b.stored > 0,
        reason: state.time.phase === "night" ? "Grows by day" : "Not ripe yet",
        run() {
          collect(id);
        },
      });
    } else if (type === "spikes") {
      const after = next ? SPIKES.levels[b.level]?.dps : undefined;
      stats.push(["Damage", `${change(spikeDps(b), after)}/s to adjacent foes`]);
    } else if (type === "house") {
      stats.push(["Tech level", change(b.level, next ? b.level + 1 : undefined)]);
      const unlocks = Object.entries(UNLOCK_HOUSE_LEVEL)
        .filter(([, need]) => need === b.level + 1)
        .map(([t]) => BUILDS[t as BuildState["type"]].name);
      if (next) stats.push(["Next unlocks", ["Lv " + (b.level + 1) + " upgrades", ...unlocks].join(", ")]);
    } else if (type === "workbench") {
      for (const kind of TOOLS.kinds) {
        const info = toolUpgradeInfo(state, kind);
        const now = TOOLS.levels[info.tier - 1];
        stats.push([toolName(kind, info.tier), `${now.speed}× speed${now.yield > 1 ? `, ×${now.yield} yield` : ""}`]);
        if (!info.next) continue;
        actions.push({
          label: `Craft ${toolName(kind, info.tier + 1)}`,
          detail: `${info.next.speed}× speed${info.next.yield > 1 ? `, ×${info.next.yield}` : ""}`,
          cost: info.next.cost ?? undefined,
          enabled: info.problem === null,
          reason: info.problem ?? undefined,
          run() {
            upgradeTool(ctx.state, ctx.events, kind);
          },
        });
      }
    }

    return {
      title: levelDef(b).name,
      badge: levels.length > 1 ? `Lv ${b.level}/${levels.length}` : undefined,
      stats,
      options: [...actions, ...upgradeAndRepair(state, b)],
    };
  }

  function collect(id: string) {
    const farm = ctx.state.builds[id];
    if (!farm || farm.stored <= 0) return;
    addItem(ctx.state.player, "carrot", farm.stored);
    popItem(ctx, "carrot", farm.stored, cellToWorld(farm.anchor));
    farm.stored = 0;
  }

  const offInteractions = registerInteractions((c) => {
    const { state } = c;
    if (state.player.scene !== "overworld") return [];
    return Object.values(state.builds).map((b) => {
      const pos = nearestCell(b, state.player.pos);
      const name = levelDef(b).name;
      let label: string = name;
      if (isAttacker(b.type)) {
        label = `${name} · ${b.ammo}/${attackStats(b.type, b.level).maxAmmo} ammo`;
      }
      const harvest = b.type === "carrot-farm" && b.stored > 0 && !panel.isOpen(b.id);
      if (harvest) label = `Collect ${b.stored} carrot${b.stored === 1 ? "" : "s"}`;
      if (panel.isOpen(b.id)) label = "Close";
      return {
        id: b.id,
        label,
        pos,
        enabled: true,
        run() {
          if (harvest) {
            collect(b.id);
            return;
          }
          panel.toggle(b.id, pos, () => view(b.id));
        },
      };
    });
  });

  return {
    update() {
      panel.update();
    },
    dispose() {
      panel.dispose();
      offInteractions();
    },
  };
};
