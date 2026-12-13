import type { Events } from "./events";
import { canAfford, count, pay } from "./inventory";
import {
  ATTACKERS,
  FARM,
  ITEMS,
  LEVELS,
  REPAIR,
  SPIKES,
  TOOLS,
  UNLOCK_HOUSE_LEVEL,
  type AttackerType,
  type BuildState,
  type BuildType,
  type Cost,
  type GameState,
  type ItemId,
  type PlayerState,
  type ToolKind,
} from "./state";

/**
 * Pure upgrade/repair/tool rules (tested in `upgrades.test.mjs`). The house's level is the tech level: other
 * builds can't be upgraded past it, and some builds only unlock once it is high enough (`UNLOCK_HOUSE_LEVEL`).
 */

export function levelDef(build: BuildState) {
  return LEVELS[build.type][build.level - 1];
}

export function maxHp(build: BuildState) {
  return levelDef(build).hp;
}

export function isAttacker(type: BuildType): type is AttackerType {
  return Object.hasOwn(ATTACKERS, type);
}

export function attackStats(type: AttackerType, level: number) {
  const levels = ATTACKERS[type].levels;
  return levels[Math.min(level, levels.length) - 1];
}

export function farmStats(build: BuildState) {
  return FARM.levels[Math.min(build.level, FARM.levels.length) - 1];
}

export function spikeDps(build: BuildState) {
  return SPIKES.levels[Math.min(build.level, SPIKES.levels.length) - 1].dps;
}

/** Level of the (first) house, or 1 when there is none. */
export function houseLevel(state: GameState) {
  for (const b of Object.values(state.builds)) if (b.type === "house") return b.level;
  return 1;
}

/** The house level `type` needs before it can be built, or null when it is already available. */
export function lockedUntil(state: GameState, type: BuildType) {
  const need = UNLOCK_HOUSE_LEVEL[type] ?? 1;
  return houseLevel(state) >= need ? null : need;
}

/** "Wood, Copper": the items in `cost` the player is short of. */
export function missingItems(player: PlayerState, cost: Cost) {
  return Object.entries(cost)
    .filter(([item, n]) => count(player, item as ItemId) < n)
    .map(([item]) => ITEMS[item as ItemId].name)
    .join(", ");
}

/**
 * What upgrading `id` would do: the next level's row (null at max level) and a player-facing reason it can't
 * happen yet (null when it can).
 */
export function upgradeInfo(state: GameState, id: string) {
  const build = state.builds[id];
  if (!build) return null;
  const next = LEVELS[build.type][build.level] ?? null;
  let problem: string | null = null;
  if (!next || !next.cost) {
    problem = "Max level";
  } else if (build.type !== "house" && build.level + 1 > houseLevel(state)) {
    problem = `Needs ${LEVELS.house[build.level].name}`;
  } else if (!canAfford(state.player, next.cost)) {
    problem = `Need ${missingItems(state.player, next.cost)}`;
  }
  return { build, next, problem };
}

/** Pays and raises the level; the hp gained is the max-hp difference, so damage carries over. */
export function upgradeBuild(state: GameState, events: Events, id: string) {
  const info = upgradeInfo(state, id);
  if (!info || info.problem || !info.next?.cost) return false;
  if (!pay(state.player, info.next.cost)) return false;
  const before = maxHp(info.build);
  info.build.level++;
  info.build.hp += maxHp(info.build) - before;
  events.emit("build:upgraded", { id, level: info.build.level });
  return true;
}

/** Hp one Repair press would restore, its cost, and why it can't happen (null when it can). */
export function repairInfo(state: GameState, id: string) {
  const build = state.builds[id];
  if (!build) return null;
  const max = maxHp(build);
  const amount = Math.min(max - build.hp, Math.ceil(max * REPAIR.fraction));
  const cost: Cost = levelDef(build).repair;
  let problem: string | null = null;
  if (amount <= 0) {
    problem = "Full health";
  } else if (!canAfford(state.player, cost)) {
    problem = `Need ${missingItems(state.player, cost)}`;
  }
  return { amount, cost, problem };
}

export function repairBuild(state: GameState, events: Events, id: string) {
  const info = repairInfo(state, id);
  if (!info || info.problem || !pay(state.player, info.cost)) return false;
  state.builds[id].hp += info.amount;
  events.emit("build:repaired", { id });
  return true;
}

/** Gather speed multiplier and items per gather for `tool` (null = bare hands, always tier 1). */
export function toolStats(player: PlayerState, tool: ItemId | null) {
  const tier = tool === "axe" || tool === "pickaxe" ? player.tools[tool] : 1;
  return TOOLS.levels[Math.min(tier, TOOLS.levels.length) - 1];
}

export function toolName(kind: ToolKind, tier: number) {
  const prefix = TOOLS.levels[tier - 1]?.prefix ?? "";
  return prefix ? `${prefix} ${ITEMS[kind].name}` : ITEMS[kind].name;
}

export function toolUpgradeInfo(state: GameState, kind: ToolKind) {
  const tier = state.player.tools[kind];
  const next = TOOLS.levels[tier] ?? null;
  let problem: string | null = null;
  if (!next || !next.cost) {
    problem = "Best tier";
  } else if (count(state.player, kind) === 0) {
    problem = `No ${ITEMS[kind].name}`;
  } else if (!canAfford(state.player, next.cost)) {
    problem = `Need ${missingItems(state.player, next.cost)}`;
  }
  return { tier, next, problem };
}

export function upgradeTool(state: GameState, events: Events, kind: ToolKind) {
  const info = toolUpgradeInfo(state, kind);
  if (info.problem || !info.next?.cost || !pay(state.player, info.next.cost)) return false;
  state.player.tools[kind]++;
  events.emit("tool:upgraded", { tool: kind, level: state.player.tools[kind] });
  return true;
}
