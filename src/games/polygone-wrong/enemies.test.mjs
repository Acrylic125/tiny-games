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
