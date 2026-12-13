# Glide Moon Base — the rift

The pilot jumps from the ship, boosts through the orbital station and banks west into the lift valley. Beyond the meteor shower, the course descends over the glass gardens, crosses the rotating accelerator at node 15, then curls back around the eastern towers to the pad. Earth sits to the left of the launch heading.

## Layout

The colony spans a 215 m deep impact basin. The irregular terrain and basalt columns carry separate decks at elevations from −73 to +28 m. Bridges follow the actual slope between decks, with one box collider per truss span. The 244 m diameter accelerator rotates around its bore, so the ring of collision spheres stays fixed.

The station follows node 3. The launch height accounts for an 8.5 glide slope, a 42 m beam rise and a 20 m lift-ring rise. The last node sits 8 m before the pad center and about 7 m above the landing deck.

The menu hides the flight rings and widens the shadow camera for its orbit. Countdown restores the rings and close shadows. The Blender generator imports the architecture, cliffs and ice from `src/games/glide/blender/rift.py`. Rebuild with the Moon Base command in `src/games/glide/blender/build.sh` and refresh the map card with `pnpm previews:glide moon-base` against the development server.

Touching down from above inside the pad's 22 m deck radius also finishes the run. The swept contact test runs before scenery collision, so a low approach onto the front of the deck cannot crash before crossing the invisible finish line. The glider must clear the rim; side impacts remain collisions. The 14-ring quota still determines whether a completed run passes.

## Verification

Nine simulated runs at different meteor phases used the generated terrain, level colliders, hazards and flight integrator. Each reached the pad with all 21 score rings in about 108 seconds. The quota is 14 and par is 120 seconds. WebGPU captures checked the menu, launch, wheel approach and final turn. A collision sweep sampled the menu orbit at one-degree intervals.

---

# Original Moon Base design (superseded)

## Intent
The first real glide map, replacing the `scaffold` test course. The run starts in the open launch bay of a
mothership hovering high over the lunar surface, and the glider jumps off the bay's deck. It glides down a ring course over craters, through a pass in a ridge, rides an
anti-gravity lift beam, crosses a meteor shower and drops into a crater base, where it ends with a touchdown on
the landing pad. The two reference images (a crater base, a hovering ship) set the mood and composition only.
Nothing is copied, and there is no text or agency branding.

## Surfaces
- `src/games/glide/levels/moon-base.ts`: the level. It holds the terrain height and paint functions (pure,
  worker-safe), the course, the sky, and `build` for props, colliders, hazards and animation.
- `src/games/glide/blender/moon_base.py` → `public/games/glide/moon-base.glb` (~2.7 MB). Added to `build.sh`.
  Twenty-three assets, one top-level node each: `ship`, `dome`, `module`, `greenhouse`, `reactor`, `solar`,
  `walkway`, `pad`, `rocket`, `rover`, `astronaut`, `tanks`, `mast`, `lift`, `hangar`, `dish`, `container`,
  `lander`, `lamp`, `tower`, `drill`, `meteor`, `boulder`. The script's docstring
  lists the sizes the level depends on (launch bay and lip, pad deck height, module axis…).
- `src/games/glide/sky.ts`: `SkyDef.space`, `SkyDef.planets` (`PlanetDef`), `SkyDef.galaxy` and `SkyDef.meteors`.
- `src/games/glide/terrain.ts`: `TerrainDef.microRelief`, shader-only small craters and grain.
- `src/games/glide/terrain.ts` / `terrain-data.ts`: `TerrainDef.shadow`, baked sun shadows.
- `src/games/glide/level.ts`: `LevelRuntime.landing`. `index.ts`: the done-mode touchdown and the
  `createCourseVisuals(…, { gate })` call. `rings.ts`: the `gate` option (two lines).
- `public/games/glide/previews/moon-base.webp`. `scaffold` (level and preview) was deleted.

## Impact
- **Sky without air.** `space: true` turns off the horizon glow band and the sun scatter, and stars reach down to
  the horizon without twinkling. Fog stays on but starts at 1.8 km, with a regolith-grey below-horizon colour,
  so the far terrain softens without looking hazy. Other levels are unchanged: both flags default off, and the
  planet pass only runs for levels that list planets.
