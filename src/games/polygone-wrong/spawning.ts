import { cellToPlot, cellToWorld, distance, key, neighbours, plotCells, plotCentreCell, spiral, worldToCell, type Axial } from "./hex";
import { BIOMES, DAY, ENEMIES, newId, type EnemyType, type GameState, type WavePlan } from "./state";
import { walkMap } from "./walkable";
import { pick, random } from "./worldgen";

/**
 * Night spawning, as pure state mutations (node-testable; the system in `enemies.ts` decides when).
 *
 * A night is a run of waves every `waveInterval` seconds. Each wave is planned `telegraph` seconds before it
 * lands (`planWave`), so the board can mark where it will come from, then spawned (`spawnPlan`). A wave
 * spends a threat budget that grows by night and ramps up across the night, on types its front plots' biomes
 * allow from that night on (`ENEMIES.fromNight` / `weight` / `threat` / `pack`). Every `boss.every`th night
 * the boss joins wave `boss.wave`.
 */
export const SPAWN = {
  /** Seconds into the night before the first wave, so the dusk horn and first markers read before anything arrives. */
  firstWave: 10,
  waveInterval: 20,
  /** Seconds before a wave lands that it is planned and its spawn markers appear. */
  telegraph: 7,
  /** No wave lands in the last this-many seconds of night, so dawn isn't greeted by fresh spawns. */
  quietBeforeDawn: 40,
  /** Threat points per wave: `base + perNight × night`, capped. A goblin is 1. */
  budget: { base: 2, perNight: 1, max: 14 },
  /** Budget multiplier on the first and last wave of a night (linear between), so nights build to a climax. */
  ramp: { first: 0.7, last: 1.4 },
  /** Each wave comes from one ring plot, two from this night on. */
  twoFrontsFrom: 3,
  maxAlive: 30,
  /** Ring (in cells) around the player for the extra spawn when they stand on an unclaimed plot. */
  nearPlayer: { min: 3, max: 5 },
  boss: { every: 5, wave: 3, type: "ogre" as EnemyType },
};

/** Which wave the night is on at `phaseTime` (−1 before the first). Never past `lastWave()`. */
export function waveIndex(phaseTime: number) {
  if (phaseTime < SPAWN.firstWave) return -1;
  return Math.min(Math.floor((phaseTime - SPAWN.firstWave) / SPAWN.waveInterval), lastWave());
}

export function lastWave() {
  return Math.floor((DAY.nightSeconds - SPAWN.quietBeforeDawn - SPAWN.firstWave) / SPAWN.waveInterval);
}

/** Night-clock time a wave lands. */
export function waveTime(wave: number) {
  return SPAWN.firstWave + wave * SPAWN.waveInterval;
}

export function isBossNight(day: number) {
  return day % SPAWN.boss.every === 0;
}

/** Threat points for wave `wave` of night `day`. */
export function waveBudget(day: number, wave: number) {
  const base = Math.min(SPAWN.budget.base + SPAWN.budget.perNight * day, SPAWN.budget.max);
  const t = lastWave() > 0 ? Math.min(1, wave / lastWave()) : 0;
  return Math.max(1, base * (SPAWN.ramp.first + (SPAWN.ramp.last - SPAWN.ramp.first) * t));
}

/** Generated, unclaimed plots touching a claimed plot: the ring enemies come from. */
export function spawnPlots(state: GameState) {
  return Object.values(state.plots).filter(
    (p) => !p.claimed && neighbours(p.coord).some((n) => state.plots[key(n)]?.claimed),
  );
}

export function spawnEnemy(state: GameState, type: EnemyType, cell: Axial) {
  const id = newId(state, type);
  state.enemies[id] = {
    id,
    type,
    pos: cellToWorld(cell),
    facing: random(state.rng) * Math.PI * 2,
    hp: ENEMIES[type].hp,
    target: null,
    mode: "seek",
    timer: 0,
    cooldown: 0,
    carrying: 0,
  };
  return state.enemies[id];
}

/** Types a biome sends on night `day`. */
function roster(biome: keyof typeof BIOMES, day: number) {
  const spawns: readonly EnemyType[] = BIOMES[biome].spawns;
  return spawns.filter((t) => ENEMIES[t].weight > 0 && ENEMIES[t].fromNight <= day);
}

function weighted(state: GameState, types: EnemyType[]) {
  const total = types.reduce((s, t) => s + ENEMIES[t].weight, 0);
  let roll = random(state.rng) * total;
  for (const t of types) {
    roll -= ENEMIES[t].weight;
    if (roll < 0) return t;
  }
  return types[types.length - 1];
}

function occupiedByUnits(state: GameState) {
  const taken = new Set(Object.values(state.enemies).map((e) => key(worldToCell(e.pos.x, e.pos.z))));
  const p = state.player;
  if (p.scene === "overworld") taken.add(key(worldToCell(p.pos.x, p.pos.z)));
  return taken;
}

