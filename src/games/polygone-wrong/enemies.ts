import { damageBuild } from "./builds";
import type { SystemFactory } from "./context";
import type { Events } from "./events";
import { cellToPlot, cellToWorld, distance, key, neighbours, plotCentreWorld, spiral, worldDistanceInCells, worldToCell, type Axial, type World } from "./hex";
import { addItem } from "./inventory";
import { lastWave, planWave, spawnPlan, waveIndex, waveTime, SPAWN } from "./spawning";
import { ENEMIES, PLAYER, newId, type EnemyState, type EnemyType, type GameState, type ItemId } from "./state";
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
  /** At dawn every enemy retreats along a route out of the base and vanishes after at most this long. */
  dawnSeconds: 8,
  /** A Dweller with carrots runs at most this long before vanishing, sooner once it is off the claimed area. */
  stolenSeconds: 8,
  /** Shrink-out time once an enemy has escaped; the view scales models down over it. */
  fadeSeconds: 0.4,
  /** Cells away from the base centre a retreat heads for. */
  distance: 10,
};

/** Hunting the player when they are out at night. */
export const CHASE = {
  /** An enemy that likes the player (`playerBias` > 0) locks on when they come this close on unclaimed land. */
  aggroRadius: 5,
  /** …and keeps chasing until they get this far away (or die / go underground). */
  leash: 9,
};

/** Bomber blasts hurt the player for this share of `burst` when caught in the radius. */
export const BLAST = { playerShare: 0.5 };

export const LOOT = {
  /** Seconds a drop lies on the ground before vanishing. */
  ttl: 150,
  /** Cells: picked up within this, pulled toward the player within `magnet`. */
  pickupRadius: 0.7,
  magnet: 2.5,
  /** Cells per second the magnet pull moves a drop. */
  magnetSpeed: 6,
  /** Drops land up to this many cells from the body. */
  scatter: 0.5,
};

type Route = { path: Axial[]; attack: string | null; repath: number; retreat: boolean };

function baseCentre(state: GameState): World {
  const claimed = Object.values(state.plots).filter((p) => p.claimed);
  if (claimed.length === 0) return { x: 0, z: 0 };
  const centres = claimed.map((p) => plotCentreWorld(p.coord));
  return {
    x: centres.reduce((s, c) => s + c.x, 0) / centres.length,
    z: centres.reduce((s, c) => s + c.z, 0) / centres.length,
  };
}

function onClaimedLand(state: GameState, pos: World) {
  return state.plots[key(cellToPlot(worldToCell(pos.x, pos.z)).plot)]?.claimed === true;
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

function playerHuntable(state: GameState) {
  const p = state.player;
  return p.scene === "overworld" && p.health > 0;
}

/**
 * The first thing a straight shot from `from` to `to` runs into: a build id, `"cover"` for a resource (trees,
 * rocks soak shots harmlessly), or null when the line is clear. Cells at both ends are skipped except a build
 * the shot is aimed at (so a spitter can't hide behind its own cell, and a target build is hit, not skipped).
 */
export function lineHit(state: GameState, from: World, to: World, aimedAt: string | null) {
  const occupied = walkMap(state, "overworld").occupied;
  const start = key(worldToCell(from.x, from.z));
  const steps = Math.max(1, Math.ceil(worldDistanceInCells(from, to) * 4));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const c = worldToCell(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t);
    const k = key(c);
    if (k === start) continue;
    const occupant = occupied.get(k);
    if (!occupant) continue;
    if (state.builds[occupant]) return occupant;
    if (occupant !== aimedAt) return "cover";
  }
  return null;
}

/** Rolls `type`'s loot table (plus anything it carried) onto the ground at `pos`. Returns the new drops. */
export function dropLoot(state: GameState, type: EnemyType, pos: World, carrying = 0) {
  const rolled: { item: ItemId; amount: number }[] = [];
  for (const entry of ENEMIES[type].loot) {
    if (random(state.rng) < entry.chance) rolled.push({ item: entry.item, amount: entry.amount });
  }
  // A Dweller killed on the way out gives the stolen carrots back.
  if (carrying > 0) rolled.push({ item: "carrot", amount: carrying });
  return rolled.map(({ item, amount }) => {
    const id = newId(state, "drop");
    const angle = random(state.rng) * Math.PI * 2;
    const r = random(state.rng) * LOOT.scatter * CELL;
    const drop = { id, item, amount, pos: { x: pos.x + Math.cos(angle) * r, z: pos.z + Math.sin(angle) * r }, ttl: LOOT.ttl };
    state.night.drops[id] = drop;
    return drop;
  });
}

