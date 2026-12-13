import type { GameCtx } from "./context";
import type { World } from "./hex";

/**
 * Things the player can act on with E / the interact button. Owning systems register a provider; the player
 * system asks every provider for candidates near the player, picks the nearest, shows its label, and calls
 * `run` on press (and `hold` every frame while held, for timed actions such as chopping).
 *
 * Module-level because systems are created independently; each provider must unregister in `dispose`.
 */
export type Interaction = {
  /** Stable id of the thing acted on (build/resource id), so the HUD can highlight `view.objectFor(id)`. */
  id: string;
  label: string;
  pos: World;
  /** False greys the prompt out (e.g. missing tool) and `reason` says why. */
  enabled: boolean;
  reason?: string;
  /** One-shot action on press. */
  run?(): void;
  /** Called every frame while the button is held; return progress 0..1 for a progress ring, or null when done/cancelled. */
  hold?(dt: number): number | null;
  /** Called when the hold is released or the player walks away. */
  release?(): void;
};

export type InteractionProvider = (ctx: GameCtx) => Interaction[];

const providers = new Set<InteractionProvider>();

export function registerInteractions(provider: InteractionProvider) {
  providers.add(provider);
  return () => {
    providers.delete(provider);
  };
}

export function collectInteractions(ctx: GameCtx) {
  return [...providers].flatMap((p) => p(ctx));
}
