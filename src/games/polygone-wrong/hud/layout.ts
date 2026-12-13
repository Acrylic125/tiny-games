import * as THREE from "three/webgpu";
import type { GameCtx } from "../context";
import type { World } from "../hex";
import type { ItemId } from "../state";

/** Rounded system faces where available; the HUD's toy look leans on soft letterforms. */
export const HUD_FONT = "ui-rounded, 'SF Pro Rounded', 'Nunito', 'Varela Round', system-ui, sans-serif";

/** Cream card with a chunky drop edge, shared by every HUD panel so they read as one set of toys. */
export const CARD =
  "rounded-2xl border-2 border-[#e7cfa4] bg-[#fff8e9]/95 text-[#5b3a1e] shadow-[0_4px_0_#d9b98a,0_8px_18px_rgba(70,45,20,0.18)]";

export function iconUrl(item: ItemId) {
  return `/games/polygone-wrong/icons/${item}.png`;
}

const SLOT_POSITIONS = {
  /** Top-centre: the day/night clock (daynight.ts). */
  clock: "absolute left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] -translate-x-1/2",
  /** Top-right: the checkpoint button (checkpoints.ts). */
  checkpoint: "absolute right-[max(0.75rem,env(safe-area-inset-right))] top-[max(0.75rem,env(safe-area-inset-top))]",
};

/**
 * A reserved HUD container other systems render into. Find-or-create, so it works whichever system is
 * created first. The container is `pointer-events: none`; interactive children set `pointer-events-auto`.
 * Owners remove their own children in `dispose`; the overlay itself goes when the game unmounts.
 */
export function hudSlot(overlay: HTMLElement, name: keyof typeof SLOT_POSITIONS) {
  const existing = overlay.querySelector<HTMLDivElement>(`[data-hud-slot="${name}"]`);
  if (existing) return existing;
  const el = document.createElement("div");
  el.dataset.hudSlot = name;
  el.className = `${SLOT_POSITIONS[name]} z-10 flex items-start gap-2`;
  el.style.fontFamily = HUD_FONT;
  overlay.appendChild(el);
  return el;
}

const projected = new THREE.Vector3();

/** Overlay pixel position of a world point, for labels that float over the board. */
export function screenPos(ctx: GameCtx, pos: World, height: number) {
  projected.set(pos.x, height, pos.z).project(ctx.camera);
  return {
    x: ((projected.x + 1) / 2) * ctx.overlay.clientWidth,
    y: ((1 - projected.y) / 2) * ctx.overlay.clientHeight,
  };
}

/** "+1 Wood" that floats up from where it was gathered. */
export function popItem(ctx: GameCtx, item: ItemId, amount: number, pos: World) {
  const { x, y } = screenPos(ctx, pos, 1.2);
  const el = document.createElement("div");
  el.className = `${CARD} absolute left-0 top-0 flex items-center gap-1 px-2 py-1 text-sm font-extrabold`;
  el.style.fontFamily = HUD_FONT;
  el.style.translate = `${x}px ${y}px`;
  el.style.scale = `${ctx.rig.zoom}`;
  const icon = document.createElement("img");
  icon.src = iconUrl(item);
  icon.alt = "";
  icon.className = "h-6 w-6";
  el.append(icon, `+${amount}`);
  ctx.overlay.appendChild(el);
  const animation = el.animate(
    [
      { transform: "translate(-50%, -50%) scale(0.4)", opacity: 0 },
      { transform: "translate(-50%, -110%) scale(1.15)", opacity: 1, offset: 0.2 },
      { transform: "translate(-50%, -160%) scale(1)", opacity: 1, offset: 0.7 },
      { transform: "translate(-50%, -220%) scale(0.9)", opacity: 0 },
    ],
    { duration: 1100, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" },
  );
  animation.onfinish = () => el.remove();
}