- **Planets** are painted into the background node. Each one is a lit hemisphere facing the viewer: view-plane
  coordinates give a surface normal, which is lit by the level's sun, so the terminator matches the scene
  lighting. There are three kinds: `terran` (noise continents, ice caps, drifting clouds, an atmosphere limb and
  halo), `banded` (warped gas-giant bands) and `rocky`, plus an optional ring whose near half passes in front of
  the disc. Discs over 15° get two extra noise octaves.
  - **Surface detail (2026-12-13).** All the planet shading sits in an `If` around each disc, so other sky
    pixels skip it.
    - `terran` adds forest, desert and highland biomes, turquoise shallows along the coasts, and clouds warped
      by a slower field, plus cirrus streaks. Highlands get relief lighting from finite differences of a height
      noise. There is a sun glint on open ocean, and a limb haze.
    - `banded` adds turbulent, warped bands and a great storm oval, with limb darkening.
    - `rocky` uses Worley-noise craters with relief.
    - City lights were removed: on the night side they read as stars painted on the planet. Snow on ridged
      peaks was removed too, because it traced white contour squiggles.
  - **The planets are meant to look huge (2026-12-13).** Earth has a 34° radius, centred 16° above the horizon
    and 12° right of the run's heading. It fills about a third of the sky and rises out of the far horizon. The
    ringed gas giant (12°) sits 84° away on the left, so the two never crowd each other. It swings into view on
    the course's left turns. A small moon (3.5°) sits high on the right.
- **Sky texture (2026-12-13).**
  - `galaxy` paints the Milky Way edge-on: a glowing band with clumps, dark dust lanes and two nebula tints,
    and the faint star layer thickens along it.
  - Space skies get a second, dense layer of faint stars, and star colour runs from warm to blue-white.
  - `meteors` adds shooting stars. Each slot fires once per period (2.6 s plus 1.37 s per slot index) along a
    hashed great circle, heading downwards with a tapering tail.
- **Long shadows on terrain.** The shadow map only covers ~90 m around the glider, and terrain doesn't cast into
  it. `TerrainDef.shadow` marches from every vertex towards the sun in the worker (up to `reach` metres) and
  darkens the vertex colour. The edge is softened by how far the horizon rises above the sun. On Moon Base
  (sun 15° up, 700 m reach) this adds ~0.2 s to the worker. The main thread is unaffected.
- **Surface detail (2026-12-13).** At 8 m cells the mesh alone looked like smooth sand. `TerrainDef.microRelief`
  adds relief the mesh can't hold, drawn by the fragment shader and bump-shaded with world-unit screen-space
  derivatives:
  - **Craters:** bowl craters at four scales (2.4/7/22/70 m cells, one candidate per domain-warped cell).
    Sizes follow a power law. Each crater is worn (shallow, soft rim) or fresh (deep, crisp rim, bright ejecta
    halo).
  - **Grain:** fBm regolith grain.
  - **Distance fade:** each scale fades out with distance before it can alias.
  - **Colour:** terrain colour uses the geometry normal, so paint doesn't follow the bumps. The regolith
    palette is more neutral grey, with darker maria in broad ragged patches.
  - **Cost:** the menu still holds 60 fps (headless Chrome, Apple GPU, 1280×770).
