// Balance harness: runs the real pure/headless systems (world gen, enemies + spawning, turrets, traps, farms)
// with a scripted player over N nights and prints a per-night report.
//
//   node src/games/polygone-wrong/sim.mjs [--nights 7] [--seeds 1,2,3,4,5] [--profiles idle,turtle,builder] [--json]
//
// Systems that touch three.js only for visuals (turrets, traps, farms) get a stub ctx: a real THREE.Scene that
// is never rendered, `view.objectFor` returning nothing and a bare camera. Day/night uses its own clock
// (daynight.ts owns lighting + DOM); everything else is the game's code, so number changes show up here.
import "./resolve-ts.mjs";

const THREE = await import("three/webgpu");
const { createWorld, ensurePlotsAround, generateMine } = await import("./worldgen.ts");
const { createEvents } = await import("./events.ts");
const { createEnemies } = await import("./enemies.ts");
const { createTurrets, loadAmmo } = await import("./turret.ts");
const { createTraps } = await import("./traps.ts");
const { growFarms } = await import("./farm.ts");
const { checkPlacement, placeBuild } = await import("./placement.ts");
const { repairBuild, toolStats, maxHp } = await import("./upgrades.ts");
const { walk, eat } = await import("./vitals.ts");
const { addItem, canAfford, count } = await import("./inventory.ts");
const hex = await import("./hex.ts");
const { BUILDS, DAY, PLAYER, RESOURCES, ATTACKERS } = await import("./state.ts");

const args = Object.fromEntries(
  process.argv.slice(2).reduce((out, a, i, all) => {
    if (a.startsWith("--")) out.push([a.slice(2), all[i + 1]?.startsWith("--") || all[i + 1] === undefined ? "1" : all[i + 1]]);
    return out;
  }, []),
);
const NIGHTS = Number(args.nights ?? 7);
const SEEDS = (args.seeds ?? "1,2,3,4,5").split(",").map(Number);
const PROFILES = (args.profiles ?? "idle,turtle,builder").split(",");
// 30 steps/s matches 60 fps within noise; 15 lets pellets/AI skip and changes outcomes.
const DT = 1 / Number(args.fps ?? 30);
/** Seconds a scripted player spends walking between two ores inside a mine. */
const MINE_HOP = 1.5;

// --set "BUILDS.turret.hp=50;LEVELS.turret.0.hp=50;SPAWN.budget.base=1" mutates the live tables before any run,
// so a number change can be tried without editing source. Tables are looked up in state.ts, then spawning.ts.
const spawning = await import("./spawning.ts");
const stateModule = await import("./state.ts");
for (const assignment of (args.set ?? "").split(";").filter(Boolean)) {
  const [path, raw] = assignment.split("=");
  const parts = path.split(".");
  const root = [stateModule, spawning].find((m) => Object.hasOwn(m, parts[0]));
  if (!root) throw new Error(`--set: no table named ${parts[0]}`);
  let target = root[parts[0]];
  for (const part of parts.slice(1, -1)) target = target[part];
  target[parts.at(-1)] = Number(raw);
}
/** Overrides starting turret ammo (worldgen's START isn't exported). */
const START_AMMO = args.startAmmo === undefined ? null : Number(args.startAmmo);

const isAttacker = (type) => Object.hasOwn(ATTACKERS, type);

function houseOf(state) {
  return Object.values(state.builds).find((b) => b.type === "house") ?? null;
}

/** Stub ctx for systems that create meshes; `state` is read through so restores would still work. */
function headlessCtx(state, events) {
  return {
    state,
    events,
    scene: new THREE.Scene(),
    camera: new THREE.OrthographicCamera(),
    view: { objectFor: () => undefined },
    paused: false,
  };
}

/** Cells walked between two places; a mine counts as its entrance plus the walk inside. */
function travelCells(state, from, to) {
  if (from.scene === to.scene) return hex.worldDistanceInCells(from.pos, to.pos);
  const door = (place) => (place.scene === "overworld" ? place.pos : hex.cellToWorld(state.mines[place.scene].entrance));
  const inside = (place) => (place.scene === "overworld" ? 0 : 3);
  return hex.worldDistanceInCells(door(from), door(to)) + inside(from) + inside(to);
}

