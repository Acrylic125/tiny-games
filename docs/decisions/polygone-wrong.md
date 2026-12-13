# PolyGone Wrong: isometric hex tower defence + exploration

## Intent
A new game at slug `polygone-wrong` (`src/games/polygone-wrong/`). The player defends a house on a
hex-plot board, explores neighbouring procedurally generated plots for resources, and survives nights.
Player cannot attack: turrets and walls do the fighting. Art: bright, soft, toy-like isometric farm-sim look
(chunky low-poly, saturated pastel greens/browns, soft shadows) — original, not a copy of any existing game.

## Board
- **Plot** = big hexagon on an axial plot grid (pointy-top). Each plot has a biome and a temperature.
- **Cell** = small hex inside a plot. A plot is a hex of cell-radius 3 → 37 cells (centre + rings 1..3).
  Cells use axial coords (q, r) local to the plot; global cell identity is `plotKey + cellKey`.
- **Footprints** are written as hex rows: `1` = one cell; `(2,1)` = a row of 2 above a row of 1 (3-cell
  triangle); `(2,3,2)` = a radius-1 hex (7 cells). Footprints rotate in 60° steps around their anchor cell.
- Camera: isometric orthographic, follows the player. Renders via `three/webgpu` only.

## World generation
- Start: one claimed `plains` plot at plot (0,0) with House (2,3,2) at the centre, 2 Turrets and a Carrot Farm
  pre-placed (player can move/rotate them only by normal rules — no free moves).
- Plots generate lazily when the player comes within one plot of an ungenerated plot.
- Temperature rule: candidate biomes are those whose temp is within ±3 of the MEAN temp of already-generated
  adjacent plots. Pick uniformly at random among candidates (seeded RNG). Plains 22, Forest 20, Desert 25.
- Biome contents: Plains — grass only. Forest — 2–3 Trees. Desert — 2–4 Shrubs (decor, walkable-blocking),
  35% chance of a Stone Mine entrance.
- **Claiming** (spec gap, decided here): a plot is claimed when the player places any build on an unclaimed
  plot that is adjacent to a claimed plot. Builds may only go on claimed plots or that claim-adjacent ring.

## Player
- Move: WASD / arrows on desktop; virtual joystick on touch, forced landscape (rotate-to-landscape overlay
  when portrait). Interact: `F` / on-screen button (with nothing in reach, `F` eats the selected food), acts on nearest interactable within 1.5 cells.
- Health 10, Hunger 10. Hunger −0.01 per cell of distance walked. Eating restores hunger; overflow heals.
  Hunger 0 → lose 0.1 health per cell walked (spec gap, decided here).
- Target priority 2. Hotbar of 5 slots (1–5 keys / tap) + unlimited backpack. Starts with Pickaxe, Axe.
- Movement is relative to the screen, eased (not instant) for weight, and slides along obstacles. Blocking: builds,
  every resource (incl. shrubs, mine entrances), the mine's exit cell, and any cell outside a generated plot (or
  outside the mine's single plot). Body radius 0.32 world units, so the player fits between two blockers.
- Interact (decided here): the nearest interaction within 1.5 cells is the target. Press runs `run()`; holding
  calls `hold(dt)` each frame and shows a progress ring; letting go, moving, or the target changing calls
  `release()`. A completed hold needs a fresh press before the next one starts.
- Gathering only needs the tool in the inventory; if it is on the hotbar it is auto-selected so the hand shows it.
  Hold progress resets when released. Tools are held in `hand-r`; other selected items are not shown in hand.
- Eating (decided here): F, the Eat chip above the hotbar, tapping the already-selected carrot slot, or "Eat a
  carrot" in the backpack. Refused (button wiggles) when hunger and health are both full.
- Death: when health reaches 0 from any source the player system emits `player:died` once, with cause
  `"starvation"` if the last health loss came from walking hungry, else `"attacked"`.
- Mines: the player enters a mine beside the exit, on the side facing the cave centre, and leaves to just in
  front (+z) of the entrance. Both emit `scene:changed`, which snaps the camera.
- Touch: floating joystick (bottom-left 42% × 62% of the screen), interact button bottom-right (it carries the
  hold ring), a fullscreen button under the vitals, and a rotate-your-phone screen while portrait. "Play
  fullscreen" enters fullscreen then tries `screen.orientation.lock("landscape")` (no-op on iPhone).

## Builds
| Build | Footprint | HP | Priority | Cost | Notes |
|---|---|---|---|---|---|
| House | (2,3,2) | 100 | 4 | not buildable | lose condition |
| Turret | 1 | 25 | 5 | 10 Stone, 1 Copper | 1 shot / 2s, 5 dmg, range 4 cells, ammo = stone (max 50 loaded); Attack Unit: no other Attack Unit within 2 cells |
| Wall | 1 | 20 | 1 | 2 Wood (was 2 Stone; see "Upgrades & economy") | Misc; starts as a wooden Palisade |
| Carrot Farm | (2,1) | 10 | 2 | 20 Carrots | +1 carrot / 3 min during day, stored on the farm until collected (interact) |

### Building (decided here)
- **Build mode**: `Q` or the right-edge Build button opens a menu (Turret / Wall / Carrot Farm with cost icons; greyed
  when unaffordable). Picking one shows a translucent ghost of the GLB plus footprint discs, green when valid, red
  with a reason otherwise. Desktop: ghost follows the cell under the mouse (ray vs ground plane y=0), click places,
  `R` rotates 60°, `Esc`/right-click/`Q` cancels. Touch: ghost starts two cells in front of the player, a tap moves
  it, and ✕ / ⟳ / ✓ buttons cancel, rotate, place. Build mode stays open after placing while the next one is
  affordable (rows of walls). Closed automatically in mines.
- **Validity** (`checkPlacement`, pure, tested in `building.test.mjs`): every footprint cell is on a generated plot
  that is claimed or adjacent to a claimed plot; cells are free (`occupiedCells`); not the player's cell; Attack
  Units keep `distance > 2` from every other Attack Unit's cells. Cost is checked separately. `placeBuild` pays,
  claims every unclaimed plot the footprint touches (`plot:claimed`), creates the build and emits `build:placed`.
- **Territory**: a cream outline runs around claimed land at all times; a faint white outline shows the claimable
  ring while building. Drawn by `placement.ts` from cell edges, not by `board.ts`.
- **Turrets**: target the nearest enemy within `TURRET.range` cells; the `head` node eases toward it; a yellow
  pellet homes on the target and applies damage on arrival (a pellet whose target died fizzles). Ammo shows as a
  pale bar over every turret; "Load stone (n/50)" moves stone up to the cap.
- **Farms**: grow only while `time.phase === "day"`, no cap on `stored`; the model shows up to 6 carrots
  (`carrot-1..6`). "Collect N carrots" moves them all to the inventory.
