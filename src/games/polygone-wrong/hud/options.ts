import type { GameCtx } from "../context";
import { worldDistanceInCells, type World } from "../hex";
import { PLAYER } from "../state";
import { CARD, HUD_FONT } from "./layout";

export type BuildOption = {
  label: string;
  detail?: string;
  enabled: boolean;
  reason?: string;
  run(): void;
};

export type OptionsView = {
  title: string;
  stats: [string, string][];
  options: BuildOption[];
};

/** Extra reach before an open panel closes, so it doesn't flicker shut at the edge of interact range. */
const CLOSE_SLACK = 0.75;

/**
 * The menu F opens on a build (turret now; upgrades for every build later). Docked on the left rather than
 * floating over the build like the prompt: a menu over the board covered the HUD and left the screen when zoomed.
 * Re-renders from `view()` whenever its content changes; closes on Esc, a second F, or walking away.
 */
export function createOptionsPanel(ctx: GameCtx) {
  const root = document.createElement("div");
  root.className = `${CARD} pointer-events-auto absolute top-1/2 z-20 hidden w-[calc(var(--spacing)*64)] -translate-y-1/2 flex-col gap-2 p-3`;
  root.style.left = "max(0.75rem, env(safe-area-inset-left))";
  root.style.fontFamily = HUD_FONT;
  ctx.overlay.appendChild(root);

  let open: { id: string; pos: World; view: () => OptionsView | null } | null = null;
  let shown = "";
  let actions: BuildOption[] = [];

  function close() {
    open = null;
    shown = "";
    root.style.display = "none";
  }

  function render(view: OptionsView) {
    const signature = JSON.stringify(view, (k, v) => (k === "run" ? undefined : v));
    if (signature === shown) return;
    shown = signature;
    actions = view.options;
    root.innerHTML = `
      <div class="flex items-center justify-between">
        <h2 class="text-base font-black">${view.title}</h2>
        <button data-close aria-label="Close" class="grid h-7 w-7 place-items-center rounded-full bg-[#f3e2c2] text-base font-black active:translate-y-[1px]">×</button>
      </div>
      <dl class="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs font-bold">
        ${view.stats.map(([k, v]) => `<dt class="opacity-60">${k}</dt><dd class="text-right tabular-nums">${v}</dd>`).join("")}
      </dl>
      <div class="flex flex-col gap-1.5">
        ${view.options
          .map(
            (o, i) => `
          <button data-option="${i}" ${o.enabled ? "" : "disabled"}
            class="flex items-center justify-between gap-2 rounded-xl border-2 px-3 py-2 text-left text-sm font-extrabold ${
              o.enabled
                ? "border-[#5fb357] bg-[#eaf7dc] shadow-[0_3px_0_#3f7f3c] active:translate-y-[2px] active:shadow-none"
                : "cursor-not-allowed border-[#ecdcbc] bg-[#fbf0da] opacity-60"
            }">
            <span>${o.label}</span>
            <span class="text-xs font-bold opacity-70">${o.enabled ? (o.detail ?? "") : (o.reason ?? "")}</span>
          </button>`,
          )
          .join("")}
      </div>`;
  }

  root.addEventListener("click", (e) => {
    if (!(e.target instanceof Element)) return;
    if (e.target.closest("[data-close]")) {
      close();
      return;
    }
    const button = e.target.closest<HTMLElement>("[data-option]");
    if (!button) return;
    const option = actions[Number(button.dataset.option)];
    if (option?.enabled) option.run();
  });
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.code === "Escape" && open) close();
  };
  window.addEventListener("keydown", onKeyDown);
  const offReplaced = ctx.events.on("state:replaced", close);
  const offScene = ctx.events.on("scene:changed", close);

  return {
    /** Opens the panel for `id`, or closes it if it is already open for `id` (F toggles). */
    toggle(id: string, pos: World, view: () => OptionsView | null) {
      if (open?.id === id) {
        close();
        return;
      }
      open = { id, pos, view };
      shown = "";
      root.style.display = "flex";
    },
    isOpen(id: string) {
      return open?.id === id;
    },
    update() {
      if (!open) return;
      const view = open.view();
      const far = worldDistanceInCells(ctx.state.player.pos, open.pos) > PLAYER.interactRange + CLOSE_SLACK;
      if (!view || far) {
        close();
        return;
      }
      render(view);
    },
    dispose() {
      window.removeEventListener("keydown", onKeyDown);
      offReplaced();
      offScene();
      root.remove();
    },
  };
}
