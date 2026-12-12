# glide: ring assets and the guide path

## Intent
The rings were a plain torus with additive disc shaders: they read as placeholders and, against Moon Base's black
sky, as thin lines. This pass makes score rings, special rings (boost, lift, redirect) and the finish gate modelled
assets in the art-pass style. Every ring state reads at a distance on bright haze and on a black, starry sky.
A guide path shows where to fly next.

## Surfaces
- `src/games/glide/blender/rings.py` → `public/games/glide/rings.glb` (`pnpm assets:glide` builds it with the glider).
  Assets: `ring`, `boost`, `lift`, `redirect`, `gate_top`, `gate_leg`. Slots: `shell` (painted + baked AO), `light`
  (unlit strips the game colours), `banner` (the checker is geometry).
- `src/games/glide/rings.ts`: `createCourseVisuals` is now async (it loads `rings.glb`, time-sliced like level
  GLBs). New `perfect(i)` upgrades the pass feedback of a ring that was just passed. The `{ gate }` option (Moon
  Base's landing finish) is unchanged.
- `src/games/glide/guide.ts` (new): `createGuide(course)` → `{ mesh, update, dispose }`.
- `src/games/glide/index.ts`: four hook lines: `await createCourseVisuals`, create/add/dispose the guide in
  `loadLevel`, `guide.update(...)` in the frame loop, and `visuals.perfect(i)` after a perfect pass.

## Impact
- **Sizes and hit areas are unchanged.** Rings are normalised to an inner radius of 1 and scaled by `RING_RADIUS` /
  `SPECIAL_RADIUS`, so the visible hole is the hit area. The band sits outside it.
- **Ring states.** A dark shell gives the silhouette on bright skies. Lit strips and a state-coloured edge glow carry
  it on black skies; bloom picks up the HDR strips.
  - *pending*: soft amber strips.
  - *next*: bright gold strips with four chasing highlights and a slow breathe, plus a "focus" membrane. The
    membrane is a faint fill with inward ripples and a circle at the perfect radius (35%), alpha-blended with a
    dark halo so it reads on both skies.
  - *passed*: mint flash. The ring pops, spins shut and vanishes, and a shockwave burst plays.
  - *perfect*: the same, but in gold, with more sparks and a core flash.
  - *missed*: the shell desaturates to dark red-grey and the strips go dim red. The ring stays visible.
- **Specials** keep their colours and disc shaders. Boost has trailing hoops and forward chevrons, lift has
  up-arrows (it doesn't spin, so they stay pointing up), and redirect has canted turbine vanes. Using one gives a
  burst in its colour.
- **No new materials mid-flight.** Score rings are one `InstancedMesh` per slot. Per-ring state lives in two
  `uniformArray`s that are written on state changes and during the 0.5 s pass animation. The focus membrane is one
  mesh that moves to the next ring, and there is a pool of four burst quads. Everything is in the scene graph at
  load, so `compileLevel` compiles it. The uniform arrays have a fixed length (64): the length is baked into the
  shader, and per-course lengths made every level compile new ring pipelines (a 1.5 s longer level switch until
  fixed).
- **Bursts fade near the camera.** The chase camera flies through the burst plane ~0.3 s after the glider, and the
  first version whited out the screen.
- **Guide.** A camera-facing ribbon along `course.samples`, built once per course (2 vertices per sample). Per frame,
  `update` writes four uniforms (`head`, `target`, `offset`, `opacity`). It costs no geometry writes and no
  allocations: ~2 µs of CPU and one draw call. The vertex shader:
  - billboards the ribbon towards the camera;
  - sizes it by camera distance, so it keeps the same on-screen width on phones;
  - eases its start from the glider onto the course line over 70 m, so it steers back when you are off the line;
  - runs it 3.5 m below the line and lifts it into the target ring's centre, because on the line itself the glider
    and canopy hide it from the chase camera.

  The fragment shader draws chevrons flowing toward the ring (pale core, dark halo), melts them into a soft line
  beyond ~150 m to avoid aliasing, and fades in 8–26 m ahead of the glider. It is brightest at the target ring and
  fades out over 150 m past it. Rings already behind the glider are skipped as targets, so the guide reroutes to the
  following ring as soon as you overshoot, before the game marks the ring missed. It shows during countdown and
  flight only.
- **Asset cost.** `rings.glb` is 1.2 MB (~34k tris across all six assets; a score ring is 6k). It is fetched per
  level load and HTTP-cached after the first.
- **Measured** (headless Chrome, Apple GPU, dev build; level switch from the menu backdrop; flight with an autopilot
  aiming at the HUD marker; 60 Hz cap):

  | | Before | After |
  | --- | --- | --- |
  | Level switch (Test Flats) | 483–831 ms, 0 long tasks, worst frame 66–250 ms | 403–440 ms, 0 long tasks, worst frame 17–50 ms |
  | Flight frame p50 / p95 / p99 / max | 16.7 / 16.7 / 16.8 / 16.8 ms | 16.7 / 16.8 / 16.8 / 16.8 ms |
  | Worst frame within 700 ms of the first ring pass | 16.8 ms | 16.8 ms |
  | Guide, uncapped frame median (on vs off) | — | 2.2–2.8 vs 2.1–2.6 ms (within noise) |
  | Guide `update` CPU | — | 2.1 µs/frame |
