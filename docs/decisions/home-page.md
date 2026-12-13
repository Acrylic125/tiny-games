# Home page

## Intent
The home page was a text grid that showed nothing of the games, and listed the Sandbox smoke test (now removed)
next to Glide. It now opens on the games' course art, so the first screen shows what you'd play. Each course
launches straight into the game with that course selected.

## Surfaces
- `src/app/page.tsx`: one full-viewport section per game. Each of its courses is a panel with the course's preview
  still. On `lg` the panels sit side by side and the hovered or keyboard-focused one widens. The game title is set
  large over the art, with clicks passing through it. Below `lg`, the title block comes first and the panels stack.
- `src/games/catalog.ts`: `GameMeta.courses` (id, name, tagline, accent, card, preview). Glide's come from
  `src/games/glide/courses.ts`, which has no three.js imports, so it is safe on the server. The level defs spread
  the same objects in, so names, taglines and stills are defined once.
- `?course=<id>` on `/games/glide`: `index.ts` opens the menu with that course selected and loads it as the
  backdrop. An unknown id falls back to the first course.
- `src/games/bests.ts`: the `<slug>:best:<course id>` localStorage key and `score:stars` format. Glide writes it and
  `src/components/course-best.tsx` reads it to show the player's best on each panel (nothing until a course is flown).
- `src/components/webgpu-status.tsx`: tells players whether the browser can run WebGPU before they pick a game.
- `src/app/globals.css` / `layout.tsx`: violet night palette tokens, the Unbounded display face (`font-display`)
  and the `animate-settle` entrance used once on the course art.

## Impact
- **A new game needs courses** to appear on the home page. A game with a single mode lists one course.
- **Preview stills are now 1920×1080** (`capture.ts`) because they fill the screen here. The in-game menu cards and
  backdrop cover load the same files, so each is ~2–3× larger than the old 960×540 stills.
- `sizes` on the panel images accounts for `object-cover` cropping 16:9 art into tall panels, so the browser picks
  a large enough source.
- With reduced motion on, the panels don't animate their width and the art doesn't fade or scale.
