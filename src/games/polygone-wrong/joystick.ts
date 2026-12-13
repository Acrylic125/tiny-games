import { enterFullscreen, exitFullscreen, isFullscreen } from "@/lib/fullscreen";
import type { GameCtx } from "./context";
import { HUD_FONT } from "./hud/layout";
import type { Input } from "./input";

/** Drag distance in CSS pixels for full deflection. */
const REACH = 52;
const DEADZONE = 0.12;
const RING_RADIUS = 40;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

type Orientation = "landscape" | "portrait";

function lockLandscape() {
  // Not in TS's DOM lib on every target, and absent on iPhone; a rejected lock just leaves the overlay up.
  const orientation = screen.orientation as ScreenOrientation & { lock?: (o: Orientation) => Promise<void> };
  orientation.lock?.("landscape").catch(() => {});
}

/**
 * Touch controls: a floating joystick in the bottom-left, an interact button bottom-right (with the hold
 * progress ring), a fullscreen button, and a rotate-to-landscape screen while the phone is held upright.
 * The hotbar is tappable on its own (hud/).
 */
export function createJoystick(ctx: GameCtx, input: Input) {
  const container = ctx.canvas.parentElement ?? document.body;
  const root = document.createElement("div");
  root.className = "absolute inset-0 select-none";
  root.style.fontFamily = HUD_FONT;
  root.innerHTML = `
    <div data-ref="pad" class="pointer-events-auto absolute bottom-0 left-0 h-[62%] w-[42%]" style="touch-action:none"></div>
    <div data-ref="base" class="absolute h-[124px] w-[124px] -translate-x-1/2 translate-y-1/2 rounded-full border-[3px] border-white/70 bg-[#fff8e9]/35 shadow-[0_4px_0_rgba(90,60,30,0.25)] transition-opacity duration-150"
      style="left:calc(max(1rem,env(safe-area-inset-left)) + 62px);bottom:calc(max(1rem,env(safe-area-inset-bottom)) + 62px)">
      <div data-ref="knob" class="absolute left-1/2 top-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#e7cfa4] bg-[#fff8e9] shadow-[0_4px_0_#d9b98a]"></div>
    </div>
    <button data-ref="interact" aria-label="Interact" class="pointer-events-auto absolute grid h-[92px] w-[92px] place-items-center rounded-full border-2 border-[#e7cfa4] bg-[#fff8e9] text-[#5b3a1e] shadow-[0_5px_0_#d9b98a] transition-[filter,transform] duration-100 active:translate-y-[3px] active:shadow-[0_2px_0_#d9b98a]"
      style="right:max(1.25rem,env(safe-area-inset-right));bottom:max(1.25rem,env(safe-area-inset-bottom));touch-action:none">
      <svg viewBox="0 0 92 92" class="absolute inset-0 -rotate-90">
        <circle data-ref="ring" cx="46" cy="46" r="${RING_RADIUS}" fill="none" stroke="#5fb357" stroke-width="7" stroke-linecap="round"
          stroke-dasharray="${RING_LENGTH}" stroke-dashoffset="${RING_LENGTH}" />
      </svg>
      <svg viewBox="0 0 24 24" class="relative h-9 w-9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12" /><path d="M11 11.5v-2a1.5 1.5 0 0 1 3 0V12" /><path d="M14 10.5a1.5 1.5 0 0 1 3 0V12" />
        <path d="M17 11.5a1.5 1.5 0 0 1 3 0V16a6 6 0 0 1-6 6h-2a6 6 0 0 1-5-2.7L4.3 15a1.6 1.6 0 0 1 2.6-1.8L8 14.5" />
      </svg>
    </button>
    <button data-ref="fullscreen" aria-label="Fullscreen" class="pointer-events-auto absolute grid h-10 w-10 place-items-center rounded-xl border-2 border-[#e7cfa4] bg-[#fff8e9]/95 text-[#5b3a1e] shadow-[0_3px_0_#d9b98a]"
      style="left:max(0.75rem,env(safe-area-inset-left));top:calc(max(0.75rem,env(safe-area-inset-top)) + 5.25rem)">
      <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
    </button>
    <div data-ref="rotate" class="pointer-events-auto absolute inset-0 z-30 hidden flex-col items-center justify-center gap-5 bg-[#a9dde6] px-8 text-center text-[#5b3a1e]">
      <div class="pgw-rotate-phone h-24 w-14 rounded-2xl border-[5px] border-[#5b3a1e] bg-[#fff8e9]"></div>
      <p class="text-2xl font-black">Turn your phone sideways</p>
      <p class="text-sm font-bold opacity-75">PolyGone Wrong plays in landscape.</p>
      <button data-ref="go" class="rounded-full border-2 border-[#e7cfa4] bg-[#fff8e9] px-6 py-3 text-base font-black shadow-[0_4px_0_#d9b98a] active:translate-y-[2px]">Play fullscreen</button>
    </div>
    <style>
      @keyframes pgw-rotate { 0%, 20% { transform: rotate(0deg) } 55%, 100% { transform: rotate(-90deg) } }
      .pgw-rotate-phone { animation: pgw-rotate 1.8s ease-in-out infinite alternate; }
    </style>
  `;
  ctx.overlay.appendChild(root);
  const ref = <T extends Element>(name: string) => {
    const el = root.querySelector<T>(`[data-ref="${name}"]`);
    if (!el) throw new Error(`polygone-wrong: joystick is missing ${name}`);
    return el;
  };
  const pad = ref<HTMLDivElement>("pad");
  const base = ref<HTMLDivElement>("base");
  const knob = ref<HTMLDivElement>("knob");
  const button = ref<HTMLButtonElement>("interact");
  const ring = ref<SVGCircleElement>("ring");
  const fullscreen = ref<HTMLButtonElement>("fullscreen");
  const rotate = ref<HTMLDivElement>("rotate");
  const go = ref<HTMLButtonElement>("go");

  let pointer: number | null = null;
  let origin = { x: 0, y: 0 };
  const restStyle = { left: base.style.left, bottom: base.style.bottom };

  function release() {
    pointer = null;
    input.stick.x = 0;
    input.stick.y = 0;
    knob.style.translate = "";
    base.style.left = restStyle.left;
    base.style.bottom = restStyle.bottom;
    base.style.opacity = "";
  }

  pad.addEventListener("pointerdown", (e) => {
    if (pointer !== null) return;
    pointer = e.pointerId;
    pad.setPointerCapture(e.pointerId);
    const box = root.getBoundingClientRect();
    origin = { x: e.clientX, y: e.clientY };
    // The stick appears under the thumb, so there is no dead travel to reach a fixed base.
    base.style.left = `${e.clientX - box.left}px`;
    base.style.bottom = `${box.bottom - e.clientY}px`;
    base.style.opacity = "1";
  });
  pad.addEventListener("pointermove", (e) => {
    if (e.pointerId !== pointer) return;
    let dx = (e.clientX - origin.x) / REACH;
    let dy = (e.clientY - origin.y) / REACH;
    const length = Math.hypot(dx, dy);
    if (length > 1) {
      dx /= length;
      dy /= length;
    }
    knob.style.translate = `${dx * REACH * 0.8}px ${dy * REACH * 0.8}px`;
    const live = length > DEADZONE;
    input.stick.x = live ? dx : 0;
    input.stick.y = live ? -dy : 0;
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
    pad.addEventListener(type, (e) => {
      if (e.pointerId === pointer) release();
    });
  }

  button.addEventListener("pointerdown", (e) => {
    button.setPointerCapture(e.pointerId);
    input.touch.button = true;
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
    button.addEventListener(type, () => {
      input.touch.button = false;
    });
  }

  let wentFullscreen = false;
  async function goFullscreen() {
    wentFullscreen = true;
    await enterFullscreen(container);
    lockLandscape();
  }
  fullscreen.addEventListener("click", () => {
    if (isFullscreen(container)) {
      exitFullscreen(container);
      return;
    }
    void goFullscreen();
  });
  go.addEventListener("click", () => void goFullscreen());

  const portrait = matchMedia("(orientation: portrait)");
  const syncOrientation = () => {
    rotate.style.display = portrait.matches ? "flex" : "none";
    if (portrait.matches) release();
  };
  syncOrientation();
  portrait.addEventListener("change", syncOrientation);

  return {
    /** Mirrors the current interaction onto the button: greyed when unavailable, ring while holding. */
    setInteract(available: boolean, enabled: boolean, progress: number | null) {
      button.style.opacity = available ? "1" : "0.45";
      button.style.filter = enabled ? "" : "saturate(0.2)";
      ring.style.strokeDashoffset = `${RING_LENGTH * (1 - (progress ?? 0))}`;
    },
    dispose() {
      portrait.removeEventListener("change", syncOrientation);
      release();
      input.touch.button = false;
      root.remove();
      if (wentFullscreen) {
        try {
          screen.orientation.unlock?.();
        } catch {
          // CSS-only fullscreen has nothing to unlock.
        }
        exitFullscreen(container);
      }
    },
  };
}
