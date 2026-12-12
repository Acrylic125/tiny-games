/**
 * Game metadata. Server-safe: no three.js imports here, so the home page and
 * route metadata can read it without pulling game code into the server bundle.
 * Add the matching loader in `loaders.ts`.
 */
export interface GameMeta {
  slug: string;
  title: string;
  description: string;
  controls?: string;
}

export const games = [
  {
    slug: "glide",
    title: "glide",
    description: "Paraglide through 3D obstacle courses: thread rings in order, ride boosts and updrafts, dodge hazards.",
    controls: "Mouse to steer (click to capture) · R restart · Esc pause",
  },
  {
    slug: "sandbox",
    title: "Sandbox",
    description: "WebGPU smoke test: a TSL-shaded shape you can spin. Replace once real games land.",
    controls: "Drag to spin",
  },
] as const satisfies readonly GameMeta[];

export type Game = (typeof games)[number];
export type GameSlug = Game["slug"];

export function getGame(slug: string): Game | undefined {
  return games.find((g) => g.slug === slug);
}
