import type { World } from "./hex";
import type { BuildType, EnemyType, ItemId, ResourceType, SceneId } from "./state";

/**
 * Game-level events, decoupling systems from each other. Not for raw input: systems own their listeners.
 * Add an event by adding a line here; `emit`/`on` are typed from this map.
 */
export type GameEvents = {
  "plot:generated": { key: string };
  "plot:claimed": { key: string };
  "build:placed": { id: string };
  "build:destroyed": { id: string };
  /** Upgrades & economy: a build reached `level` (upgrades.ts). */
  "build:upgraded": { id: string; level: number };
  "build:repaired": { id: string };
  "tool:upgraded": { tool: "axe" | "pickaxe"; level: number };
  /** The house was destroyed (lose condition); fired after its `build:destroyed`. */
  "house:destroyed": { id: string };
  /** Build mode opened/closed. While active, canvas clicks/taps belong to placement. */
  "build:mode": { active: boolean };
  "enemy:killed": { id: string };
  "scene:changed": { scene: SceneId };
  "day:dawn": { day: number };
  "day:dusk": { day: number };
  /** Player health hit 0 (lose condition). `cause` is shown to the player, e.g. "Goblin" or "starvation". */
  "player:died": { cause: string };
  /** `ctx.state` was swapped for another object (checkpoint restore). Drop anything derived from the old one. */
  "state:replaced": { reason: "restore" | "new-game" };
  /** A ruins chest was opened (ruins.ts); `loot` has already been added to the inventory. */
  "ruins:looted": { id: string; loot: Partial<Record<ItemId, number>> };
  // Feedback events (feedback.ts diffs state each frame and emits these; audio, juice and objectives listen).
  // Owning systems may emit them directly later; feedback.ts would then drop its matching diff.
  /** The player's tool struck the resource `id` (one per arm swing while gathering). Emitted by player.ts. */
  "player:swing": { id: string };
  "player:hurt": { amount: number };
  "item:gained": { item: ItemId; amount: number };
  /** A resource was just gathered and is now on cooldown. */
  "resource:gathered": { id: string; type: ResourceType; pos: World };
  "turret:fired": { id: string; pos: World };
  "turret:loaded": { id: string; amount: number };
  "enemy:spawned": { id: string; type: EnemyType; pos: World };
  "enemy:hurt": { id: string; type: EnemyType; pos: World; amount: number };
  /** Like `enemy:killed`, with the last known position (the enemy is already gone from state). */
  "enemy:died": { id: string; type: EnemyType; pos: World };
  "build:damaged": { id: string; type: BuildType; amount: number; pos: World };
  /** Carrots ripened on a farm (daytime growth, not collection). */
  "carrot:grown": { id: string; amount: number };
  "objective:done": { id: string; title: string };
  // Night threats (enemies.ts emits; night-view.ts shows; audio can hook the same events).
  /** Horn cues: dusk falls, a wave's markers appear (`seconds` before it lands), a boss arrives. */
  "night:horn": { kind: "dusk" | "wave" | "boss"; day: number; seconds: number };
  "wave:spawned": { day: number; wave: number; ids: string[] };
  "boss:spawned": { id: string; type: EnemyType };
  "boss:defeated": { id: string; type: EnemyType };
  /** How many enemies are hunting the player changed; 0 = the chase is over. Tension-music hook. */
  "player:chased": { chasers: number };
  /** A ranged shot (resolved instantly; `hit` = what took it: a build id, "player", or null for cover/miss). */
  "enemy:shot": { id: string; from: World; to: World; hit: string | null };
  "enemy:exploded": { id: string; pos: World; radius: number };
  "enemy:healed": { id: string; pos: World; targets: string[] };
  "loot:dropped": { id: string; item: ItemId; amount: number; pos: World };
  "loot:collected": { id: string; item: ItemId; amount: number; pos: World };
};

type Handler<K extends keyof GameEvents> = (payload: GameEvents[K]) => void;

export function createEvents() {
  const handlers: { [K in keyof GameEvents]?: Set<Handler<K>> } = {};
  return {
    /** Returns an unsubscribe function; call it from your system's `dispose`. */
    on<K extends keyof GameEvents>(type: K, handler: Handler<K>) {
      const set: Set<Handler<K>> = handlers[type] ?? new Set();
      // TS can't relate a generic K's Set to the mapped type's K entry, though they are the same type.
      handlers[type] = set as (typeof handlers)[K];
      set.add(handler);
      return () => {
        set.delete(handler);
      };
    },
    emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]) {
      const set: Set<Handler<K>> | undefined = handlers[type];
      if (!set) return;
      for (const h of [...set]) h(payload);
    },
  };
}

export type Events = ReturnType<typeof createEvents>;
