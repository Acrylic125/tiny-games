import assert from "node:assert/strict";
import test from "node:test";
import "./resolve-ts.mjs";

const { candidateBiomes, createWorld, ensurePlotsAround, generateMine, rollLoot, RUINS_MIN_DISTANCE } = await import("./worldgen.ts");
const { cellToPlot, distance, key, neighbours, plotCells, spiral } = await import("./hex.ts");
const { BIOMES, BUILDS, ITEMS, TURRET, buildCells, occupiedCells } = await import("./state.ts");

test("candidates are biomes within ±3 of the neighbours' mean temperature", () => {
  // Original three biomes keep their temperatures and relationships.
  assert.equal(BIOMES.plains.temp, 22);
  assert.equal(BIOMES.forest.temp, 20);
  assert.equal(BIOMES.desert.temp, 25);
  assert.deepEqual(candidateBiomes([20]).sort(), ["forest", "highlands", "lake", "plains", "tundra"]);
  assert.deepEqual(candidateBiomes([25]).sort(), ["desert", "meadow", "plains"]);
  assert.deepEqual(candidateBiomes([22]).sort(), ["desert", "forest", "lake", "meadow", "plains"]);
  // Mean 21: desert is 4 away, highlands 3 (inclusive), tundra 4.
  assert.deepEqual(candidateBiomes([20, 22]).sort(), ["forest", "highlands", "lake", "meadow", "plains"]);
  // The cold end: tundra needs a mean of 20 or less.
  assert.deepEqual(candidateBiomes([18]).sort(), ["forest", "highlands", "lake", "tundra"]);
  assert.deepEqual(candidateBiomes([17]).sort(), ["forest", "highlands", "tundra"]);
  assert.deepEqual(candidateBiomes([]).sort(), Object.keys(BIOMES).sort());
});

test("biome temperatures chain: no gap wider than the ±3 tolerance, so some biome always qualifies", () => {
  const temps = Object.values(BIOMES).map((b) => b.temp).sort((a, b) => a - b);
  for (let i = 1; i < temps.length; i++) assert.ok(temps[i] - temps[i - 1] <= 3, `gap ${temps[i - 1]}→${temps[i]}`);
  for (let t = temps[0]; t <= temps.at(-1); t += 0.25) {
    assert.ok(candidateBiomes([t]).every((b) => Math.abs(BIOMES[b].temp - t) <= 3), `mean ${t}`);
  }
});

test("exploring far enough reaches every biome, cold ones only beyond the start", () => {
  const seen = new Map();
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const state = createWorld(seed);
    for (const p of spiral({ q: 0, r: 0 }, 6)) ensurePlotsAround(state, p);
    for (const plot of Object.values(state.plots)) {
      const d = distance(plot.coord, { q: 0, r: 0 });
      seen.set(plot.biome, Math.min(seen.get(plot.biome) ?? Infinity, d));
    }
  }
  assert.deepEqual([...seen.keys()].sort(), Object.keys(BIOMES).sort());
  // Plains (22) at the start rules out highlands (18) and tundra (15) next door.
  assert.ok(seen.get("highlands") >= 2);
  assert.ok(seen.get("tundra") >= 3);
});

