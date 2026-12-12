# glide art pass: Blender assets

## Intent
The first draft looked flat and toy-like: scenery was three.js primitives (cylinders, boxes, cones) with flat
shading and uniform colours, so it read like a blocky sandbox game. This pass replaces the props with modelled
assets built in Blender, and adds lighting that gives shapes depth. Gameplay, courses and colliders stay as they were.

References gathered before modelling (stylised environment art, not copied):
- Hexspire: gothic wizard towers with crooked "witch-hat" roofs, corbelled parapets, bartizans and lancet windows;
  floating islands with strata, stalactites and hanging roots; dusk backlighting.
- Sugar Rush: glossy candy with twisted stripes, gingerbread houses with piped icing, metaball cotton candy, drippy
  ice cream.
- Night Shift: timber-framed cottages under heavy rounded snow with icicles and glowing windows; a red timber
  workshop hall; a decorated tree.
- Flying games (Sky: Children of the Light, Laya's Horizon): readable silhouettes against haze, depth from
  atmosphere and rim light.

## Surfaces
- `src/games/glide/blender/` — Blender Python scripts, one per GLB (the draft `wizard`/`candy`/`workshop` levels were removed 2026-12-12; `glider` remains, `moon_base` builds `moon-base.glb`, and `rings` builds `rings.glb`, see `glide-rings-path.md`), shared
  helpers in `common.py`, `preview.py` for contact sheets. `pnpm assets:glide` rebuilds everything
  (set `BLENDER` if it isn't on PATH).
- `public/games/glide/*.glb` — the built assets, committed (~4.7 MB total, uncompressed).
- `src/games/glide/assets.ts` — loads a GLB into `asset → material slot → geometry`, default slot materials, rim light.
- `world.ts` / `level.ts` — `world.assets`, `world.slot()`, `model()` (single object) and `models()` (instanced).
- `glider.ts` — canopy and pilot come from `glider.glb`; the lines and wingtip trails follow the new canopy.
- `index.ts` — level loading is async (fetches the level's GLB); GTAO in the post pipeline.
- `levels/*.ts` — each level places Blender assets instead of primitives; `LevelDef.models`, `SkyDef.rim`.

## Impact
- **Assets carry their colour in vertex colours**: Blender paints albedo per face corner and multiplies in ambient
  occlusion baked with Cycles. Material slots only name a shading model (`matte`, `gloss`, `glow`, `snow`, `ice`,
  or a level-specific one like `stone`, `cane`, `lolly`); the game supplies TSL materials per slot. No textures.
- **Sizes match the old colliders.** Each script's docstring lists the dimensions the game depends on (cane hook,
  spire pieces in tower radii, hall walls on the door planes, etc.). Changing a model means checking its colliders.
- **Spires are modular** (base, two stackable sections, crown) and normalised to radius 1, so the game scales and
  stacks them to any height.
- **Instancing per slot**: an instanced asset makes one `InstancedMesh` per material slot; per-instance colour only
  tints the slots a level marks as tinted (e.g. cottage plaster, gumdrop sugar).
- **Rendering**: smooth shading is now the default for `world.mat`; every prop material gets a rim light tinted per
  level (`sky.rim`); screen-space AO (GTAO, half resolution, MRT normals) fades out beyond ~260 m so fog and sky stay
  clean. Smoke columns and vortices fade at their silhouettes so they read as volumes, not tubes.
- **Loading**: each level fetches its GLB (1.3–1.6 MB) on first play; the glider GLB loads at mount. A level load
  that is superseded before it finishes is disposed.
- **Cost**: unchanged frame rate in testing (60 fps cap on all three courses, Apple GPU). Largest single meshes are
  the decorated tree and the donut (~18k tris each); instanced props are 400–4k tris.