- **Terrain.** It is 4 km at 8 m cells (the loader doc's budget). A plateau steps down towards the base basin so
  the ground stays 40–90 m under the course. Named craters have raised rims, ejecta aprons and optional bright
  rays, and a hashed scatter of small craters covers the rest. The Spine ridge is carved into a pass by the
  course clearance. A ridged range rings the map, kept low on the far (−z) side so Earth clears the horizon.
  A deep crater under the ship makes the start feel high (~170 m above ground).
- **Start: jumping off the ship (2026-12-13).** The mothership is modelled at 1/2.4 scale, so in game it is
  ~77 m wide and ~290 m long. It hovers with its tail towards the course.
  - A launch bay is cut into the tail (boolean in Blender): ~22 × 13 m, with a deck that runs ~3.6 m past the
    hull. Its features are a hazard-striped lip with amber lights, wall ribs and light lines, roof light bars,
    and a striped mouth frame with red/green marker lights.
  - The glider starts 2 m short of the lip with the deck 1.8 m below its origin. This leaves the pod clear
    through the countdown bob. The ship's own bob is cut to ±0.15 m for the same reason.
  - The chase camera starts inside the bay, so the first view is the hangar framing the drop and Earth.
  - Colliders are boxes for the hull ahead of the bay, the hull either side of it and above it, and the
    nacelles. The bay itself stays open.
  - The bay sits in the hull's shadow. A point light near the mouth (900 cd, 90 m range) lights it.
  - Bay surfaces use a `bay` material slot without the prop rim light. Every surface in the bay is seen
    edge-on from inside, so the rim term washed the whole bay out to flat blue-grey.
  - The ridged edge range is kept low (30 m) behind the start so the hull clears the ground by ≥70 m.
- **Course and hazards** (existing systems only):
  - Boost special right out of the cradle. 16 rings, quota 11, par 100 s, ~2.9 km.
  - **Anti-gravity lift (2026-12-13).** It replaces the gas vents, whose noise plumes looked out of place.
    - It keeps the same wind volume (radius 22, 30 m/s² up) on the course between rings 5 and 6, carrying the
      `rise: 42` climb. The sim crashes without it, so the lift is required.
    - Visually it is a `lift` emitter pad (Blender) under two nested additive beam tubes, with bands climbing
      the beam.
    - The five decorative off-course vents were removed.
  - **Meteor shower (2026-12-13).** It replaces the drifting rocks: the user asked for meteors that rain down.
    - 16 fireballs fall at 140 m/s from 650 m out, 55–75° below the horizontal. Each has a flickering additive
      trail and a halo.
    - Each one hits the ground with a flash and an expanding dust shell, then falls again from a new hashed
      target on its own period.
    - 11 of them target the course between rings 8 and 11, within ±80 m sideways. They are knockers while
      falling.
    - The other 5 land out on the wider field for atmosphere.
  - **Levitating dust**: a drag volume over a small crater beside rings 12–13.
  - **Base expansion (2026-12-13).** The base read as cheap: a few toy buildings on empty ground.
    - **Layout:** new buildings claim footprints that avoid the core base and pass `clearOfCourse`, and each
      gets a collider.
    - **Solar:** the nine billboard panels became a field of vertical solar towers. Each has two gold-framed
      cell blankets on a 26 m mast, turned to the low sun.
    - **New structures:** an arched hangar with a lit interior and hazard-striped door, a 26 m radio
      telescope, a mining rig with derrick, hopper and conveyor, four habitat towers with lit window rings,
      three parked landers, and a container yard (instanced, tinted per instance through a `paint` slot).
    - **Roads and lamps:** graded roads are painted darker into the regolith (`ROADS`), with lamp posts along
      them throwing additive light pools.
  - Lift special before ring 10. In the base, rings pass over the solar farm, then between the glass dome and
    the greenhouse, and the walkway runs under the final approach.
- **Landing finish.** `LevelRuntime.landing` is the touchdown point (pad centre, deck + 1.1 m). When a level
  returns it, `createCourseVisuals` skips the generic finish gate. After the finish the glider flares and eases
  onto that point for 1.6 s instead of gliding on, and the toast says TOUCHDOWN. The course finish sits ~7 m
  above the deck and 8 m before the pad centre, along the approach. Levels without `landing` are unchanged.
- **Materials.** Props carry their colour in vertex colours with baked AO, as in the art pass. Level-specific
  slots: `glass` (transparent, clear face-on and silvered at grazing angles, no depth write), `hull` (low
  metalness with a cool rim), `solar` (glossy cells), `meteor` and `bay` (no rim light). All are created in `build`, so the compile
  step covers them.

## Verification (2026-12-12)
- **Flyability:** a headless sim (real `stepFlight`, `computeTerrainData` heightfield, the level's own colliders
  and hazards from `build` with stubbed assets, ring/special/finish logic copied from `stepRun`) flown by an
  autopilot that aims at each gate in order.
  - 16/16 rings, both specials, finish in 90.8 s. Minimum ground clearance was 11.5 m.
  - The meteor phase was varied by starting the hazard clock at different times (0–80 s). Every run finished
    16/16 with 0–1 knocks, without any dodging.
  - With vents disabled, the run crashes before ring 6, so the vent climb is required.
- **In the app** (headless Chrome with WebGPU on the Metal adapter, dev server): the same autopilot flew a full
  run through the real game loop. Result: 16/16 rings, touchdown on the pad, 92.5 s.
- **Load hitches** (the loader doc's `PerformanceObserver` long-task method, plus rAF frame times):
  - Cold Moon Base load through the loading screen took 1.8 s, with 0 long tasks from pick through 5 s of flight.
  - As the menu backdrop: 0 long tasks during the level load.
  - In this headless setup there is one ~55–65 ms task at menu mount and one ~80–115 ms frame early in the
    countdown. Test Flats shows the same pattern, so neither comes from this map.
- **Phone viewport** (touch emulation, 390×844 and 844×390): menu and flight HUD fit. Steering falls back to
  the drag stick when there is no tilt sensor.

## Verification (2026-12-13, art pass)
- **Assets:** rebuilt `moon-base.glb` with Blender 5.3.1. It holds all sixteen assets; the ship is 12.3k tris with
  the bay. The 2026-12-12 autopilot results still hold for the course, rings and hazards, which are unchanged.
  The terrain changed only behind the start, and the new ship colliders are all behind the glider.
- **In the app:** headless Chrome with WebGPU. The countdown frames the bay, and the glider flies out of it with
  no collider hit. Menu and preview were recaptured with `pnpm previews:glide moon-base`.
- **Second art pass (sky, planets, lift, meteor shower, base):**
  - The lift keeps the vent's exact wind volume, so the 2026-12-12 climb result still applies.
  - The meteor shower replaces the drifting knockers, and the 0–80 s phase sweep above was for those, so it
    has not been re-run. Falling meteors are knockers only while airborne and never lethal.
  - In headless Chrome the menu over the expanded base holds 60 fps.
