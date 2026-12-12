const DEG = Math.PI / 180;
/** Screen roll (right edge down) that gives full stick deflection. */
const ROLL_RANGE = 28 * DEG;
/** Screen pitch away from the neutral pose that gives full stick deflection. */
const PITCH_RANGE = 22 * DEG;
const DEADZONE = 2.5 * DEG;
const SMOOTHING = 14;
/** Drag distance in CSS pixels that gives full deflection on the touch stick. */
const TOUCH_REACH = 60;
const SENSOR_TIMEOUT_MS = 1500;

/**
 * Gravity as a unit vector in screen space (+x right, +y up, +z out of the screen), from the W3C
 * `deviceorientation` beta/gamma (degrees) and the screen rotation `screenAngle` (degrees; 90 means the
 * device is turned a quarter counter-clockwise, as in `screen.orientation.angle` on Android).
 * Working from the gravity vector rather than raw beta/gamma avoids the jump where gamma wraps
 * at ±90° and beta flips by 180°, which happens exactly when a landscape phone is held near upright.
 */
export function screenGravity(beta: number, gamma: number, screenAngle: number) {
  const b = beta * DEG;
  const g = gamma * DEG;
  const a = screenAngle * DEG;
  const dx = Math.sin(g) * Math.cos(b);
  const dy = -Math.sin(b);
  return {
    x: dx * Math.cos(a) - dy * Math.sin(a),
    y: dx * Math.sin(a) + dy * Math.cos(a),
    z: -Math.cos(g) * Math.cos(b),
  };
}

/**
 * Screen rotation (0/90/180/270) implied by gravity: the edge nearest the floor is the bottom of the
 * screen. Null when the phone is too close to flat to tell. Used instead of `screen.orientation.angle`
 * when possible because iPhones with rotation lock keep reporting portrait, and the angle's sign
 * convention could not be verified on real iOS hardware.
 */
export function gravityScreenAngle(beta: number, gamma: number) {
  const g = screenGravity(beta, gamma, 0);
  if (Math.hypot(g.x, g.y) < 0.4) return null;
  const angle = Math.round(Math.atan2(-g.x, -g.y) / (Math.PI / 2)) * 90;
  return (angle + 360) % 360;
}

/** Roll: right edge down is positive. Pitch: 0 with the screen flat facing up, π/2 upright facing the player. */
export function screenTilt(down: { x: number; y: number; z: number }) {
  return { roll: Math.asin(Math.max(-1, Math.min(1, down.x))), pitch: Math.atan2(-down.y, -down.z) };
}

function axis(delta: number, range: number) {
  const wrapped = Math.atan2(Math.sin(delta), Math.cos(delta));
  const magnitude = Math.max(0, Math.abs(wrapped) - DEADZONE) / (range - DEADZONE);
  return Math.sign(wrapped) * Math.min(1, magnitude);
}

/**
 * Same semantics as the mouse stick: +x steers right, +y pulls the nose up. Tilting the top edge
 * toward the player (pulling back, like a yoke) climbs; tilting it away dives.
 */
export function tiltToStick(tilt: { roll: number; pitch: number }, neutral: { roll: number; pitch: number }) {
  const x = axis(tilt.roll - neutral.roll, ROLL_RANGE);
  const y = axis(tilt.pitch - neutral.pitch, PITCH_RANGE);
  const len = Math.hypot(x, y);
  if (len > 1) return { x: x / len, y: y / len };
  return { x, y };
}

/**
 * Phone steering: tilt drives the shared `stick`, with a drag stick when tilt is denied or absent,
 * plus on-screen pause / recenter controls. Inert on mouse-driven devices.
 */
