import { distance, key, neighbours, worldToCell, type Axial } from "./hex";
import { BUILDS, PLAYER, buildCells, type GameState } from "./state";
import { walkMap } from "./walkable";

/**
 * Enemy target choice and routing. Pure functions over `GameState`, so node tests cover them.
 *
 * Score = priority / (1 + cells / DISTANCE_FALLOFF): a target's pull halves at DISTANCE_FALLOFF cells, so a
 * nearby player (priority 2) can outrank a far house (4), while a turret (5) wins at equal range.
 *
 * Routing is A* over overworld cells. Resources and the sea are impassable (they have no health). Builds are
 * passable at BREAK_COST extra steps each: an enemy walks around a wall when the detour is short, and
 * otherwise its route runs through the wall, which becomes the build it attacks first (the spec's "blocked
 * by an object with health").
 */

export const DISTANCE_FALLOFF = 4;
export const BREAK_COST = 8;
/** Caps A* work per call; beyond this the target is treated as unreachable. */
const MAX_EXPANSIONS = 4000;

export function targetScore(priority: number, cells: number) {
  return priority / (1 + cells / DISTANCE_FALLOFF);
}

/** The cells an enemy must stand next to in order to hit `id` ("player" or a build id), or null if it is gone. */
export function targetCells(state: GameState, id: string) {
  if (id === "player") {
    const p = state.player;
    if (p.scene !== "overworld" || p.health <= 0) return null;
    return [worldToCell(p.pos.x, p.pos.z)];
  }
  const build = state.builds[id];
  if (!build) return null;
  return buildCells(build);
}

function nearest(from: Axial, cells: readonly Axial[]) {
  return Math.min(...cells.map((c) => distance(from, c)));
}

/**
 * Highest-scoring build or player from `from`, or null when there is nothing to attack. `playerBias` scales the
 * player's priority (`ENEMIES.playerBias`; 0 never picks the player).
 */
export function chooseTarget(state: GameState, from: Axial, playerBias = 1) {
  let best: string | null = null;
  let bestScore = 0;
  for (const b of Object.values(state.builds)) {
    const score = targetScore(BUILDS[b.type].priority, nearest(from, buildCells(b)));
    if (score > bestScore) {
      best = b.id;
      bestScore = score;
    }
  }
  const playerCells = targetCells(state, "player");
  if (playerBias > 0 && playerCells && targetScore(PLAYER.priority * playerBias, nearest(from, playerCells)) > bestScore) {
    best = "player";
  }
  return best;
}

/**
 * `grid` is `walkMap(state, "overworld")`, built once per frame and shared by every enemy.
 * Cheapest route from `from` into any of `goals`. With `canBreak` false, builds are walls (Dwellers can't
 * hurt anything). Returns the cells from `from` to the reached goal, plus the first non-goal build on the
 * way, which is what the enemy has to break first; null when no route exists.
 * `options.breakCost` overrides BREAK_COST (Brutes smash rather than detour); `options.tunnel` passes under
 * builds at no extra cost and never reports a blocker (Burrowers).
 */
export function findPath(
  state: GameState,
  grid: ReturnType<typeof walkMap>,
  from: Axial,
  goals: readonly Axial[],
  canBreak: boolean,
  options: { breakCost?: number; tunnel?: boolean } = {},
) {
  const breakCost = options.breakCost ?? BREAK_COST;
  const goalKeys = new Set(goals.map(key));
  const start = key(from);
  const g = new Map<string, number>([[start, 0]]);
  const came = new Map<string, Axial>();
  const closed = new Set<string>();
  // Step costs are whole numbers, so a bucket queue indexed by f replaces a heap.
  const buckets: Axial[][] = [];
  const push = (c: Axial, f: number) => {
    (buckets[f] ??= []).push(c);
  };
  push(from, nearest(from, goals));

  let reached: Axial | null = null;
  let expansions = 0;
  for (let f = 0; f < buckets.length && !reached; f++) {
    const bucket = buckets[f];
    while (bucket?.length && !reached) {
      const c = bucket.pop();
      if (!c) break;
      const k = key(c);
      if (closed.has(k)) continue;
      closed.add(k);
      if (goalKeys.has(k)) {
        reached = c;
        break;
      }
      if (++expansions > MAX_EXPANSIONS) return null;
      for (const n of neighbours(c)) {
        const nk = key(n);
        if (closed.has(nk)) continue;
        let step = 1;
        if (!goalKeys.has(nk)) {
          const occupant = grid.occupied.get(nk);
          if (occupant) {
            if (!canBreak || !state.builds[occupant]) continue;
            if (!options.tunnel) step += breakCost;
          } else if (!grid.cellFree(n)) {
            continue;
          }
        }
        const cost = (g.get(k) ?? 0) + step;
        if (cost >= (g.get(nk) ?? Infinity)) continue;
        g.set(nk, cost);
        came.set(nk, c);
        // Can be below the current bucket only if the heuristic were inconsistent; hex distance is consistent.
        push(n, cost + nearest(n, goals));
      }
    }
  }
  if (!reached) return null;

  const path = [reached];
  for (let c = came.get(key(reached)); c; c = came.get(key(c))) path.unshift(c);
  let blocker: string | null = null;
  if (options.tunnel) return { path, blocker };
  for (const c of path.slice(1)) {
    const occupant = grid.occupied.get(key(c));
    if (occupant && !goalKeys.has(key(c)) && state.builds[occupant]) {
      blocker = occupant;
      break;
    }
  }
  return { path, blocker };
}
