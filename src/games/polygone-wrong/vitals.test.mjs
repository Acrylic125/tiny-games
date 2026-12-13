import assert from "node:assert/strict";
import test from "node:test";
import "./resolve-ts.mjs";

const { walk, eat } = await import("./vitals.ts");
const { createWorld } = await import("./worldgen.ts");
const { assignHotbar } = await import("./inventory.ts");

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≉ ${b}`);

test("walking drains 0.01 hunger per cell", () => {
  const { player } = createWorld(1);
  walk(player, 50);
  close(player.hunger, 9.5);
  close(player.health, 10);
});

test("walking on an empty stomach costs 0.1 health per cell, split at the moment hunger runs out", () => {
  const { player } = createWorld(1);
  player.hunger = 0.05;
  walk(player, 10);
  close(player.hunger, 0);
  close(player.health, 10 - 5 * 0.1);
  player.health = 0.2;
  walk(player, 100);
  assert.equal(player.health, 0);
});

test("eating a carrot restores hunger and overflow heals up to max", () => {
  const { player } = createWorld(1);
  assert.equal(eat(player), false);
  player.inventory.carrot = 3;
  player.hotbar[2] = "carrot";
  player.hunger = 7;
  player.health = 5;
  assert.equal(eat(player), true);
  close(player.hunger, 9);
  close(player.health, 5);
  eat(player);
  close(player.hunger, 10);
  close(player.health, 6);
  player.health = 9.5;
  eat(player);
  close(player.health, 10);
  assert.equal(player.inventory.carrot, undefined);
  assert.equal(player.hotbar[2], null);
});

test("berries are food worth 1; non-food can't be eaten", () => {
  const { player } = createWorld(1);
  player.inventory.berries = 1;
  player.inventory.stone = 1;
  player.hunger = 5;
  assert.equal(eat(player, "stone"), false);
  assert.equal(player.inventory.stone, 1);
  assert.equal(eat(player, "berries"), true);
  close(player.hunger, 6);
  assert.equal(eat(player, "berries"), false);
});

test("assigning a hotbar slot moves the item out of its old slot", () => {
  const { player } = createWorld(1);
  player.inventory.wood = 4;
  assignHotbar(player, "wood", 3);
  assert.deepEqual(player.hotbar, ["pickaxe", "axe", null, "wood", null]);
  assignHotbar(player, "pickaxe", 3);
  assert.deepEqual(player.hotbar, [null, "axe", null, "pickaxe", null]);
});
