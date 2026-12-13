import { PLOT_RADIUS, cellToPlot, cellToWorld, distance, key, neighbours, worldToCell, type Axial, type World } from "./hex";
import { occupiedCells, type GameState, type SceneId } from "./state";

/** Player body radius in world units (a cell is √3 across), small enough to pass between two blockers. */
export const BODY_RADIUS = 0.32;

/** Sample points around the body: centre plus a ring, enough to stop the body clipping into a hex corner. */
const RING = Array.from({ length: 8 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 4), z: Math.sin((i * Math.PI) / 4) }));

/** Everything that decides whether a cell can be stood on in one scene. Build it once per frame. */
export function walkMap(state: GameState, scene: SceneId) {
  const occupied = occupiedCells(state, scene);
  const mine = scene === "overworld" ? null : state.mines[scene];
  if (mine) occupied.set(key(mine.exit), `exit:${scene}`);
  return {
    occupied,
    cellFree(c: Axial) {
      if (occupied.has(key(c))) return false;
      // Mines are a single plot around (0,0); the overworld ends where generation has not reached yet.
      if (mine) return distance(c, { q: 0, r: 0 }) <= PLOT_RADIUS;
      return state.plots[key(cellToPlot(c).plot)] !== undefined;
    },
    canStand(p: World) {
      if (!this.cellFree(worldToCell(p.x, p.z))) return false;
      return RING.every((d) => this.cellFree(worldToCell(p.x + d.x * BODY_RADIUS, p.z + d.z * BODY_RADIUS)));
    },
  };
}

/**
 * Where to put the player beside `cell` (a mine entrance or exit): a step from it toward `toward` when that is
 * clear, otherwise the free neighbour nearest `toward`.
 */
export function spotNear(state: GameState, scene: SceneId, cell: Axial, toward: World): World {
  const map = walkMap(state, scene);
  const centre = cellToWorld(cell);
  const length = Math.hypot(toward.x - centre.x, toward.z - centre.z) || 1;
  const step = { x: centre.x + ((toward.x - centre.x) / length) * 1.55, z: centre.z + ((toward.z - centre.z) / length) * 1.55 };
  if (map.canStand(step)) return step;
  const options = neighbours(cell)
    .map(cellToWorld)
    .filter((w) => map.canStand(w))
    .sort((a, b) => Math.hypot(a.x - toward.x, a.z - toward.z) - Math.hypot(b.x - toward.x, b.z - toward.z));
  return options[0] ?? step;
}
