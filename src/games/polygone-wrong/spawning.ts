import { cellToPlot, cellToWorld, distance, key, neighbours, plotCells, plotCentreCell, spiral, worldToCell, type Axial } from "./hex";
import { BIOMES, ENEMIES, newId, type EnemyType, type GameState } from "./state";
import { walkMap } from "./walkable";
import { pick, random } from "./worldgen";

/**
 * Night spawning, as pure state mutations (node-testable; the system in `enemies.ts` decides when).
 * Waves come every `waveInterval` seconds of night, sized by day number, so later nights are harder.
 */
export const SPAWN = {
  /** Seconds into the night before the first wave, so dusk reads before anything arrives. */
  firstWave: 6,
  waveInterval: 20,
  maxPerWave: 8,
  maxAlive: 30,
  /** Ring (in cells) around the player for the extra spawn when they stand on an unclaimed plot. */
  nearPlayer: { min: 3, max: 5 },
};

/** Day 1: 3 per wave (~45 a night), +1 per day, capped. */
export function waveSize(day: number) {
  return Math.min(day + 2, SPAWN.maxPerWave);
}

/** Which wave the night is on at `phaseTime` (−1 before the first). */
export function waveIndex(phaseTime: number) {
  if (phaseTime < SPAWN.firstWave) return -1;
  return Math.floor((phaseTime - SPAWN.firstWave) / SPAWN.waveInterval);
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
    carrying: 0,
  };
  return state.enemies[id];
}

/** Spawns one wave: `count` on the claim ring, plus one near the player if they are out on unclaimed land. */
export function spawnWave(state: GameState, count: number) {
  const map = walkMap(state, "overworld");
  // Never on top of the player or another enemy.
  const taken = new Set(Object.values(state.enemies).map((e) => key(worldToCell(e.pos.x, e.pos.z))));
  const p = state.player;
  if (p.scene === "overworld") taken.add(key(worldToCell(p.pos.x, p.pos.z)));
  const free = (c: Axial) => map.cellFree(c) && !taken.has(key(c));
  const spawned: string[] = [];

  const place = (cells: Axial[]) => {
    const options = cells.filter(free);
    if (options.length === 0 || Object.keys(state.enemies).length >= SPAWN.maxAlive) return;
    const cell = pick(state.rng, options);
    const plot = state.plots[key(cellToPlot(cell).plot)];
    const enemy = spawnEnemy(state, pick(state.rng, BIOMES[plot.biome].spawns), cell);
    taken.add(key(cell));
    spawned.push(enemy.id);
  };

  const ring = spawnPlots(state);
  const claimed = Object.values(state.plots)
    .filter((plot) => plot.claimed)
    .map((plot) => plotCentreCell(plot.coord));
  // Spawn on the far side of a ring plot, so enemies are seen walking in rather than popping up inside turret range.
  const outer = (cells: Axial[]) => {
    if (cells.length === 0) return cells;
    const reach = cells.map((c) => Math.min(...claimed.map((k) => distance(c, k))));
    const far = Math.max(...reach);
    return cells.filter((_, i) => reach[i] >= far - 2);
  };
  for (let i = 0; i < count && ring.length > 0; i++) place(outer(plotCells(pick(state.rng, ring).coord).filter(free)));

  if (p.scene === "overworld") {
    const here = worldToCell(p.pos.x, p.pos.z);
    const plot = state.plots[key(cellToPlot(here).plot)];
    if (plot && !plot.claimed) {
      place(spiral(here, SPAWN.nearPlayer.max).filter((c) => distance(c, here) >= SPAWN.nearPlayer.min));
    }
  }
  return spawned;
}
