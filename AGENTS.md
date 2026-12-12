<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Tiny Games conventions

- Games render only via three.js `WebGPURenderer` (`three/webgpu`, `three/tsl`). No WebGL renderer, no WebGL fallback.
- A game is `src/games/<slug>/index.ts` exporting a `GameModule` (`src/games/types.ts`), registered in both `src/games/catalog.ts` (server-safe metadata, no three imports) and `src/games/loaders.ts`.
- `GameHost` owns the renderer. A game's `dispose()` must clear its animation loop, remove listeners, and dispose geometries/materials/textures it created.
- Decisions live in `docs/decisions/`.
