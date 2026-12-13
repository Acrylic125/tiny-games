import { add, cellToPlot, cellToWorld, distance, key, neighbours, plotCells, plotCentreCell, spiral, type Axial } from "./hex";
import {
  BIOMES,
  BUILDS,
  DAY,
  PLAYER,
  newId,
  occupiedCells,
  type Biome,
  type BuildState,
  type BuildType,
  type Cost,
  type GameState,
  type ItemId,
  type MineId,
  type ResourceType,
} from "./state";

/** Seeded RNG over `state.rng` (mulberry32), so a restored checkpoint replays the same world. */
export function random(rng: GameState["rng"]) {
  rng.state = (rng.state + 0x6d2b79f5) | 0;
  let t = rng.state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Integer in [min, max]. */
export function randomInt(rng: GameState["rng"], min: number, max: number) {
  return min + Math.floor(random(rng) * (max - min + 1));
}

export function pick<T>(rng: GameState["rng"], items: readonly T[]) {
  return items[Math.floor(random(rng) * items.length)];
}

export const TEMP_TOLERANCE = 3;
export const MINE_CHANCE = 0.35;
export const HIGHLAND_MINE_CHANCE = 0.4;
export const TUNDRA_MINE_CHANCE = 0.3;

/**
 * Biomes whose temperature is within ±3 of the mean temperature of already-generated adjacent plots.
 * With no neighbours every biome qualifies. If none qualifies (only possible with new biomes) the closest wins.
 */
export function candidateBiomes(adjacentTemps: readonly number[]) {
  const all = Object.keys(BIOMES) as Biome[];
  if (adjacentTemps.length === 0) return all;
  const mean = adjacentTemps.reduce((a, b) => a + b, 0) / adjacentTemps.length;
  const within = all.filter((b) => Math.abs(BIOMES[b].temp - mean) <= TEMP_TOLERANCE);
  if (within.length > 0) return within;
  const gap = (b: Biome) => Math.abs(BIOMES[b].temp - mean);
  return [all.reduce((best, b) => (gap(b) < gap(best) ? b : best))];
}

function placeBuild(state: GameState, type: BuildType, anchor: Axial, rotation: BuildState["rotation"] = 0) {
  const id = newId(state, type);
  state.builds[id] = { id, type, anchor, rotation, hp: BUILDS[type].hp, ammo: 0, stored: 0, timer: 0, level: 1 };
  return id;
}

function placeResource(state: GameState, type: ResourceType, cell: Axial, scene: GameState["scene"] = "overworld") {
  const id = newId(state, type);
  state.resources[id] = { id, type, scene, cell, cooldown: 0, mine: null };
  return state.resources[id];
}

/** Random free cells from `cells`, without repeats. */
function freeCells(state: GameState, cells: Axial[], count: number, scene: GameState["scene"] = "overworld") {
  const occupied = occupiedCells(state, scene);
  const free = cells.filter((c) => !occupied.has(key(c)));
  const chosen: Axial[] = [];
  while (chosen.length < count && free.length > 0) {
    chosen.push(free.splice(Math.floor(random(state.rng) * free.length), 1)[0]);
  }
  return chosen;
}

/**
 * A blob of `size` cells grown from a cell near the plot centre, kept within ring 2 so the plot's outer ring
 * stays walkable and a lake never cuts the map in two.
 */
function lakeCells(state: GameState, plot: Axial, size: number) {
  const centre = plotCentreCell(plot);
  const inside = new Set(spiral(centre, 2).map(key));
  const lake = [pick(state.rng, spiral(centre, 1))];
  const taken = new Set([key(lake[0])]);
  while (lake.length < size) {
    const frontier = lake.flatMap(neighbours).filter((c) => inside.has(key(c)) && !taken.has(key(c)));
    if (frontier.length === 0) break;
    const next = pick(state.rng, frontier);
    taken.add(key(next));
    lake.push(next);
  }
  return lake;
}

function placeMineEntrance(state: GameState, plot: Axial) {
  // Keep entrances off the plot edge so the player can always walk around them.
  const [cell] = freeCells(state, spiral(plotCentreCell(plot), 2), 1);
  if (!cell) return;
  state.nextId++;
  const mine: MineId = `mine-${state.nextId}`;
  placeResource(state, "mine-entrance", cell).mine = mine;
  state.mines[mine] = { id: mine, entrance: cell, exit: { q: 0, r: 2 }, generated: false };
}

function scatter(state: GameState, cells: Axial[], type: ResourceType, min: number, max: number) {
  for (const c of freeCells(state, cells, randomInt(state.rng, min, max))) placeResource(state, type, c);
}

export const RUINS_CHANCE = 0.12;
/** Plot distance from the start before ruins can appear, so they reward exploring. */
export const RUINS_MIN_DISTANCE = 2;

/** A chest near the plot centre with a few broken pillars around it. */
function placeRuins(state: GameState, plot: Axial) {
  const [chest] = freeCells(state, spiral(plotCentreCell(plot), 1), 1);
  if (!chest) return;
  placeResource(state, "chest", chest);
  const ring = spiral(chest, 2).filter((c) => distance(c, chest) === 2);
  scatter(state, ring, "pillar", 2, 3);
}

/** Generates one plot and its contents. No-op if it already exists. */
export function generatePlot(state: GameState, plot: Axial) {
  if (state.plots[key(plot)]) return false;
  const temps = neighbours(plot)
    .map((n) => state.plots[key(n)])
    .filter((p) => p !== undefined)
    .map((p) => p.temp);
  const biome = pick(state.rng, candidateBiomes(temps));
  state.plots[key(plot)] = { coord: plot, biome, temp: BIOMES[biome].temp, claimed: false };

  const cells = plotCells(plot);
  // Water first, so everything else lands on dry ground (placed resources are excluded by `freeCells`).
  if (biome === "lake") {
    for (const c of lakeCells(state, plot, randomInt(state.rng, 7, 11))) placeResource(state, "water", c);
  }
  if (biome === "tundra") {
    for (const c of lakeCells(state, plot, randomInt(state.rng, 2, 4))) placeResource(state, "water", c);
  }
  if (biome !== "lake" && distance(plot, { q: 0, r: 0 }) >= RUINS_MIN_DISTANCE && random(state.rng) < RUINS_CHANCE) {
    placeRuins(state, plot);
  }

  if (biome === "forest") scatter(state, cells, "tree", 2, 3);
  if (biome === "desert") {
    scatter(state, cells, "shrub", 2, 4);
    if (random(state.rng) < MINE_CHANCE) placeMineEntrance(state, plot);
  }
  if (biome === "meadow") scatter(state, cells, "berry-bush", 2, 3);
  if (biome === "lake") {
    const occupied = occupiedCells(state, "overworld");
    const shore = cells.filter((c) => !occupied.has(key(c)) && neighbours(c).some((n) => state.resources[occupied.get(key(n)) ?? ""]?.type === "water"));
    scatter(state, shore, "reeds", 2, 3);
    scatter(state, shore, "clay-deposit", 1, 2);
    scatter(state, cells, "berry-bush", 0, 1);
  }
  if (biome === "highlands") {
    if (random(state.rng) < HIGHLAND_MINE_CHANCE) placeMineEntrance(state, plot);
    scatter(state, cells, "boulder", 2, 3);
    scatter(state, cells, "pine", 1, 2);
    scatter(state, cells, "crag", 1, 2);
  }
  if (biome === "tundra") {
    if (random(state.rng) < TUNDRA_MINE_CHANCE) placeMineEntrance(state, plot);
    scatter(state, cells, "pine", 2, 3);
    scatter(state, cells, "boulder", 0, 1);
  }
  return true;
}

/**
 * Generates `plot` and its six neighbours, in a fixed order so the same seed gives the same world.
 * Returns the keys of newly generated plots.
 */
export function ensurePlotsAround(state: GameState, plot: Axial) {
  const generated: string[] = [];
  for (const p of [plot, ...neighbours(plot)]) {
    if (generatePlot(state, p)) generated.push(key(p));
  }
  return generated;
}

/** Ore counts `[min, max]` per mine, by the biome of the entrance's plot. Desert matches the original spec. */
const MINE_ORES = {
  desert: [["stone-ore", 3, 5], ["copper-ore", 1, 2]],
  highlands: [["stone-ore", 2, 4], ["iron-ore", 1, 2], ["copper-ore", 1, 1]],
  tundra: [["stone-ore", 2, 3], ["iron-ore", 2, 3]],
} as const satisfies Record<string, readonly (readonly [ResourceType, number, number])[]>;

/**
 * Mine interiors are one plot-sized cave at mine-local plot (0,0). What they hold depends on the biome above:
 * desert caves are the copper source (decided in docs/decisions/polygone-wrong.md), cold ones hold iron.
 */
export function generateMine(state: GameState, mine: MineId) {
  const m = state.mines[mine];
  if (m.generated) return;
  m.generated = true;
  const biome = state.plots[key(cellToPlot(m.entrance).plot)]?.biome;
  let ores: (typeof MINE_ORES)[keyof typeof MINE_ORES] = MINE_ORES.desert;
  if (biome === "highlands" || biome === "tundra") ores = MINE_ORES[biome];
  const cells = plotCells({ q: 0, r: 0 }).filter((c) => distance(c, m.exit) > 1);
  for (const [type, min, max] of ores) {
    for (const c of freeCells(state, cells, randomInt(state.rng, min, max), mine)) placeResource(state, type, c, mine);
  }
}

/** What every chest holds, plus a biome bonus that hints at what that land is good for. */
const BASE_LOOT: Cost = { stone: 6, carrot: 4 };
const BIOME_LOOT: Record<Biome, Cost> = {
  plains: { wood: 6, copper: 1 },
  forest: { wood: 8, copper: 1 },
  meadow: { berries: 6, copper: 1 },
  lake: { clay: 4, copper: 1 },
  desert: { copper: 3 },
  highlands: { iron: 2, stone: 6 },
  tundra: { iron: 3 },
};

/**
 * Rolls a chest's contents: the base bundle and the biome bonus, each amount nudged by −1..+1 with the seeded
 * RNG so two chests rarely match. Pure apart from advancing `state.rng`.
 */
export function rollLoot(state: GameState, biome: Biome) {
  const loot: Cost = {};
  for (const bundle of [BASE_LOOT, BIOME_LOOT[biome]]) {
    for (const [item, n] of Object.entries(bundle) as [ItemId, number][]) {
      loot[item] = (loot[item] ?? 0) + Math.max(1, n + randomInt(state.rng, -1, 1));
    }
  }
  return loot;
}

/** Start plot layout, as offsets from the start plot's centre cell. */
const START = {
  house: { q: 0, r: 0 },
  // Four cells apart, so the Attack Unit spacing rule holds.
  turrets: [
    { q: 2, r: -1 },
    { q: -2, r: 1 },
  ],
  turretAmmo: 50,
  farm: { q: 0, r: 3 },
  player: { q: -1, r: 2 },
};

export function createWorld(seed: number) {
  const state: GameState = {
    version: 1,
    rng: { seed, state: seed },
    nextId: 0,
    scene: "overworld",
    // The first day starts in the afternoon: two minutes to look around before the first night, not five.
    time: { day: 1, phase: "day", phaseTime: DAY.daySeconds - 120 },
    plots: {},
    builds: {},
    resources: {},
    mines: {},
    player: {
      scene: "overworld",
      pos: { x: 0, z: 0 },
      facing: 0,
      health: PLAYER.maxHealth,
      hunger: PLAYER.maxHunger,
      // Upgrades & economy: a starter stack so the first walls and a turret reload happen before night 1.
      inventory: { pickaxe: 1, axe: 1, wood: 8, stone: 10 },
      hotbar: ["pickaxe", "axe", null, null, null],
      selected: 0,
      tools: { axe: 1, pickaxe: 1 },
    },
    enemies: {},
    objectives: { done: [], hints: [], collapsed: false },
    night: { plan: null, drops: {} },
  };

  const origin = { q: 0, r: 0 };
  state.plots[key(origin)] = { coord: origin, biome: "plains", temp: BIOMES.plains.temp, claimed: true };
  const centre = plotCentreCell(origin);
  placeBuild(state, "house", add(centre, START.house));
  for (const t of START.turrets) {
    const turret = placeBuild(state, "turret", add(centre, t));
    // Night 1 arrives before the player can reach a mine, so the starting turrets come loaded.
    state.builds[turret].ammo = START.turretAmmo;
  }
  placeBuild(state, "carrot-farm", add(centre, START.farm));
  state.player.pos = cellToWorld(add(centre, START.player));

  ensurePlotsAround(state, origin);
  return state;
}
