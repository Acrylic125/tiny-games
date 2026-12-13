# glide: phone steering (tilt + touch)

## Intent
Make glide playable on phones. Tilting the phone drives the same virtual stick the mouse drives; a drag
stick takes over when motion access is denied or there is no sensor; on-screen pause replaces Esc.

## Feasibility (2026-12-12)
- **iOS Safari 26: feasible.** iOS 26.5 simulator Safari, on an HTTPS LAN origin: `isSecureContext` true,
  `navigator.gpu` present (the simulator returns no adapter; real iOS 26 hardware ships WebGPU on by
  default), `DeviceOrientationEvent.requestPermission` present, and calling it without a gesture rejects with
  `NotAllowedError: Requesting device orientation access requires a user gesture to prompt`.
  `screen.orientation.lock`, `requestFullscreen`, `webkitRequestFullscreen` and `requestPointerLock` are all
  undefined on iPhone, so there is no landscape lock and no pointer lock.
- **Android Chrome: feasible.** WebGPU on Android 12+ (Qualcomm/ARM GPUs) since Chrome 121. Orientation
  events need a secure context. Chromium 152 also exposes `requestPermission`; it resolves from the site's
  "Motion sensors" setting (Electron's default denies it, which exercised the fallback path).
- **HTTPS is mandatory anyway:** over `http://<LAN IP>` Chromium exposes neither `navigator.gpu` nor
  `DeviceOrientationEvent`, so the game itself can't run there, tilt or not.
- Not verified on physical hardware: the actual iOS prompt tap, real sensor noise, and tuning constants.

## Surfaces
- `src/games/glide/mobile-steering.ts` — tilt math (pure, exported), permission flow, drag stick, controls.
- `src/games/glide/index.ts` — five hook lines: create, `update(dt)` per frame, `requestTilt()` inside
  `capturePointer()`, mouse handler and pointer lock stand down while `mobile.active`, dispose.

## Impact
- **Activation:** touch devices only (`pointer: coarse`, or the last pointer was touch). Desktop mouse and
  pointer-lock steering are unchanged.
- **Permission timing:** `requestTilt()` runs inside `capturePointer()`, which every play/resume/retry gesture
  already calls, so iOS prompts on the first "Fly" tap. It must run before anything that consumes the
  gesture (see `enterPlay`).
- **Tilt model:** beta/gamma become a gravity vector in screen space, never raw angles. Raw gamma wraps at
  ±90° and beta flips 180° exactly when a landscape phone passes upright (the POC measured a 179° raw jump
  while the stick stays continuous). Roll (right edge down) steers right; tilting the top edge toward the
  player climbs, away dives. 28° roll / 22° pitch is full stick, 2.5° deadzone, smoothed.
- **Screen rotation:** flight is portrait-only (`glide-mobile-performance.md`, "Portrait lock"), so the
  screen frame is always the device's portrait frame and tilt needs no rotation handling. The earlier
  gravity-derived screen quadrant and the recalibrate-on-rotate listener were removed: on an iPhone, a hard
  roll can make iOS rotate the viewport mid-flight, and recalibrating there turned that roll into level flight.
- **Neutral pose / drift:** off the flight screens the neutral pose follows the phone, so the grip at
  Fly / Retry / Resume becomes level flight. A Recenter button resets it mid-flight. Beta/gamma are
  gravity-referenced sensor fusion, so pitch/roll don't drift. Only alpha (compass) drifts, and it isn't used.
- **Fallbacks:** denied, unavailable, or no event within 1.5 s gives a floating drag stick (anchored where
  the thumb lands, recentres on release). It reads `offsetX/Y`, which stay in the pad's own frame when the
  portrait hold rotates the game; `clientX/Y` would steer sideways. The player can switch between tilt
  and touch with a button.
- **Pause without Esc:** a pause button during flight, plus auto-pause when the page is hidden.
- **Testing on a phone:** `pnpm exec next dev --experimental-https -H <LAN IP>` makes a mkcert cert that
  includes the IP (gitignored `certificates/`), and the started hostname passes Next's dev-origin check. The
  phone must trust the mkcert root CA (`mkcert -CAROOT`). Android can use `adb reverse tcp:3000 tcp:3000` +
  `http://localhost:3000` instead (localhost is a secure context).
