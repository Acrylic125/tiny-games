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
  // Terrain expansion (docs/decisions/polygone-wrong.md, "Terrain & biomes"): a weaker food found in the wild,
  // and two materials for later builds/upgrades.
  berries: { name: "Berries", tool: false, food: 1 },
  clay: { name: "Clay", tool: false, food: 0 },
  iron: { name: "Iron", tool: false, food: 0 },
} as const satisfies Record<string, { name: string; tool: boolean; food: number }>;

export type ItemId = keyof typeof ITEMS;
export type Cost = Partial<Record<ItemId, number>>;

export const BUILDS = {
  house: { name: "House", footprint: "(2,3,2)", hp: 100, priority: 4, cost: null, attackUnit: false },
  turret: { name: "Turret", footprint: "1", hp: 50, priority: 5, cost: { stone: 10, copper: 1 }, attackUnit: true },
  // Upgrades & economy: the wall starts as a wooden palisade so wood has a use from day 1 (stone is LEVELS tier 2).
  wall: { name: "Wall", footprint: "1", hp: 20, priority: 1, cost: { wood: 2 }, attackUnit: false },
  "carrot-farm": { name: "Carrot Farm", footprint: "(2,1)", hp: 10, priority: 2, cost: { carrot: 20 }, attackUnit: false },
  // Priority 0: enemies never pick spikes as a target, only hack through them when they block the route.
  spikes: { name: "Spike Trap", footprint: "1", hp: 15, priority: 0, cost: { wood: 3 }, attackUnit: false },
  ballista: { name: "Ballista", footprint: "1", hp: 30, priority: 5, cost: { wood: 15, stone: 6, copper: 2 }, attackUnit: true },
  workbench: { name: "Workbench", footprint: "1", hp: 15, priority: 1, cost: { wood: 10, stone: 2 }, attackUnit: false },
} as const satisfies Record<
  string,
  { name: string; footprint: Footprint; hp: number; priority: number; cost: Cost | null; attackUnit: boolean }
>;

export type BuildType = keyof typeof BUILDS;

/** Level-1 turret; higher levels live in `ATTACKERS.turret.levels`. */
export const TURRET = {
  /** Seconds between shots. */
  // Pacing pass: was 2 s / 25 hp; enemies go for turrets first and two died on night 1 in every sim run.
  interval: 1.2,
  damage: 5,
  range: 4,
  /** Ammo is stone; one shot uses one. */
  maxAmmo: 50,
  /** No other Attack Unit may be within this many cells. */
  attackUnitSpacing: 2,
};

export const FARM = {
  /** Seconds of daytime per carrot (level 1; see `levels`). */
  interval: 180,
  /** Per level (index 0 = level 1). A farm stops growing once `stored` reaches `capacity`. */
  levels: [
    { interval: 180, capacity: 6 },
    { interval: 120, capacity: 10 },
    { interval: 80, capacity: 16 },
  ],
};

/**
 * Upgrades & economy. One row per level, index 0 = level 1 (as placed, hp/name from `BUILDS`).
 * `cost` = what upgrading TO that level costs (null for level 1, which costs `BUILDS[type].cost`).
 * `repair` = paid per Repair press, which restores `REPAIR.fraction` of max hp.
 * The house's level is the tech level: no other build may be upgraded past it (`upgrades.ts`).
 * Materials climb wood → stone → copper → clay/iron (terrain), so each tier asks for the next material.
 */