/** The player's plot when they are out on unclaimed overworld land, else null. */
function playerOutside(state: GameState) {
  const p = state.player;
  if (p.scene !== "overworld" || p.health <= 0) return null;
  const plot = state.plots[key(cellToPlot(worldToCell(p.pos.x, p.pos.z)).plot)];
  if (!plot || plot.claimed) return null;
  return plot;
}

/** Chooses wave `wave` of night `day`: its fronts, who comes, and where each one appears. Mutates only the rng. */
export function planWave(state: GameState, day: number, wave: number): WavePlan {
  const map = walkMap(state, "overworld");
  const taken = occupiedByUnits(state);
  const ring = spawnPlots(state);
  const plan: WavePlan = { day, wave, fronts: [], spawns: [], nearPlayer: null };

  const claimed = Object.values(state.plots)
    .filter((plot) => plot.claimed)
    .map((plot) => plotCentreCell(plot.coord));
  // The far side of a ring plot, so enemies are seen walking in rather than popping up inside turret range.
  const outer = (cells: Axial[]) => {
    if (cells.length === 0) return cells;
    const reach = cells.map((c) => Math.min(...claimed.map((k) => distance(c, k))));
    const far = Math.max(...reach);
    return cells.filter((_, i) => reach[i] >= far - 2);
  };

  const frontCount = Math.min(ring.length, day >= SPAWN.twoFrontsFrom ? 2 : 1);
  const pool = [...ring];
  const fronts: { biome: keyof typeof BIOMES; cells: Axial[] }[] = [];
  for (let i = 0; i < frontCount; i++) {
    const plot = pool.splice(Math.floor(random(state.rng) * pool.length), 1)[0];
    plan.fronts.push(plot.coord);
    const cells = outer(plotCells(plot.coord).filter((c) => map.cellFree(c) && !taken.has(key(c))));
    fronts.push({ biome: plot.biome, cells });
  }

  const place = (front: (typeof fronts)[number], type: EnemyType) => {
    if (front.cells.length === 0) return false;
    const cell = front.cells.splice(Math.floor(random(state.rng) * front.cells.length), 1)[0];
    plan.spawns.push({ type, cell });
    return true;
  };

  if (isBossNight(day) && wave === SPAWN.boss.wave && fronts.length > 0) place(fronts[0], SPAWN.boss.type);

  let budget = waveBudget(day, wave);
  for (let i = 0; budget > 0 && fronts.length > 0; i++) {
    const front = fronts[i % fronts.length];
    const affordable = roster(front.biome, day).filter((t) => ENEMIES[t].threat * ENEMIES[t].pack <= budget + 1e-6);
    // Spend at least one cheap body so a small budget still sends something.
    const options = affordable.length > 0 ? affordable : roster(front.biome, day).filter((t) => ENEMIES[t].threat <= 1);
    if (options.length === 0 || front.cells.length === 0) break;
    const type = weighted(state, options);
    for (let k = 0; k < ENEMIES[type].pack; k++) place(front, type);
    budget -= Math.max(ENEMIES[type].threat * ENEMIES[type].pack, 0.5);
  }

  const outside = playerOutside(state);
  if (outside) {
    const hunters = roster(outside.biome, day).filter((t) => ENEMIES[t].playerBias > 0);
    if (hunters.length > 0) plan.nearPlayer = weighted(state, hunters);
  }
  return plan;
}

/** Spawns a planned wave, re-checking each cell (something may have moved in). Returns the new enemy ids. */
export function spawnPlan(state: GameState, plan: WavePlan) {
  const map = walkMap(state, "overworld");
  const taken = occupiedByUnits(state);
  const free = (c: Axial) => map.cellFree(c) && !taken.has(key(c));
  const spawned: string[] = [];
  const put = (type: EnemyType, options: Axial[]) => {
    // Bosses always come; the cap only holds back the rank and file.
    const full = Object.keys(state.enemies).length >= SPAWN.maxAlive && !ENEMIES[type].boss;
    if (options.length === 0 || full) return;
    const cell = options[0];
    spawned.push(spawnEnemy(state, type, cell).id);
    taken.add(key(cell));
  };

  for (const s of plan.spawns) put(s.type, spiral(s.cell, 2).filter(free));

  const outside = playerOutside(state);
  if (outside && plan.nearPlayer) {
    const here = worldToCell(state.player.pos.x, state.player.pos.z);
    const ring = spiral(here, SPAWN.nearPlayer.max).filter((c) => distance(c, here) >= SPAWN.nearPlayer.min && free(c));
    if (ring.length > 0) put(plan.nearPlayer, [pick(state.rng, ring)]);
  }
  return spawned;
}

/** Plans and spawns a wave at once (no telegraph): for tests and headless balance runs. */
export function spawnWave(state: GameState, wave = 0) {
  return spawnPlan(state, planWave(state, state.time.day, wave));
}