- **Hp bars**: billboarded 3D bars (not DOM, so no camera lag) over damaged builds only. Destroyed builds burst
  into debris.

### Building API (for other systems)
- `damageBuild(state, events, id, amount)` from `builds.ts`: subtracts hp and returns `true` if this hit destroyed the
  build. On destruction it deletes `state.builds[id]`, emits `build:destroyed { id }`, and for the house also
  `house:destroyed { id }` (checkpoints handle the loss). Unknown ids are a no-op returning `false`.
- Turrets delete enemies they kill (`hp <= 0`) and emit `enemy:killed { id }`.
- `build:mode { active }` fires when build mode opens/closes; while active, canvas clicks/taps place the ghost.

Copper source (spec gap, decided here): mines contain stone ores and a rarer copper ore.

## Resources
- Tree: needs Axe, 10 s to chop → Wood; regrows after 10 min.
- Stone ore (inside mines): needs Pickaxe, 5 s → Stone; recovers after 3 min. Copper ore: 8 s → Copper; 6 min.
- Resources are permanent fixtures (cannot be cleared).
- **Mine** = separate isolated scene: a single plot-sized cave floor with a few ores and an exit. Enter/exit by
  interacting with the entrance. Time keeps running outside while in the mine.

## Day / night
- (Wave sizes, timings, dawn retreat and the roster below are superseded by "Night threats (expansion)".)
- Day 5 min, night 5 min. At night enemies spawn on unclaimed plots adjacent to claimed plots, and also near
  the player if the player stands on an unclaimed plot.
- Enemies: Goblin (10 HP, 2 dmg/s, 0.8× player speed), Wolf (8 HP, 3 dmg/s, 1× speed, on acquiring a target
  lunges at 2× speed for 1 s), Dweller (6 HP, 0 dmg, 2× speed, steals carrots stored on farms, then flees).
- Spawn table: Plains → Goblin; Forest → Goblin, Wolf; Desert → Goblin, Dweller.
- Targeting: choose highest (priority / distance-weighted) target. If the path to it is blocked by an object
  with health, attack the blocking object instead.
- Implementation:
  - Clock (`daynight.ts`): `state.time.phaseTime` counts up; day → night emits `day:dusk`, night → day increments
    `day` and emits `day:dawn`. Lighting is keyframed over the 10-min cycle (sunrise → noon = `DAYLIGHT` → sunset
    over the last 50 s of day → moonlit blue night → sunrise over the last 35 s of night), lerping sky, water, sun
    colour/intensity/direction (`lights.direction`) and the hemisphere light. Night stays bright enough to play.
    HUD clock pill, top centre: day N, phase, time left, progress bar.
  - Spawning (`spawning.ts`, driven by `enemies.ts`): waves at night 12 s, 52 s, 92 s… (every 40 s), `min(day, 6)`
    enemies per wave on random free cells of the claim ring (unclaimed generated plots touching a claimed plot),
    type from the cell's biome `spawns`. If the player is in the overworld on an unclaimed plot, +1 per wave
    3–5 cells from them. Max 24 alive. Mines never spawn (and enemies never enter them).
  - Targeting (`targeting.ts`): score = `priority / (1 + cells / 4)` over builds and the player (when in the
    overworld and alive). Route = A* over cells: resources and ungenerated land are impassable, builds cost +8 steps.
    So enemies walk around short obstacles but break through a wall ring; the first build on the route becomes the
    attack target. Re-targeted and re-routed every 0.5 s (staggered).
  - Combat (`enemies.ts`): speed = `ENEMIES.speed × PLAYER.speed`. In reach (1.15 cells of a build cell, 0.8 of the
    player) they deal `dps` via `damageBuild` / `player.health`. Wolves lunge (2× for 1 s) when they get a first
    target or their old target is gone. Dwellers ignore everything but farms with `stored > 0`, route without breaking
    builds, take all stored carrots (`carrying`, shown by the GLB `loot` node) and flee. Without carrots they skulk on
    unclaimed land.
  - Dawn: every enemy flees straight away from the base centre for 3 s and despawns (shrinking out once off the
    claimed area + ring). Stolen carrots are lost when a Dweller escapes. Killing it does not drop them.
  - `enemy-view.ts` animates the GLB nodes (goblin legs/arms + club swing, wolf legs/tail + bite, dweller waddle),
    pops on spawn and on hits, and shows red hp bars once damaged (`createBars` from `builds.ts`).
  - Debug (`?debug`): `N` skips to the end of the current phase.

## Checkpoints
- At each dawn a checkpoint snapshot is taken. Checkpoints form a tree: restoring an older one and playing on
  creates a new branch. On house destroyed or player death, show the checkpoint tree; default is the parent.
- Snapshot = full serialisable `GameState` (no three.js objects). Persist to localStorage (try/catch).
- Implementation (`checkpoints/`): the root node is the run's start (Day 1). `day:dawn` adds a child of the active
  node and makes it active. Restore = `ctx.state = structuredClone(snapshot)`, emit `state:replaced`, re-snap the
  camera; `state.scene` comes with the snapshot so mines restore too. The next dawn branches under the restored node.
- Loss: `player:died` / `house:destroyed` set `ctx.paused` (the loop skips system updates, view still renders) and
  show "Run lost": primary "Revert to last checkpoint" = the active node (the latest checkpoint on this branch),
  plus the tree to pick any other. The top-right "Checkpoints" button (`data-hud="checkpoints"`) opens the same
  tree any time, paused while open (Esc / ✕ / backdrop closes). "New game" needs two taps and wipes the tree.
- Persistence: `localStorage["polygone-wrong:save:v1"]` = `{ tree, live, lost }`, written every 10 s, on pagehide,
  dawn, restore and loss. Loaded on mount by `createCheckpoints` and validated with Zod (`checkpoints/schema.ts`,
  typed `z.ZodType<GameState>` so a new `GameState` field fails to compile until the schema learns it). An invalid
  or old save is ignored. On quota errors the oldest checkpoint off the active path is dropped (its children move
  to its parent) until the write fits. No thumbnails (not worth the storage).
- Debug: add `?debug` to the URL; Shift+N forces dawn, Shift+K kills the player, Shift+H destroys the house.

## Module layout (`src/games/polygone-wrong/`)
- `index.ts` — GameModule: renderer setup, builds `GameCtx`, runs `systems` then `view.sync` then the camera each frame.
- `context.ts` — `GameCtx`, `System`, `SystemFactory`. `systems.ts` — the ordered system list; add a system with one line.
- `events.ts` — typed event bus (`ctx.events.on/emit`); add events to the `GameEvents` map.
- `state.ts` — serialisable `GameState` plus definition tables (`ITEMS`, `BUILDS`, `TURRET`, `FARM`, `RESOURCES`,
  `ENEMIES`, `BIOMES`, `PLAYER`, `DAY`) and `occupiedCells`. Plain types, no Zod (state is produced in-process).