/** Ages drops, pulls nearby ones to the player and banks any they reach. Returns the drops collected. */
export function tickDrops(state: GameState, dt: number) {
  const collected = [];
  const p = state.player;
  const canCollect = p.scene === "overworld" && p.health > 0;
  for (const d of Object.values(state.night.drops)) {
    d.ttl -= dt;
    if (d.ttl <= 0) {
      delete state.night.drops[d.id];
      continue;
    }
    if (!canCollect) continue;
    const gap = worldDistanceInCells(d.pos, p.pos);
    if (gap <= LOOT.pickupRadius) {
      addItem(p, d.item, d.amount);
      delete state.night.drops[d.id];
      collected.push(d);
    } else if (gap <= LOOT.magnet) {
      const step = Math.min(1, (LOOT.magnetSpeed * dt) / gap);
      d.pos.x += (p.pos.x - d.pos.x) * step;
      d.pos.z += (p.pos.z - d.pos.z) * step;
    }
  }
  return collected;
}

/**
 * A Bomber's blast: `burst` to every build with a cell within `range` (× `wallBonus` on walls), a share of it to
 * the player if caught. The bomber is consumed (no `enemy:killed`, so no loot).
 */
export function explode(state: GameState, events: Events, e: EnemyState) {
  const def = ENEMIES[e.type];
  for (const b of Object.values(state.builds)) {
    const near = (targetCells(state, b.id) ?? []).some((c) => worldDistanceInCells(e.pos, cellToWorld(c)) <= def.range);
    if (near) damageBuild(state, events, b.id, def.burst * (b.type === "wall" ? def.wallBonus : 1));
  }
  if (playerHuntable(state) && worldDistanceInCells(e.pos, state.player.pos) <= def.range) {
    state.player.health = Math.max(0, state.player.health - def.burst * BLAST.playerShare);
  }
  delete state.enemies[e.id];
  events.emit("enemy:exploded", { id: e.id, pos: { ...e.pos }, radius: def.range });
}

/** Shamans' heal pulse: `burst` hp to every other hurt, non-fleeing enemy within `range`. Returns who healed. */
export function healPulse(state: GameState, e: EnemyState) {
  const def = ENEMIES[e.type];
  const healed: string[] = [];
  for (const other of Object.values(state.enemies)) {
    if (other.id === e.id || other.mode === "flee" || other.hp <= 0) continue;
    const max = ENEMIES[other.type].hp;
    if (other.hp >= max || worldDistanceInCells(e.pos, other.pos) > def.range) continue;
    other.hp = Math.min(max, other.hp + def.burst);
    healed.push(other.id);
  }
  return healed;
}

/**
 * Night spawning and enemy AI.
 *
 * Waves: planned `SPAWN.telegraph` s ahead into `state.night.plan` (the board marks their fronts, `night:horn`),
 * spawned on time (`wave:spawned`, `boss:spawned`). Dusk sounds the horn; dawn sends everything home along a
 * route that walks round builds and rocks.
 *
 * Per type (`ENEMIES.role` / `move`): melee units pick the best-scoring target (`targeting.ts`), walk the A*
 * route, attack whatever build blocks it (Brutes favour smashing, Burrowers pass under builds, Bats fly
 * straight). Spitters stop at `range` and shoot; the first build on the line takes it. Bombers arm a fuse next
 * to a build and blast everything around. Shamans trail allies and heal them. Dwellers raid stocked farms.
 * Enemies that like the player lock on when the player is out on unclaimed land (`CHASE`, `player:chased`).
 *
 * Kills by anything (turrets, traps) emit `enemy:killed`; this system rolls their loot into
 * `state.night.drops`, which the player collects by walking over (pulled in from `LOOT.magnet` cells).
 */