export const LEVELS = {
  house: [
    { name: "House", hp: 100, cost: null, repair: { wood: 3 } },
    { name: "Farmhouse", hp: 160, cost: { wood: 20, stone: 15, copper: 2 }, repair: { wood: 2, stone: 2 } },
    { name: "Manor", hp: 240, cost: { stone: 15, copper: 5, clay: 8, iron: 4 }, repair: { stone: 2, clay: 1 } },
  ],
  turret: [
    { name: "Turret", hp: 50, cost: null, repair: { stone: 2 } },
    { name: "Copper Turret", hp: 75, cost: { wood: 4, stone: 8, copper: 3 }, repair: { stone: 2 } },
    { name: "Twin Turret", hp: 110, cost: { wood: 6, copper: 4, iron: 3 }, repair: { stone: 2, copper: 1 } },
  ],
  wall: [
    { name: "Palisade", hp: 20, cost: null, repair: { wood: 1 } },
    { name: "Stone Wall", hp: 45, cost: { stone: 3 }, repair: { stone: 1 } },
    { name: "Brick Rampart", hp: 80, cost: { clay: 2, iron: 1 }, repair: { clay: 1 } },
  ],
  "carrot-farm": [
    { name: "Carrot Farm", hp: 10, cost: null, repair: { wood: 1 } },
    { name: "Fenced Farm", hp: 20, cost: { wood: 10, stone: 4 }, repair: { wood: 2 } },
    { name: "Irrigated Farm", hp: 30, cost: { copper: 3, clay: 6 }, repair: { wood: 2 } },
  ],
  spikes: [
    { name: "Spike Trap", hp: 15, cost: null, repair: { wood: 1 } },
    { name: "Iron Spikes", hp: 30, cost: { stone: 2, iron: 2 }, repair: { wood: 1, stone: 1 } },
  ],
  ballista: [
    { name: "Ballista", hp: 30, cost: null, repair: { wood: 3 } },
    { name: "Heavy Ballista", hp: 45, cost: { wood: 10, copper: 2, iron: 3 }, repair: { wood: 3 } },
  ],
  workbench: [{ name: "Workbench", hp: 15, cost: null, repair: { wood: 2 } }],
} as const satisfies Record<BuildType, readonly { name: string; hp: number; cost: Cost | null; repair: Cost }[]>;

/** Minimum house level before a build appears in the build menu. Builds not listed are always available. */
export const UNLOCK_HOUSE_LEVEL: Partial<Record<BuildType, number>> = { ballista: 2 };

export const REPAIR = {
  /** Share of max hp one Repair press restores (capped at full). */
  fraction: 0.25,
};

/**
 * Attack builds, per level (index 0 = level 1). One `ammo` item loads `shotsPerItem` shots; `maxAmmo` counts shots. Turret level 1 is `TURRET`.
 * Ballistas fire wood bolts: slow, heavy, long range.
 */
export const ATTACKERS = {
  turret: {
    ammo: "stone",
    /** Shots loaded per ammo item. Pacing pass: 1 stone per shot made ammo the night-1 bottleneck. */
    shotsPerItem: 3,
    levels: [
      { interval: TURRET.interval, damage: TURRET.damage, range: TURRET.range, maxAmmo: TURRET.maxAmmo },
      { interval: 0.9, damage: 6, range: 4.5, maxAmmo: 80 },
      { interval: 0.6, damage: 7, range: 5, maxAmmo: 120 },
    ],
  },
  ballista: {
    ammo: "wood",
    shotsPerItem: 2,
    levels: [
      { interval: 4, damage: 15, range: 7, maxAmmo: 20 },
      { interval: 3.2, damage: 22, range: 8, maxAmmo: 30 },
    ],
  },
} as const satisfies Partial<
  Record<BuildType, { ammo: ItemId; shotsPerItem: number; levels: readonly { interval: number; damage: number; range: number; maxAmmo: number }[] }>
>;

export type AttackerType = keyof typeof ATTACKERS;

export const SPIKES = {
  /** Enemies whose centre is within this many cells of the trap's cell take `dps` per level. */
  radius: 1.2,
  levels: [{ dps: 3 }, { dps: 5 }],
};

/**
 * Tool tiers, shared by the Axe and Pickaxe and crafted at a Workbench. Index 0 = level 1 (the starting tools).
 * `speed` divides gather time; `yield` = items per gather. `cost` = upgrading TO that tier.
 */
export const TOOLS = {
  kinds: ["axe", "pickaxe"],
  levels: [
    { prefix: "", speed: 1, yield: 1, cost: null },
    { prefix: "Stone", speed: 1.5, yield: 1, cost: { wood: 4, stone: 6 } },
    { prefix: "Copper", speed: 2, yield: 1, cost: { wood: 4, copper: 5 } },
    { prefix: "Iron", speed: 2.5, yield: 2, cost: { wood: 4, iron: 4 } },
  ],
} as const satisfies {
  kinds: readonly ItemId[];
  levels: readonly { prefix: string; speed: number; yield: number; cost: Cost | null }[];
};

