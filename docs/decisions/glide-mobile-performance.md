# glide: phone performance and portrait lock

## Intent
On phones glide felt like 30 fps. Desktop settings (GTAO with a normal MRT, 4x MSAA on half-float targets,
2× pixel ratio, a 2048 shadow map, and backdrop-blurred HUD panels) are fill-rate and bandwidth bound on
mobile GPUs. Phones now get a lighter pipeline and stay portrait during play. Desktop is unchanged.

## Surfaces
- `src/games/glide/index.ts`: `lowPower` profile, adaptive render scale, portrait hold in `enterPlay` / `openMenu`.
- `src/lib/orientation.ts` + the `[data-portrait-lock]` rule in `src/app/globals.css`: the iPhone portrait hold.
- `src/games/glide/hud.ts`, `mobile-steering.ts`: no backdrop blur in flight, unchanged-text writes skipped,
  portrait HUD spacing, tilt in the portrait frame only.

## Impact
- **Who is "low power":** `(pointer: coarse)` at mount, which covers phones and tablets.
- **Low-power pipeline:** no GTAO and no normal MRT; scene pass `samples: 0` with FXAA after `renderOutput`
  (`outputColorTransform = false`, because FXAA needs tone-mapped sRGB input); 1024 shadow map; bloom kept.
- **Render scale:** starts at `min(devicePixelRatio, 1.5)`. During flight, each 2 s window averaging over
  1/50 s per frame drops it by 0.25, with a floor of 1. It never goes back up: probing would oscillate, and
  iOS Low Power Mode's 30 Hz cap looks the same as a slow GPU (with Low Power Mode on, the scale drops to 1).
- **HUD:** `backdrop-filter` over a canvas that changes every frame makes the compositor re-blur each panel
  every frame, so in-flight panels and phone controls use a darker solid fill instead. Menu, pause and results
  overlays keep their blur. `setText` skips unchanged `textContent` writes, which would otherwise relayout
  the HUD every frame.
- **Portrait lock:** flight, pause and results are portrait-only on phones; the menu follows the device.
  - Android: `screen.orientation.lock("portrait")` after native fullscreen (previously `"landscape"`).
  - iPhone has no lock API. `holdPortrait(container)` sets `data-portrait-lock`, and when the viewport is
    landscape on a coarse pointer, CSS makes the container fixed at `100dvh × 100dvw` and turns it against
    the rotation (`screen.orientation.angle` 90 → −90°, 270 → +90°). Its `!important` overrides the inline
    pseudo-fullscreen styles from `src/lib/fullscreen.ts` on the same element. The container's layout size
    stays portrait, so the renderer, camera aspect and HUD maths don't change.
  - Pointer input inside the turned container uses `offsetX/Y` (local frame), not `clientX/Y`.
  - Inside native fullscreen the UA's `transform: none !important` wins, so an Android device that refuses
    the lock shows landscape.
- **Verified (2026-12-13, headless Chrome emulating a 390×844 @3x touch phone):** low-power pipeline compiles
  and renders with no errors at 585×1266; rotating the emulated screen to landscape (angle 90) keeps the
  container at 390×844, turned −90°; the desktop profile still renders at 2× with AO.
- **Not verified on hardware:** actual frame rate on phones, iOS `screen.orientation.angle` sign (the
  rotation would be upside down if WebKit reports it the other way round), iOS's own rotation animation
  before the counter-rotation snaps in, and `offsetX/Y` under transforms in Safari.
