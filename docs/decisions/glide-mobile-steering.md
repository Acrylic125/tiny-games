# glide: phone steering (thumb circle)

## Intent
Make glide playable on phones. A fixed circle at the bottom centre of the screen drives the same virtual stick
the mouse drives: where the thumb sits relative to the circle's centre sets the stick. On-screen pause
replaces Esc.

## History
- 2026-12-12: shipped tilt (gyroscope) steering with a floating drag stick as the fallback.
- 2026-12-14: tilt removed in favour of the thumb circle. No motion permission prompt, no calibration or
  Recenter button, no tilt/touch toggle.

## Feasibility (2026-12-12)
- **iOS Safari 26 / Android Chrome:** WebGPU runs on both over HTTPS (see the original notes in git history
  for the tilt-specific findings). `requestPointerLock` and `screen.orientation.lock` are undefined on iPhone,
  so there is no pointer lock and no native landscape lock.
- **HTTPS is mandatory:** over `http://<LAN IP>` Chromium doesn't expose `navigator.gpu`.

## Surfaces
- `src/games/glide/mobile-steering.ts` — thumb-to-stick mapping (pure, exported), thumb circle, pause.
- `src/games/glide/index.ts` — create, `update()` per frame, mouse handler and pointer lock stand down while
  `mobile.active`, dispose.

## Impact
- **Activation:** touch devices only (`pointer: coarse`, or the last pointer was touch). Desktop mouse and
  pointer-lock steering are unchanged.
- **Mapping:** absolute, not relative to where the thumb lands. The circle's centre is level flight, the rim
  is full deflection (72 px radius, 8% deadzone). Right steers right, up pulls the nose up. Sliding past the
  rim keeps full deflection in that direction because touch pointers stay captured by the pad.
- **Hit area:** 40 px larger than the drawn circle, so a thumb landing just off the rim still grabs it.
  Lifting the thumb returns the knob and the stick to centre.
- **Screen rotation:** reads `offsetX/Y`, which stay in the pad's own frame when the portrait hold rotates
  the game; `clientX/Y` would steer sideways.
- **Pause without Esc:** a pause button during flight, plus auto-pause when the page is hidden.
- **Testing on a phone:** `pnpm exec next dev --experimental-https -H <LAN IP>` makes a mkcert cert that
  includes the IP (gitignored `certificates/`), and the started hostname passes Next's dev-origin check. The
  phone must trust the mkcert root CA (`mkcert -CAROOT`). Android can use `adb reverse tcp:3000 tcp:3000` +
  `http://localhost:3000` instead (localhost is a secure context).