- `hex.ts` — plot/cell math, footprints, rotation, world conversion, occupancy. `worldgen.ts` — seeded RNG,
  start layout, temp rule, lazy plot + mine generation. `streaming.ts` — system that generates plots near the player.
- `render/` — `camera.ts` (iso orthographic rig, `focus`, `screenToGround`), `scene.ts` (lights, sea, turnable
  `direction` toward the sun), `board.ts`
  (plot tile meshes), `view.ts` (diffs `GameState` into meshes by id). `assets.ts` — GLB with primitive fallback.
- Player: `player.ts` (movement, hunger, death, interact loop, limb animation, camera focus, wheel zoom),
  `input.ts` (keyboard + joystick intent), `joystick.ts` (touch controls, landscape overlay), `walkable.ts`
  (collision map, `spotNear`), `vitals.ts` (pure `walk` / `eat`, tested in `vitals.test.mjs`).
- Resources: `gather.ts` (tree/ore interactions, cooldown ticking for all scenes), `mine.ts` (enter/leave).
- `hud/` — `index.ts` (vitals, hotbar, backpack, eating), `prompt.ts` (floating interaction label + ring),
  `layout.ts` (`CARD` style, `iconUrl`, `screenPos`, `popItem` "+1" pickups, `hudSlot`).
  `hudSlot(ctx.overlay, "clock" | "checkpoint")` returns a find-or-create container (`[data-hud-slot=clock]` top
  centre, `[data-hud-slot=checkpoint]` top right) for other systems' HUD pieces; the containers are
  `pointer-events: none`, so interactive children add `pointer-events-auto`. The vitals card sits top-left and the
  hotbar bottom-centre; keys used by the HUD: 1–5, E (backpack), Esc (close backpack); F is interact-or-eat in player.ts.
- Building: `placement.ts` (rules, build mode UI, ghost, territory borders), `builds.ts` (`damageBuild`, hp bars,
  debris, `createBars`, `buildCentre`), `turret.ts`, `farm.ts`.
- Day/night & combat: `daynight.ts` (clock, lighting, HUD clock), `spawning.ts` (pure wave helpers), `targeting.ts`
  (pure scoring + A*), `enemies.ts` (spawn timing + AI system), `enemy-view.ts` (animation, hp bars). Tests:
  `targeting.test.mjs`, `enemies.test.mjs` (headless AI runs).
- Fun & feel: `feedback.ts` (state diffs → feedback events), `objectives.ts` (goals, hints, mine marker; tested in
  `objectives.test.mjs`), `juice.ts` (shake, vignette, particles, bounces, dawn card), `audio.ts` (procedural
  SFX + ambience, mute). `sim.mjs` is the headless balance harness. See "Fun, feel & balance".
- `checkpoints/` — `tree.ts` (pure tree ops + layout, tested in `checkpoints.test.mjs`), `schema.ts` (Zod save
  schema), `ui.ts` (button, tree viewer, run-lost modal), `index.ts` (system: dawn snapshots, restore, autosave).
- Systems are `createX(ctx)` returning `{ update(dt), dispose() }`. They mutate `ctx.state`; they never create meshes
  for state entities (the view does) and must re-read `ctx.state` each frame, since a checkpoint restore replaces it
  and emits `state:replaced`.
- Cell coordinates in state are **global** axial cells (one coordinate space for the whole overworld), not
  plot-local; `cellToPlot` gives the plot and local offset. Mine interiors use their own cells around (0,0).
- Builds are placed at their anchor cell and rotated about it (matching the GLB origin convention).
- `GameCtx.paused`: while true the loop skips every system's `update`; the view still syncs and renders.
- Tests: `node --test src/games/polygone-wrong/*.test.mjs` (`resolve-ts.mjs` adds `.ts` to relative imports).
- Assets: `public/games/polygone-wrong/*.glb`, built by `src/games/polygone-wrong/blender/*.py` + `build.sh`.

## Playtest fixes (2026-12-13)
- **Monsters hard to see:** camera view height 20 → 15, enemies drawn at 1.35× with a red ground ring, and
  off-screen enemies get an arrow on the screen edge (`enemy-view.ts`). Waves start 6 s into the night and are
  `day + 1` strong (capped at 6), so night 1 visibly has monsters.
- **HUD too small:** the overlay redefines Tailwind's `--spacing` and `--text-*` (`index.ts`), scaling every
  HUD panel together: about 1.6× on a large desktop window and unchanged on a phone held landscape. Use Tailwind
  scale classes (not px) in HUD code so they follow.
- **Keys:** F interacts (or eats when nothing is in reach), E toggles the backpack.
- **Diagonal moves stalling on obstacles:** collision now tries the step rotated up to ±69° (scaled by its forward
  share) instead of world-axis-only slides, which were diagonals on screen and dead-ended against hex edges.
- `?debug` exposes the live `GameCtx` as `window.polygone` for scripted browser checks.
- **Still no monsters (second pass):** measured over a natural dusk, night 1 spawned 2 enemies per 40 s wave and
  the pre-loaded turrets killed each wave ~4 s after it came on screen. Now: waves every 20 s of `day + 2`
  (cap 8, 30 alive), spawned on the far half of ring plots so they visibly walk in; the clock shows
  "N monsters · N slain" at night; day 1 starts with 2 minutes of daylight left (later days are the full 5).
  Fixed `enemies.ts` reading the wave index from a daytime clock at startup, which would have skipped waves.
- World-anchored DOM (interact prompt, item pops, off-screen arrows) scales with camera zoom (`rig.zoom`);
  hp/ammo bars are world meshes and already did.
- **Build options menu:** F on a turret opens `hud/options.ts`, a panel docked on the left (title, stats, actions)
  instead of loading stone directly. Turret actions: Load stone, and a disabled Upgrade ("Coming soon") that
  reserves the slot for upgrades. Other builds can open the same panel by returning an `OptionsView`.
- The interact prompt now scales about its bottom-centre (`transform-origin: 50% 100%`), so zooming doesn't
  slide it off its target.

## Terrain & biomes (expansion)
Goal: exploring should surprise and pay off, while keeping the spec's ±3° temperature rule (unchanged: candidates
are biomes within ±3 of the mean temp of generated neighbours, picked uniformly).

### Biomes and the temperature chain
Temps are spaced ≤3 apart, so the rule always has a candidate and biomes form one chain from cold to hot:

