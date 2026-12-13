import assert from "node:assert/strict";
import test from "node:test";
import "./resolve-ts.mjs";

const { cellToWorld, key, plotCells } = await import("./hex.ts");
const { createEvents } = await import("./events.ts");
const { ATTACKERS, BUILDS, FARM, TURRET, occupiedCells } = await import("./state.ts");
const { createWorld, generatePlot } = await import("./worldgen.ts");
const { checkPlacement, placeBuild } = await import("./placement.ts");
const { damageBuild } = await import("./builds.ts");
const { growFarms } = await import("./farm.ts");
const { loadAmmo, turretTarget } = await import("./turret.ts");

// Start plot (0,0): house at (0,0) (radius 1), turrets at (2,-1) and (-2,1), farm anchored at (0,3), player at (-1,2).
function world(inventory = { wood: 100, stone: 100, copper: 10, carrot: 100 }) {
  const state = createWorld(1234);
  // Replace the starter stack so costs are checked against exactly what each test gives.
  state.player.inventory = { pickaxe: 1, axe: 1, ...inventory };
  const events = createEvents();
  const log = [];
  for (const type of [
    "plot:claimed",
    "build:placed",
    "build:destroyed",
    "house:destroyed",
  ]) {
    events.on(type, (payload) => log.push([type, payload]));
  }
  return { state, events, log };
}

function freeCell(state, plot) {
  const occupied = occupiedCells(state, "overworld");
  return plotCells(plot).find((c) => !occupied.has(key(c)));
}

test("a wall fits on a free cell of the claimed start plot without claiming anything", () => {
  const { state } = world();
  assert.deepEqual(checkPlacement(state, "wall", { q: 3, r: 0 }, 0), {
    problem: null,
    claims: [],
  });
});

test("occupied cells, the player's cell and unexplored land are rejected", () => {
  const { state } = world();
  assert.equal(
    checkPlacement(state, "wall", { q: 0, r: 0 }, 0).problem,
    "Blocked",
  );
  assert.equal(
    checkPlacement(state, "wall", { q: -1, r: 2 }, 0).problem,
    "You're standing there",
  );
  assert.equal(
    checkPlacement(state, "wall", { q: 70, r: 0 }, 0).problem,
    "Unexplored land",
  );
});

test("rotation changes which cells the footprint covers", () => {
  const { state } = world();
  // Rotation 0 points the farm's two upper cells away from the house; rotation 3 swings one onto it.
  assert.equal(
    checkPlacement(state, "carrot-farm", { q: 0, r: -2 }, 0).problem,
    null,
  );
  assert.equal(
    checkPlacement(state, "carrot-farm", { q: 0, r: -2 }, 3).problem,
    "Blocked",
  );
});

test("building on a plot next to claimed land claims it; plots further out need that claim first", () => {
  const { state, events, log } = world();
  const far = { q: 2, r: 0 };
  generatePlot(state, far);
  const farCell = freeCell(state, far);
  assert.equal(
    checkPlacement(state, "wall", farCell, 0).problem,
    "Too far from your land",
  );

  const near = freeCell(state, { q: 1, r: 0 });
  assert.deepEqual(checkPlacement(state, "wall", near, 0).claims, ["1,0"]);
  const id = placeBuild(state, events, "wall", near, 0);
  assert.ok(id);
  assert.equal(state.plots["1,0"].claimed, true);
  assert.deepEqual(log.slice(0, 2), [
    ["plot:claimed", { key: "1,0" }],
    ["build:placed", { id }],
  ]);
  assert.equal(state.player.inventory.wood, 100 - BUILDS.wall.cost.wood);
  assert.equal(checkPlacement(state, "wall", farCell, 0).problem, null);
});

test("attack units keep two cells apart from each other, but not from walls", () => {
  const { state } = world();
  assert.match(
    checkPlacement(state, "turret", { q: 3, r: -2 }, 0).problem,
    /Too close/,
  );
  // Exactly two cells from the (2,-1) turret still counts as too close.
  assert.match(
    checkPlacement(state, "turret", { q: 2, r: 1 }, 0).problem,
    /Too close/,
  );
  assert.equal(
    checkPlacement(state, "turret", { q: 0, r: -3 }, 0).problem,
    null,
  );
  assert.equal(checkPlacement(state, "wall", { q: 3, r: -1 }, 0).problem, null);
});

test("placing pays the cost; unaffordable or invalid placements change nothing", () => {
  const { state, events } = world({ stone: 5, wood: 5 });
  assert.equal(placeBuild(state, events, "turret", { q: 0, r: -3 }, 0), null);
  assert.equal(placeBuild(state, events, "wall", { q: 0, r: 0 }, 0), null);
  assert.equal(state.player.inventory.stone, 5);
  assert.equal(state.player.inventory.wood, 5);
  const id = placeBuild(state, events, "wall", { q: 3, r: 0 }, 2);
  assert.equal(state.builds[id].rotation, 2);
  assert.equal(state.builds[id].hp, BUILDS.wall.hp);
  assert.equal(state.builds[id].level, 1);
  // Walls start as a wooden palisade.
  assert.equal(state.player.inventory.wood, 5 - BUILDS.wall.cost.wood);
});

test("damageBuild removes a build at 0 hp and flags the house", () => {
  const { state, events, log } = world();
  const wall = placeBuild(state, events, "wall", { q: 3, r: 0 }, 0);
  assert.equal(damageBuild(state, events, wall, 4), false);
  assert.equal(state.builds[wall].hp, BUILDS.wall.hp - 4);
  assert.equal(damageBuild(state, events, wall, 99), true);
  assert.equal(state.builds[wall], undefined);
  assert.equal(damageBuild(state, events, wall, 1), false);

  const house = Object.values(state.builds).find((b) => b.type === "house").id;
  damageBuild(state, events, house, 100);
  assert.deepEqual(log.slice(-2), [
    ["build:destroyed", { id: house }],
    ["house:destroyed", { id: house }],
  ]);
});

test("farms grow one carrot per FARM.interval of daytime only", () => {
  const { state } = world();
  const farm = Object.values(state.builds).find(
    (b) => b.type === "carrot-farm",
  );
  growFarms(state, FARM.interval * 2 + 1);
  assert.equal(farm.stored, 2);
  state.time.phase = "night";
  growFarms(state, FARM.interval * 5);
  assert.equal(farm.stored, 2);
});

test("turrets target the nearest enemy in range and load stone up to the cap", () => {
  const { state } = world({ stone: 60 });
  const turret = Object.values(state.builds).find((b) => b.type === "turret");
  turret.ammo = 0;
  const from = cellToWorld(turret.anchor);
  const enemy = (id, cells) => {
    state.enemies[id] = {
      id,
      type: "goblin",
      pos: { x: from.x + cells * Math.sqrt(3), z: from.z },
      facing: 0,
      hp: 10,
      target: null,
      mode: "seek",
      timer: 0,
      carrying: 0,
    };
  };
  enemy("far", TURRET.range + 0.5);
  assert.equal(turretTarget(state, from), null);
  enemy("mid", 3);
  enemy("near", 1.5);
  assert.equal(turretTarget(state, from).id, "near");

  // Each stone loads ATTACKERS.turret.shotsPerItem shots.
  assert.equal(loadAmmo(state, turret.id), TURRET.maxAmmo);
  assert.equal(state.player.inventory.stone, 60 - Math.ceil(TURRET.maxAmmo / ATTACKERS.turret.shotsPerItem));
  assert.equal(loadAmmo(state, turret.id), 0);
});
