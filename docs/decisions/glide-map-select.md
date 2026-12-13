# glide map selection and preview stills

## Intent
The course picker was a row of gradient cards with no picture of the course. Real maps are coming (Moon Base
first), so each card now shows a still of its map. The screen has to work with a mouse and on phones in both
orientations, and still look right with no maps, one map, or a map that has no preview yet.

## Surfaces
- `src/games/glide/hud.ts` — `showMenu` markup. Takes the initially selected index and `{ select, fly }` handlers.
- `src/games/glide/level.ts` — `LevelDef.preview?: string` (URL of the still); `card` is the fallback behind it.
- `src/games/glide/capture.ts` — dev-only capture: `previewCaptureId()` reads `?capture=<id>`, `grabPreview()`
  crops the canvas to 16:9 and encodes 1920×1080 WebP (full-bleed on the home page).
- `src/games/glide/index.ts` — startup branch: with `?capture=<id>` (development only) it loads that level instead
  of opening the menu, and sets `window.__glidePreview` to the WebP data URL. Also adds an `afterRender` hook to
  the frame loop.
- `src/games/glide/capture-previews.mjs` + `pnpm previews:glide <id>` — starts headless Chrome
  (`--enable-unsafe-webgpu`, real Metal adapter on macOS) and drives it over the DevTools protocol with Node's
  built-in WebSocket, so there are no new dependencies. It loads the capture URL from the running dev server and
  writes `public/games/glide/previews/<id>.webp`.
- `public/games/glide/previews/` — committed stills (~150–250 KB each).

## Impact
- **Previews are captured, not hand-made.** A still is the level's showcase camera at its opening orbit angle
  (`showcase` centre/radius/height, angle 0: the camera on the +z side looking −z). The glider and HUD are hidden.
  To change what a preview shows, change `showcase` and capture again. The same view is the first frame of the menu
  background.
- **Adding a preview** (with `pnpm dev` running):
  1. `pnpm previews:glide <level-id>` (several ids are fine; `--headed` shows the window; `GLIDE_URL` and `CHROME`
     override the server and browser).
  2. Add the printed `preview: "/games/glide/previews/<id>.webp",` line to the `LevelDef`.
  3. Commit the `.webp`. Capture again whenever the look of the level changes.
- **Capture is development-only.** `?capture` is ignored when `NODE_ENV !== "development"`. The frame is read in the
  same task as its render, because a WebGPU canvas can't be read back after it is presented. WebP encoding needs
  Chrome; the script fails with a message if the browser can't encode it.
- **Fallbacks:** no `preview` means no image request and only the `card` gradient. A preview that fails to load
  (404, bad file) is removed from the page and the gradient shows. With no levels the strip is replaced by "No
  courses are available yet."
- **Layout:** the cards sit in a strip along the bottom so the live showcase scene shows above them. On narrow
  screens the strip scrolls sideways with snap and the next card peeks in. From `lg` up it wraps and is centred.
  A single map gets a wider card. On screens under 500 px tall (phones in landscape), the subtitle and taglines are
  hidden and cards shrink so everything fits without scrolling. The mouse and keyboard parts of the help line are
  hidden on coarse pointers (`pointer-coarse:`). The ring legend stays.
- **Accent:** each card's hover/focus/selected ring, its "Selected" chip, and the Fly button use the level's `accent`.
- **Select, then fly.** Clicking a card only selects it (`aria-pressed`, accent ring, "Selected" chip) and loads
  that course as the live backdrop via `show(index)`; the selected course starts from the "Fly <name>" button
  under the strip. Selection updates in place so the strip keeps its scroll position and focus. Reopening the menu
  selects the course that is loaded or loading, so returning from a course keeps it selected. Selecting a course
  while another is still loading aborts that load.
- **Backdrop transition.** A pick fades the screen (~0.3 s) to that course's preview still (or its `card` gradient)
  while the old course keeps rendering, then unloads it and loads the new one behind the still. Two frames after
  it is ready the still fades out (~0.7 s). Because the still is the showcase's opening frame, the reveal has no
  visible cut. The first course at startup starts covered. Fly or a newer pick cancels a pending reveal.
