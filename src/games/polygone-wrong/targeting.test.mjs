import assert from "node:assert/strict";
import test from "node:test";
import "./resolve-ts.mjs";

const { BREAK_COST, chooseTarget, findPath, targetScore } = await import("./targeting.ts");
const { SPAWN, spawnPlots, spawnWave, waveIndex, waveSize } = await import("./spawning.ts");
const { createWorld } = await import("./worldgen.ts");
const { BIOMES, buildCells } = await import("./state.ts");
const { cellToPlot, cellToWorld, distance, key, neighbours, plotCentreCell, worldToCell } = await import("./hex.ts");
const { walkMap } = await import("./walkable.ts");

/** A world with only the start plot's neighbours generated, all builds and resources cleared. */
function emptyWorld() {
  const state = createWorld(7);
  state.builds = {};
  state.resources = {};
  for (const p of Object.values(state.plots)) p.biome = "plains";
  state.player.scene = "overworld";
  // A dead player is never a target, so it can't interfere unless a test revives it.
  state.player.health = 0;
  return state;
}

let n = 0;
function addBuild(state, type, anchor, rotation = 0) {
  const id = `${type}-t${++n}`;
  state.builds[id] = { id, type, anchor, rotation, hp: 10, ammo: 0, stored: 0, timer: 0 };
  return id;
}
function addTree(state, cell) {
  const id = `tree-t${++n}`;
  state.resources[id] = { id, type: "tree", scene: "overworld", cell, cooldown: 0, mine: null };
  return id;
}

const C = plotCentreCell({ q: 0, r: 0 });
const at = (q, r) => ({ q: C.q + q, r: C.r + r });

test("score falls off with distance", () => {
  assert.equal(targetScore(4, 0), 4);
  assert.equal(targetScore(4, 4), 2);
  assert.ok(targetScore(2, 1) > targetScore(4, 8));
});

test("chooseTarget: turret beats house at equal range, a close player beats a far house", () => {
  const state = emptyWorld();
  const house = addBuild(state, "house", at(0, 0));
  const turret = addBuild(state, "turret", at(3, -3));
  assert.equal(chooseTarget(state, at(-3, 3)), house);
  assert.equal(chooseTarget(state, at(3, -2)), turret);

  state.player.health = 10;
  // 6 cells from the house (score 1.6) and on the player's cell (score 2).
  state.player.pos = cellToWorld(at(-7, 0));
  assert.equal(chooseTarget(state, at(-7, 0)), "player");
  state.player.scene = "mine-1";
  assert.equal(chooseTarget(state, at(-7, 0)), house);
});

test("findPath walks around resources", () => {
  const state = emptyWorld();
  for (const c of [at(1, -1), at(1, 0), at(1, 1)]) addTree(state, c);
  const goal = at(2, 0);
  const route = findPath(state, walkMap(state, "overworld"), at(0, 0), [goal], true);
  assert.ok(route);
  assert.equal(route.blocker, null);
  assert.deepEqual(route.path.at(-1), goal);
  for (const c of route.path) assert.ok(!Object.values(state.resources).some((r) => key(r.cell) === key(c)));
  for (let i = 1; i < route.path.length; i++) assert.equal(distance(route.path[i - 1], route.path[i]), 1);
});

test("a wall ring around the house makes the wall the attack target", () => {
  const state = emptyWorld();
  const house = addBuild(state, "house", at(0, 0));
  const ring = neighbours(at(0, 0)).flatMap(neighbours).filter((c) => distance(c, at(0, 0)) === 2);
  const walls = new Set(ring.map((c) => addBuild(state, "wall", c)));
  const route = findPath(state, walkMap(state, "overworld"), at(3, 0), buildCells(state.builds[house]), true);
  assert.ok(route);
  assert.ok(walls.has(route.blocker));

  // Dwellers can't break: fully enclosed means unreachable.
  assert.equal(findPath(state, walkMap(state, "overworld"), at(3, 0), buildCells(state.builds[house]), false), null);
});

test("a short detour beats breaking a wall; a long one doesn't", () => {
  const state = emptyWorld();
  const goal = at(-2, 0);
  // A 3-wall line between start and goal: going around costs ~2 extra steps, far below BREAK_COST.
  for (const c of [at(0, -1), at(0, 0), at(-1, 1)]) addBuild(state, "wall", c);
  const short = findPath(state, walkMap(state, "overworld"), at(2, 0), [goal], true);
  assert.equal(short.blocker, null);

  // Wall off the whole plot column: detours would leave the generated world or exceed BREAK_COST.
  const state2 = emptyWorld();
  for (let r = -6; r <= 6; r++) addBuild(state2, "wall", at(0, r));
  const long = findPath(state2, walkMap(state2, "overworld"), at(2, 0), [goal], true);
  assert.ok(long.blocker?.startsWith("wall"));
  assert.ok(BREAK_COST > 2);
});

test("findPath refuses the sea", () => {
  const state = emptyWorld();
  // Far outside every generated plot.
  assert.equal(findPath(state, walkMap(state, "overworld"), at(0, 0), [at(60, 0)], true), null);
});

test("spawn ring is the unclaimed neighbours of claimed plots", () => {
  const state = createWorld(3);
  const ring = spawnPlots(state);
  assert.equal(ring.length, 6);
  for (const p of ring) {
    assert.equal(p.claimed, false);
    assert.equal(distance(p.coord, { q: 0, r: 0 }), 1);
  }
});

test("waves ramp with the day and start after the first-wave delay", () => {
  assert.equal(waveIndex(0), -1);
  assert.equal(waveIndex(SPAWN.firstWave), 0);
  assert.equal(waveIndex(SPAWN.firstWave + SPAWN.waveInterval), 1);
  assert.ok(waveSize(3) > waveSize(1));
  assert.equal(waveSize(99), SPAWN.maxPerWave);
});

test("spawnWave places biome-appropriate enemies on free ring cells", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const state = createWorld(seed);
    const ids = spawnWave(state, 5);
    assert.equal(ids.length, 5);
    const occupied = walkMap(state, "overworld").occupied;
    const cells = new Set();
    for (const id of ids) {
      const e = state.enemies[id];
      const cell = worldToCell(e.pos.x, e.pos.z);
      const plot = state.plots[key(cellToPlot(cell).plot)];
      assert.equal(plot.claimed, false);
      assert.ok(BIOMES[plot.biome].spawns.includes(e.type));
      assert.ok(!occupied.has(key(cell)));
      assert.ok(!cells.has(key(cell)));
      cells.add(key(cell));
    }
  }
});

test("standing on unclaimed land adds a spawn near the player", () => {
  const state = createWorld(11);
  const ring = spawnPlots(state);
  state.player.pos = cellToWorld(plotCentreCell(ring[0].coord));
  const ids = spawnWave(state, 0);
  assert.equal(ids.length, 1);
  const e = state.enemies[ids[0]];
  const d = distance(worldToCell(e.pos.x, e.pos.z), plotCentreCell(ring[0].coord));
  assert.ok(d >= SPAWN.nearPlayer.min && d <= SPAWN.nearPlayer.max);

  state.player.scene = "mine-1";
  assert.equal(spawnWave(state, 0).length, 0);
});
