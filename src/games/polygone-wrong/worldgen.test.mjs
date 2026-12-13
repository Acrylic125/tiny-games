import assert from "node:assert/strict";
import test from "node:test";
import "./resolve-ts.mjs";

const { candidateBiomes, createWorld, ensurePlotsAround, generateMine } = await import("./worldgen.ts");
const { distance, key, neighbours, plotCells, spiral } = await import("./hex.ts");
const { BIOMES, BUILDS, TURRET, buildCells, occupiedCells } = await import("./state.ts");

test("candidates are biomes within ±3 of the neighbours' mean temperature", () => {
  assert.deepEqual(candidateBiomes([20]).sort(), ["forest", "plains"]);
  assert.deepEqual(candidateBiomes([25]).sort(), ["desert", "plains"]);
  assert.deepEqual(candidateBiomes([20, 25]).sort(), ["desert", "forest", "plains"]);
  // Mean 22.67: forest 20 is 2.67 away, desert 25 is 2.33 away.
  assert.deepEqual(candidateBiomes([20, 25, 23]).sort(), ["desert", "forest", "plains"]);
  // Mean 21: desert is 4 away.
  assert.deepEqual(candidateBiomes([20, 22]).sort(), ["forest", "plains"]);
  assert.deepEqual(candidateBiomes([]).sort(), Object.keys(BIOMES).sort());
});

test("every generated plot respects the rule against the neighbours that existed before it", () => {
  for (const seed of [1, 7, 42, 1234, 99999]) {
    const state = createWorld(seed);
    const order = Object.keys(state.plots);
    for (const p of spiral({ q: 0, r: 0 }, 4)) {
      const before = new Set(Object.keys(state.plots));
      for (const k of ensurePlotsAround(state, p)) {
        const plot = state.plots[k];
        const temps = neighbours(plot.coord)
          .filter((n) => before.has(key(n)))
          .map((n) => state.plots[key(n)].temp);
        if (temps.length > 0) {
          const mean = temps.reduce((a, b) => a + b, 0) / temps.length;
          assert.ok(Math.abs(plot.temp - mean) <= 3, `seed ${seed}: ${plot.biome} next to mean ${mean}`);
        }
        before.add(k);
        order.push(k);
      }
    }
    assert.ok(order.length > 40);
  }
});

test("the same seed generates the same world", () => {
  const a = createWorld(42);
  const b = createWorld(42);
  ensurePlotsAround(a, { q: 1, r: 0 });
  ensurePlotsAround(b, { q: 1, r: 0 });
  assert.deepEqual(a, b);
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
});

test("start plot: claimed plains, house centred, two spaced turrets, a farm, no overlaps", () => {
  const state = createWorld(3);
  const start = state.plots["0,0"];
  assert.equal(start.biome, "plains");
  assert.equal(start.claimed, true);
  const builds = Object.values(state.builds);
  const byType = (t) => builds.filter((b) => b.type === t);
  assert.equal(byType("house").length, 1);
  assert.deepEqual(byType("house")[0].anchor, { q: 0, r: 0 });
  assert.equal(byType("house")[0].hp, BUILDS.house.hp);
  const turrets = byType("turret");
  assert.equal(turrets.length, 2);
  assert.ok(distance(turrets[0].anchor, turrets[1].anchor) > TURRET.attackUnitSpacing);
  assert.equal(byType("carrot-farm").length, 1);
  const inStart = new Set(plotCells({ q: 0, r: 0 }).map(key));
  const cells = builds.flatMap(buildCells);
  assert.equal(new Set(cells.map(key)).size, cells.length);
  assert.ok(cells.every((c) => inStart.has(key(c))));
  assert.equal(state.player.hotbar.length, 5);
  // Neighbours of the start are generated up front.
  assert.equal(Object.keys(state.plots).length, 7);
});

test("biome contents: forests have 2-3 trees, deserts 2-4 shrubs, mines only in deserts", () => {
  let mines = 0;
  let deserts = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const state = createWorld(seed);
    for (const p of spiral({ q: 0, r: 0 }, 2)) ensurePlotsAround(state, p);
    for (const plot of Object.values(state.plots)) {
      const inPlot = new Set(plotCells(plot.coord).map(key));
      const here = Object.values(state.resources).filter((r) => r.scene === "overworld" && inPlot.has(key(r.cell)));
      const count = (t) => here.filter((r) => r.type === t).length;
      if (plot.biome === "plains") assert.equal(here.length, 0);
      if (plot.biome === "forest") assert.ok(count("tree") >= 2 && count("tree") <= 3);
      if (plot.biome === "desert") {
        deserts++;
        mines += count("mine-entrance");
        assert.ok(count("shrub") >= 2 && count("shrub") <= 4);
        assert.ok(count("mine-entrance") <= 1);
      }
    }
    for (const r of Object.values(state.resources)) {
      if (r.type === "mine-entrance") assert.ok(state.mines[r.mine]);
    }
  }
  assert.ok(deserts > 20);
  const rate = mines / deserts;
  assert.ok(rate > 0.2 && rate < 0.5, `mine rate ${rate}`);
});

test("mines generate stone and copper ores once, away from the exit", () => {
  for (let seed = 1; seed < 200; seed++) {
    const state = createWorld(seed);
    for (const p of spiral({ q: 0, r: 0 }, 2)) ensurePlotsAround(state, p);
    const mine = Object.values(state.mines)[0];
    if (!mine) continue;
    generateMine(state, mine.id);
    const ores = Object.values(state.resources).filter((r) => r.scene === mine.id);
    assert.ok(ores.some((r) => r.type === "stone-ore"));
    assert.ok(ores.some((r) => r.type === "copper-ore"));
    assert.ok(ores.every((r) => distance(r.cell, mine.exit) > 1));
    assert.equal(occupiedCells(state, mine.id).size, ores.length);
    generateMine(state, mine.id);
    assert.equal(Object.values(state.resources).filter((r) => r.scene === mine.id).length, ores.length);
    return;
  }
  assert.fail("no mine in 200 seeds");
});