/**
 * Scripted player. `idle` never acts (stands by the house all game). `turtle` keeps the turrets loaded from what
 * it mines but never builds. `builder` also eats, repairs, buys turrets and rings the base with walls.
 */
function createAgent(profile, state, events, stats) {
  const home = () => {
    const h = houseOf(state);
    const c = h ? hex.add(h.anchor, { q: -1, r: 2 }) : { q: 0, r: 0 };
    return { scene: "overworld", pos: hex.cellToWorld(c) };
  };
  let busy = 0;
  let task = null;
  let where = home();
  let explored = 1;
  let chores = 0;
  let sheltering = false;

  function moveTo(place) {
    const cells = travelCells(state, where, place);
    walk(state.player, cells);
    where = place;
    return cells / PLAYER.speed;
  }

  function sync() {
    state.player.scene = where.scene;
    state.player.pos = { ...where.pos };
  }

  /** What the base still wants, per item, so the agent goes for what's short. */
  function wants() {
    const p = state.player;
    let ammo = 0;
    for (const b of Object.values(state.builds)) {
      if (isAttacker(b.type) && ATTACKERS[b.type].ammo === "stone") ammo += Math.max(0, statsOf(b).maxAmmo - b.ammo);
    }
    const w = { stone: ammo + (profile === "builder" ? 25 : 0) - count(p, "stone"), copper: 0, wood: 0 };
    if (profile === "builder") {
      w.copper = 2 - count(p, "copper");
      w.wood = 12 - count(p, "wood");
    }
    return w;
  }

  function statsOf(b) {
    const levels = ATTACKERS[b.type].levels;
    return levels[Math.min(b.level ?? 1, levels.length) - 1];
  }

  /** Make sure there's a mine to go to: explore ring by ring (charging the walk) until one exists. */
  function findMine() {
    let entrances = Object.values(state.resources).filter((r) => r.type === "mine-entrance");
    while (entrances.length === 0 && explored < 6) {
      explored++;
      for (const plot of hex.spiral({ q: 0, r: 0 }, explored)) {
        if (hex.distance(plot, { q: 0, r: 0 }) === explored - 1) ensurePlotsAround(state, plot);
      }
      // Walking a lap of the new ring to look around.
      const lap = explored * 6 * 7;
      walk(state.player, lap * 0.5);
      busy += (lap * 0.5) / PLAYER.speed;
      entrances = Object.values(state.resources).filter((r) => r.type === "mine-entrance");
    }
    for (const r of entrances) generateMine(state, r.mine);
  }

  function pickTarget(timeLeft) {
    const want = wants();
    let best = null;
    for (const r of Object.values(state.resources)) {
      const g = RESOURCES[r.type].gather;
      if (!g || r.cooldown > 0 || (want[g.item] ?? 0) <= 0) continue;
      if (g.tool && count(state.player, g.tool) === 0) continue;
      const place = { scene: r.scene, pos: hex.cellToWorld(r.cell) };
      const there = travelCells(state, where, place) / PLAYER.speed;
      const back = travelCells(state, place, home()) / PLAYER.speed;
      const seconds = g.seconds / toolStats(state.player, g.tool).speed;
      if (there + seconds + back + 5 > timeLeft) continue;
      const value = (g.item === "stone" ? 3 : g.item === "copper" ? 4 : 1) / (there + seconds + MINE_HOP);
      if (!best || value > best.value) best = { r, g, place, seconds, value };
    }
    return best;
  }

  function choresAtHome() {
    const p = state.player;
    for (const b of Object.values(state.builds)) {
      if (b.type === "carrot-farm" && b.stored > 0) {
        stats.carrotsCollected += b.stored;
        addItem(p, "carrot", b.stored);
        b.stored = 0;
      }
    }
    for (const b of Object.values(state.builds)) if (isAttacker(b.type)) stats.loaded += loadAmmo(state, b.id);
    if (profile !== "builder") return;
    while ((p.hunger < PLAYER.maxHunger - 2 || p.health < PLAYER.maxHealth - 2) && eat(p)) stats.eaten++;
    const house = houseOf(state);
    // House first, then turrets: whatever is most hurt, while repairs are affordable.
    const hurt = Object.values(state.builds)
      .filter((b) => b.type === "house" || isAttacker(b.type))
      .sort((a, b) => a.hp / maxHp(a) - b.hp / maxHp(b));
    for (const b of hurt) {
      while (b.hp < maxHp(b) * 0.8 && repairBuild(state, events, b.id)) stats.repairs++;
    }
    if (!house) return;
    const ring = (min, max) =>
      hex.spiral(house.anchor, max).filter((c) => {
        const d = hex.distance(c, house.anchor);
        return d >= min && d <= max;
      });
    if (canAfford(p, BUILDS.turret.cost) && count(p, "stone") >= BUILDS.turret.cost.stone) {
      const spot = ring(3, 5).find((c) => !checkPlacement(state, "turret", c, 0).problem);
      if (spot && placeBuild(state, events, "turret", spot, 0)) {
        stats.built.push(`turret@d${state.time.day}`);
        for (const b of Object.values(state.builds)) if (isAttacker(b.type)) stats.loaded += loadAmmo(state, b.id);
      }
    }
    let walls = 0;
    while (walls < 6 && canAfford(p, BUILDS.wall.cost)) {
      const spot = ring(4, 4).find((c) => !checkPlacement(state, "wall", c, 0).problem);
      if (!spot || !placeBuild(state, events, "wall", spot, 0)) break;
      walls++;
    }
    if (walls) stats.built.push(`${walls} walls@d${state.time.day}`);
  }

  return {
    update(dt) {
      if (profile === "idle") return;
      const { time } = state;
      if (busy > 0) {
        busy -= dt;
        if (busy > 0) return;
        if (task) {
          task();
          task = null;
        }
      }
      if (time.phase === "night") {
        // Hurt with nothing to eat: shelter in the nearest mine until dawn, as a player would.
        const p = state.player;
        if (sheltering || (p.health < 4 && count(p, "carrot") === 0)) {
          sheltering = true;
          const mine = Object.values(state.mines).find((m) => m.generated);
          if (where.scene === "overworld" && mine) {
            busy = moveTo({ scene: mine.id, pos: hex.cellToWorld(mine.exit) });
            sync();
            stats.hid++;
          }
          if (where.scene !== "overworld") return;
        }
        if (where.scene !== "overworld" || hex.worldDistanceInCells(where.pos, home().pos) > 1) {
          busy = moveTo(home());
          sync();
          return;
        }
        chores -= dt;
        if (chores <= 0) {
          chores = 10;
          choresAtHome();
        }
        return;
      }
      sheltering = false;
      const timeLeft = DAY.daySeconds - time.phaseTime;
      if (Object.keys(state.mines).length === 0 || !Object.values(state.mines).some((m) => m.generated)) findMine();
      const target = pickTarget(timeLeft);
      if (!target) {
        if (where.scene !== "overworld" || hex.worldDistanceInCells(where.pos, home().pos) > 1) {
          busy = moveTo(home());
          sync();
          task = choresAtHome;
        } else {
          choresAtHome();
          busy = 3;
        }
        return;
      }
      busy = moveTo(target.place) + target.seconds + MINE_HOP;
      sync();
      const { r, g } = target;
      task = () => {
        if (r.cooldown > 0) return;
        const n = g.amount * toolStats(state.player, g.tool).yield;
        addItem(state.player, g.item, n);
        stats.gathered[g.item] = (stats.gathered[g.item] ?? 0) + n;
        r.cooldown = g.regrow;
      };
    },
  };
}