| Biome | Temp | Contents | Night spawns |
|---|---|---|---|
| Tundra | 17 | snow; 2–3 Pines, 0–1 Boulder, a 2–4 cell frozen pond; 30% mine (iron-rich) | wolf |
| Highlands | 18 | rocky grey-green; 2–3 Boulders, 1–2 Pines, 1–2 Crags; 40% mine (iron) | wolf, goblin |
| Forest | 20 | 2–3 Trees (unchanged) | goblin, wolf |
| Lake | 21 | a 7–11 cell lake (rings 0–2 only, so the edge stays walkable), 2–3 Reeds, 1–2 Clay Banks, 0–1 Berry Bush | goblin, wolf |
| Plains | 22 | grass (unchanged) | goblin |
| Meadow | 24 | flower carpet; 2–3 Berry Bushes | goblin, dweller |
| Desert | 25 | 2–4 Shrubs, 35% mine (unchanged) | goblin, dweller |

Temps of the new biomes were tuned by simulation (100 seeds, radius 4–5), since averaging neighbours pulls
the world toward the middle of the range: with Tundra at 15 it almost never appeared (0.5%). Result now: plains ~22%,
lake ~20%, forest ~17%, meadow ~16%, desert ~12%, highlands ~8%, tundra ~4% (a rare find next to forests and
highlands). Desert dropped from ~33% to ~12%, so copper is no longer desert-only: highland mines always hold one
copper ore and most chests hold some.

### New items (`ITEMS`, for other threads to consume)
- `berries` — food 1 (half a carrot), hand-picked from Berry Bushes. Eaten like carrots.
- `clay` — from Clay Banks on lake shores (pickaxe). No use yet: reserved for upgrades/builds.
- `iron` — from Iron Ore in Highlands/Tundra mines (pickaxe). No use yet: reserved for upgrades/builds.

### New resources (`RESOURCES`)
| Resource | Gather | Notes |
|---|---|---|
| Pine | Axe 10 s → Wood, regrows 10 min | snow-dusted; Highlands/Tundra |
| Boulder | Pickaxe 6 s → Stone, recovers 4 min | surface stone source outside mines |
| Clay Bank | Pickaxe 4 s → Clay, 200 s | lake shores |
| Berry Bush | by hand 1.5 s → Berries, regrows 4 min | Meadow, Lake |
| Iron Ore | Pickaxe 10 s → Iron, 7 min | mines under Highlands/Tundra |
| Crag, Reeds, Ruined Pillar | — | blocking decor |
| Water | — | one per lake/pond cell: blocks walking, building and enemy routes like any resource; drawn by the board |
| Chest / Open Chest | interact once | ruins loot (below) |

`RESOURCES[x].gather.tool` may now be `null` (gathered by hand).

### Ruins (surprise feature)
12% of plots 2+ plots from the start (any biome but Lake) carry ruins: a Chest near the centre ringed by 2–3
broken pillars. "Open Chest" gives a one-time, biome-flavoured loot bundle and the chest turns into `chest-open`
for good (a type swap, so it survives checkpoints with no extra state).

### Mines by biome
The mine's biome is the entrance plot's biome. Desert: stone 3–5 + copper 1–2 (unchanged). Highlands: stone 2–4,
iron 1–2, copper 1. Tundra: stone 2–3, iron 2–3.

### Ground rendering (`render/board.ts`)
- Each biome has 2–3 tile colours picked per cell by hash (patchy fields), a grout colour and a bank `side` colour
  on tile sides. Highlands tiles are raised 0–0.1 at random (rocky), tundra 0–0.04; walkable ground stays at y≈0,
  so units never sink visibly.
- Ground decor is merged into the plot mesh (one draw call per plot) and kept under ~0.15 tall so builds cover it:
  grass tufts (plains/lake), flower carpets (meadow), mushrooms (forest), pebbles (desert/highlands), heather
  (highlands), snow lumps (tundra).
- Water cells are sunken (surface at −0.17, so tile sides read as banks) with lily pads; tundra ponds are pale ice
  at −0.07 with a glint. The view passes each plot's water cells to the board when it (re)builds the plot mesh;
  water resources themselves have no model. Unclaimed snow is muted less than other ground (it went grey).

### Implementation notes
- `worldgen.ts`: water first (lake blob grown from ring 0–1, capped to ring 2), then ruins, then biome contents;
  `rollLoot(state, biome)` (seeded) and `MINE_ORES` per biome. `ruins.ts`: the Open Chest interaction (emits
  `ruins:looted { id, loot }`). Eating takes any food: `eat(player, item = "carrot")`.