export const createEnemies: SystemFactory = (ctx) => {
  const routes = new Map<string, Route>();
  /** Last known type/position of each enemy, since a killer deletes it before emitting `enemy:killed`. */
  const known = new Map<string, { type: EnemyType; pos: World; carrying: number }>();
  const currentWave = () => {
    const { time } = ctx.state;
    if (time.phase === "night") return waveIndex(time.phaseTime);
    return -1;
  };
  let landed = currentWave();
  let chasers = 0;

  function remember(state: GameState) {
    known.clear();
    for (const e of Object.values(state.enemies)) known.set(e.id, { type: e.type, pos: { ...e.pos }, carrying: e.carrying });
  }

  const offDawn = ctx.events.on("day:dawn", () => {
    ctx.state.night.plan = null;
    for (const e of Object.values(ctx.state.enemies)) {
      e.mode = "flee";
      e.timer = FLEE.dawnSeconds;
      routes.delete(e.id);
    }
  });
  const offDusk = ctx.events.on("day:dusk", ({ day }) => {
    landed = -1;
    ctx.state.night.plan = null;
    ctx.events.emit("night:horn", { kind: "dusk", day, seconds: SPAWN.firstWave });
  });
  const offKilled = ctx.events.on("enemy:killed", ({ id }) => {
    const last = known.get(id);
    if (!last) return;
    known.delete(id);
    routes.delete(id);
    for (const d of dropLoot(ctx.state, last.type, last.pos, last.carrying)) {
      ctx.events.emit("loot:dropped", { id: d.id, item: d.item, amount: d.amount, pos: { ...d.pos } });
    }
    if (ENEMIES[last.type].boss) ctx.events.emit("boss:defeated", { id, type: last.type });
  });
  const offReplaced = ctx.events.on("state:replaced", () => {
    routes.clear();
    remember(ctx.state);
    landed = currentWave();
  });
  remember(ctx.state);

  function waves(state: GameState) {
    const { time, night } = state;
    if (time.phase !== "night") return;
    const day = time.day;
    const next = landed + 1;
    const planned = night.plan?.day === day && night.plan.wave === next;
    if (next <= lastWave() && !planned && time.phaseTime >= waveTime(next) - SPAWN.telegraph) {
      night.plan = planWave(state, day, next);
      const boss = night.plan.spawns.some((s) => ENEMIES[s.type].boss);
      const seconds = Math.max(0, waveTime(next) - time.phaseTime);
      ctx.events.emit("night:horn", { kind: boss ? "boss" : "wave", day, seconds });
    }
    const wave = waveIndex(time.phaseTime);
    if (wave <= landed) return;
    landed = wave;
    const plan = night.plan?.day === day && night.plan.wave === wave ? night.plan : planWave(state, day, wave);
    night.plan = null;
    const ids = spawnPlan(state, plan);
    ctx.events.emit("wave:spawned", { day, wave, ids });
    for (const id of ids) {
      const e = state.enemies[id];
      if (ENEMIES[e.type].boss) ctx.events.emit("boss:spawned", { id, type: e.type });
    }
  }

  /** Dawn / escape: follow a route away from the base that respects obstacles, then fade out. */
  function flee(state: GameState, grid: ReturnType<typeof walkMap>, e: EnemyState, dt: number, home: World) {
    const def = ENEMIES[e.type];
    const step = def.speed * PLAYER.speed * CELL * dt;
    let route = routes.get(e.id);
    if (!route?.retreat) {
      route = { path: [], attack: null, repath: 0, retreat: true };
      routes.set(e.id, route);
      if (def.move !== "fly") route.path = retreatPath(state, grid, e, home);
    }
    const next = route.path.at(0);
    if (next) {
      if (moveToward(e, cellToWorld(next), step)) route.path.shift();
    } else {
      const awayX = e.pos.x - home.x;
      const awayZ = e.pos.z - home.z;
      const d = Math.hypot(awayX, awayZ) || 1;
      moveToward(e, { x: e.pos.x + awayX / d, z: e.pos.z + awayZ / d }, step);
    }
    if (escaped(state, e.pos) || (def.move !== "fly" && route.path.length === 0)) e.timer = Math.min(e.timer, FLEE.fadeSeconds);
    e.timer -= dt;
    if (e.timer <= 0) {
      delete state.enemies[e.id];
      routes.delete(e.id);
    }
  }

  function pickTarget(state: GameState, e: EnemyState, cell: Axial) {
    const def = ENEMIES[e.type];
    if (def.playerBias > 0 && playerHuntable(state)) {
      const gap = worldDistanceInCells(e.pos, state.player.pos);
      if (e.target === "player" && gap <= CHASE.leash) return "player";
      if (gap <= CHASE.aggroRadius && !onClaimedLand(state, state.player.pos)) return "player";
    }
    return chooseTarget(state, cell, def.playerBias);
  }

  return {
    update(dt) {
      const state = ctx.state;
      waves(state);

      for (const d of tickDrops(state, dt)) {
        ctx.events.emit("loot:collected", { id: d.id, item: d.item, amount: d.amount, pos: { ...d.pos } });
      }

      const enemies = Object.values(state.enemies);
      const grid = walkMap(state, "overworld");
      const home = baseCentre(state);

      for (const e of enemies) {
        if (e.hp <= 0 || !state.enemies[e.id]) continue;
        if (e.mode === "flee") {
          flee(state, grid, e, dt, home);
          continue;
        }
        const def = ENEMIES[e.type];
        e.cooldown = Math.max(0, e.cooldown - dt);
        if (e.mode === "fuse") {
          e.timer -= dt;
          if (e.timer <= 0) {
            explode(state, ctx.events, e);
            routes.delete(e.id);
          }
          continue;
        }
        if (def.role === "heal" && e.cooldown <= 0) {
          e.cooldown = def.cooldown;
          const targets = healPulse(state, e);
          if (targets.length > 0) ctx.events.emit("enemy:healed", { id: e.id, pos: { ...e.pos }, targets });
        }

        const cell = worldToCell(e.pos.x, e.pos.z);
        let route = routes.get(e.id);
        if (!route) {
          // Stagger re-routing so a whole wave doesn't run A* on the same frame.
          route = { path: [], attack: null, repath: random(state.rng) * REPATH, retreat: false };
          routes.set(e.id, route);
        }

        route.repath -= dt;
        const attackGone = route.attack !== null && targetCells(state, route.attack) === null;
        if (route.repath <= 0 || attackGone) {
          route.repath = REPATH;
          route.path = [];
          route.attack = null;
          if (def.role === "steal") {
            routeDweller(state, grid, e, cell, route);
          } else if (def.role === "heal") {
            routeShaman(state, grid, e, cell, route);
          } else {
            const previous = e.target;
            e.target = pickTarget(state, e, cell);
            const goals = e.target ? targetCells(state, e.target) : null;
            if (e.target && goals) {
              if (def.move === "fly") {
                route.attack = e.target;
              } else {
                const found = findPath(state, grid, cell, goals, true, { breakCost: def.breakCost ?? undefined, tunnel: def.move === "tunnel" });
                route.path = found?.path ?? [];
                route.attack = found?.blocker ?? e.target;
              }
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
          const aim = route.attack === "player" ? state.player.pos : nearestWorld(e.pos, attackCells);
          const gap = worldDistanceInCells(e.pos, aim);
          let reach = route.attack === "player" ? PLAYER_REACH : BUILD_REACH;
          if (def.role === "ranged") reach = def.range;
          if (gap <= reach) {
            if (act(state, e, route, aim, dt)) continue;
          } else if (e.mode === "attack") {
            e.mode = "seek";
          }
        }

        // Drop the route up to the cell it's in, so it heads on to the next one rather than back to the last.
        const at = route.path.findIndex((c) => distance(c, cell) === 0);
        if (at >= 0) route.path.splice(0, at + 1);
        const next = route.path.at(0);
        const attackKeys = new Set((attackCells ?? []).map(key));
        if (def.move === "fly" && attackCells) {
          moveToward(e, route.attack === "player" ? state.player.pos : nearestWorld(e.pos, attackCells), step);
        } else if (route.attack === "player" && route.path.length <= 1) {
          moveToward(e, state.player.pos, step);
        } else if (next && attackKeys.has(key(next))) {
          // Next to it but still out of reach (cut a corner): settle into this cell's centre.
          moveToward(e, cellToWorld(cell), step);
        } else if (next) {
          if (moveToward(e, cellToWorld(next), step)) route.path.shift();
        } else if (attackCells && def.move !== "fly") {
          // No route (A* gave up): head straight for it.
          moveToward(e, cellToWorld(attackCells[0]), step);
        }
      }

      separate(state);

      let hunting = 0;
      for (const e of Object.values(state.enemies)) if (e.target === "player" && e.mode !== "flee") hunting++;
      if (hunting !== chasers) {
        chasers = hunting;
        ctx.events.emit("player:chased", { chasers });
      }
      remember(state);
    },
    dispose() {
      offDawn();
      offDusk();
      offKilled();
      offReplaced();
    },
  };

  /** What an enemy in reach of `route.attack` does this frame. Returns true when it stays put. */
  function act(state: GameState, e: EnemyState, route: Route, aim: World, dt: number) {
    const def = ENEMIES[e.type];
    const id = route.attack;
    if (!id) return false;
    if (def.role === "steal") {
      const farm = state.builds[id];
      if (!farm || farm.stored <= 0) {
        // The player collected first; look for another farm.
        route.repath = 0;
        return true;
      }
      e.carrying = farm.stored;
      farm.stored = 0;
      e.mode = "flee";
      e.timer = FLEE.stolenSeconds;
      routes.delete(e.id);
      return true;
    }
    if (def.role === "heal") return false;
    face(e, aim);
    if (def.role === "explode") {
      e.mode = "fuse";
      e.timer = def.cooldown;
      return true;
    }
    if (e.mode !== "lunge") e.mode = "attack";
    if (def.role === "ranged") {
      if (e.cooldown > 0) return true;
      e.cooldown = def.cooldown;
      const hit = lineHit(state, e.pos, aim, id === "player" ? null : id);
      let took: string | null = null;
      if (hit === null && id === "player") {
        state.player.health = Math.max(0, state.player.health - def.burst);
        took = "player";
      } else if (hit !== null && hit !== "cover") {
        damageBuild(state, ctx.events, hit, def.burst * (state.builds[hit]?.type === "wall" ? def.wallBonus : 1));
        took = hit;
      }
      ctx.events.emit("enemy:shot", { id: e.id, from: { ...e.pos }, to: { ...aim }, hit: took });
      return true;
    }
    if (id === "player") {
      state.player.health = Math.max(0, state.player.health - def.dps * dt);
    } else {
      const wall = state.builds[id]?.type === "wall";
      damageBuild(state, ctx.events, id, def.dps * dt * (wall ? def.wallBonus : 1));
    }
    return true;
  }
};

function nearestWorld(from: World, cells: readonly Axial[]) {
  let best = cellToWorld(cells[0]);
  let bestGap = Infinity;
  for (const c of cells) {
    const w = cellToWorld(c);
    const gap = worldDistanceInCells(from, w);
    if (gap < bestGap) {
      best = w;
      bestGap = gap;
    }
  }
  return best;
}

/** A route from `e` to free cells about `FLEE.distance` cells further from `home`, around builds; [] if none. */
function retreatPath(state: GameState, grid: ReturnType<typeof walkMap>, e: EnemyState, home: World) {
  const from = worldToCell(e.pos.x, e.pos.z);
  const awayX = e.pos.x - home.x;
  const awayZ = e.pos.z - home.z;
  const d = Math.hypot(awayX, awayZ) || 1;
  for (const cells of [FLEE.distance, FLEE.distance / 2, 3]) {
    const goal = worldToCell(e.pos.x + (awayX / d) * cells * CELL, e.pos.z + (awayZ / d) * cells * CELL);
    const goals = spiral(goal, 2).filter((c) => grid.cellFree(c));
    if (goals.length === 0) continue;
    const found = findPath(state, grid, from, goals, false);
    if (found) return found.path;
  }
  return [];
}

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
  skulk(state, grid, e, cell, route);
}

function skulk(state: GameState, grid: ReturnType<typeof walkMap>, e: EnemyState, cell: Axial, route: Route) {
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

/** Shamans trail the nearest fighting ally at a couple of cells, never through builds; alone, they skulk. */
function routeShaman(state: GameState, grid: ReturnType<typeof walkMap>, e: EnemyState, cell: Axial, route: Route) {
  let ally: EnemyState | null = null;
  let best = Infinity;
  for (const other of Object.values(state.enemies)) {
    if (other.id === e.id || other.mode === "flee" || ENEMIES[other.type].role === "heal") continue;
    const gap = worldDistanceInCells(e.pos, other.pos);
    if (gap < best) {
      ally = other;
      best = gap;
    }
  }
  if (!ally) {
    skulk(state, grid, e, cell, route);
    return;
  }
  e.target = null;
  if (best <= 2) return;
  const near = worldToCell(ally.pos.x, ally.pos.z);
  const goals = spiral(near, 2).filter((c) => distance(c, near) === 2 && grid.cellFree(c));
  route.path = findPath(state, grid, cell, goals, false)?.path ?? [];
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
