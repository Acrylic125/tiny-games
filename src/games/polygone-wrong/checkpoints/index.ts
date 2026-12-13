import type { GameCtx, SystemFactory } from "../context";
import type { GameState } from "../state";
import { createWorld } from "../worldgen";
import { SaveSchema, type Save } from "./schema";
import { addChild, createTree, pruneOldest, type CheckpointTree } from "./tree";
import { createCheckpointUI } from "./ui";

/** Bump the suffix when `GameState` changes shape incompatibly; old saves are then ignored, not migrated. */
const STORAGE_KEY = "polygone-wrong:save:v1";
const AUTOSAVE_MS = 10_000;

function readSave() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = SaveSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      console.warn("PolyGone Wrong: ignoring an unreadable save", parsed.error);
      return null;
    }
    return parsed.data;
  } catch (err) {
    console.warn("PolyGone Wrong: could not read the save", err);
    return null;
  }
}

function writeSave(save: Save) {
  for (;;) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
      return;
    } catch (err) {
      const full = err instanceof DOMException && err.name === "QuotaExceededError";
      if (full && pruneOldest(save.tree)) continue;
      console.warn("PolyGone Wrong: could not save", err);
      return;
    }
  }
}

function snapCamera(ctx: GameCtx) {
  ctx.rig.focus.set(ctx.state.player.pos.x, 0, ctx.state.player.pos.z);
  ctx.rig.snap();
}

/**
 * Snapshots `ctx.state` into the checkpoint tree at each dawn, autosaves the tree and the live run to
 * localStorage, and on player death / house destruction pauses the game behind the "Run lost" modal.
 * Restoring swaps `ctx.state` for a clone of the snapshot and emits `state:replaced`.
 *
 * Debug (`?debug` in the URL): Shift+N forces dawn, Shift+K kills the player, Shift+H destroys the house.
 */
export const createCheckpoints: SystemFactory = (ctx) => {
  let tree: CheckpointTree;
  /** Loss reason while the run-lost modal is up. */
  let lost: string | null = null;
  /** `ctx.paused` from before the viewer opened, so closing it doesn't unpause someone else's pause. */
  let pausedBefore = false;

  const saved = readSave();
  if (saved) {
    tree = saved.tree;
    lost = saved.lost;
    ctx.state = saved.live;
    ctx.events.emit("state:replaced", { reason: "restore" });
    snapCamera(ctx);
  } else {
    tree = createTree(ctx.state, Date.now());
  }

  const persist = () => writeSave({ tree, live: ctx.state, lost });

  function replaceState(next: GameState, reason: "restore" | "new-game") {
    ctx.state = next;
    lost = null;
    ui.close();
    ctx.paused = false;
    ctx.events.emit("state:replaced", { reason });
    snapCamera(ctx);
    persist();
  }

  const ui = createCheckpointUI(ctx.overlay, {
    open() {
      if (ui.open) return;
      pausedBefore = ctx.paused;
      ctx.paused = true;
      ui.show(tree, lost);
    },
    close() {
      if (lost !== null) return;
      ui.close();
      ctx.paused = pausedBefore;
    },
    restore(id) {
      tree.activeId = id;
      replaceState(structuredClone(tree.nodes[id].state), "restore");
    },
    newGame() {
      const state = createWorld(Math.floor(Math.random() * 2 ** 31));
      tree = createTree(state, Date.now());
      replaceState(state, "new-game");
    },
  });

  function lose(reason: string) {
    if (lost !== null) return;
    lost = reason;
    ctx.paused = true;
    persist();
    ui.show(tree, lost);
  }

  if (lost !== null) {
    ctx.paused = true;
    ui.show(tree, lost);
  }

  const offs = [
    ctx.events.on("day:dawn", () => {
      if (lost !== null) return;
      const node = addChild(tree, tree.activeId, ctx.state, Date.now());
      persist();
      ui.toast(`Checkpoint saved · ${node.label}`);
    }),
    ctx.events.on("player:died", ({ cause }) => lose(`You died (${cause}).`)),
    ctx.events.on("house:destroyed", () => lose("Your house was destroyed.")),
  ];

  const autosave = window.setInterval(persist, AUTOSAVE_MS);
  window.addEventListener("pagehide", persist);

  const debug = new URLSearchParams(location.search).has("debug");
  const onDebugKey = (e: KeyboardEvent) => {
    if (!e.shiftKey) return;
    if (e.code === "KeyN" && !ctx.paused) {
      const time = ctx.state.time;
      time.day++;
      time.phase = "day";
      time.phaseTime = 0;
      ctx.events.emit("day:dawn", { day: time.day });
    }
    if (e.code === "KeyK") ctx.events.emit("player:died", { cause: "debug" });
    if (e.code === "KeyH") ctx.events.emit("house:destroyed", { id: "debug" });
  };
  if (debug) window.addEventListener("keydown", onDebugKey);

  return {
    update() {},
    dispose() {
      persist();
      for (const off of offs) off();
      window.clearInterval(autosave);
      window.removeEventListener("pagehide", persist);
      window.removeEventListener("keydown", onDebugKey);
      ui.dispose();
    },
  };
};
