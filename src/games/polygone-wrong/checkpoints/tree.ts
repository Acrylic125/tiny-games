import type { GameState } from "../state";

/**
 * Checkpoint tree operations. No DOM or three.js, so they run under `node --test`. They mutate the tree
 * in place, like systems mutate `GameState`. Snapshots stored here are never handed out directly: callers
 * clone on the way in and out, so playing on never edits a checkpoint.
 */

export type CheckpointNode = {
  id: string;
  /** Null only for the root (the start of the run). */
  parentId: string | null;
  day: number;
  /** `Date.now()` when taken; orders siblings and decides which snapshot to drop first. */
  createdAt: number;
  label: string;
  state: GameState;
};

export type CheckpointTree = {
  nodes: Record<string, CheckpointNode>;
  rootId: string;
  /** The checkpoint play continues from; the next dawn becomes its child. */
  activeId: string;
  nextId: number;
};

export function createTree(state: GameState, now: number) {
  const root: CheckpointNode = {
    id: "cp-0",
    parentId: null,
    day: state.time.day,
    createdAt: now,
    label: `Day ${state.time.day}`,
    state: structuredClone(state),
  };
  const tree: CheckpointTree = { nodes: { [root.id]: root }, rootId: root.id, activeId: root.id, nextId: 1 };
  return tree;
}

/** Snapshots `state` as a child of `parentId` and makes it active. */
export function addChild(tree: CheckpointTree, parentId: string, state: GameState, now: number) {
  const id = `cp-${tree.nextId++}`;
  tree.nodes[id] = { id, parentId, day: state.time.day, createdAt: now, label: `Day ${state.time.day}`, state: structuredClone(state) };
  tree.activeId = id;
  return tree.nodes[id];
}

/** `id`, its parent, … up to the root. Empty if `id` isn't in the tree. */
export function pathToRoot(tree: CheckpointTree, id: string) {
  const path: string[] = [];
  let node: CheckpointNode | undefined = tree.nodes[id];
  while (node) {
    path.push(node.id);
    node = node.parentId === null ? undefined : tree.nodes[node.parentId];
  }
  return path;
}

export function childrenOf(tree: CheckpointTree, id: string) {
  return Object.values(tree.nodes)
    .filter((n) => n.parentId === id)
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id, undefined, { numeric: true }));
}

/**
 * Frees storage by dropping the oldest checkpoint that isn't the root or on the active checkpoint's path.
 * Its children move up to its parent, so later branches survive. Returns false when nothing can go.
 */
export function pruneOldest(tree: CheckpointTree) {
  const keep = new Set(pathToRoot(tree, tree.activeId));
  keep.add(tree.rootId);
  let oldest: CheckpointNode | undefined;
  for (const n of Object.values(tree.nodes)) {
    if (keep.has(n.id)) continue;
    if (!oldest || n.createdAt < oldest.createdAt) oldest = n;
  }
  if (!oldest) return false;
  for (const child of childrenOf(tree, oldest.id)) child.parentId = oldest.parentId;
  delete tree.nodes[oldest.id];
  return true;
}

/**
 * Grid position for drawing the tree top-down: `row` is depth, `column` keeps the first-born child under its
 * parent (the trunk stays straight) and pushes each later branch one column right of everything before it.
 */
export function layoutTree(tree: CheckpointTree) {
  const positions: Record<string, { row: number; column: number }> = {};
  let nextColumn = 0;
  function place(id: string, row: number) {
    const children = childrenOf(tree, id);
    if (children.length === 0) {
      positions[id] = { row, column: nextColumn++ };
      return;
    }
    for (const child of children) place(child.id, row + 1);
    positions[id] = { row, column: positions[children[0].id].column };
  }
  place(tree.rootId, 0);
  return { positions, columns: nextColumn, rows: Math.max(...Object.values(positions).map((p) => p.row)) + 1 };
}
