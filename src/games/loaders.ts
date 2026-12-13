import type { GameSlug } from "./catalog";
import type { GameModule } from "./types";

/**
 * Client-only code-split loaders, one per game in the catalog.
 * Typed against `GameSlug` so a missing loader is a compile error.
 */
export const loaders: Record<GameSlug, () => Promise<{ default: GameModule }>> = {
  glide: () => import("./glide"),
  "polygone-wrong": () => import("./polygone-wrong"),
};