- Models: `blender/terrain.py` (registered into `assets.py`'s builders; icons for berries/clay/iron in `build.sh`).
- Tests (`worldgen.test.mjs`): the candidate table at both ends of the chain, no temperature gap > 3, every biome
  reachable (cold ones never next to the start), per-biome contents, lakes connected and inside ring 2, ruins rate
  and placement, loot, biome-dependent mine ores.

## Upgrades & economy (expansion)
Goal: give wood a use, make building and progression deep. All numbers live in `state.ts` tables
(`BUILDS`, `LEVELS`, `ATTACKERS`, `SPIKES`, `FARM.levels`, `TOOLS`, `REPAIR`, `UNLOCK_HOUSE_LEVEL`) for the balance pass.

### Progression spine (decided here)
- **The house level is the tech level.** No other build can be upgraded past the house's level, and some builds
  unlock by house level (`UNLOCK_HOUSE_LEVEL`: Ballista at 2). Upgrading the house is the big goal of each stage.
- Materials climb wood → stone → copper → clay/iron (the terrain thread's Lake clay banks and Highlands iron), and
  each tier asks for the next material: level 2 upgrades are wood/stone/copper, level 3 needs clay and/or iron.
- **Wood uses:** Palisade walls, Spike Traps, Workbench, Ballista (build + ammo), house/turret/farm upgrades,
  tool crafting, repairs.

### Build levels (`LEVELS`; upgrade cost = cost to reach that level)
| Build | Lv1 (as placed) | Lv2 | Lv3 |
|---|---|---|---|
| House | House, 100 hp | Farmhouse, 160 hp: 20 wood, 15 stone, 2 copper | Manor, 240 hp: 15 stone, 5 copper, 8 clay, 4 iron |
| Turret | 25 hp | Copper Turret, 35 hp: 4 wood, 8 stone, 3 copper | Twin Turret, 50 hp: 6 wood, 4 copper, 3 iron |
| Wall | Palisade, 10 hp (build 3 wood) | Stone Wall, 25 hp: 3 stone | Brick Rampart, 45 hp: 2 clay, 1 iron |
| Carrot Farm | 10 hp | Fenced Farm, 20 hp: 10 wood, 4 stone | Irrigated Farm, 30 hp: 3 copper, 6 clay |
| Spike Trap | 15 hp (build 4 wood, 1 stone) | Iron Spikes, 30 hp: 2 stone, 2 iron | — |
| Ballista | 30 hp (build 15 wood, 6 stone, 2 copper; needs house Lv2) | Heavy Ballista, 45 hp: 10 wood, 2 copper, 3 iron | — |
| Workbench | 15 hp (build 10 wood, 2 stone) | — | — |

- Upgrading keeps damage taken (hp rises by the max-hp difference), emits `build:upgraded { id, level }`.
- **Repair** (every build): each press restores `REPAIR.fraction` = 25% of max hp (capped at full) for the level's
  `repair` cost (e.g. Palisade 1 wood, Stone Wall 1 stone, Turret 2 stone; see `LEVELS`). Emits `build:repaired`.

### Attack builds (`ATTACKERS`, one ammo item per shot; Attack Unit spacing unchanged)
| | interval s | damage | range | max ammo | ammo |
|---|---|---|---|---|---|
| Turret Lv1 / Lv2 / Lv3 | 2 / 1.5 / 1 | 5 / 6 / 7 | 4 / 4.5 / 5 | 50 / 80 / 120 | stone |
| Ballista Lv1 / Lv2 | 4 / 3.2 | 15 / 22 | 7 / 8 | 20 / 30 | wood |
- Twin Turrets alternate two side barrels. Ballistas fire wooden bolts (speed 20 vs pellets 14). Both target the
  nearest enemy in range (`turretTarget(state, from, range)`).

### Other builds
- **Spike Trap** (Defence, priority 0 so enemies never choose it, only hack through it when it blocks a route):
  every enemy within `SPIKES.radius` = 1.2 cells takes 1.5 / 3 dps (Lv1/Lv2). Traps stack; the `stakes` node jabs
  while something is in reach. Not an Attack Unit, so traps can be packed.
- **Carrot Farm levels** (`FARM.levels`): one carrot per 180 / 120 / 80 s of daylight, storage capacity 6 / 10 / 16
  (decided here: farms now stop growing when full — previously uncapped — so storage upgrades matter).
- **Workbench**: F opens tool crafting.

### Tools (`TOOLS`, shared by Axe and Pickaxe; `player.tools = { axe, pickaxe }` tier, default 1)
| Tier | Name | gather speed | yield | craft cost (at a Workbench) |
|---|---|---|---|---|
| 1 | Axe / Pickaxe | 1× | 1 | start |
| 2 | Stone … | 1.5× | 1 | 4 wood, 6 stone |
| 3 | Copper … | 2× | 1 | 4 wood, 5 copper |
| 4 | Iron … | 2.5× | 2 | 4 wood, 4 iron |
- Tools stay the same items (`axe`, `pickaxe`); the tier lives in `player.tools`. `gather.ts` divides hold time by
  `speed` and adds `yield` items. Bare-hand gathering (berries) is always tier 1. Emits `tool:upgraded`.

### UI
- **F on any build** opens the options panel (`hud/options.ts`, docked bottom-left on desktop, left-centre on touch):
  title + "Lv n/max" badge, stats with next-level previews ("5 → 6"), type actions (Load stone/wood, Collect carrots,
  Craft tool tiers), then Upgrade (cost chips, missing amounts red; disabled reason e.g. "Needs Farmhouse",
  "Need Copper") and Repair. A farm with carrots waiting still collects straight away on F. Big builds are reached
  from their nearest footprint cell, so the house has a panel too.
- **Build menu (Q)** has tabs: Defence (Wall, Spike Trap, Turret, Ballista) and Base (Carrot Farm, Workbench).
  Locked entries show "🔒 House Lv n". It opens beside the Build button, vertically centred.
- Upgrade feedback: the model bounces (0.45 s, +22%) and throws gold sparks (`builds.ts`).

### Models
- Tier convention (`showLevel` in `builds.ts`): a GLB node named `lv-N` / `<prefix>-lv-N` shows only at level N;
  `lv-N-up` from level N on. Applied to placed builds (when the level changes) and to the build ghost (level 1).
- `blender/economy.py` (registered into `assets.py`): turret `lv-2-up` copper bands + `head-lv-2-up` plates,
  `lv-3-up` iron studs + `head-lv-3-up` twin side barrels and pennant; wall `lv-1` palisade, `lv-2` stone, `lv-3`
  brick rampart with iron band and spikes; farm `lv-2-up` fence, `lv-3-up` scarecrow + barrel + copper pipe; house
  `lv-2-up` lanterns, flag, log pile, `lv-3-up` stone tower with copper roof + banner; new `spikes` (`stakes` →
  `lv-1` wood / `lv-2` iron), `ballista` (`head` + `lv-2-up` / `head-lv-2-up`), `workbench`.

### Implementation
- `upgrades.ts` (pure, tested in `upgrades.test.mjs`): `upgradeInfo/upgradeBuild`, `repairInfo/repairBuild`,
  `houseLevel`, `lockedUntil`, `maxHp`, `attackStats`, `farmStats`, `spikeDps`, `toolStats`, `toolUpgradeInfo/upgradeTool`.
- `build-options.ts` (system): one interaction per build + the shared options panel. `turret.ts` handles turrets and
  ballistas and exports `hurtEnemy` (shared kill path, emits `enemy:killed`) and `loadAmmo`. `traps.ts`: spike damage.
  `farm.ts` only grows and shows carrots now.
- State: `BuildState.level` (1-based) and `PlayerState.tools`; the save schema defaults both, so old saves load.
- Not done: a Lantern/beacon that slows enemies (needs an enemy speed hook in `enemies.ts`); hand model doesn't change
  with tool tier; walls/houses having interactions means F next to them opens the panel instead of eating (eat via
  the Eat chip or the hotbar).


## Night threats (expansion)
Goal: nights that are tense, varied and readable, where building choices matter. Players still can't attack:
turrets, ballistas, traps and walls fight, and the player runs. Every number below lives in `ENEMIES`
(`state.ts`), `SPAWN` (`spawning.ts`) or `FLEE` / `CHASE` / `BLAST` / `LOOT` (`enemies.ts`), so the balance pass
can tune them there.

### Roster (`ENEMIES`)
| Enemy | HP | Dmg | Speed | Role / move | Notes | From night | Weight | Threat × pack | Loot |
|---|---|---|---|---|---|---|---|---|---|
| Goblin | 10 | 2/s | 0.8 | melee / walk | as before | 1 | 6 | 1 | 25% 1 stone |
| Wolf | 8 | 3/s | 1.0 | melee / walk | lunge 2× for 1 s; player bias 1.5 | 1 | 4 | 1 | 20% 1 stone |
| Dweller | 6 | 0 | 2.0 | steal / walk | raids stocked farms; never hunts the player | 1 | 3 | 1 | 30% 1 carrot, plus any carrots it carried |
| Bat | 2 | 0.5/s | 1.2 | melee / **fly** | flies straight over everything; player bias 3 | 2 | 3 | 0.5 × 3 | — |
| Brute | 40 | 4/s | 0.55 | melee / walk | ×3 damage to walls; break cost 2 (smashes instead of detouring); ignores the player | 3 | 2 | 3 | 2 stone; 20% 1 copper |
| Spitter | 8 | 3 per shot / 1.8 s | 0.7 | **ranged** 3.5 cells | stops at range and lobs; the first build on the line takes the hit, resources are cover | 3 | 3 | 2 | 30% stone, 15% copper |
| Bomber | 6 | 12 blast | 1.1 | **explode** r 1.6 | arms a 1.2 s fuse next to its target, blasts every build within 1.6 cells (player takes 50%); killing it first stops the blast and it drops nothing when it blows | 4 | 2 | 2 | 50% 2 stone |
| Burrower | 16 | 3/s | 0.45 | melee / **tunnel** | routes under builds (walls don't stop it), sinks out of sight beneath them | 5 | 2 | 3 | 60% 2 stone, 25% copper |
| Shaman | 12 | 0 | 0.65 | **heal** 3 cells | trails the nearest ally at 2 cells and heals every hurt ally in range 2 hp/s | 6 | 1 | 3 | 50% copper |
| Ogre Warlord (boss) | 120 | 5/s | 0.5 | melee / walk | boss night only; ×2 vs walls, break cost 2; gold ring and screen health bar | 5 | 0 | — | 10 stone + 3 copper |

Speed is × `PLAYER.speed`. The player outruns everything except bats (1.2×) and a lunging wolf, so a chase can
always be escaped by running home into turret range.

Biome spawn lists (additive): Plains + brute, bomber, shaman; Forest + bat, spitter; Desert + burrower, spitter,
bomber; Meadow + bat, bomber; Lake + spitter, shaman; Highlands + brute, bat, burrower; Tundra + brute, bat. A
type only appears once `night ≥ fromNight` and is drawn by `weight` (no longer uniform).

### Night structure (`SPAWN`)
- Waves land at 10 s, 30 s, 50 s… (`firstWave` 10, `waveInterval` 20) up to 40 s before dawn (`quietBeforeDawn`):
  13 waves a night.
- **Telegraph:** each wave is planned 7 s before it lands (`telegraph`) into `state.night.plan` (fronts + each
  spawn's type and cell). A red light beam and pulsing hex ring stand on each front with a "⚠ N" countdown
  label (on the screen edge with an arrow when off view). The boss's front is gold.
- **Budget:** a wave spends `min(2 + night, 14)` threat points × a ramp from 0.7 (first wave) to 1.4 (last), so
  each night builds to a climax. It comes from 1 front, or 2 from night 3 (`twoFrontsFrom`). About 48 bodies
  on night 1, ~90 on night 4, ~165 on night 10 (headless tally over 4 seeds); 30 alive at most (`maxAlive`;
  bosses ignore the cap).
- **Boss nights:** every 5th night (`boss.every`) the Ogre Warlord joins wave 3 (`boss.wave`, 70 s in).
- **Horn & banners:** `night:horn` fires at dusk (`kind: "dusk"`), when each wave is telegraphed (`"wave"`, or
  `"boss"`). Banners: "Night N" (on boss nights: "Boss night: the Ogre Warlord is coming"), "Ogre Warlord!",
  "Ogre Warlord defeated!", and "Dawn · You survived night N".
- Out on unclaimed land, each wave also sends one hunter (a type with `playerBias > 0` from that plot's biome)
  3–5 cells from the player.

### Chasing the player (`CHASE`)
- A type with `playerBias > 0` locks onto the player when they are within 5 cells on unclaimed land
  (`aggroRadius`), and keeps chasing until they are 9 cells away (`leash`), die, or go into a mine. Otherwise
  target scoring is as before, with the player's priority × `playerBias`.
- Readability: a red "!" badge over every hunter, and a red screen-edge vignette that throbs faster with more
  chasers. `player:chased { chasers }` fires whenever the count changes (0 = safe): this is the tension-music hook.

### Loot (`LOOT`)
- On `enemy:killed` (turrets, ballistas, traps: anything that uses `hurtEnemy` or emits it), the enemy system
  rolls the type's `loot` into `state.night.drops`, scattered up to 0.5 cells. It reads the enemy from its own
  last-frame cache, since killers delete the enemy before emitting. Bomber self-destructs and dawn escapes
  drop nothing.
- Drops are bobbing item models with a gold ring. Within 2.5 cells they drift to the player (`magnet`, 6
  cells/s), and within 0.7 cells they're banked (`addItem`, "+N" pop). They last 150 s (`ttl`) and blink over
  the last 10 s. This makes going out at night risk vs reward.

### Dawn retreat
- At dawn every enemy flees along an A* route (no breaking) to free cells 10 cells further from the base
  centre (falling back to 5, then 3, then a straight line). So they walk round walls and rocks instead of
  through them. They vanish on escaping the claim ring, at the end of the route, or after 8 s
  (`FLEE.dawnSeconds`). Bats fly straight out.

### State, events and hooks for other threads
- `GameState.night = { plan: WavePlan | null, drops: Record<id, DropState> }`. `EnemyState.cooldown` (shot/heal
  timer) and mode `"fuse"`. The Zod schema defaults `night` and `cooldown`, so older saves still load.
- Events: `night:horn`, `wave:spawned`, `boss:spawned`, `boss:defeated`, `player:chased`, `enemy:shot`
  (`hit` = build id / "player" / null), `enemy:exploded`, `enemy:healed`, `loot:dropped`, `loot:collected`.
- Pure, node-testable: `planWave(state, day, wave)`, `spawnPlan(state, plan)`, `spawnWave(state, wave = 0)`
  (plan + spawn at once, for balance sims), `waveBudget`, `waveIndex`, `waveTime`, `lastWave`, `isBossNight`
  (spawning.ts); `dropLoot`, `tickDrops`, `explode`, `healPulse`, `lineHit` (enemies.ts).
  `findPath(..., canBreak, { breakCost?, tunnel? })` and `chooseTarget(state, from, playerBias = 1)` (targeting.ts).
  `waveSize` is gone (it was the old per-wave count).
- Traps / slows: enemy movement speed is computed in one place in `enemies.ts`
  (`def.speed × PLAYER.speed × CELL`, ×`lungeSpeed` while lunging). A slow or stun field on `EnemyState`
  would multiply in there.

### Presentation
- `enemy-view.ts`: animation for every type. Biped walk/attack for goblin, brute, ogre (two-fisted), spitter,
  shaman, bomber; bat wing flap and hover; spitter head recoil after a shot; shaman staff raise on a heal;
  bomber fuse spark that throbs, with the body swelling faster as the fuse runs down; burrower drill spin and
  body sunk under builds. Also spit gobs arcing (0.35 s), orange blast spheres (0.55 s), green heal rings
  (0.6 s), and the "!" hunt badges. The ogre is drawn 1.25× bigger with a gold ground ring.
- `night-view.ts` (new system after `createEnemyView`): wave beams and labels, banners, boss bar (top centre
  under the clock), chase vignette, and loot models.
- Models: `blender/night.py` (registered into `assets.py`), built by `pnpm assets:polygone bat brute bomber
  spitter burrower shaman ogre`. Limb nodes are `body`, `leg-l/r`, `arm-l/r`, `wing-l/r`, `head`, `fuse`,
  `drill`, `staff`. `assets.ts` has placeholders for them.

### Known issues / follow-ups
- Brute and ogre arms are plain cylinders. They read fine at game zoom but are the least polished models.
- Spitters outrange nothing (3.5 < turret range 4), so their threat is chip damage to walls and exposed builds.
  If they prove weak, give them 4.5 range so wall screens become mandatory.
- Burrowers under a build still take turret fire (being underground is only visual).
- Shaman heals stack when several shamans are near one ally.

## Fun, feel & balance (2026-12-13)

### Onboarding (`objectives.ts`)
- **Goals tracker** under the vitals card: the first unfinished goal (title, contextual hint, reward chips, 10
  progress dots). ✕ or `G` folds it into a "🎯 Goals n/10" pill; tapping the pill opens it again. Finishing one plays
  a green ✓ card with the reward over the tracker. Hints say "F"/"Q" on desktop and "the hand button"/"the Build
  button" on touch.
- Goals in order (any can finish early; the tracker shows the first unfinished): Chop a tree (+2 carrot) → Find a
  mine (+3 stone) → Mine some stone (+5 stone) → Load a turret (+2 carrot) → Survive the night (+5 stone) → Build a
  wall (+2 stone) → Harvest carrots (+3 stone) → Mine copper (+2 carrot) → Build a turret (+10 stone) → Reach day 4
  (+1 copper). Rewards are nudges, not an economy.
- Triggers: gather events for chop/stone (any resource whose `gather.item` is wood / stone), `scene` ≠ overworld for
  find-mine, `turret:loaded`, `day:dawn`, `build:placed` (wall / turret), a farm's `stored` dropping while the
  player stands within 3 cells (harvest; a Dweller's theft doesn't count), copper in the inventory, `time.day ≥ 4`.
- **One-off hint toasts** (top centre, 7 s, ✕): first dusk, first house hit, first mine entry, hunger < 3, health
  < 6, a turret at 0 ammo at night, standing on unclaimed land at night.
- **Mine marker**: while stone is the thing to get (current goal is find-mine / stone / copper, or the player has 0
  stone and a turret is under ¼ ammo), a pickaxe pin floats over the nearest mine the player hasn't entered (else
  the nearest mine, else the nearest desert plot) with "Mine · N cells"; off-screen it sits on the screen edge with
  an arrow, clear of the top HUD and the hotbar.
- State: `GameState.objectives = { done, hints, collapsed }`, Zod-defaulted in `checkpoints/schema.ts` so older
  saves load. `createWorld` initialises it.

### Feedback events (`feedback.ts`)
Runs after every other gameplay system, diffs this frame's state against the last, and emits `item:gained`,
`resource:gathered`, `turret:fired`, `turret:loaded`, `enemy:spawned`, `enemy:hurt`, `enemy:died` (with last known
position), `build:damaged` and `player:hurt` (continuous damage summed and flushed every 0.25 s), `carrot:grown`.
`player.ts` emits `player:swing` at the peak of each gathering swing (the only one feedback can't infer). Owning
systems may emit these directly later; then drop the matching diff here. A restore re-baselines silently.

### Audio (`audio.ts`)
- All procedural WebAudio (oscillators + one shared noise buffer), no asset files. Created on the first key /
  pointer / touch (autoplay rules). Master → compressor; world sounds fade with distance from the player.
- SFX: chop (thunk), mine (clink, slight random pitch), pickup (two-note blip pitched per item), place (thud +
  chime), turret shot, turret load, enemy hit, enemy death, house hit (deep crunch), other-build hit, destroyed
  (crash), player hurt, explosion (`enemy:exploded`), dusk horn (also `night:horn` wave/boss horns), dawn chime
  arpeggio, goal jingle, UI click on any button. Rapid repeats are rate-limited per sound.
- Ambience crossfades on phase/scene: day = soft breathing chord + random birdsong; night = detuned low saw drone
  under a slowly sweeping filter + crickets + a heartbeat that speeds up and gets louder with live monsters (up to
  12); mines = filtered-noise air + drips.
- Mute: speaker button under the Checkpoints button, or `M`; stored in `localStorage["polygone-wrong:muted"]`
  (try/catch).

### Juice (`juice.ts`)
- Screen shake via `rig.shake` (new on the camera rig, added on top of the smoothed centre, never eased): house
  hits, any build destroyed, explosions, player hurt. Trauma model (offset ∝ trauma²), decays 1.6/s.
- Red edge vignette flashes on `player:hurt`, and pulses while health < 30%. (night-view.ts has a separate chase
  vignette; they can stack.)
- Footstep dust every 0.85 cells walked (grey in mines); wood/stone/copper chips on every swing and a burst when a
  resource is gathered; white-gold poof on enemy death; dust ring + overshoot grow-in bounce on `build:placed`, a
  squash on `turret:loaded`; the hotbar slot that just received an item pops and glows.
- Dawn card: "Night N survived!" with monsters slain, carrots grown (since the last dawn), carrots stolen, builds
  lost, house hp, plus confetti. Click to dismiss, else 5.2 s.

### Balance sim (`sim.mjs`)
`node src/games/polygone-wrong/sim.mjs [--nights 7] [--seeds 1,2,3] [--profiles idle,turtle,builder] [--set
"TABLE.path=value;..."] [--startAmmo n] [--fps 30] [--trace] [--json]`

- Runs the real `createEnemies` (spawning, AI, loot), `createTurrets`, `createTraps` and `growFarms` against
  `createWorld(seed)`, with a stub ctx (an unrendered `THREE.Scene`, `view.objectFor` → undefined). Its own clock
  replaces `daynight.ts` (lighting + DOM). `--set` mutates the live tables in `state.ts` / `spawning.ts` (e.g.
  `ATTACKERS.turret.levels.0.damage=10`), so number changes can be tried without editing code.
- Profiles: **idle** stands by the house and never acts. **turtle** gathers only what the turrets need (nearest
  ready ore by value / time, real gather seconds, regrow and walking time; explores ring by ring for a mine) and
  reloads at home every 10 s at night. **builder** also eats, repairs the house and turrets, buys turrets when it
  can, puts walls on a ring 4 cells out, and shelters in a mine if hurt with no food.
- Step 1/30 s (1/60 gives the same results; 1/15 lets pellets/AI skip and changes outcomes). 7 nights × 6 seeds ×
  3 profiles runs in about 3 s.
- Report per night: enemies spawned/killed, turret ammo at dusk / used / left, turrets, walls, builds lost, house
  min/end hp, player hp, carrots stolen, what was gathered that day; per seed: when and why the base fell.

### Sim findings (6 seeds, current numbers from all four threads as of 2026-12-13)
| Profile | Result |
|---|---|
| idle | falls on **night 1** on every seed, 78–154 s into the night |
| turtle | falls on night 1 on every seed (8 stone mined on day 1 doesn't change it) |
| builder | falls on night 1 on every seed |

Why (from `--trace`):
1. **Turret attrition decides everything.** Each wave arrives from one side, so one turret faces it alone. A goblin
   costs a 25-hp turret about 5 hp before it dies (approach + 2 shots at 2 s), so a starting turret is spent after
   ~5 goblins and nothing heals it. Night 1 sends 16–20 enemies; both turrets are gone by ~2 min, then the house
   falls in ~20 s. Halving goblin/wolf dps did not change the night-1 outcome, and doubling damage or ammo alone
   barely did. The limit is turret hp per goblin, not ammo.
2. **Stone income is far below the burn.** A mine has 3–5 stone ores (5 s, regrow 180 s): about 8 stone on day 1
   (120 s) and 13–21 on a full day, against 20–50 stone fired per night once the base holds.
3. **Copper is about 1 a day**, and the turret competes with ammo for stone, so the builder bought a 3rd turret
   only once in 6 runs across 5 nights.
4. **Dwellers linger.** With no stored carrots they skulk on the ring all night (4–6 alive by the end), which keeps
   the monster counter and the night heartbeat up after the real threat has passed.
5. Walls on a 4-cell ring rarely block a route, so they did nothing in the sim. Walls only help directly in front
   of turrets (a wall build hint/ghost rule could teach this).

### Recommended numbers (for the balance pass; tried with `--set`)
Recommended set: `LEVELS.turret[0].hp` and `BUILDS.turret.hp` 25 → **60**, `ATTACKERS.turret.levels[0].damage`
5 → **10**, starting turret ammo (`worldgen START.turretAmmo`) 20 → **40**, `SPAWN.budget.base` 2 → **1**,
`SPAWN.budget.perNight` 1 → **0.6**, `SPAWN.waveInterval` 20 → **30**, `RESOURCES["stone-ore"].gather.regrow`
180 → **60**.

| Profile | Current | Recommended set |
|---|---|---|
| idle | night 1 (6/6) | falls ~night 3 (avg 3.2) |
| turtle | night 1 (6/6) | ~night 4 (avg 4.2) |
| builder | night 1 (6/6) | nights 4–5 (avg 4.5); night 1–3 house untouched, night 4 house dips to ~35 |

With the set, builder nights 1–3 spend 20–33 stone of 80–90 loaded and hold at full house hp. Night 4 is the
first real test, and night 5 (boss) is the wall. That's a good curve for a first run: a new player survives the
tutorial night with no input, and play visibly matters. Further levers, not yet tried:
- Turret hp regen during the day (e.g. 1 hp/10 s), or make repair cost wood instead of stone so it doesn't compete
  with ammo.
- More stone ores per mine (3–5 → 5–7), or boulders in more biomes, so the turret (10 stone) stops competing with
  ammo.
- Copper ore regrow 360 → 180 made no difference in the sim, because the builder spends stone on ammo first.
- Dwellers should leave after ~60 s with nothing to steal.
- The builder AI is simple: it never upgrades turrets, never places walls tactically, never builds ballistas or
  spikes. Upgrades and spikes may shift the late curve; extend the profile once those settle.

### Known issues
- The sim can't see turret behaviour that lives only in the three.js part of `turret.ts` (projectile flight is
  the real code, so it is covered; anything visual-only isn't). `daynight.ts` is re-implemented as a bare clock.
- The dawn card counts kills since dusk and carrots since the last dawn per session; after a restore mid-night the
  counts start from the restore.
- `feedback.ts` treats any ammo drop as a shot and any `stored` rise in daytime as growth; a future "unload" or
  farm-gift mechanic would need its own events.
- Damage feedback (shake/vignette) is batched every 0.25 s, so continuous melee reads as pulses rather than every
  frame.

### Pacing pass (2026-12-13, after playtest: "can't build defences fast enough")
Measured with `sim.mjs --nights 4 --seeds 1,2,3`: before this pass every profile (idle, turtle, builder) lost the
house on night 1. Enemies target turrets first (priority 5), two 25-hp turrets died with ammo still loaded, and a
builder gathered ~2 wood all day. After: the builder holds night 1 on every seed (house 92/100) and falls on night 2;
idle/turtle still fall on night 1 (intended: you have to build). Night 2 has ~45 enemies; the spawn budget
(`spawning.ts SPAWN.budget`, night-threats thread) is the next lever.
- Gathering (`RESOURCES`, new `amount` = items per gather): tree/pine 5 s → 3 wood, regrow 180 s (was 10 s → 1, 600 s);
  stone ore 3 s → 2 stone, 90 s (was 5 s → 1, 180 s); boulder 4 s → 2, 120 s; copper ore 6 s → 1, 240 s.
  `gather.ts` gives `amount × tool yield`.
- Costs: Palisade 2 wood (was 3), Spike Trap 3 wood (was 4 wood + 1 stone).
- Starter stack: 8 wood, 10 stone (`worldgen.ts`); starting turrets come full (50 shots, was 20).
- Turret Lv1: 50 hp, fires every 1.2 s (was 25 hp, 2 s); Lv2 75 hp / 0.9 s; Lv3 110 hp / 0.6 s.
- Walls: Palisade 20 hp, Stone Wall 45, Brick Rampart 80 (was 10 / 25 / 45). Spikes 3 / 5 dps (was 1.5 / 3).
- Ammo: one item loads `ATTACKERS.*.shotsPerItem` shots: 3 per stone (turret), 2 per wood (ballista). `maxAmmo` counts shots.
- Build UI: the Q menu is now an icon palette (`public/games/polygone-wrong/icons/builds/*.png`, rendered level-1
  only by `render.py icons`, wired into `build.sh`), sections Defence / Base, hotkeys 1–6 (captured ahead of the
  hotbar while building), red cost numbers when short, a one-line description, and it stays open while placing so
  switching build is one key. Walls and spikes paint: hold the mouse and drag to lay a line (one per new cell).

