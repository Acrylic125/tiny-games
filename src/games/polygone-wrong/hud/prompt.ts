import type { GameCtx } from "../context";
import type { Interaction } from "../interactions";
import { CARD, HUD_FONT, screenPos } from "./layout";

const RING_RADIUS = 15;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/**
 * The floating "F · Chop Tree" label over the current interaction target, with a progress ring while a
 * timed action is held. On touch the key cap is dropped: the on-screen interact button carries the ring.
 */
export function createPrompt(ctx: GameCtx) {
  const root = document.createElement("div");
  root.className = "absolute left-0 top-0 z-10 transition-opacity duration-150";
  root.style.fontFamily = HUD_FONT;
  root.style.opacity = "0";
  // Scale about the point that sits on the target, so zooming grows the card without sliding it off.
  root.style.transformOrigin = "50% 100%";
  root.innerHTML = `
    <div data-ref="card" class="${CARD} flex items-center gap-2 py-1 pl-1 pr-3 whitespace-nowrap">
      <div data-ref="key" class="relative grid h-9 w-9 place-items-center">
        <svg viewBox="0 0 36 36" class="absolute inset-0 -rotate-90">
          <circle cx="18" cy="18" r="${RING_RADIUS}" fill="#f3e2c2" />
          <circle data-ref="ring" cx="18" cy="18" r="${RING_RADIUS}" fill="none" stroke="#5fb357" stroke-width="4"
            stroke-linecap="round" stroke-dasharray="${RING_LENGTH}" stroke-dashoffset="${RING_LENGTH}" />
        </svg>
        <span class="relative text-sm font-black">F</span>
      </div>
      <div class="flex flex-col leading-tight">
        <span data-ref="label" class="text-sm font-extrabold"></span>
        <span data-ref="reason" class="text-[calc(var(--spacing)*2.75)] font-bold text-[#b0563a]"></span>
      </div>
    </div>
  `;
  ctx.overlay.appendChild(root);
  const ref = <T extends Element>(name: string) => {
    const el = root.querySelector<T>(`[data-ref="${name}"]`);
    if (!el) throw new Error(`polygone-wrong: prompt is missing ${name}`);
    return el;
  };
  const card = ref<HTMLDivElement>("card");
  const keyCap = ref<HTMLDivElement>("key");
  const ring = ref<SVGCircleElement>("ring");
  const label = ref<HTMLSpanElement>("label");
  const reason = ref<HTMLSpanElement>("reason");
  if (ctx.touch) keyCap.style.display = "none";
  if (ctx.touch) card.classList.add("pl-3");

  let shown = "";

  return {
    update(target: Interaction | null, progress: number | null) {
      root.style.opacity = target ? "1" : "0";
      if (!target) return;
      const { x, y } = screenPos(ctx, target.pos, 2.1);
      root.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%) scale(${ctx.rig.zoom})`;
      const signature = `${target.label}|${target.enabled}|${target.reason ?? ""}`;
      if (signature !== shown) {
        shown = signature;
        label.textContent = target.label;
        reason.textContent = target.enabled ? "" : (target.reason ?? "");
        card.style.filter = target.enabled ? "" : "saturate(0.3)";
      }
      ring.style.strokeDashoffset = `${RING_LENGTH * (1 - (progress ?? 0))}`;
    },
    /** Wiggle when the player presses on something they can't do yet. */
    deny() {
      card.animate(
        [{ transform: "translateX(0)" }, { transform: "translateX(-5px)" }, { transform: "translateX(5px)" }, { transform: "translateX(0)" }],
        { duration: 220, iterations: 1 },
      );
    },
    dispose() {
      root.remove();
    },
  };
}
