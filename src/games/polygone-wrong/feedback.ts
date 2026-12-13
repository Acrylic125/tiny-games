import { buildCentre } from "./builds";
import type { SystemFactory } from "./context";
import { cellToWorld, type World } from "./hex";
import { ITEMS, type BuildType, type EnemyType, type GameState, type ItemId } from "./state";

/** Continuous damage (enemies deal dps × dt every frame) is summed and reported at most this often. */
const DAMAGE_FLUSH = 0.25;

type Snapshot = {
  health: number;
  inventory: Partial<Record<ItemId, number>>;
  builds: Map<string, { type: BuildType; hp: number; ammo: number; stored: number; pos: World }>;
  enemies: Map<string, { type: EnemyType; hp: number; pos: World }>;
  cooldowns: Map<string, number>;
};

function snapshot(state: GameState): Snapshot {
  return {
    health: state.player.health,
    inventory: { ...state.player.inventory },
    builds: new Map(
      Object.values(state.builds).map((b) => [b.id, { type: b.type, hp: b.hp, ammo: b.ammo, stored: b.stored, pos: buildCentre(b) }]),
    ),
    enemies: new Map(Object.values(state.enemies).map((e) => [e.id, { type: e.type, hp: e.hp, pos: { ...e.pos } }])),
    cooldowns: new Map(Object.values(state.resources).map((r) => [r.id, r.cooldown])),
  };
}

/**
 * Turns frame-to-frame state changes into feedback events (`item:gained`, `turret:fired`, `enemy:hurt`,
 * `build:damaged`, …) so audio, juice and objectives can react without the owning systems knowing about them.
 * Runs after every gameplay system. Diffing (rather than editing each system) keeps the parallel-owned systems
 * untouched; a restore re-baselines silently.
 */
export const createFeedback: SystemFactory = (ctx) => {
  let last = snapshot(ctx.state);
  const pendingBuild = new Map<string, number>();
  let pendingHurt = 0;
  let flush = 0;

  const offReplaced = ctx.events.on("state:replaced", () => {
    last = snapshot(ctx.state);
    pendingBuild.clear();
    pendingHurt = 0;
  });
  const offKilled = ctx.events.on("enemy:killed", ({ id }) => {
    const source = ctx.state.enemies[id] ?? last.enemies.get(id);
    if (!source) return;
    ctx.events.emit("enemy:died", { id, type: source.type, pos: { ...source.pos } });
  });

  return {
    update(dt) {
      const { state, events } = ctx;
      const now = snapshot(state);

      for (const item of Object.keys(ITEMS) as ItemId[]) {
        const gained = (now.inventory[item] ?? 0) - (last.inventory[item] ?? 0);
        if (gained > 0) events.emit("item:gained", { item, amount: gained });
      }

      for (const [id, b] of now.builds) {
        const before = last.builds.get(id);
        if (!before) continue;
        if (b.ammo < before.ammo) events.emit("turret:fired", { id, pos: b.pos });
        if (b.ammo > before.ammo) events.emit("turret:loaded", { id, amount: b.ammo - before.ammo });
        if (b.stored > before.stored && state.time.phase === "day") events.emit("carrot:grown", { id, amount: b.stored - before.stored });
        if (b.hp < before.hp) pendingBuild.set(id, (pendingBuild.get(id) ?? 0) + before.hp - b.hp);
      }

      for (const [id, e] of now.enemies) {
        const before = last.enemies.get(id);
        if (!before) {
          events.emit("enemy:spawned", { id, type: e.type, pos: e.pos });
        } else if (e.hp < before.hp) {
          events.emit("enemy:hurt", { id, type: e.type, pos: e.pos, amount: before.hp - e.hp });
        }
      }

      for (const r of Object.values(state.resources)) {
        const before = last.cooldowns.get(r.id) ?? 0;
        if (before <= 0 && r.cooldown > 0) events.emit("resource:gathered", { id: r.id, type: r.type, pos: cellToWorld(r.cell) });
      }

      if (now.health < last.health) pendingHurt += last.health - now.health;

      flush -= dt;
      if (flush <= 0) {
        flush = DAMAGE_FLUSH;
        for (const [id, amount] of pendingBuild) {
          const b = now.builds.get(id) ?? last.builds.get(id);
          if (b) events.emit("build:damaged", { id, type: b.type, amount, pos: b.pos });
        }
        pendingBuild.clear();
        if (pendingHurt > 0) events.emit("player:hurt", { amount: pendingHurt });
        pendingHurt = 0;
      }

      last = now;
    },
    dispose() {
      offReplaced();
      offKilled();
    },
  };
};