export type ToolKind = (typeof TOOLS.kinds)[number];

/**
 * `amount` = items per gather (times the tool tier's `yield`). Pacing pass (Upgrades & economy, 2026-12-13): wood
 * and stone were 10 s / 5 s per single item with 10 / 3 min regrow, so a wall took a whole tree and night 1 always
 * fell in the sim. Now a tree is 5 s → 3 wood (3 min regrow) and stone ore 3 s → 2 stone (90 s).
 */
export const RESOURCES = {
  tree: { name: "Tree", gather: { tool: "axe", seconds: 5, item: "wood", regrow: 180, amount: 3 } },
  shrub: { name: "Shrub", gather: null },
  "mine-entrance": { name: "Mine", gather: null },
  "stone-ore": { name: "Stone Ore", gather: { tool: "pickaxe", seconds: 3, item: "stone", regrow: 90, amount: 2 } },
  "copper-ore": { name: "Copper Ore", gather: { tool: "pickaxe", seconds: 6, item: "copper", regrow: 240, amount: 1 } },
  // Terrain expansion. `tool: null` gathers by hand.
  "iron-ore": { name: "Iron Ore", gather: { tool: "pickaxe", seconds: 10, item: "iron", regrow: 420, amount: 1 } },
  pine: { name: "Pine", gather: { tool: "axe", seconds: 5, item: "wood", regrow: 180, amount: 3 } },
  boulder: { name: "Boulder", gather: { tool: "pickaxe", seconds: 4, item: "stone", regrow: 120, amount: 2 } },
  "clay-deposit": { name: "Clay Bank", gather: { tool: "pickaxe", seconds: 4, item: "clay", regrow: 200, amount: 1 } },
  "berry-bush": { name: "Berry Bush", gather: { tool: null, seconds: 1.5, item: "berries", regrow: 240, amount: 1 } },
  crag: { name: "Crag", gather: null },
  reeds: { name: "Reeds", gather: null },
  /** Lake (and frozen pond) cells: blocks walking, building and enemy routes like any resource; drawn by the board. */
  water: { name: "Water", gather: null },
  pillar: { name: "Ruined Pillar", gather: null },
  /** Ruins loot: opened once (ruins.ts), then becomes `chest-open` for good. */
  chest: { name: "Chest", gather: null },
  "chest-open": { name: "Open Chest", gather: null },
} as const satisfies Record<
  string,
  { name: string; gather: { tool: ItemId | null; seconds: number; item: ItemId; regrow: number; amount: number } | null }
>;

export type ResourceType = keyof typeof RESOURCES;

/**
 * Enemy roster. Night-threat columns (see docs/decisions/polygone-wrong.md "Night threats"):
 * - `role`: melee hits what it reaches; ranged shoots `burst` every `cooldown` from `range` cells (the first build
 *   on the line takes it, so walls shield turrets); explode arms a `cooldown` fuse on reaching a build and deals
 *   `burst` to builds within `range`; heal restores `burst` hp to allies within `range` every `cooldown`;
 *   steal raids carrot farms.
 * - `move`: walk routes around/through builds (A*); fly goes straight over everything; tunnel passes under builds.
 * - `wallBonus` multiplies damage against walls; `breakCost` (null = targeting's default) is how many extra steps
 *   a build costs in its route, so low values smash through rather than walk round.
 * - `playerBias` multiplies `PLAYER.priority` in its target score (0 = never targets the player).
 * - Spawning: from night `fromNight`, picked by `weight` (0 = never in waves), costs `threat` of the wave budget
 *   per body, comes in groups of `pack`. `loot` rolls on death. `boss` gets the screen health bar.
 */
