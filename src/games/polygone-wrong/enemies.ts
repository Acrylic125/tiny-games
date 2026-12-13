import { damageBuild } from "./builds";
import type { SystemFactory } from "./context";
import { cellToPlot, cellToWorld, distance, key, neighbours, plotCentreWorld, spiral, worldDistanceInCells, worldToCell, type Axial, type World } from "./hex";
import { spawnWave, waveIndex, waveSize } from "./spawning";
import { ENEMIES, PLAYER, type EnemyState, type GameState } from "./state";
import { chooseTarget, findPath, targetCells } from "./targeting";
import { walkMap } from "./walkable";
import { random } from "./worldgen";

/** World units per cell step; speeds in the tables are cells per second. */
const CELL = Math.sqrt(3);
/** Seconds between re-choosing a target and re-routing. Staggered per enemy. */
const REPATH = 0.5;
/** An enemy hits a build when within this many cells of one of its cells (neighbouring centres are 1 apart). */
const BUILD_REACH = 1.15;
const PLAYER_REACH = 0.8;
/** Enemies push apart when closer than this (cells), so a pack doesn't collapse into one model. */
const PERSONAL_SPACE = 0.55;

export const FLEE = {
  /** At dawn every enemy runs from the base and vanishes after this long. */
  dawnSeconds: 3,
  /** A Dweller with carrots runs at most this long before vanishing, sooner once it is off the claimed area. */
  stolenSeconds: 8,
  /** Shrink-out time once an enemy has escaped; the view scales models down over it. */
  fadeSeconds: 0.4,
};

type Route = { path: Axial[]; attack: string | null; repath: number };

function baseCentre(state: GameState): World {
  const claimed = Object.values(state.plots).filter((p) => p.claimed);
  if (claimed.length === 0) return { x: 0, z: 0 };
  const centres = claimed.map((p) => plotCentreWorld(p.coord));
  return {
    x: centres.reduce((s, c) => s + c.x, 0) / centres.length,
    z: centres.reduce((s, c) => s + c.z, 0) / centres.length,
  };
}

/** Off the claimed plots and the ring around them. */
function escaped(state: GameState, pos: World) {
  const plot = cellToPlot(worldToCell(pos.x, pos.z)).plot;
  if (state.plots[key(plot)]?.claimed) return false;
  return !neighbours(plot).some((n) => state.plots[key(n)]?.claimed);
}

/** Moves `e` toward `to` by up to `step` world units; returns true on arrival. */
function moveToward(e: EnemyState, to: World, step: number) {
  const dx = to.x - e.pos.x;
  const dz = to.z - e.pos.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-4) return true;
  e.facing = Math.atan2(dx, dz);
  const s = Math.min(step, d);
  e.pos.x += (dx / d) * s;
  e.pos.z += (dz / d) * s;
  return s === d;
}

function face(e: EnemyState, at: World) {
  e.facing = Math.atan2(at.x - e.pos.x, at.z - e.pos.z);
}

/**
 * Night spawning and enemy AI. Goblins and Wolves pick the best-scoring target (`targeting.ts`), walk the A*
 * route, attack whatever build blocks it, and hit the target when adjacent. Dwellers raid carrot farms that
 * hold stored carrots and run off with them. At dawn everything flees and despawns.
 * Turrets kill enemies (removing them from state); this system skips any at 0 hp.
 */
