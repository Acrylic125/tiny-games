import assert from "node:assert/strict";
import test from "node:test";
import "./resolve-ts.mjs";

const { createEnemies } = await import("./enemies.ts");
const { createWorld } = await import("./worldgen.ts");
const { createEvents } = await import("./events.ts");
const { SPAWN, spawnEnemy, spawnPlots } = await import("./spawning.ts");
const { plotCentreCell } = await import("./hex.ts");
const { DAY } = await import("./state.ts");

/** The enemy system only touches `ctx.state` and `ctx.events`. */
function setup(seed = 5) {
  const state = createWorld(seed);
  state.player.health = 0;
  const events = createEvents();
  const destroyed = [];
  events.on("build:destroyed", ({ id }) => destroyed.push(id));
  const ctx = { state, events };
  const system = createEnemies(ctx);
  const run = (seconds) => {
    for (let i = 0; i < seconds * 60; i++) system.update(1 / 60);
  };
  return { state, events, destroyed, run };
}

test("a goblin walks in from the ring and damages a build", () => {
  const { state, run } = setup();
  const hp = Object.fromEntries(Object.values(state.builds).map((b) => [b.id, b.hp]));
  const e = spawnEnemy(state, "goblin", plotCentreCell(spawnPlots(state)[2].coord));
  run(15);
  assert.equal(e.mode, "attack");
  assert.ok(Object.values(state.builds).some((b) => b.hp < hp[b.id]));
});

test("a wolf lunges on acquiring its first target", () => {
  const { state, run } = setup();
  const e = spawnEnemy(state, "wolf", plotCentreCell(spawnPlots(state)[0].coord));
  run(0.6);
  assert.notEqual(e.target, null);
  assert.equal(e.mode, "lunge");
});

test("a dweller steals stored carrots and escapes; without carrots it never attacks", () => {
  const { state, run } = setup();
  const farm = Object.values(state.builds).find((b) => b.type === "carrot-farm");
  farm.stored = 3;
  const e = spawnEnemy(state, "dweller", plotCentreCell(spawnPlots(state)[2].coord));
  run(3);
  assert.equal(farm.stored, 0);
  run(10);
  assert.equal(state.enemies[e.id], undefined);

  const calm = spawnEnemy(state, "dweller", plotCentreCell(spawnPlots(state)[2].coord));
  const before = JSON.stringify(Object.values(state.builds).map((b) => b.hp));
  run(10);
  assert.notEqual(calm.mode, "attack");
  assert.equal(JSON.stringify(Object.values(state.builds).map((b) => b.hp)), before);
});

test("night spawns waves; dawn sends everything away", () => {
  const { state, events, run } = setup();
  state.time.phase = "night";
  state.time.phaseTime = 0;
  run(1);
  assert.equal(Object.keys(state.enemies).length, 0);
  state.time.phaseTime = SPAWN.firstWave;
  run(0.1);
  assert.ok(Object.keys(state.enemies).length > 0);

  state.time = { day: 2, phase: "day", phaseTime: 0 };
  events.emit("day:dawn", { day: 2 });
  for (const e of Object.values(state.enemies)) assert.equal(e.mode, "flee");
  run(5);
  assert.equal(Object.keys(state.enemies).length, 0);
  assert.ok(DAY.nightSeconds > SPAWN.firstWave);
});

// --- Night threats ---------------------------------------------------------------------------------

const { ENEMIES, buildCells } = await import("./state.ts");
const { CHASE, LOOT, lineHit } = await import("./enemies.ts");
const { lastWave, waveTime } = await import("./spawning.ts");
const { cellToWorld, key, neighbours, worldToCell, worldDistanceInCells, spiral } = await import("./hex.ts");
const { walkMap } = await import("./walkable.ts");

/** Clears the start layout down to just the house so a test controls every build. */
function bare(seed = 5) {
  const t = setup(seed);
  for (const b of Object.values(t.state.builds)) if (b.type !== "house") delete t.state.builds[b.id];
  t.state.resources = {};
  return t;
}
let n = 0;
function addBuild(state, type, anchor) {
  const id = `${type}-x${++n}`;
  state.builds[id] = { id, type, anchor, rotation: 0, hp: 10, ammo: 0, stored: 0, timer: 0, level: 1 };
  return id;
}
const house = (state) => Object.values(state.builds).find((b) => b.type === "house");
/** Ring of walls around the house, one cell out. */
function wallRing(state) {
  const h = house(state);
  const inside = new Set(buildCells(h).map(key));
  const ids = [];
  for (const c of spiral(h.anchor, 2)) if (!inside.has(key(c))) ids.push(addBuild(state, "wall", c));
  return ids;
}

