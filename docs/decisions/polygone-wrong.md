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
| Wall | 1 | 10 | 1 | 2 Stone | Misc |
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