export const createEnemies: SystemFactory = (ctx) => {
  const routes = new Map<string, Route>();
  const currentWave = () => {
    const { time } = ctx.state;
    if (time.phase === "night") return waveIndex(time.phaseTime);
    return -1;
  };
  let lastWave = currentWave();

  const offDawn = ctx.events.on("day:dawn", () => {
    for (const e of Object.values(ctx.state.enemies)) {
      e.mode = "flee";
      e.timer = FLEE.dawnSeconds;
    }
  });
  const offDusk = ctx.events.on("day:dusk", () => {
    lastWave = -1;
  });
  const offReplaced = ctx.events.on("state:replaced", () => {
    routes.clear();
    lastWave = currentWave();
  });

  function flee(state: GameState, e: EnemyState, dt: number, home: World) {
    const def = ENEMIES[e.type];
    const awayX = e.pos.x - home.x;
    const awayZ = e.pos.z - home.z;
    const d = Math.hypot(awayX, awayZ) || 1;
    // Running scared: straight out, through anything, rather than routing.
    moveToward(e, { x: e.pos.x + awayX / d, z: e.pos.z + awayZ / d }, def.speed * PLAYER.speed * CELL * dt);
    if (escaped(state, e.pos)) e.timer = Math.min(e.timer, FLEE.fadeSeconds);
    e.timer -= dt;
    if (e.timer <= 0) {
      delete state.enemies[e.id];
      routes.delete(e.id);
    }
  }

  return {
    update(dt) {
      const state = ctx.state;
      const { time } = state;

      if (time.phase === "night") {
        const wave = waveIndex(time.phaseTime);
        if (wave > lastWave) {
          lastWave = wave;
          spawnWave(state, waveSize(time.day));
        }
      }

      const enemies = Object.values(state.enemies);
      if (enemies.length === 0) return;
      const grid = walkMap(state, "overworld");
      const home = baseCentre(state);

      for (const e of enemies) {
        if (e.hp <= 0) continue;
        if (e.mode === "flee") {
          flee(state, e, dt, home);
          continue;
        }
        const def = ENEMIES[e.type];
        const cell = worldToCell(e.pos.x, e.pos.z);
        let route = routes.get(e.id);
        if (!route) {
          // Stagger re-routing so a whole wave doesn't run A* on the same frame.
          route = { path: [], attack: null, repath: random(state.rng) * REPATH };
          routes.set(e.id, route);
        }

        route.repath -= dt;
        const attackGone = route.attack !== null && targetCells(state, route.attack) === null;
        if (route.repath <= 0 || attackGone) {
          route.repath = REPATH;
          route.path = [];
          route.attack = null;
          if (def.stealsCarrots) {
            routeDweller(state, grid, e, cell, route);
          } else {
            const previous = e.target;
            e.target = chooseTarget(state, cell);
            const goals = e.target ? targetCells(state, e.target) : null;
            if (e.target && goals) {
              const found = findPath(state, grid, cell, goals, true);
              route.path = found?.path ?? [];
              route.attack = found?.blocker ?? e.target;
            }
            const acquired = e.target !== null && (previous === null || targetCells(state, previous) === null);
            if (acquired && def.lungeSeconds > 0) {
              e.mode = "lunge";
              e.timer = def.lungeSeconds;
            }
          }
        }

        if (e.mode === "lunge") {
          e.timer -= dt;
          if (e.timer <= 0) e.mode = "seek";
        }
        let speed = def.speed * PLAYER.speed * CELL;
        if (e.mode === "lunge") speed *= def.lungeSpeed;
        const step = speed * dt;

        // In reach of what it's after?
        const attackCells = route.attack ? targetCells(state, route.attack) : null;
        if (route.attack && attackCells) {
          const inReach =
            route.attack === "player"
              ? worldDistanceInCells(e.pos, state.player.pos) <= PLAYER_REACH
              : attackCells.some((c) => worldDistanceInCells(e.pos, cellToWorld(c)) <= BUILD_REACH);
          if (inReach) {
            if (def.stealsCarrots) {
              const farm = state.builds[route.attack];
              if (farm.stored <= 0) {
                // The player collected first; look for another farm.
                route.repath = 0;
                continue;
              }
              e.carrying = farm.stored;
              farm.stored = 0;
              e.mode = "flee";
              e.timer = FLEE.stolenSeconds;
              routes.delete(e.id);
              continue;
            }
            if (e.mode !== "lunge") e.mode = "attack";
            if (route.attack === "player") {
              face(e, state.player.pos);
              state.player.health = Math.max(0, state.player.health - def.dps * dt);
            } else {
              face(e, cellToWorld(attackCells[0]));
              damageBuild(state, ctx.events, route.attack, def.dps * dt);
            }
            continue;
          }
          if (e.mode === "attack") e.mode = "seek";
        }

        // Drop the route up to the cell it's in, so it heads on to the next one rather than back to the last.
        const at = route.path.findIndex((c) => distance(c, cell) === 0);
        if (at >= 0) route.path.splice(0, at + 1);
        const next = route.path.at(0);
        const attackKeys = new Set((attackCells ?? []).map(key));
        if (route.attack === "player" && route.path.length <= 1) {
          moveToward(e, state.player.pos, step);
        } else if (next && attackKeys.has(key(next))) {
          // Next to it but still out of reach (cut a corner): settle into this cell's centre.
          moveToward(e, cellToWorld(cell), step);
        } else if (next) {
          if (moveToward(e, cellToWorld(next), step)) route.path.shift();
        } else if (attackCells) {
          // No route (A* gave up): head straight for it.
          moveToward(e, cellToWorld(attackCells[0]), step);
        }
      }

      separate(state);
    },
    dispose() {
      offDawn();
      offDusk();
      offReplaced();
    },
  };
};

/**
 * Dwellers go for the nearest farm with stored carrots, never through builds (they can't break them). With
 * nothing to steal they skulk about on unclaimed land near where they are.
 */
function routeDweller(state: GameState, grid: ReturnType<typeof walkMap>, e: EnemyState, cell: Axial, route: Route) {
  const farms = Object.values(state.builds)
    .filter((b) => b.type === "carrot-farm" && b.stored > 0)
    .map((b) => ({ id: b.id, cells: targetCells(state, b.id) ?? [] }))
    .sort((a, b) => Math.min(...a.cells.map((c) => distance(c, cell))) - Math.min(...b.cells.map((c) => distance(c, cell))));
  for (const farm of farms) {
    const found = findPath(state, grid, cell, farm.cells, false);
    if (!found) continue;
    e.target = farm.id;
    route.path = found.path;
    route.attack = farm.id;
    return;
  }
  e.target = null;
  // Keep the current skulk destination until reached, then pick another.
  route.repath = 2 + random(state.rng) * 2;
  const options = spiral(cell, 3).filter((c) => {
    if (distance(c, cell) < 2 || !grid.cellFree(c)) return false;
    return !state.plots[key(cellToPlot(c).plot)]?.claimed;
  });
  if (options.length === 0) return;
  const goal = options[Math.floor(random(state.rng) * options.length)];
  route.path = findPath(state, grid, cell, [goal], false)?.path ?? [];
}

function separate(state: GameState) {
  const list = Object.values(state.enemies).filter((e) => e.mode !== "flee");
  const min = PERSONAL_SPACE * CELL;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i].pos;
      const b = list[j].pos;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d >= min || d < 1e-4) continue;
      const push = (min - d) / 2 / d;
      a.x -= dx * push;
      a.z -= dz * push;
      b.x += dx * push;
      b.z += dz * push;
    }
  }
}
