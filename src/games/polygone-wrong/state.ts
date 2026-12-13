import { footprintCells, occupancy, type Axial, type Footprint, type Rotation, type World } from "./hex";

/**
 * The whole simulation as plain JSON-safe data: no three.js objects, Maps, classes or functions.
 * Checkpoints snapshot it with `structuredClone` / `JSON.stringify` and restore it by replacing `ctx.state`.
 * Systems must read `ctx.state` every frame rather than caching it or anything inside it.
 *
 * Definition tables (`BUILDS`, `ENEMIES`, …) hold the spec's numbers. Times are seconds, distances are cells
 * unless a name says otherwise.
 */

export const ITEMS = {
  pickaxe: { name: "Pickaxe", tool: true, food: 0 },
  axe: { name: "Axe", tool: true, food: 0 },
  wood: { name: "Wood", tool: false, food: 0 },
  stone: { name: "Stone", tool: false, food: 0 },
  copper: { name: "Copper", tool: false, food: 0 },
  // The spec leaves a carrot's hunger value open; 2 makes one farm cycle meaningful without trivialising hunger.
  carrot: { name: "Carrot", tool: false, food: 2 },
} as const satisfies Record<string, { name: string; tool: boolean; food: number }>;

export type ItemId = keyof typeof ITEMS;
export type Cost = Partial<Record<ItemId, number>>;

export const BUILDS = {
  house: { name: "House", footprint: "(2,3,2)", hp: 100, priority: 4, cost: null, attackUnit: false },
  turret: { name: "Turret", footprint: "1", hp: 25, priority: 5, cost: { stone: 10, copper: 1 }, attackUnit: true },
  wall: { name: "Wall", footprint: "1", hp: 10, priority: 1, cost: { stone: 2 }, attackUnit: false },
  "carrot-farm": { name: "Carrot Farm", footprint: "(2,1)", hp: 10, priority: 2, cost: { carrot: 20 }, attackUnit: false },
} as const satisfies Record<
  string,
  { name: string; footprint: Footprint; hp: number; priority: number; cost: Cost | null; attackUnit: boolean }
>;

export type BuildType = keyof typeof BUILDS;

export const TURRET = {
  /** Seconds between shots. */
  interval: 2,
  damage: 5,
  range: 4,
  /** Ammo is stone; one shot uses one. */
  maxAmmo: 50,
  /** No other Attack Unit may be within this many cells. */
  attackUnitSpacing: 2,
};

export const FARM = {
  /** Seconds of daytime per carrot. */
  interval: 180,
};

export const RESOURCES = {
  tree: { name: "Tree", gather: { tool: "axe", seconds: 10, item: "wood", regrow: 600 } },
  shrub: { name: "Shrub", gather: null },
  "mine-entrance": { name: "Mine", gather: null },
  "stone-ore": { name: "Stone Ore", gather: { tool: "pickaxe", seconds: 5, item: "stone", regrow: 180 } },
  "copper-ore": { name: "Copper Ore", gather: { tool: "pickaxe", seconds: 8, item: "copper", regrow: 360 } },
} as const satisfies Record<
  string,
  { name: string; gather: { tool: ItemId; seconds: number; item: ItemId; regrow: number } | null }
>;

export type ResourceType = keyof typeof RESOURCES;

export const ENEMIES = {
  goblin: { name: "Goblin", hp: 10, dps: 2, speed: 0.8, lungeSpeed: 0, lungeSeconds: 0, stealsCarrots: false },
  wolf: { name: "Wolf", hp: 8, dps: 3, speed: 1, lungeSpeed: 2, lungeSeconds: 1, stealsCarrots: false },
  dweller: { name: "Dweller", hp: 6, dps: 0, speed: 2, lungeSpeed: 0, lungeSeconds: 0, stealsCarrots: true },
} as const satisfies Record<
  string,
  {
    name: string;
    hp: number;
    dps: number;
    /** Multiplier of `PLAYER.speed`. */
    speed: number;
    lungeSpeed: number;
    lungeSeconds: number;
    stealsCarrots: boolean;
  }
>;

export type EnemyType = keyof typeof ENEMIES;

export const BIOMES = {
  plains: { name: "Plains", temp: 22, spawns: ["goblin"] },
  forest: { name: "Forest", temp: 20, spawns: ["goblin", "wolf"] },
  desert: { name: "Desert", temp: 25, spawns: ["goblin", "dweller"] },
} as const satisfies Record<string, { name: string; temp: number; spawns: readonly EnemyType[] }>;

