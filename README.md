# Tiny Games

Small browser games rendered with three.js on WebGPU, hosted by Next.js.

```bash
pnpm install
pnpm dev        # http://localhost:3000
pnpm build
```

Requires a browser with WebGPU (recent Chrome/Edge, Safari 26+). There is no WebGL fallback.

## Adding a game

1. Create `src/games/<slug>/index.ts` with a default export implementing `GameModule` (`src/games/types.ts`).
   Import three from `three/webgpu` and shader nodes from `three/tsl`. Use the renderer you're given; don't create one.
2. Add its metadata to `src/games/catalog.ts`.
3. Add its loader to `src/games/loaders.ts` (TypeScript errors until you do).

The game is then listed on the home page and served at `/games/<slug>`.
See `src/games/sandbox` for a minimal example and `docs/decisions/` for why things are set up this way.
