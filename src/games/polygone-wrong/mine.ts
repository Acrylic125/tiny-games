import type { SystemFactory } from "./context";
import { cellToWorld } from "./hex";
import { registerInteractions, type Interaction } from "./interactions";
import type { MineId } from "./state";
import { spotNear } from "./walkable";
import { generateMine } from "./worldgen";

/**
 * Mine entrances lead to a separate cave scene (generated on first entry); the cave's exit leads back out to
 * just in front of the entrance. Switching sets both `state.scene` (what the view shows) and the player's
 * scene, then emits `scene:changed` so the camera snaps instead of gliding across the world.
 */
export const createMines: SystemFactory = (ctx) => {
  function enter(id: MineId) {
    const { state } = ctx;
    const mine = state.mines[id];
    if (!mine) return;
    generateMine(state, id);
    state.scene = id;
    state.player.scene = id;
    state.player.pos = spotNear(state, id, mine.exit, { x: 0, z: 0 });
    state.player.facing = 0;
    ctx.events.emit("scene:changed", { scene: id });
  }

  function leave(id: MineId) {
    const { state } = ctx;
    const mine = state.mines[id];
    state.scene = "overworld";
    state.player.scene = "overworld";
    // Entrances face +z, so the player steps out in front of the door.
    if (mine) {
      const door = cellToWorld(mine.entrance);
      state.player.pos = spotNear(state, "overworld", mine.entrance, { x: door.x, z: door.z + 10 });
    }
    state.player.facing = 0;
    ctx.events.emit("scene:changed", { scene: "overworld" });
  }

  const off = registerInteractions(() => {
    const { state } = ctx;
    const scene = state.player.scene;
    const out: Interaction[] = [];
    if (scene === "overworld") {
      for (const r of Object.values(state.resources)) {
        const mine = r.mine;
        if (r.type !== "mine-entrance" || r.scene !== "overworld" || !mine) continue;
        out.push({ id: r.id, label: "Enter Mine", pos: cellToWorld(r.cell), enabled: true, run: () => enter(mine) });
      }
      return out;
    }
    const mine = state.mines[scene];
    if (mine) {
      out.push({ id: `exit:${scene}`, label: "Leave Mine", pos: cellToWorld(mine.exit), enabled: true, run: () => leave(scene) });
    }
    return out;
  });

  return {
    update() {},
    dispose: off,
  };
};
