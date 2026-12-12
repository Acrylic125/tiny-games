# glide: map loading, loading screen, fullscreen

## Intent
Maps are about to get much heavier (Moon Base: large lunar terrain, a base, a spaceship, planets). Loading a
map must never freeze the page or stutter the loading animation, flight must not hitch in its first frames,
and the game should go fullscreen once the player commits to a map.

## Surfaces
- `src/games/glide/index.ts` — `loadLevel` (staged, abortable), `show` (one in-flight load, shared by the
  menu backdrop and a pick), `compileLevel`, `play`, `enterPlay`, fullscreen watch.
- `src/games/glide/terrain.worker.ts` + `terrain-data.ts` — heightfield carving, normals, paint and tiling
  off the main thread. `terrain.ts` only builds materials and meshes from the worker's arrays.
- `src/games/glide/loading.ts` — `nextFrame()` and `createSlicer()` for time-slicing main-thread work.
- `src/games/glide/hud.ts` — `showLoading` / `setLoading` / `hideLoading`.
- `src/games/glide/assets.ts` (`loadAssets` reports fetch progress, yields between assets),
  `world.ts` (`world.slice`), `level.ts` (`build` may be async).
- `src/lib/fullscreen.ts` — element fullscreen with prefixed API and a CSS fallback.

## Impact
- **Load pipeline.** Stages: models (GLB fetch progress) → course → terrain (worker) → scenery → compile →
  warm-up. Every stage boundary yields a frame; main-thread stages are time-sliced at ~6 ms. A superseded
  load is aborted (the terrain worker is terminated) and disposes what it had built.
- **Terrain is tiled** (64×64 cells per mesh, Uint16 indices, bounds from the worker). It frustum-culls in
  flight and uploads in small pieces. Shading is unchanged: normals use the same area-weighted face sum as
  `computeVertexNormals` over the whole grid, so tile seams are invisible.
- **Compile against the real pass.** `compileLevel` compiles into the scene pass's MRT render target, with
  frustum culling and `visible` temporarily off for every object. The old `renderer.compileAsync(scene,
  camera)` compiled canvas-target variants for visible objects only, so the first flight frames, and the
  first ring pass (hidden ring discs), still compiled synchronously. Rendering is skipped while a level
  compiles, so no frame builds a pipeline on the main thread. Two frames are then rendered from the start
  camera behind the loading screen before it fades.
- **Menu is immediate.** The menu opens at mount, and course 0 loads behind it as the live backdrop. Picking a
  course that is still loading joins that load instead of restarting it.
- **Fullscreen = playing a map.** It is requested in the pick gesture (after pointer lock and the iOS
  motion prompt, which also need the gesture) and held through loading, flight, pause and results. Going back
  to the menu exits it. Leaving fullscreen (Esc, browser UI) pauses and releases pointer lock. If that
  happens during loading, the run starts paused. Resume, Restart, Retry, Next and R re-enter fullscreen. Without the
  element fullscreen API (iPhone Safari) or when it is refused (iframes), the game container is pinned over
  the viewport instead. Android also tries to lock landscape.
- **Measured** (Chrome 152 / Electron, Apple GPU, dev build, long tasks via `PerformanceObserver`):

  | Load | Before | After |
  | --- | --- | --- |
  | Test Flats (1.6 km) | long tasks 84 + 55 ms; cold-cache frames of 962 ms and 2405 ms (pipeline compile) | 0 long tasks; worst frame 18 ms from pick through the first 5 s of flight |
  | 4 km stress (Test Flats widened to Moon Base scale) | long tasks 552 + 103 ms | 0 long tasks; no frame over 90 ms during load, warm-up or flight start |

  Menu shows ~100 ms after navigation (was ~1.5 s, after the level load).

## Loader contract for new maps (Moon Base)
- `terrain.height` / `terrain.paint` run **in the worker**: pure functions of their arguments; no DOM, no
  closures over main-thread state, no GPU objects. Level modules (and anything they import at the top level)
  must be importable in a worker, because the worker imports `levels` and looks the map up by `id`.
- `build(world)` runs on the main thread. Keep it cheap, or make it `async` and `await world.slice()` inside
  any loop over many placements. Prefer `instanced`/`models` over many individual meshes.
- Put props in the level's GLB (`models`), so download progress is real. `loadAssets` yields between top-level
  nodes, so keep one asset per top-level node rather than one giant merged node.
- Anything shown only later (hidden meshes, swapped materials) must exist in the scene graph when the level
  loads, so `compileLevel` compiles it. Don't create new materials mid-flight.
- Grid: `terrain.size / terrain.cell` sets worker time and GPU memory. ~500² cells (4 km at 8 m) loads in
  well under a second off-thread. Going much denser should come with a reason.
