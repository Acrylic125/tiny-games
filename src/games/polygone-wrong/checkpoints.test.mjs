import assert from "node:assert/strict";
import test from "node:test";
import "./resolve-ts.mjs";

const { addChild, childrenOf, createTree, layoutTree, pathToRoot, pruneOldest } = await import("./checkpoints/tree.ts");
const { GameStateSchema, SaveSchema } = await import("./checkpoints/schema.ts");
const { createWorld } = await import("./worldgen.ts");

function atDay(state, day) {
  const next = structuredClone(state);
  next.time.day = day;
  return next;
}

/** root(D1) → a(D2) → b(D3); restore a, play on → c(D3) branch. */
function branched() {
  const world = createWorld(7);
  const tree = createTree(world, 0);
  const a = addChild(tree, tree.activeId, atDay(world, 2), 10);
  const b = addChild(tree, tree.activeId, atDay(world, 3), 20);
  tree.activeId = a.id;
  const c = addChild(tree, tree.activeId, atDay(world, 3), 30);
  return { world, tree, a, b, c };
}

test("the root is the run's start and active", () => {
  const world = createWorld(1);
  const tree = createTree(world, 5);
  const root = tree.nodes[tree.rootId];
  assert.equal(tree.activeId, root.id);
  assert.equal(root.parentId, null);
  assert.equal(root.label, "Day 1");
  assert.deepEqual(root.state, world);
});

test("adding a child snapshots a clone and makes it active", () => {
  const world = createWorld(1);
  const tree = createTree(world, 0);
  world.time.day = 2;
  const child = addChild(tree, tree.rootId, world, 1);
  assert.equal(tree.activeId, child.id);
  assert.equal(child.parentId, tree.rootId);
  assert.equal(child.label, "Day 2");
  world.player.health = 0;
  assert.notEqual(child.state.player.health, 0);
  assert.notEqual(tree.nodes[tree.rootId].state.time.day, 2);
});

test("playing on from an older checkpoint starts a branch", () => {
  const { tree, a, b, c } = branched();
  assert.deepEqual(
    childrenOf(tree, a.id).map((n) => n.id),
    [b.id, c.id],
  );
  assert.deepEqual(pathToRoot(tree, c.id), [c.id, a.id, tree.rootId]);
  assert.deepEqual(pathToRoot(tree, "missing"), []);
});

test("layout keeps the trunk straight and puts later branches to the right", () => {
  const { tree, a, b, c } = branched();
  const { positions, columns, rows } = layoutTree(tree);
  assert.equal(rows, 3);
  assert.equal(columns, 2);
  assert.deepEqual(positions[tree.rootId], { row: 0, column: 0 });
  assert.deepEqual(positions[a.id], { row: 1, column: 0 });
  assert.deepEqual(positions[b.id], { row: 2, column: 0 });
  assert.deepEqual(positions[c.id], { row: 2, column: 1 });
});

test("pruning drops the oldest checkpoint off the active path and keeps its children", () => {
  const { tree, a, b, c } = branched();
  // Active is c: root and a are its ancestors, so b is the only candidate.
  assert.equal(pruneOldest(tree), true);
  assert.equal(tree.nodes[b.id], undefined);
  assert.equal(pruneOldest(tree), false);
  assert.deepEqual(Object.keys(tree.nodes).sort(), [a.id, c.id, tree.rootId].sort());

  // An off-path checkpoint with children: they move up to its parent.
  const second = branched();
  const d = addChild(second.tree, second.b.id, atDay(second.world, 4), 40);
  second.tree.activeId = second.c.id;
  assert.equal(pruneOldest(second.tree), true);
  assert.equal(second.tree.nodes[second.b.id], undefined);
  assert.equal(second.tree.nodes[d.id].parentId, second.a.id);
});

test("saves round-trip through JSON and the schema", () => {
  const { tree, world } = branched();
  const save = { tree, live: world, lost: null };
  const parsed = SaveSchema.parse(JSON.parse(JSON.stringify(save)));
  assert.deepEqual(parsed, save);
});

test("the schema rejects saves that don't fit GameState", () => {
  const world = createWorld(3);
  assert.equal(GameStateSchema.safeParse({ ...world, version: 2 }).success, false);
  const badBuild = structuredClone(world);
  Object.values(badBuild.builds)[0].type = "castle";
  assert.equal(GameStateSchema.safeParse(badBuild).success, false);
  const badItem = structuredClone(world);
  badItem.player.inventory.gold = 3;
  assert.equal(GameStateSchema.safeParse(badItem).success, false);
  const tree = createTree(world, 0);
  assert.equal(SaveSchema.safeParse({ tree: { ...tree, activeId: "nope" }, live: world, lost: null }).success, false);
});