test("a brute smashes walls at wallBonus and never targets the player", () => {
  const { state, run } = bare();
  const walls = wallRing(state);
  state.player.health = 10;
  state.player.pos = cellToWorld(plotCentreCell(spawnPlots(state)[1].coord));
  const e = spawnEnemy(state, "brute", plotCentreCell(spawnPlots(state)[2].coord));
  run(30);
  assert.notEqual(e.target, "player");
  assert.equal(state.player.health, 10);
  assert.ok(walls.some((id) => !state.builds[id]), "broke a wall");
  assert.ok(ENEMIES.brute.wallBonus > 1);
});

test("a spitter shoots from range and a wall on the line takes the hit", () => {
  const { state, events, run } = bare();
  const h = house(state);
  const turretCell = { q: h.anchor.q + 3, r: h.anchor.r };
  const turret = addBuild(state, "turret", turretCell);
  state.builds[turret].hp = 25;
  const wall = addBuild(state, "wall", { q: turretCell.q + 1, r: turretCell.r });
  const shots = [];
  events.on("enemy:shot", (s) => shots.push(s));
  // Straight out along +q from the turret, inside spitter range, with the wall in between.
  const e = spawnEnemy(state, "spitter", { q: turretCell.q + 3, r: turretCell.r });
  e.target = turret;
  assert.equal(lineHit(state, e.pos, cellToWorld(turretCell), turret), wall);
  run(4);
  assert.ok(shots.length >= 1);
  assert.ok(shots.every((s) => worldDistanceInCells(s.from, s.to) <= ENEMIES.spitter.range + 1e-6));
  assert.ok(shots.some((s) => s.hit === wall));
});

test("a bomber arms a fuse at a build, blasts everything near, and drops no loot", () => {
  const { state, events, run } = bare();
  const h = house(state);
  const a = addBuild(state, "wall", { q: h.anchor.q + 2, r: h.anchor.r });
  const blasts = [];
  events.on("enemy:exploded", (b) => blasts.push(b));
  const e = spawnEnemy(state, "bomber", { q: h.anchor.q + 4, r: h.anchor.r });
  let fused = false;
  for (let i = 0; i < 60 * 10 && state.enemies[e.id]; i++) {
    run(1 / 60);
    if (e.mode === "fuse") fused = true;
  }
  assert.ok(fused);
  assert.equal(blasts.length, 1);
  assert.equal(state.enemies[e.id], undefined);
  assert.ok(!state.builds[a] || state.builds[a].hp < 10 || house(state).hp < 100);
  assert.equal(Object.keys(state.night.drops).length, 0);
});

test("a burrower tunnels under a wall ring without breaking it", () => {
  const { state, run } = bare();
  const walls = wallRing(state);
  const e = spawnEnemy(state, "burrower", plotCentreCell(spawnPlots(state)[0].coord));
  for (let i = 0; i < 60 * 40 && house(state).hp === 100; i++) run(1 / 60);
  assert.ok(house(state).hp < 100, "reached the house");
  assert.ok(walls.every((id) => state.builds[id]?.hp === 10), "walls untouched");
  assert.notEqual(e.mode, "flee");
});

test("bats fly over walls to hunt a player out exploring, and give up past the leash", () => {
  const { state, events, run } = bare();
  wallRing(state);
  const ring = spawnPlots(state);
  state.player.health = 10;
  state.player.pos = cellToWorld(plotCentreCell(ring[3].coord));
  const chased = [];
  events.on("player:chased", ({ chasers }) => chased.push(chasers));
  const near = plotCentreCell(ring[3].coord);
  const e = spawnEnemy(state, "bat", { q: near.q + 3, r: near.r });
  run(3);
  assert.equal(e.target, "player");
  assert.ok(state.player.health < 10);
  assert.ok(chased.at(-1) >= 1);

  // Teleport far away: the bat drops the chase.
  state.player.pos = cellToWorld(plotCentreCell(ring[0].coord));
  state.player.health = 10;
  const gap = worldDistanceInCells(e.pos, state.player.pos);
  if (gap > CHASE.leash) {
    run(1);
    assert.equal(chased.at(-1), 0);
  }
});

test("a shaman heals hurt allies in range", () => {
  const { state, events, run } = bare();
  const cell = plotCentreCell(spawnPlots(state)[2].coord);
  const ally = spawnEnemy(state, "brute", cell);
  ally.hp = 10;
  spawnEnemy(state, "shaman", { q: cell.q + 1, r: cell.r });
  const heals = [];
  events.on("enemy:healed", (h) => heals.push(h));
  run(2);
  assert.ok(ally.hp > 10);
  assert.ok(heals.some((h) => h.targets.includes(ally.id)));
});

