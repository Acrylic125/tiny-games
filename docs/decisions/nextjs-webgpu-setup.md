# Next.js + three.js WebGPU setup

## Intent
Tiny Games is a collection of small games playable on the web. Every game must render through
three.js's WebGPU renderer. This change sets up the Next.js host so games can be added as
self-contained modules; which games to build is a separate, later decision.

## Surfaces
- `src/games/catalog.ts` — server-safe game metadata (slug, title, description, controls). Drives the home page, `/games/[slug]` static params and metadata.
- `src/games/loaders.ts` — client-only, code-split `import()` per game, typed against `GameSlug`.
- `src/games/types.ts` — the `GameModule` contract: `mount(ctx) -> { resize?, dispose }`.
- `src/games/<slug>/` — one folder per game. `sandbox` is a temporary WebGPU smoke test.
- `src/components/game-host.tsx` — owns the canvas and `WebGPURenderer`, enforces WebGPU, handles resize and teardown.
- `src/lib/webgpu.ts` — adapter detection.
- `src/app/page.tsx`, `src/app/games/[slug]/page.tsx` — library and game routes.

## Impact
- **WebGPU is required, no WebGL2 fallback.** The host checks `navigator.gpu` + an adapter, and after
  `renderer.init()` rejects three's silent WebGL2 fallback. Unsupported browsers get a message instead
  of a game. Games may therefore use WebGPU-only features (compute, storage buffers).
- **Single app, games as modules** (not a monorepo). The host owns the renderer, so games never create
  their own; they drive `renderer.setAnimationLoop` and must clear it plus dispose their resources in `dispose()`.
- **Catalog/loaders split** keeps three.js out of the server bundle. Adding a game touches both files;
  the `Record<GameSlug, …>` type makes a missing loader a compile error.
- **Deploy: standard Next.js build (Vercel-compatible).** Every game route is prerendered via
  `generateStaticParams`, so switching to `output: "export"` later is cheap. Cache Components requires
  `generateStaticParams` to return at least one slug, so the catalog must never be empty.
- **Package manager: pnpm.**
