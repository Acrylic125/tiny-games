import assert from "node:assert/strict";
import test from "node:test";
import {
  CELLS_PER_PLOT,
  cellToPlot,
  cellToWorld,
  distance,
  footprintCells,
  key,
  neighbours,
  occupancy,
  isFree,
  plotCells,
  plotCentreCell,
  rotate,
  spiral,
  worldToCell,
  worldToPlot,
} from "./hex.ts";

const keys = (cells) => cells.map(key).sort();

test("a plot is 37 distinct cells within radius 3 of its centre", () => {
  const cells = plotCells({ q: 2, r: -1 });
  assert.equal(cells.length, CELLS_PER_PLOT);
  assert.equal(CELLS_PER_PLOT, 37);
  assert.equal(new Set(keys(cells)).size, 37);
  const centre = plotCentreCell({ q: 2, r: -1 });
  assert.ok(cells.every((c) => distance(c, centre) <= 3));
});

test("plots tile the board: every cell belongs to exactly one plot", () => {
  const seen = new Map();
  for (const p of spiral({ q: 0, r: 0 }, 3)) {
    for (const c of plotCells(p)) {
      assert.ok(!seen.has(key(c)), `cell ${key(c)} in two plots`);
      seen.set(key(c), key(p));
    }
  }
  // Every cell near the origin is covered and maps back to the plot that generated it.
  for (const c of spiral({ q: 0, r: 0 }, 15)) {
    const { plot, local } = cellToPlot(c);
    assert.equal(seen.get(key(c)), key(plot));
    assert.ok(distance(local, { q: 0, r: 0 }) <= 3);
  }
});

test("adjacent plots have centres 7 cells apart and are neighbours on the plot grid", () => {
  for (const n of neighbours({ q: 0, r: 0 })) {
    assert.equal(distance(plotCentreCell(n), plotCentreCell({ q: 0, r: 0 })), 7);
  }
});

test("world <-> cell round trips through cell centres and nearby points", () => {
  for (const c of spiral({ q: 0, r: 0 }, 6)) {
    const w = cellToWorld(c);
    assert.deepEqual(worldToCell(w.x, w.z), c);
    assert.deepEqual(worldToCell(w.x + 0.4, w.z - 0.4), c);
  }
  const p = { q: -1, r: 2 };
  const w = cellToWorld(plotCentreCell(p));
  assert.deepEqual(worldToPlot(w.x, w.z), p);
});

test("neighbours are all distance 1, ring 2 is distance 2", () => {
  const o = { q: 3, r: -2 };
  assert.ok(neighbours(o).every((n) => distance(n, o) === 1));
  assert.ok(spiral(o, 2).slice(7).every((n) => distance(n, o) === 2));
});

test("rotation is 60° steps and six steps return to the start", () => {
  assert.deepEqual(rotate({ q: 1, r: 0 }, 1), { q: 0, r: 1 });
  assert.deepEqual(rotate({ q: 2, r: -1 }, 6), { q: 2, r: -1 });
  assert.deepEqual(rotate({ q: 2, r: -1 }, -1), rotate({ q: 2, r: -1 }, 5));
  assert.equal(key(rotate({ q: 0, r: 1 }, 3)), "0,-1");
});

test("footprints have the spec's cell counts and keep their anchor when rotated", () => {
  const anchor = { q: 5, r: 5 };
  assert.equal(footprintCells("1", anchor, 0).length, 1);
  assert.equal(footprintCells("(2,1)", anchor, 0).length, 3);
  assert.equal(footprintCells("(2,3,2)", anchor, 0).length, 7);
  for (let r = 0; r < 6; r++) {
    const tri = footprintCells("(2,1)", anchor, r);
    assert.deepEqual(tri[0], anchor);
    // A (2,1) triangle is three mutually adjacent cells in every rotation.
    assert.equal(distance(tri[0], tri[1]), 1);
    assert.equal(distance(tri[1], tri[2]), 1);
    assert.equal(distance(tri[0], tri[2]), 1);
    // The hex footprint is rotation-invariant as a set.
    assert.deepEqual(keys(footprintCells("(2,3,2)", anchor, r)), keys(footprintCells("(2,3,2)", anchor, 0)));
  }
  assert.notDeepEqual(keys(footprintCells("(2,1)", anchor, 1)), keys(footprintCells("(2,1)", anchor, 0)));
});

test("(2,1) at rotation 0 is two cells above one", () => {
  const [bottom, a, b] = footprintCells("(2,1)", { q: 0, r: 0 }, 0);
  assert.equal(a.r, bottom.r - 1);
  assert.equal(b.r, bottom.r - 1);
});

test("occupancy reports overlaps", () => {
  const occ = occupancy([{ id: "house", cells: footprintCells("(2,3,2)", { q: 0, r: 0 }, 0) }]);
  assert.equal(occ.get("1,0"), "house");
  assert.equal(isFree(occ, footprintCells("1", { q: 2, r: 0 }, 0)), true);
  assert.equal(isFree(occ, footprintCells("(2,1)", { q: 1, r: 1 }, 0)), false);
});