export const ENEMIES = {
  goblin: { name: "Goblin", hp: 10, dps: 2, speed: 0.8, lungeSpeed: 0, lungeSeconds: 0, stealsCarrots: false, role: "melee", move: "walk", range: 0, cooldown: 0, burst: 0, wallBonus: 1, breakCost: null, playerBias: 1, fromNight: 1, weight: 6, threat: 1, pack: 1, boss: false, loot: [{ item: "stone", chance: 0.25, amount: 1 }] },
  wolf: { name: "Wolf", hp: 8, dps: 3, speed: 1, lungeSpeed: 2, lungeSeconds: 1, stealsCarrots: false, role: "melee", move: "walk", range: 0, cooldown: 0, burst: 0, wallBonus: 1, breakCost: null, playerBias: 1.5, fromNight: 1, weight: 4, threat: 1, pack: 1, boss: false, loot: [{ item: "stone", chance: 0.2, amount: 1 }] },
  dweller: { name: "Dweller", hp: 6, dps: 0, speed: 2, lungeSpeed: 0, lungeSeconds: 0, stealsCarrots: true, role: "steal", move: "walk", range: 0, cooldown: 0, burst: 0, wallBonus: 1, breakCost: null, playerBias: 0, fromNight: 1, weight: 3, threat: 1, pack: 1, boss: false, loot: [{ item: "carrot", chance: 0.3, amount: 1 }] },
  bat: { name: "Bat", hp: 2, dps: 0.5, speed: 1.2, lungeSpeed: 0, lungeSeconds: 0, stealsCarrots: false, role: "melee", move: "fly", range: 0, cooldown: 0, burst: 0, wallBonus: 1, breakCost: null, playerBias: 3, fromNight: 2, weight: 3, threat: 0.5, pack: 3, boss: false, loot: [] },
  brute: { name: "Brute", hp: 40, dps: 4, speed: 0.55, lungeSpeed: 0, lungeSeconds: 0, stealsCarrots: false, role: "melee", move: "walk", range: 0, cooldown: 0, burst: 0, wallBonus: 3, breakCost: 2, playerBias: 0, fromNight: 3, weight: 2, threat: 3, pack: 1, boss: false, loot: [{ item: "stone", chance: 1, amount: 2 }, { item: "copper", chance: 0.2, amount: 1 }] },
  bomber: { name: "Bomber", hp: 6, dps: 0, speed: 1.1, lungeSpeed: 0, lungeSeconds: 0, stealsCarrots: false, role: "explode", move: "walk", range: 1.6, cooldown: 1.2, burst: 12, wallBonus: 1, breakCost: null, playerBias: 0.5, fromNight: 4, weight: 2, threat: 2, pack: 1, boss: false, loot: [{ item: "stone", chance: 0.5, amount: 2 }] },
  spitter: { name: "Spitter", hp: 8, dps: 0, speed: 0.7, lungeSpeed: 0, lungeSeconds: 0, stealsCarrots: false, role: "ranged", move: "walk", range: 3.5, cooldown: 1.8, burst: 3, wallBonus: 1, breakCost: null, playerBias: 1, fromNight: 3, weight: 3, threat: 2, pack: 1, boss: false, loot: [{ item: "stone", chance: 0.3, amount: 1 }, { item: "copper", chance: 0.15, amount: 1 }] },
  burrower: { name: "Burrower", hp: 16, dps: 3, speed: 0.45, lungeSpeed: 0, lungeSeconds: 0, stealsCarrots: false, role: "melee", move: "tunnel", range: 0, cooldown: 0, burst: 0, wallBonus: 1, breakCost: null, playerBias: 0, fromNight: 5, weight: 2, threat: 3, pack: 1, boss: false, loot: [{ item: "stone", chance: 0.6, amount: 2 }, { item: "copper", chance: 0.25, amount: 1 }] },
  shaman: { name: "Shaman", hp: 12, dps: 0, speed: 0.65, lungeSpeed: 0, lungeSeconds: 0, stealsCarrots: false, role: "heal", move: "walk", range: 3, cooldown: 1, burst: 2, wallBonus: 1, breakCost: null, playerBias: 0, fromNight: 6, weight: 1, threat: 3, pack: 1, boss: false, loot: [{ item: "copper", chance: 0.5, amount: 1 }] },
  ogre: { name: "Ogre Warlord", hp: 120, dps: 5, speed: 0.5, lungeSpeed: 0, lungeSeconds: 0, stealsCarrots: false, role: "melee", move: "walk", range: 0, cooldown: 0, burst: 0, wallBonus: 2, breakCost: 2, playerBias: 0.5, fromNight: 5, weight: 0, threat: 0, pack: 1, boss: true, loot: [{ item: "stone", chance: 1, amount: 10 }, { item: "copper", chance: 1, amount: 3 }] },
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
    role: "melee" | "ranged" | "explode" | "heal" | "steal";
    move: "walk" | "fly" | "tunnel";
    range: number;
    cooldown: number;
    burst: number;
    wallBonus: number;
    breakCost: number | null;
    playerBias: number;
    fromNight: number;
    weight: number;
    threat: number;
    pack: number;
    boss: boolean;
    loot: readonly { item: ItemId; chance: number; amount: number }[];
  }
