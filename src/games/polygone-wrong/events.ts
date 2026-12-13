import type { SceneId } from "./state";

/**
 * Game-level events, decoupling systems from each other. Not for raw input: systems own their listeners.
 * Add an event by adding a line here; `emit`/`on` are typed from this map.
 */
export type GameEvents = {
  "plot:generated": { key: string };
  "plot:claimed": { key: string };
  "build:placed": { id: string };
  "build:destroyed": { id: string };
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