function runOnce(seed, profile) {
  const state = createWorld(seed);
  if (START_AMMO !== null) for (const b of Object.values(state.builds)) if (isAttacker(b.type)) b.ammo = START_AMMO;
  const events = createEvents();
  const ctx = headlessCtx(state, events);
  const systems = [createEnemies(ctx), createTurrets(ctx), createTraps(ctx)];
  const nights = [];
  const run = { seed, profile, fell: null, nights };
  let night = null;
  const stats = { gathered: {}, loaded: 0, carrotsCollected: 0, eaten: 0, repairs: 0, hid: 0, built: [] };
  const agent = createAgent(profile, state, events, stats);
  const lastAmmo = new Map();

  if (args.trace) {
    const at = () => `d${state.time.day} ${state.time.phase} ${state.time.phaseTime.toFixed(1)}s`;
    events.on("wave:spawned", ({ ids }) => console.log(at(), "wave", ids.map((id) => state.enemies[id]?.type).join(",")));
    events.on("build:destroyed", ({ id }) => console.log(at(), "destroyed", id));
    events.on("enemy:killed", ({ id }) => console.log(at(), "killed", id));
  }
  events.on("enemy:killed", () => night && night.killed++);
  events.on("wave:spawned", ({ ids }) => night && (night.spawned += ids.length));
  events.on("build:destroyed", ({ id }) => night && night.lost.push(id.replace(/-\d+$/, "")));
  events.on("house:destroyed", () => (run.fell ??= { day: state.time.day, phase: state.time.phase, t: Math.round(state.time.phaseTime), cause: "house" }));
  let lastHealth = state.player.health;

  const start = () => {
    const turrets = Object.values(state.builds).filter((b) => isAttacker(b.type));
    night = {
      night: state.time.day,
      spawned: 0,
      killed: 0,
      lost: [],
      ammoStart: turrets.reduce((s, b) => s + b.ammo, 0),
      ammoUsed: 0,
      turrets: turrets.length,
      walls: Object.values(state.builds).filter((b) => b.type === "wall").length,
      stolen: 0,
      houseMin: houseOf(state)?.hp ?? 0,
      gatheredToday: { ...stats.gathered },
    };
    for (const k of Object.keys(stats.gathered)) stats.gathered[k] = 0;
  };
  events.on("day:dusk", start);
  events.on("day:dawn", () => {
    if (!night) return;
    const house = houseOf(state);
    night.houseEnd = house ? Math.round(house.hp) : 0;
    night.houseMin = Math.round(night.houseMin);
    night.player = Math.round(state.player.health * 10) / 10;
    night.carrots = count(state.player, "carrot");
    night.ammoLeft = Object.values(state.builds)
      .filter((b) => isAttacker(b.type))
      .reduce((s, b) => s + b.ammo, 0);
    nights.push(night);
    night = null;
  });

  const totalNights = NIGHTS;
  while (state.time.day <= totalNights && !run.fell) {
    const { time } = state;
    const dt = time.phase === "night" || Object.keys(state.enemies).length > 0 ? DT : 0.25;
    time.phaseTime += dt;
    if (time.phase === "day" && time.phaseTime >= DAY.daySeconds) {
      time.phase = "night";
      time.phaseTime -= DAY.daySeconds;
      events.emit("day:dusk", { day: time.day });
    } else if (time.phase === "night" && time.phaseTime >= DAY.nightSeconds) {
      time.phase = "day";
      time.phaseTime -= DAY.nightSeconds;
      time.day++;
      events.emit("day:dawn", { day: time.day });
    }
    for (const r of Object.values(state.resources)) if (r.cooldown > 0) r.cooldown = Math.max(0, r.cooldown - dt);
    const storedBefore = Object.values(state.builds).reduce((s, b) => s + (b.type === "carrot-farm" ? b.stored : 0), 0);
    growFarms(state, dt);
    agent.update(dt);
    for (const s of systems) s.update(dt);

    if (night) {
      for (const b of Object.values(state.builds)) {
        const before = lastAmmo.get(b.id);
        if (before !== undefined && b.ammo < before) night.ammoUsed += before - b.ammo;
      }
      const storedAfter = Object.values(state.builds).reduce((s, b) => s + (b.type === "carrot-farm" ? b.stored : 0), 0);
      if (storedAfter < storedBefore) night.stolen += storedBefore - storedAfter;
      const house = houseOf(state);
      if (house) night.houseMin = Math.min(night.houseMin, house.hp);
    }
    for (const b of Object.values(state.builds)) lastAmmo.set(b.id, b.ammo);
    if (state.player.health <= 0 && lastHealth > 0) {
      run.fell ??= { day: time.day, phase: time.phase, t: Math.round(time.phaseTime), cause: "player" };
    }
    lastHealth = state.player.health;
    if (args.trace && time.phase === "night" && Math.floor(time.phaseTime / 5) !== Math.floor((time.phaseTime - dt) / 5)) {
      const builds = Object.values(state.builds).map((b) => `${b.id}:${Math.round(b.hp)}${isAttacker(b.type) ? `/${b.ammo}` : ""}`);
      const foes = Object.values(state.enemies).map((e) => `${e.type[0]}${e.mode[0]}>${e.target ?? "-"}`);
      console.log(`  t${Math.round(time.phaseTime)} ${builds.join(" ")} | p${state.player.health.toFixed(1)} | ${foes.join(" ")}`);
    }
  }
  if (night) nights.push({ ...night, houseEnd: Math.round(houseOf(state)?.hp ?? 0), houseMin: Math.round(night.houseMin), unfinished: true });
  run.stats = stats;
  return run;
}

