import { courses as glideCourses } from "./glide/courses";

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
  /** Verb on each course panel's button, before the course name ("Fly Moon Base"). */
  cta: string;
  /**
   * Playable courses, shown as panels on the home page. Each links to `/games/<slug>?course=<id>`, which the game
   * reads to preselect it. `preview` is a 16:9 still and `accent` a CSS colour for the panel's button and focus ring.
   */
  courses: readonly { id: string; name: string; tagline: string; accent: string; card: string; preview?: string }[];
}

export const games = [
  {
    slug: "glide",
    title: "glide",
    description: "Paraglide through 3D obstacle courses: thread rings in order, ride boosts and updrafts, dodge hazards.",
    controls: "Mouse to steer (click to capture) · R restart · Esc pause",
    cta: "Fly",
    courses: glideCourses,
  },
  {
    slug: "polygone-wrong",
    title: "polygone wrong",
    description: "Defend your hex homestead: explore new plots for wood, stone and copper, then let your turrets hold the night.",
    controls: "WASD move · F interact / eat · E inventory · Q build · 1–5 hotbar",
    cta: "Start",
    courses: [
      {
        id: "homestead",
        name: "Homestead",
        tagline: "A house, two turrets and a carrot patch on the plains. Night comes in five minutes.",
        accent: "#f0a24a",
        card: "linear-gradient(160deg, #a9dde6 0%, #8fd16a 60%, #5f9e45 100%)",
        preview: "/games/polygone-wrong/previews/homestead.webp",
      },
    ],
  },
] as const satisfies readonly GameMeta[];

export type Game = (typeof games)[number];
export type GameSlug = Game["slug"];

export function getGame(slug: string): Game | undefined {
  return games.find((g) => g.slug === slug);
}
