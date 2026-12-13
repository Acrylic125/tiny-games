import assert from "node:assert/strict";
import test from "node:test";
import "./resolve-ts.mjs";

const { cellToWorld } = await import("./hex.ts");
const { createEvents } = await import("./events.ts");
const { ATTACKERS, BUILDS, FARM, LEVELS, SPIKES, TOOLS, UNLOCK_HOUSE_LEVEL, buildCells } = await import("./state.ts");
const { createWorld } = await import("./worldgen.ts");
const { checkPlacement, placeBuild, BUILDABLE, BUILD_TABS } = await import("./placement.ts");
const { growFarms } = await import("./farm.ts");
const { loadAmmo } = await import("./turret.ts");
const { tickSpikes } = await import("./traps.ts");
const up = await import("./upgrades.ts");

function world(inventory = {}) {
  const state = createWorld(1234);
  state.player.inventory = { pickaxe: 1, axe: 1, ...inventory };
  const events = createEvents();
  const log = [];
  for (const type of ["build:upgraded", "build:repaired", "tool:upgraded", "enemy:killed"]) {
    events.on(type, (payload) => log.push([type, payload]));
  }
  return { state, events, log };
}

const rich = { wood: 500, stone: 500, copper: 500, clay: 500, iron: 500 };
const find = (state, type) => Object.values(state.builds).find((b) => b.type === type);

test("tables line up: level 1 matches BUILDS, attackers have a stat row per level, tabs cover every buildable", () => {
  for (const [type, levels] of Object.entries(LEVELS)) {
    assert.equal(levels[0].hp, BUILDS[type].hp, type);
    assert.equal(levels[0].cost, null, type);
    for (const l of levels.slice(1)) assert.ok(l.cost, `${type} ${l.name} needs a cost`);
  }
  for (const [type, a] of Object.entries(ATTACKERS)) assert.equal(a.levels.length, LEVELS[type].length, type);
  assert.equal(SPIKES.levels.length, LEVELS.spikes.length);
  assert.equal(FARM.levels.length, LEVELS["carrot-farm"].length);
  assert.equal(FARM.levels[0].interval, FARM.interval);
  assert.deepEqual(BUILD_TABS.flatMap((t) => t.types).sort(), [...BUILDABLE].sort());
});

test("new builds start at level 1; the house level caps upgrades of everything else", () => {
  const { state, events, log } = world(rich);
  const turret = find(state, "turret");
  assert.equal(turret.level, 1);
  assert.equal(up.upgradeInfo(state, turret.id).problem, "Needs Farmhouse");
  assert.equal(up.upgradeBuild(state, events, turret.id), false);

  const house = find(state, "house");
  assert.equal(up.upgradeBuild(state, events, house.id), true);
  assert.equal(house.level, 2);
  assert.equal(house.hp, LEVELS.house[1].hp);
  assert.equal(up.upgradeBuild(state, events, turret.id), true);
  assert.equal(turret.level, 2);
  assert.equal(up.upgradeInfo(state, turret.id).problem, "Needs Manor");
  assert.deepEqual(log, [
    ["build:upgraded", { id: house.id, level: 2 }],
    ["build:upgraded", { id: turret.id, level: 2 }],
  ]);
});

test("upgrading pays the next level's cost, keeps damage taken, and stops at max level", () => {
  const { state, events } = world({ ...rich });
  const house = find(state, "house");
  house.hp = 60; // 40 damage
  const stoneBefore = state.player.inventory.stone;
  assert.equal(up.upgradeBuild(state, events, house.id), true);
  assert.equal(house.hp, LEVELS.house[1].hp - 40);
  assert.equal(state.player.inventory.stone, stoneBefore - LEVELS.house[1].cost.stone);
  assert.equal(up.upgradeBuild(state, events, house.id), true);
  assert.equal(up.upgradeInfo(state, house.id).problem, "Max level");
  assert.equal(up.upgradeInfo(state, house.id).next, null);
});

test("an unaffordable upgrade names what's missing and changes nothing", () => {
  const { state, events } = world({ wood: 1 });
  const house = find(state, "house");
  assert.equal(up.upgradeInfo(state, house.id).problem, "Need Wood, Stone, Copper");
  assert.equal(up.upgradeBuild(state, events, house.id), false);
  assert.equal(house.level, 1);
  assert.equal(state.player.inventory.wood, 1);
});

test("repair restores a quarter of max hp per press for the level's repair cost, capped at full", () => {
  const { state, events, log } = world({ stone: 3 });
  const turret = find(state, "turret");
  assert.equal(up.repairInfo(state, turret.id).problem, "Full health");
  const max = LEVELS.turret[0].hp;
  turret.hp = 10;
  assert.equal(up.repairBuild(state, events, turret.id), true);
  assert.equal(turret.hp, 10 + Math.ceil(max * 0.25));
  assert.equal(state.player.inventory.stone, 1);
  assert.match(up.repairInfo(state, turret.id).problem, /Need Stone/);
  state.player.inventory.stone = 10;
  turret.hp = max - 1;
  up.repairBuild(state, events, turret.id);
  assert.equal(turret.hp, max);
  assert.equal(log.filter(([t]) => t === "build:repaired").length, 2);
});