export function createMobileSteering(opts: {
  container: HTMLElement;
  stick: { x: number; y: number };
  /** True while the stick drives the glider (countdown and flight). */
  isSteering: () => boolean;
  onPause: () => void;
}) {
  const { stick } = opts;

  const root = document.createElement("div");
  root.className = "pointer-events-none absolute inset-0 hidden select-none font-sans text-white";
  root.innerHTML = `
    <div data-ref="pad" class="pointer-events-auto absolute inset-0" style="touch-action:none"></div>
    <div data-ref="ring" class="absolute left-0 top-0 hidden h-[120px] w-[120px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/10 ring-2 ring-white/40">
      <div data-ref="knob" class="absolute left-1/2 top-1/2 h-12 w-12 rounded-full bg-white/80 shadow-[0_0_16px_rgba(255,255,255,0.6)]"></div>
    </div>
    <button data-ref="pause" aria-label="Pause" class="pointer-events-auto absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-[max(1rem,env(safe-area-inset-left))] grid h-12 w-12 place-items-center rounded-full bg-black/40 text-lg font-black ring-1 ring-white/25 backdrop-blur-md active:bg-white/25">II</button>
    <div class="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] flex flex-col items-end gap-2">
      <button data-ref="recenter" class="pointer-events-auto hidden rounded-full bg-black/40 px-4 py-3 text-xs font-bold uppercase tracking-widest ring-1 ring-white/25 backdrop-blur-md active:bg-white/25">Recenter</button>
      <button data-ref="toggle" class="pointer-events-auto hidden rounded-full bg-black/40 px-4 py-3 text-xs font-bold uppercase tracking-widest ring-1 ring-white/25 backdrop-blur-md active:bg-white/25"></button>
    </div>
    <div data-ref="notice" class="absolute left-1/2 top-[38%] hidden -translate-x-1/2 whitespace-nowrap rounded-full bg-black/55 px-4 py-2 text-sm font-semibold backdrop-blur-md"></div>
  `;
  opts.container.appendChild(root);

  const ref = (name: string) => {
    const el = root.querySelector<HTMLElement>(`[data-ref="${name}"]`);
    if (!el) throw new Error(`Mobile control ${name} missing`);
    return el;
  };
  const pad = ref("pad");
  const ring = ref("ring");
  const knob = ref("knob");
  const pauseButton = ref("pause");
  const recenterButton = ref("recenter");
  const toggleButton = ref("toggle");
  const notice = ref("notice");

  let active = matchMedia("(pointer: coarse)").matches;
  let tilt: "idle" | "pending" | "on" | "blocked" = "idle";
  let useTilt = false;
  let shown = false;

  let sample: { beta: number; gamma: number } | null = null;
  let quadrant = 0;
  let neutral = { roll: 0, pitch: 0 };
  let needsCalibration = true;
  let sensorTimer = 0;

  let dragId: number | null = null;
  const dragOrigin = { x: 0, y: 0 };
  const dragStick = { x: 0, y: 0 };
  let releaseStick = false;
  let noticeTimer = 0;

  function say(text: string) {
    notice.textContent = text;
    notice.classList.remove("hidden");
    clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => notice.classList.add("hidden"), 3000);
  }

  function setUseTilt(on: boolean) {
    useTilt = on;
    recenterButton.classList.toggle("hidden", !on);
    toggleButton.classList.toggle("hidden", tilt !== "on");
    toggleButton.textContent = on ? "Use touch" : "Use tilt";
    if (on) {
      dragId = null;
      ring.classList.add("hidden");
      needsCalibration = true;
    }
  }

  function currentTilt() {
    if (!sample) return null;
    return screenTilt(screenGravity(sample.beta, sample.gamma, quadrant));
  }

  function calibrate() {
    if (!sample) return;
    quadrant = gravityScreenAngle(sample.beta, sample.gamma) ?? screen.orientation?.angle ?? 0;
    const t = currentTilt();
    if (t) neutral = t;
    needsCalibration = false;
  }

  function blockTilt(message: string) {
    tilt = "blocked";
    window.removeEventListener("deviceorientation", onOrientation);
    setUseTilt(false);
    say(message);
  }

  const onOrientation = (e: DeviceOrientationEvent) => {
    // Desktop Chrome fires a single all-null event when there is no sensor.
    if (e.beta === null || e.gamma === null) return;
    sample = { beta: e.beta, gamma: e.gamma };
    if (tilt === "pending") {
      tilt = "on";
      clearTimeout(sensorTimer);
      setUseTilt(true);
    }
  };

  function listen() {
    tilt = "pending";
    window.addEventListener("deviceorientation", onOrientation);
    sensorTimer = window.setTimeout(() => {
      if (tilt === "pending") blockTilt("No tilt sensor — drag to steer");
    }, SENSOR_TIMEOUT_MS);
  }

  /**
   * Asks for motion-sensor access. Must run synchronously inside a tap/click handler: iOS Safari
   * rejects `requestPermission()` outside a user gesture. Safe to call on every gesture; only the
   * first call on a touch device does anything.
   */
  function requestTilt() {
    if (!active || tilt !== "idle") return;
    if (typeof DeviceOrientationEvent === "undefined") {
      blockTilt("Tilt needs HTTPS — drag to steer");
      return;
    }
    // lib.dom does not declare the WebKit-only static, which iOS requires before any events fire.
    const permissionApi = DeviceOrientationEvent as typeof DeviceOrientationEvent & {
      requestPermission?: () => Promise<"granted" | "denied">;
    };
    if (!permissionApi.requestPermission) {
      listen();
      return;
    }
    tilt = "pending";
    permissionApi.requestPermission().then(
      (state) => {
        tilt = "idle";
        if (state === "granted") listen();
        else blockTilt("Motion access denied — drag to steer");
      },
      () => blockTilt("Motion access unavailable — drag to steer"),
    );
  }

  const onPointerType = (e: PointerEvent) => {
    if (e.pointerType === "touch") active = true;
    else if (e.pointerType === "mouse") active = false;
  };

  const onPadDown = (e: PointerEvent) => {
    e.preventDefault();
    if (useTilt || dragId !== null) return;
    // Touch pointers are implicitly captured by the element they start on; the pad covers the screen.
    dragId = e.pointerId;
    dragOrigin.x = e.clientX;
    dragOrigin.y = e.clientY;
    dragStick.x = 0;
    dragStick.y = 0;
    const rect = root.getBoundingClientRect();
    ring.style.left = `${e.clientX - rect.left}px`;
    ring.style.top = `${e.clientY - rect.top}px`;
    knob.style.transform = "translate(-50%, -50%)";
    ring.classList.remove("hidden");
  };

  const onPadMove = (e: PointerEvent) => {
    if (e.pointerId !== dragId) return;
    let x = (e.clientX - dragOrigin.x) / TOUCH_REACH;
    let y = -(e.clientY - dragOrigin.y) / TOUCH_REACH;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    dragStick.x = x;
    dragStick.y = y;
    knob.style.transform = `translate(calc(-50% + ${x * TOUCH_REACH}px), calc(-50% + ${-y * TOUCH_REACH}px))`;
  };

  const onPadUp = (e: PointerEvent) => {
    if (e.pointerId !== dragId) return;
    dragId = null;
    releaseStick = true;
    ring.classList.add("hidden");
  };

  const onVisibility = () => {
    if (document.hidden) opts.onPause();
  };

  const onScreenRotate = () => {
    needsCalibration = true;
  };

  pad.addEventListener("pointerdown", onPadDown);
  pad.addEventListener("pointermove", onPadMove);
  pad.addEventListener("pointerup", onPadUp);
  pad.addEventListener("pointercancel", onPadUp);
  pauseButton.addEventListener("click", () => opts.onPause());
  recenterButton.addEventListener("click", () => {
    calibrate();
    say("Recentered");
  });
  toggleButton.addEventListener("click", () => setUseTilt(!useTilt));
  window.addEventListener("pointerdown", onPointerType, true);
  window.addEventListener("pointermove", onPointerType, true);
  document.addEventListener("visibilitychange", onVisibility);
  screen.orientation?.addEventListener("change", onScreenRotate);

  return {
    /** True when the player is on a touch device; mouse/pointer-lock steering should stand down. */
    get active() {
      return active;
    },
    requestTilt,
    /** Call once per frame before the simulation reads `stick`. */
    update(dt: number) {
      const steering = opts.isSteering();
      const show = active && steering;
      if (show !== shown) {
        shown = show;
        root.classList.toggle("hidden", !show);
        if (!show && dragId !== null) {
          dragId = null;
          ring.classList.add("hidden");
        }
      }
      // Off the flight screens the neutral pose follows the phone, so whatever grip the player
      // has when they tap Fly / Retry / Resume becomes level flight.
      if (!steering || needsCalibration) calibrate();
      if (!show) return;

      if (useTilt) {
        const t = currentTilt();
        if (!t) return;
        const target = tiltToStick(t, neutral);
        const k = 1 - Math.exp(-SMOOTHING * dt);
        stick.x += (target.x - stick.x) * k;
        stick.y += (target.y - stick.y) * k;
      } else if (dragId !== null) {
        stick.x = dragStick.x;
        stick.y = dragStick.y;
      } else if (releaseStick) {
        releaseStick = false;
        stick.x = 0;
        stick.y = 0;
      }
    },
    dispose() {
      clearTimeout(sensorTimer);
      clearTimeout(noticeTimer);
      window.removeEventListener("deviceorientation", onOrientation);
      window.removeEventListener("pointerdown", onPointerType, true);
      window.removeEventListener("pointermove", onPointerType, true);
      document.removeEventListener("visibilitychange", onVisibility);
      screen.orientation?.removeEventListener("change", onScreenRotate);
      root.remove();
    },
  };
}
