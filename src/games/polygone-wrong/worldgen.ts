import { add, cellToWorld, distance, key, neighbours, plotCells, plotCentreCell, spiral, type Axial } from "./hex";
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
  type GameState,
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
  state.builds[id] = { id, type, anchor, rotation, hp: BUILDS[type].hp, ammo: 0, stored: 0, timer: 0 };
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
  if (biome === "forest") {
    for (const c of freeCells(state, cells, randomInt(state.rng, 2, 3))) placeResource(state, "tree", c);
  }
  if (biome === "desert") {
    for (const c of freeCells(state, cells, randomInt(state.rng, 2, 4))) placeResource(state, "shrub", c);
    if (random(state.rng) < MINE_CHANCE) {
      // Keep entrances off the plot edge so the player can always walk around them.
      const [cell] = freeCells(state, spiral(plotCentreCell(plot), 2), 1);
      if (cell) {
        state.nextId++;
        const mine: MineId = `mine-${state.nextId}`;
        placeResource(state, "mine-entrance", cell).mine = mine;
        state.mines[mine] = { id: mine, entrance: cell, exit: { q: 0, r: 2 }, generated: false };
      }
    }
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

/**
 * Mine interiors are one plot-sized cave at mine-local plot (0,0). Stone is common, copper rare (the spec's
 * only copper source, decided in docs/decisions/polygone-wrong.md).
 */
export function generateMine(state: GameState, mine: MineId) {
  const m = state.mines[mine];
  if (m.generated) return;
  m.generated = true;
  const cells = plotCells({ q: 0, r: 0 }).filter((c) => distance(c, m.exit) > 1);
  for (const c of freeCells(state, cells, randomInt(state.rng, 3, 5), mine)) placeResource(state, "stone-ore", c, mine);
  for (const c of freeCells(state, cells, randomInt(state.rng, 1, 2), mine)) placeResource(state, "copper-ore", c, mine);
}

/** Start plot layout, as offsets from the start plot's centre cell. */
const START = {
  house: { q: 0, r: 0 },
  // Four cells apart, so the Attack Unit spacing rule holds.
  turrets: [
    { q: 2, r: -1 },
    { q: -2, r: 1 },
  ],
  turretAmmo: 20,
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
      inventory: { pickaxe: 1, axe: 1 },
      hotbar: ["pickaxe", "axe", null, null, null],
      selected: 0,
    },
    enemies: {},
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