test("ballistas unlock at house level 2", () => {
  const { state, events } = world(rich);
  assert.equal(UNLOCK_HOUSE_LEVEL.ballista, 2);
  assert.equal(checkPlacement(state, "ballista", { q: 0, r: -3 }, 0).problem, "Needs house level 2");
  up.upgradeBuild(state, events, find(state, "house").id);
  assert.equal(checkPlacement(state, "ballista", { q: 0, r: -3 }, 0).problem, null);
  const id = placeBuild(state, events, "ballista", { q: 0, r: -3 }, 0);
  assert.ok(id);
  // Ballistas load wood, up to their level's cap.
  assert.equal(loadAmmo(state, id), ATTACKERS.ballista.levels[0].maxAmmo);
  assert.equal(state.builds[id].ammo, 20);
});

test("turret level raises its ammo cap", () => {
  const { state, events } = world({ ...rich });
  up.upgradeBuild(state, events, find(state, "house").id);
  const turret = find(state, "turret");
  turret.ammo = 50;
  assert.equal(loadAmmo(state, turret.id), 0);
  up.upgradeBuild(state, events, turret.id);
  assert.equal(loadAmmo(state, turret.id), 30);
  assert.equal(up.attackStats("turret", 2).damage, ATTACKERS.turret.levels[1].damage);
});

test("farm levels grow faster and cap storage", () => {
  const { state, events } = world(rich);
  const farm = find(state, "carrot-farm");
  state.time.phase = "day";
  growFarms(state, FARM.levels[0].interval * 20);
  assert.equal(farm.stored, FARM.levels[0].capacity);
  farm.stored = 0;
  farm.timer = 0;
  up.upgradeBuild(state, events, find(state, "house").id);
  up.upgradeBuild(state, events, farm.id);
  growFarms(state, FARM.levels[1].interval * 3);
  assert.equal(farm.stored, 3);
});

test("spike traps hurt adjacent enemies and kill them once", () => {
  const { state, events, log } = world(rich);
  const id = placeBuild(state, events, "spikes", { q: 0, r: -3 }, 0);
  assert.ok(id);
  const [cell] = buildCells(state.builds[id]);
  // One cell away from the trap: inside SPIKES.radius.
  const p = cellToWorld({ q: cell.q + 1, r: cell.r });
  const near = { ...p };
  state.enemies.e1 = { id: "e1", type: "goblin", pos: near, facing: 0, hp: SPIKES.levels[0].dps * 1.5, target: null, mode: "seek", timer: 0, carrying: 0 };
  state.enemies.far = { id: "far", type: "goblin", pos: { x: p.x + 20, z: p.z }, facing: 0, hp: 2, target: null, mode: "seek", timer: 0, carrying: 0 };
  tickSpikes(state, events, 1);
  assert.equal(state.enemies.e1.hp, SPIKES.levels[0].dps * 0.5);
  tickSpikes(state, events, 1);
  assert.equal(state.enemies.e1, undefined);
  assert.equal(state.enemies.far.hp, 2);
  assert.deepEqual(log.filter(([t]) => t === "enemy:killed"), [["enemy:killed", { id: "e1" }]]);
});

test("tool tiers are crafted in order, speed up gathering, and iron doubles the yield", () => {
  const { state, events, log } = world({ wood: 100, stone: 100, copper: 100, iron: 100 });
  assert.equal(up.toolStats(state.player, "axe").speed, 1);
  assert.equal(up.toolStats(state.player, null).speed, 1);
  assert.equal(up.toolName("axe", 2), "Stone Axe");
  for (let tier = 2; tier <= TOOLS.levels.length; tier++) {
    assert.equal(up.upgradeTool(state, events, "axe"), true);
    assert.equal(state.player.tools.axe, tier);
  }
  assert.equal(up.toolUpgradeInfo(state, "axe").problem, "Best tier");
  assert.equal(up.toolStats(state.player, "axe").yield, 2);
  assert.equal(up.toolStats(state.player, "pickaxe").speed, 1);
  assert.equal(log.length, 3);
  const poor = world({});
  assert.equal(up.toolUpgradeInfo(poor.state, "pickaxe").problem, "Need Wood, Stone");
});

test("one ammo item loads shotsPerItem shots, never past the cap", () => {
  const { state } = world({ stone: 2 });
  const turret = find(state, "turret");
  turret.ammo = 0;
  assert.equal(loadAmmo(state, turret.id), 2 * ATTACKERS.turret.shotsPerItem);
  assert.equal(state.player.inventory.stone, undefined);
  state.player.inventory.stone = 5;
  turret.ammo = ATTACKERS.turret.levels[0].maxAmmo - 1;
  assert.equal(loadAmmo(state, turret.id), 1);
  assert.equal(state.player.inventory.stone, 4);
});