>;

export type EnemyType = keyof typeof ENEMIES;

/**
 * `spawns` = enemy types that night waves draw from on this biome's cells, weighted by `ENEMIES.weight` and gated by
 * `ENEMIES.fromNight` (spawning.ts); add new enemy types here.
 * Temperatures are spaced at most 3 apart so the ±3 rule always has a candidate and biomes chain:
 * Tundra 17 → Highlands 18 → Forest 20 → Lake 21 → Plains 22 → Meadow 24 → Desert 25.
 */
export const BIOMES = {
  plains: { name: "Plains", temp: 22, spawns: ["goblin", "brute", "bomber", "shaman"] },
  forest: { name: "Forest", temp: 20, spawns: ["goblin", "wolf", "bat", "spitter"] },
  desert: { name: "Desert", temp: 25, spawns: ["goblin", "dweller", "burrower", "spitter", "bomber"] },
  meadow: { name: "Meadow", temp: 24, spawns: ["goblin", "dweller", "bat", "bomber"] },
  lake: { name: "Lake", temp: 21, spawns: ["goblin", "wolf", "spitter", "shaman"] },
  highlands: { name: "Highlands", temp: 18, spawns: ["wolf", "goblin", "brute", "bat", "burrower"] },
  tundra: { name: "Tundra", temp: 17, spawns: ["wolf", "brute", "bat"] },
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
  /** 1-based row of `LEVELS[type]`. */
  level: number;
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
  /** 1-based row of `TOOLS.levels` per tool, upgraded at a Workbench. */
  tools: Record<ToolKind, number>;
};

export type EnemyState = {
  id: string;
  type: EnemyType;
  pos: World;
  facing: number;
  hp: number;
  /** Id of a build, or "player". */
  target: string | null;
  /** `fuse`: a Bomber counting down `timer` to its blast. */
  mode: "seek" | "attack" | "lunge" | "flee" | "fuse";
  /** Seconds left in the current mode where the mode is timed (lunge, flee, fuse). */
  timer: number;
  /** Seconds until the next ranged shot or heal pulse. */
  cooldown: number;
  /** Dweller: carrots it is running off with. */
  carrying: number;
};

/** Loot lying in the overworld; the player picks it up by walking over it. */
export type DropState = {
  id: string;
  item: ItemId;
  amount: number;
  pos: World;
  /** Seconds until it disappears. */
  ttl: number;
};

/** A wave chosen ahead of time so its spawn points can be telegraphed on the board. */
export type WavePlan = {
  /** `waveIndex` it belongs to on night `day`. */
  day: number;
  wave: number;
  /** Ring plots it comes from (plot coords), for the markers. */
  fronts: Axial[];
  spawns: { type: EnemyType; cell: Axial }[];
  /** One extra enemy spawns near the player if they are out on unclaimed land when the wave lands. */
  nearPlayer: EnemyType | null;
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
  /** Onboarding (objectives.ts): finished goal ids, one-off hint ids already shown, and the tracker folded away. */
  objectives: { done: string[]; hints: string[]; collapsed: boolean };
  /** Night threats: the next telegraphed wave and loot on the ground. */
  night: { plan: WavePlan | null; drops: Record<string, DropState> };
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
