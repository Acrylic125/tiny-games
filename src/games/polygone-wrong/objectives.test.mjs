import assert from "node:assert/strict";
import test from "node:test";
import "./resolve-ts.mjs";

const { OBJECTIVES, currentObjective, compassTarget } = await import("./objectives.ts");
const { createWorld, ensurePlotsAround } = await import("./worldgen.ts");
const { ITEMS } = await import("./state.ts");

test("objectives run in order and skip ones already done", () => {
  assert.equal(currentObjective([]).id, "chop");
  assert.equal(currentObjective(["chop", "stone"]).id, "find-mine");
  assert.equal(currentObjective(OBJECTIVES.map((o) => o.id)), null);
  for (const o of OBJECTIVES) for (const item of Object.keys(o.reward)) assert.ok(Object.hasOwn(ITEMS, item), `${o.id} rewards ${item}`);
});

test("the compass prefers an unexplored mine, then any mine", () => {
  const state = createWorld(3);
  // Explore until at least one mine entrance exists.
  for (let ring = 1; ring < 6 && !Object.values(state.resources).some((r) => r.type === "mine-entrance"); ring++) {
    for (const plot of Object.values(state.plots).map((p) => p.coord)) ensurePlotsAround(state, plot);
  }
  const entrances = Object.values(state.resources).filter((r) => r.type === "mine-entrance");
  assert.ok(entrances.length > 0);
  const first = compassTarget(state);
  assert.equal(first.label, "Mine");
  for (const r of entrances) state.mines[r.mine].generated = true;
  assert.equal(compassTarget(state).label, "Mine (visited)");
});
