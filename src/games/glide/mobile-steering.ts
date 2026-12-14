/** Radius of the thumb circle in CSS pixels; the rim is full deflection. */
const RADIUS = 72;
/** Fraction of the radius around the centre that reads as level flight, so a resting thumb doesn't wobble. */
const DEADZONE = 0.08;

/**
 * Thumb position relative to the circle's centre (CSS pixels, +y down) to the shared stick: +x steers
 * right, +y pulls the nose up. Outside the rim the direction still counts at full deflection.
 */
export function thumbToStick(dx: number, dy: number) {
  const len = Math.hypot(dx, dy) / RADIUS;
  if (len <= DEADZONE) return { x: 0, y: 0 };
  const magnitude = Math.min(1, (len - DEADZONE) / (1 - DEADZONE));
  return { x: (dx / RADIUS / len) * magnitude, y: (-dy / RADIUS / len) * magnitude };
}

/**
 * Phone steering: a fixed thumb circle drives the shared `stick` from where the thumb sits inside it,
 * plus on-screen pause and autopilot buttons. Inert on mouse-driven devices.
 */
export function createMobileSteering(opts: {
  container: HTMLElement;
  stick: { x: number; y: number };
  /** True while the stick drives the glider (countdown and flight). */
  isSteering: () => boolean;
  onPause: () => void;
  autopilot: () => boolean;
  onToggleAutopilot: () => void;
}) {
  const { stick } = opts;

  // The hit area is larger than the drawn circle so a thumb that lands just off the rim still grabs it.
  const hit = RADIUS + 40;
  const root = document.createElement("div");
  root.className = "pointer-events-none absolute inset-0 hidden select-none font-sans text-white";
  root.innerHTML = `
    <div data-ref="pad" class="pointer-events-auto absolute left-1/2 -translate-x-1/2 rounded-full" style="touch-action:none;width:${hit * 2}px;height:${hit * 2}px;bottom:max(0.5rem,env(safe-area-inset-bottom))">
      <div class="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/10 ring-2 ring-white/40" style="width:${RADIUS * 2}px;height:${RADIUS * 2}px">
        <div data-ref="knob" class="absolute left-1/2 top-1/2 h-12 w-12 rounded-full bg-white/80 shadow-[0_0_16px_rgba(255,255,255,0.6)]" style="transform:translate(-50%,-50%)"></div>
      </div>
    </div>
    <button data-ref="pause" aria-label="Pause" class="pointer-events-auto absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-[max(1rem,env(safe-area-inset-left))] grid h-12 w-12 place-items-center rounded-full bg-black/50 text-lg font-black ring-1 ring-white/25 active:bg-white/25">II</button>
    <button data-ref="autopilot" aria-label="Autopilot" aria-pressed="false" class="pointer-events-auto absolute bottom-[calc(max(1.25rem,env(safe-area-inset-bottom))+3.75rem)] left-[max(1rem,env(safe-area-inset-left))] grid h-12 w-12 place-items-center rounded-full bg-black/50 text-[10px] font-black tracking-wider ring-1 ring-white/25 active:bg-white/25 aria-pressed:bg-[#c9a7ff] aria-pressed:text-neutral-900">AUTO</button>
  `;
  opts.container.appendChild(root);

  const ref = (name: string) => {
    const el = root.querySelector<HTMLElement>(`[data-ref="${name}"]`);
    if (!el) throw new Error(`Mobile control ${name} missing`);
    return el;
  };
  const pad = ref("pad");
  const knob = ref("knob");
  const pauseButton = ref("pause");
  const autopilotButton = ref("autopilot");

  let active = matchMedia("(pointer: coarse)").matches;
  let shown = false;
  let thumbId: number | null = null;
  const thumbStick = { x: 0, y: 0 };
  let releaseStick = false;

  function placeThumb(e: PointerEvent) {
    // offsetX/Y are in the pad's own frame, which stays right when holdPortrait turns the game. Touch
    // pointers stay captured by the pad, so these keep counting once the thumb slides past it.
    const { x, y } = thumbToStick(e.offsetX - hit, e.offsetY - hit);
    thumbStick.x = x;
    thumbStick.y = y;
    knob.style.transform = `translate(calc(-50% + ${x * RADIUS}px), calc(-50% + ${-y * RADIUS}px))`;
  }

  function releaseThumb() {
    thumbId = null;
    releaseStick = true;
    knob.style.transform = "translate(-50%, -50%)";
  }

  const onPointerType = (e: PointerEvent) => {
    if (e.pointerType === "touch") active = true;
    else if (e.pointerType === "mouse") active = false;
  };

  const onPadDown = (e: PointerEvent) => {
    e.preventDefault();
    if (thumbId !== null) return;
    thumbId = e.pointerId;
    placeThumb(e);
  };

  const onPadMove = (e: PointerEvent) => {
    if (e.pointerId === thumbId) placeThumb(e);
  };

  const onPadUp = (e: PointerEvent) => {
    if (e.pointerId === thumbId) releaseThumb();
  };

  const onVisibility = () => {
    if (document.hidden) opts.onPause();
  };

  pad.addEventListener("pointerdown", onPadDown);
  pad.addEventListener("pointermove", onPadMove);
  pad.addEventListener("pointerup", onPadUp);
  pad.addEventListener("pointercancel", onPadUp);
  pauseButton.addEventListener("click", () => opts.onPause());
  autopilotButton.addEventListener("click", () => opts.onToggleAutopilot());
  window.addEventListener("pointerdown", onPointerType, true);
  window.addEventListener("pointermove", onPointerType, true);
  document.addEventListener("visibilitychange", onVisibility);

  return {
    /** True when the player is on a touch device; mouse/pointer-lock steering should stand down. */
    get active() {
      return active;
    },
    /** Call once per frame before the simulation reads `stick`. */
    update() {
      const show = active && opts.isSteering();
      if (show !== shown) {
        shown = show;
        root.classList.toggle("hidden", !show);
        if (!show && thumbId !== null) releaseThumb();
      }
      if (!show) return;

      autopilotButton.setAttribute("aria-pressed", String(opts.autopilot()));

      if (thumbId !== null) {
        stick.x = thumbStick.x;
        stick.y = thumbStick.y;
      } else if (releaseStick) {
        releaseStick = false;
        stick.x = 0;
        stick.y = 0;
      }
    },
    dispose() {
      window.removeEventListener("pointerdown", onPointerType, true);
      window.removeEventListener("pointermove", onPointerType, true);
      document.removeEventListener("visibilitychange", onVisibility);
      root.remove();
    },
  };
}