const results = [];
for (const profile of PROFILES) for (const seed of SEEDS) results.push(runOnce(seed, profile));

if (args.json) {
  console.log(JSON.stringify(results, null, 2));
} else {
  const pad = (v, n) => String(v).padStart(n);
  for (const profile of PROFILES) {
    const runs = results.filter((r) => r.profile === profile);
    console.log(`\n=== ${profile} (${runs.length} seeds, ${NIGHTS} nights) ===`);
    console.log("night | spawned killed | ammo start used left | turrets walls lost | house min end | player | stolen | gathered that day");
    for (let n = 1; n <= NIGHTS; n++) {
      const rows = runs.map((r) => r.nights.find((x) => x.night === n)).filter(Boolean);
      if (rows.length === 0) continue;
      const avg = (f) => (rows.reduce((s, r) => s + (f(r) ?? 0), 0) / rows.length).toFixed(0);
      const gathered = {};
      for (const r of rows) for (const [k, v] of Object.entries(r.gatheredToday)) gathered[k] = (gathered[k] ?? 0) + v / rows.length;
      console.log(
        `${pad(n, 5)} | ${pad(avg((r) => r.spawned), 7)} ${pad(avg((r) => r.killed), 6)} | ${pad(avg((r) => r.ammoStart), 10)} ${pad(avg((r) => r.ammoUsed), 4)} ${pad(avg((r) => r.ammoLeft), 4)} | ${pad(avg((r) => r.turrets), 7)} ${pad(avg((r) => r.walls), 5)} ${pad(avg((r) => r.lost.length), 4)} | ${pad(avg((r) => r.houseMin), 9)} ${pad(avg((r) => r.houseEnd), 3)} | ${pad(avg((r) => r.player), 6)} | ${pad(avg((r) => r.stolen), 6)} | ${Object.entries(gathered).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(", ")}  (n=${rows.length})`,
      );
    }
    for (const r of runs) {
      const fell = r.fell ? `FELL night ${r.fell.day} (${r.fell.phase} +${r.fell.t}s, ${r.fell.cause})` : `survived ${NIGHTS} nights`;
      console.log(`  seed ${r.seed}: ${fell}; built ${r.stats.built.join(", ") || "nothing"}; eaten ${r.stats.eaten}, repairs ${r.stats.repairs}, hid ${r.stats.hid}`);
    }
  }
}
process.exit(0);
