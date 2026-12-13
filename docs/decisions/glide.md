# glide

## Intent
A third-person paraglider obstacle course. The player always sinks under gravity, steers with the mouse,
and must thread a quota of score rings in order to pass a course. Special rings (boost, lift, launch) and
level hazards change the trajectory. First draft ships three themed courses: an evil wizard's tower,
candyland, and Santa's workshop. Style was left to discretion; defaults below were proposed and accepted
("just build a first draft").

**Update (2026-12-12):** the three draft courses were gameplay experiments and have been removed (levels, Blender
scripts, GLBs). Real maps replace them, starting with Moon Base (`glide-moon-base.md`), which also replaced the temporary
`scaffold` test course.

## Surfaces
- `src/games/glide/` — the game module (registered in `catalog.ts` and `loaders.ts`).
  Map select and preview stills: see `glide-map-select.md`.
  - `flight.ts` — energy-based glide model (pure, no rendering).
  - `course.ts` — Catmull-Rom course through authored nodes; ring/special placement; progress tracking.
  - `terrain.ts` — smooth-shaded heightfield, carved beneath the course; exact-triangle ground lookup;
    shader water.
  - `world.ts` — collision volumes, spatial grid, hazards, per-level material cache, disposal.
  - `rings.ts`, `glider.ts`, `sky.ts`, `hud.ts` — visuals, TSL sky/fog/particles, DOM HUD/menus.
  - `guide.ts` — chevron guide along the course to the next ring (see `glide-rings-path.md`).
  - `level.ts`, `levels/*` — level contract, authoring helpers, and the three courses.

## Impact
- **Controls:** pointer lock + virtual stick (mouse offsets a reticle; offset = turn rate / target pitch).
  Falls back to absolute cursor steering when pointer lock is unavailable. Losing pointer lock pauses. Phones steer with an on-screen thumb circle (`glide-mobile-steering.md`).
- **Flight:** diving trades height for speed, climbing bleeds speed, low speed stalls. Height is only
  regained from lift rings, updrafts and launch rings (decaying impulse vector).
- **Course heights are derived, not hand-placed:** nodes give x/z; y follows the authored glide slope
  (steeper than the glider's best glide), plus explicit `rise` after lifts. Terrain is carved under the
  path so every course is flyable. A headless autopilot sim (physics + terrain + colliders + hazards)
  completed all three courses with every ring.
- **Rings in order:** only the next ring is lit; passing a later ring or flying past marks skipped rings
  missed. Finishing below the quota fails the course. Perfect (centre) passes score extra.
- **Obstacles:** solid scenery and ground/water crash the run. Non-lethal hazards: knockers (orbs,
  lollipop windmills, swinging hammers), wind volumes (downdraft vortices, chimney updrafts, gusts),
  sticky clouds (extra drag).
- **Scoring:** 100/ring (150 perfect), 25/special, time bonus vs par on success; 1–3 stars by rings.
  Best per course in `localStorage` (`glide:best:<id>`), failures tolerated.
- **Rendering:** WebGPU only, TSL materials, `RenderPipeline` + threshold bloom, one shadow-casting
  light that follows the glider. Pipelines are pre-compiled on level load to avoid in-flight hitches (see `glide-loading.md`).
- **Scenery fidelity:** stylised, not low-poly. Fog colour is the sky colour in the same view direction
  (plus optional valley mist), so distance fades into the horizon rather than a flat fog band; the sky
  adds procedural clouds. Terrain uses gradient-noise fBm, ridged mountain rims around each level
  (`mountainRim`), smoothly blended per-vertex paint with baked cavity shading, and a world-space detail
  shader (macro/micro variation, cliff strata, optional sparkle). Water reflects the sky with animated
  normals, a sun glint, depth tint and shoreline foam from a baked terrain-height texture. Terrain cell
  is 8 m (~210k triangles), built in a worker and split into tiles (see `glide-loading.md`).
- **No audio** in this draft. Props, the glider and buildings are Blender-built GLBs (see `glide-art-pass.md`); terrain, sky and water are procedural. No textures.