test("kills drop loot; walking over it banks it; it expires", () => {
  const { state, events, run } = bare();
  const cell = plotCentreCell(spawnPlots(state)[2].coord);
  const e = spawnEnemy(state, "brute", cell);
  run(1 / 60);
  const pos = { ...e.pos };
  delete state.enemies[e.id];
  events.emit("enemy:killed", { id: e.id });
  const drops = Object.values(state.night.drops);
  assert.ok(drops.some((d) => d.item === "stone" && d.amount === 2), "brute always drops stone");
  for (const d of drops) assert.ok(worldDistanceInCells(d.pos, pos) <= LOOT.scatter + 1e-6);

  const stone = state.player.inventory.stone ?? 0;
  state.player.health = 10;
  state.player.pos = { ...pos };
  run(0.5);
  assert.equal(Object.keys(state.night.drops).length, 0);
  assert.ok((state.player.inventory.stone ?? 0) >= stone + 2);

  // A carrying dweller gives the carrots back; nobody collects, so they time out.
  state.player.health = 0;
  const d = spawnEnemy(state, "dweller", cell);
  d.carrying = 4;
  run(1 / 60);
  delete state.enemies[d.id];
  events.emit("enemy:killed", { id: d.id });
  assert.ok(Object.values(state.night.drops).some((x) => x.item === "carrot" && x.amount === 4));
  run(LOOT.ttl + 1);
  assert.equal(Object.keys(state.night.drops).length, 0);
});

test("waves are telegraphed ahead, spawn where planned, and the boss announces itself", () => {
  const { state, events, run } = bare();
  state.time = { day: SPAWN.boss.every, phase: "night", phaseTime: 0 };
  const horns = [];
  const bosses = [];
  events.on("night:horn", (h) => horns.push(h));
  events.on("boss:spawned", (b) => bosses.push(b));
  const t = waveTime(SPAWN.boss.wave);
  // Jump to just after its telegraph, ticking through earlier waves.
  for (let s = 0; s < t - SPAWN.telegraph + 0.1; s += 0.5) {
    state.time.phaseTime = s;
    run(1 / 60);
  }
  const plan = state.night.plan;
  assert.ok(plan && plan.wave === SPAWN.boss.wave);
  assert.equal(horns.at(-1).kind, "boss");
  const planned = plan.spawns.map((s) => key(s.cell));
  state.time.phaseTime = t;
  run(1 / 60);
  assert.equal(state.night.plan, null);
  assert.equal(bosses.length, 1);
  const boss = state.enemies[bosses[0].id];
  assert.ok(planned.includes(key(worldToCell(boss.pos.x, boss.pos.z))) || worldDistanceInCells(boss.pos, cellToWorld(plan.spawns[0].cell)) < 3);
  assert.ok(lastWave() > SPAWN.boss.wave);
});

test("dawn retreat walks round builds and rocks instead of through them", () => {
  const { state, events, run } = bare();
  const h = house(state);
  // A dweller inside a wall ring with one gap must leave by the gap.
  const inside = new Set(buildCells(h).map(key));
  const ringCells = spiral(h.anchor, 2).filter((c) => !inside.has(key(c)));
  const gap = ringCells[0];
  for (const c of ringCells.slice(1)) addBuild(state, "wall", c);
  const start = ringCells.find((c) => !neighbours(c).some((x) => key(x) === key(gap)) && key(c) !== key(gap));
  const e = spawnEnemy(state, "goblin", h.anchor);
  e.pos = cellToWorld(gap);
  state.time = { day: 2, phase: "day", phaseTime: 0 };
  events.emit("day:dawn", { day: 2 });
  const blocked = walkMap(state, "overworld").occupied;
  let through = false;
  let farthest = 0;
  for (let i = 0; i < 60 * 8 && state.enemies[e.id]; i++) {
    run(1 / 60);
    farthest = Math.max(farthest, worldDistanceInCells(e.pos, cellToWorld(h.anchor)));
    const c = worldToCell(e.pos.x, e.pos.z);
    if (state.enemies[e.id] && blocked.has(key(c)) && state.builds[blocked.get(key(c))]?.type === "wall") through = true;
  }
  assert.equal(through, false);
  assert.ok(farthest > 4, `retreated ${farthest} cells`);
  assert.ok(start);
  assert.equal(state.enemies[e.id], undefined);
});