export type Biome = keyof typeof BIOMES;

export const PLAYER = {
  maxHealth: 10,
  maxHunger: 10,
  /** Cells per second. Enemy speeds are multiples of this. */
  speed: 3.5,
  hungerPerCell: 0.01,
  starveDamagePerCell: 0.1,
  priority: 2,
  interactRange: 1.5,
  hotbarSize: 5,
};

export const DAY = {
  daySeconds: 300,
  nightSeconds: 300,
};

/** `mine-<n>` ids double as scene ids, so a resource or the player can say which scene it is in. */
export type MineId = `mine-${number}`;
export type SceneId = "overworld" | MineId;

export type PlotState = {
  coord: Axial;
  biome: Biome;
  temp: number;
  claimed: boolean;
};

export type BuildState = {
  id: string;
  type: BuildType;
  /** Global cell of the footprint's anchor. */
  anchor: Axial;
  rotation: Rotation;
  hp: number;
  /** Turret: loaded stone. Zero for other builds. */
  ammo: number;
  /** Carrot Farm: carrots waiting to be collected. Zero for other builds. */
  stored: number;
  /** Turret: seconds until it may fire. Carrot Farm: seconds of daytime toward the next carrot. */
  timer: number;
};

export type ResourceState = {
  id: string;
  type: ResourceType;
  scene: SceneId;
  /** Global cell in the overworld; plot-(0,0)-relative cell inside a mine. */
  cell: Axial;
  /** Seconds until it can be gathered again; 0 when ready. */
  cooldown: number;
  /** Mine entrances only: the mine they lead to. */
  mine: MineId | null;
};

export type MineState = {
  id: MineId;
  /** The entrance's overworld cell. */
  entrance: Axial;
  /** Where the player appears and leaves from, in the mine's own cells (a single plot at (0,0)). */
  exit: Axial;
  /** Ores are generated on first entry. */
  generated: boolean;
};

export type PlayerState = {
  scene: SceneId;
  pos: World;
  /** Yaw in radians, same convention as three's rotation.y. */
  facing: number;
  health: number;
  hunger: number;
  inventory: Partial<Record<ItemId, number>>;
  /** Each slot holds an item id or is empty. Length `PLAYER.hotbarSize`. */
  hotbar: (ItemId | null)[];
  selected: number;
};

export type EnemyState = {
  id: string;
  type: EnemyType;
  pos: World;
  facing: number;
  hp: number;
  /** Id of a build, or "player". */
  target: string | null;
  mode: "seek" | "attack" | "lunge" | "flee";
  /** Seconds left in the current mode where the mode is timed (lunge). */
  timer: number;
  /** Dweller: carrots it is running off with. */
  carrying: number;
};

export type GameState = {
  version: 1;
  rng: { seed: number; state: number };
  /** Monotonic counter behind `newId`; part of state so restored checkpoints never reuse ids. */
  nextId: number;
  /** The scene being shown and simulated around the player. Time and the overworld keep running in mines. */
  scene: SceneId;
  time: { day: number; phase: "day" | "night"; phaseTime: number };
  /** Keyed by `key(plot coord)`. Only generated plots exist. */
  plots: Record<string, PlotState>;
  builds: Record<string, BuildState>;
  resources: Record<string, ResourceState>;
  mines: Record<MineId, MineState>;
  player: PlayerState;
  enemies: Record<string, EnemyState>;
};

export function newId(state: GameState, prefix: string) {
  state.nextId++;
  return `${prefix}-${state.nextId}`;
}

export function buildCells(build: BuildState) {
  return footprintCells(BUILDS[build.type].footprint, build.anchor, build.rotation);
}

/**
 * Cell key → occupant id for one scene: builds (overworld only) and every resource, since resources are
 * permanent and block both building and walking.
 */
export function occupiedCells(state: GameState, scene: SceneId) {
  const entries: { id: string; cells: Axial[] }[] = [];
  if (scene === "overworld") {
    for (const b of Object.values(state.builds)) entries.push({ id: b.id, cells: buildCells(b) });
  }
  for (const r of Object.values(state.resources)) {
    if (r.scene === scene) entries.push({ id: r.id, cells: [r.cell] });
  }
  return occupancy(entries);
}