test("every generated plot respects the rule against the neighbours that existed before it", () => {
  for (const seed of [1, 7, 42, 1234, 99999]) {
    const state = createWorld(seed);
    const order = Object.keys(state.plots);
    for (const p of spiral({ q: 0, r: 0 }, 6)) {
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

/** Overworld resources in a plot, by type, ignoring ruins (which may sit on any biome but lakes). */
function contents(state, plot) {
  const inPlot = new Set(plotCells(plot.coord).map(key));
  const here = Object.values(state.resources).filter((r) => r.scene === "overworld" && inPlot.has(key(r.cell)));
  const count = (t) => here.filter((r) => r.type === t).length;
  const other = here.filter((r) => r.type !== "chest" && r.type !== "chest-open" && r.type !== "pillar");
  return { here, other, count };
}

const between = (n, min, max) => n >= min && n <= max;

test("biome contents match the spec and the terrain expansion table", () => {
  let mines = 0;
  let deserts = 0;
  const biomes = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    const state = createWorld(seed);
    for (const p of spiral({ q: 0, r: 0 }, 4)) ensurePlotsAround(state, p);
    for (const plot of Object.values(state.plots)) {
      biomes.add(plot.biome);
      const { other, count } = contents(state, plot);
      const only = (...types) => assert.ok(other.every((r) => types.includes(r.type)), `${plot.biome}: ${other.map((r) => r.type)}`);
      const centre = plotCells(plot.coord)[0];
      if (plot.biome === "plains") assert.equal(other.length, 0);
      if (plot.biome === "forest") {
        only("tree");
        assert.ok(between(count("tree"), 2, 3));
      }
      if (plot.biome === "desert") {
        deserts++;
        mines += count("mine-entrance");
        only("shrub", "mine-entrance");
        assert.ok(between(count("shrub"), 2, 4));
        assert.ok(count("mine-entrance") <= 1);
      }
      if (plot.biome === "meadow") {
        only("berry-bush");
        assert.ok(between(count("berry-bush"), 2, 3));
      }
      if (plot.biome === "lake") {
        only("water", "reeds", "clay-deposit", "berry-bush");
        assert.ok(between(count("water"), 7, 11));
        assert.ok(between(count("reeds"), 2, 3));
        assert.ok(between(count("clay-deposit"), 1, 2));
        // Water stays inside ring 2, so the plot's edge is always walkable.
        for (const r of other.filter((r) => r.type === "water")) assert.ok(distance(r.cell, centre) <= 2);
      }
      if (plot.biome === "highlands") {
        only("boulder", "pine", "crag", "mine-entrance");
        assert.ok(between(count("boulder"), 2, 3));
        assert.ok(between(count("pine"), 1, 2));
        assert.ok(between(count("crag"), 1, 2));
      }
      if (plot.biome === "tundra") {
        only("water", "pine", "boulder", "mine-entrance");
        assert.ok(between(count("water"), 2, 4));
        assert.ok(between(count("pine"), 2, 3));
      }
    }
    for (const r of Object.values(state.resources)) {
      if (r.type === "mine-entrance") assert.ok(state.mines[r.mine]);
    }
  }
  assert.deepEqual([...biomes].sort(), Object.keys(BIOMES).sort());
  assert.ok(deserts > 20);
  const rate = mines / deserts;
  assert.ok(rate > 0.2 && rate < 0.5, `mine rate ${rate}`);
});

test("lake water forms one connected pool", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const state = createWorld(seed);
    for (const p of spiral({ q: 0, r: 0 }, 3)) ensurePlotsAround(state, p);
    for (const plot of Object.values(state.plots).filter((p) => p.biome === "lake")) {
      const water = new Set(contents(state, plot).here.filter((r) => r.type === "water").map((r) => key(r.cell)));
      const [first] = water;
      const seen = new Set([first]);
      const queue = [first];
      while (queue.length) {
        const [q, r] = queue.pop().split(",").map(Number);
        for (const n of neighbours({ q, r }).map(key)) {
          if (water.has(n) && !seen.has(n)) {
            seen.add(n);
            queue.push(n);
          }
        }
      }
      assert.equal(seen.size, water.size);
    }
  }
});

test("ruins: a chest with pillars, never near the start or on a lake, roughly 12% of plots", () => {
  let plots = 0;
  let chests = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const state = createWorld(seed);
    for (const p of spiral({ q: 0, r: 0 }, 5)) ensurePlotsAround(state, p);
    for (const plot of Object.values(state.plots)) {
      const { count } = contents(state, plot);
      const d = distance(plot.coord, { q: 0, r: 0 });
      if (d < RUINS_MIN_DISTANCE || plot.biome === "lake") {
        assert.equal(count("chest"), 0);
        continue;
      }
      plots++;
      chests += count("chest");
      assert.ok(count("chest") <= 1);
      if (count("chest") === 1) assert.ok(between(count("pillar"), 1, 3));
    }
  }
  const rate = chests / plots;
  assert.ok(rate > 0.07 && rate < 0.17, `ruins rate ${rate}`);
});

test("chest loot is the base bundle plus a biome bonus, all positive real items", () => {
  const state = createWorld(5);
  for (const biome of Object.keys(BIOMES)) {
    const loot = rollLoot(state, biome);
    assert.ok(loot.stone >= 5 && loot.carrot >= 3, biome);
    for (const [item, n] of Object.entries(loot)) {
      assert.ok(Object.hasOwn(ITEMS, item));
      assert.ok(Number.isInteger(n) && n > 0);
    }
  }
  assert.ok(rollLoot(state, "tundra").iron >= 2);
  assert.ok(rollLoot(state, "desert").copper >= 2);
});

test("desert mines generate stone and copper ores once, away from the exit", () => {
  for (let seed = 1; seed < 200; seed++) {
    const state = createWorld(seed);
    for (const p of spiral({ q: 0, r: 0 }, 2)) ensurePlotsAround(state, p);
    const mine = Object.values(state.mines).find((m) => state.plots[key(cellToPlot(m.entrance).plot)].biome === "desert");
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

test("mine ores depend on the biome above: iron under highlands and tundra, copper under deserts", () => {
  const found = { desert: new Set(), highlands: new Set(), tundra: new Set() };
  for (let seed = 1; seed <= 80; seed++) {
    const state = createWorld(seed);
    for (const p of spiral({ q: 0, r: 0 }, 5)) ensurePlotsAround(state, p);
    for (const mine of Object.values(state.mines)) {
      const biome = Object.values(state.plots).find((p) => plotCells(p.coord).some((c) => key(c) === key(mine.entrance))).biome;
      generateMine(state, mine.id);
      const ores = Object.values(state.resources).filter((r) => r.scene === mine.id);
      assert.ok(ores.every((r) => distance(r.cell, mine.exit) > 1));
      for (const r of ores) found[biome].add(r.type);
    }
  }
  assert.deepEqual([...found.desert].sort(), ["copper-ore", "stone-ore"]);
  assert.ok(found.highlands.has("iron-ore") && found.highlands.has("stone-ore"));
  assert.deepEqual([...found.tundra].sort(), ["iron-ore", "stone-ore"]);
});
