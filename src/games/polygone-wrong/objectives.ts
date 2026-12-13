import type { GameCtx, SystemFactory } from "./context";
import { cellToPlot, cellToWorld, key, plotCentreWorld, worldDistanceInCells, worldToCell, type World } from "./hex";
import { CARD, HUD_FONT, iconUrl, screenPos } from "./hud/layout";
import { addItem, count } from "./inventory";
import { RESOURCES, TURRET, type Cost, type GameState, type ItemId } from "./state";

type Keys = { interact: string; build: string };

/**
 * Onboarding goals in teaching order. Each is finished by `check` (polled) or by `on` (a game event), in any
 * order; the tracker shows the first unfinished one. Rewards are small nudges, not an economy.
 */
export const OBJECTIVES = [
  {
    id: "chop",
    title: "Chop a tree",
    hint: (k: Keys) => `Forests have trees. Stand beside one and hold ${k.interact} — the axe swings itself.`,
    reward: { carrot: 2 },
  },
  {
    id: "find-mine",
    title: "Find a mine",
    hint: () => "Stone comes from mines, hidden in sandy desert plots. Follow the pickaxe marker.",
    reward: { stone: 3 },
  },
  {
    id: "stone",
    title: "Mine some stone",
    hint: (k: Keys) => `Hold ${k.interact} on the grey ore. Ores come back after a few minutes.`,
    reward: { stone: 5 },
  },
  {
    id: "load",
    title: "Load a turret",
    hint: (k: Keys) => `Press ${k.interact} at a turret, then Load stone. No stone, no shots.`,
    reward: { carrot: 2 },
  },
  {
    id: "night",
    title: "Survive the night",
    hint: () => "At night monsters march on your house. Turrets fight — you can't. Keep them loaded.",
    reward: { stone: 5 },
  },
  {
    id: "wall",
    title: "Build a wall",
    hint: (k: Keys) => `Press ${k.build} to build. A wall (2 stone) makes monsters stop and chew.`,
    reward: { stone: 2 },
  },
  {
    id: "harvest",
    title: "Harvest carrots",
    hint: (k: Keys) => `Your farm grows carrots by day. Press ${k.interact} at it to collect — before a Dweller does.`,
    reward: { stone: 3 },
  },
  {
    id: "copper",
    title: "Mine copper",
    hint: () => "Copper is the orange ore inside mines, rarer than stone.",
    reward: { carrot: 2 },
  },
  {
    id: "turret",
    title: "Build a turret",
    hint: (k: Keys) => `${k.build} → Turret: 10 stone + 1 copper, at least 3 cells from other turrets.`,
    reward: { stone: 10 },
  },
  {
    id: "day4",
    title: "Reach day 4",
    hint: () => "Each night brings more monsters. Grow the base, stock the turrets.",
    reward: { copper: 1 },
  },
] as const satisfies readonly { id: string; title: string; hint: (k: Keys) => string; reward: Cost }[];

export type ObjectiveId = (typeof OBJECTIVES)[number]["id"];

export function currentObjective(done: readonly string[]) {
  return OBJECTIVES.find((o) => !done.includes(o.id)) ?? null;
}

/**
 * Where the mine marker points: the nearest mine the player hasn't been inside (its cave isn't generated yet),
 * else the nearest mine, else the nearest desert plot (mines only appear in deserts), else nothing.
 */
export function compassTarget(state: GameState) {
  const from = state.player.pos;
  let best: { pos: World; label: string; d: number; fresh: boolean } | null = null;
  for (const r of Object.values(state.resources)) {
    if (r.type !== "mine-entrance" || !r.mine) continue;
    const pos = cellToWorld(r.cell);
    const d = worldDistanceInCells(from, pos);
    const fresh = !state.mines[r.mine]?.generated;
    const better = !best || (fresh && !best.fresh) || (fresh === best.fresh && d < best.d);
    if (better) best = { pos, label: fresh ? "Mine" : "Mine (visited)", d, fresh };
  }
  if (best) return best;
  const here = key(cellToPlot(worldToCell(from.x, from.z)).plot);
  for (const plot of Object.values(state.plots)) {
    if (plot.biome !== "desert" || key(plot.coord) === here) continue;
    const pos = plotCentreWorld(plot.coord);
    const d = worldDistanceInCells(from, pos);
    if (!best || d < best.d) best = { pos, label: "Desert", d, fresh: true };
  }
  return best;
}

/** Contextual one-off hints: shown once per run (ids persist in `state.objectives.hints`). */
type Hint = { id: string; text: (k: Keys) => string };
const HINTS = {
  dusk: { id: "dusk", text: () => "Night falls. Monsters come for the house — watch the turrets work." },
  hungry: { id: "hungry", text: (k: Keys) => `Hungry! Select a carrot and press ${k.interact} (or tap it again) to eat.` },
  empty: { id: "empty", text: (k: Keys) => `A turret is out of stone. Load it with ${k.interact}.` },
  house: { id: "house", text: () => "Your house is under attack! If it falls, the run is lost." },
  mine: { id: "mine", text: () => "Inside a mine. Time keeps running outside, so watch the clock." },
  wild: { id: "wild", text: () => "Out in the wild at night, monsters also spawn near you. Head home!" },
  hurt: { id: "hurt", text: () => "You're hurt. Eating carrots past full hunger heals you." },
} satisfies Record<string, Hint>;

function rewardHtml(reward: Cost) {
  return Object.entries(reward)
    .map(([item, n]) => `<span class="inline-flex items-center gap-0.5"><img src="${iconUrl(item as ItemId)}" alt="" class="h-4 w-4" />+${n}</span>`)
    .join(" ");
}

/**
 * Onboarding: a small goal tracker under the vitals (fold with ✕ or G), one-off contextual hint toasts, and a
 * marker pointing at the nearest unexplored mine while stone is the thing the player needs.
 */
export const createObjectives: SystemFactory = (ctx: GameCtx) => {
  const keys: Keys = ctx.touch
    ? { interact: "the hand button", build: "the Build button" }
    : { interact: kbd("F"), build: kbd("Q") };

  const root = document.createElement("div");
  root.className = "absolute select-none text-[#5b3a1e]";
  root.style.left = "max(0.75rem, env(safe-area-inset-left))";
  root.style.top = "calc(max(0.75rem, env(safe-area-inset-top)) + var(--spacing) * 21)";
  root.style.fontFamily = HUD_FONT;
  root.dataset.hud = "objectives";
  const card = document.createElement("div");
  card.className = `${CARD} pointer-events-auto relative flex w-[calc(var(--spacing)*58)] flex-col gap-1 px-3 py-2`;
  const pill = document.createElement("button");
  pill.className = `${CARD} pointer-events-auto flex items-center gap-1.5 px-2.5 py-1 text-xs font-black active:translate-y-[1px]`;
  root.append(card, pill);
  ctx.overlay.appendChild(root);

  const toasts = document.createElement("div");
  toasts.className = "absolute left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1.5";
  toasts.style.top = "calc(max(0.75rem, env(safe-area-inset-top)) + var(--spacing) * 15)";
  toasts.style.fontFamily = HUD_FONT;
  ctx.overlay.appendChild(toasts);

  const marker = document.createElement("div");
  marker.className = "absolute left-0 top-0 flex flex-col items-center gap-0.5 transition-opacity duration-300";
  marker.style.fontFamily = HUD_FONT;
  marker.innerHTML = `
    <div data-ref="label" class="${CARD} whitespace-nowrap px-2 py-0.5 text-xs font-black"></div>
    <div data-ref="pin" class="grid h-9 w-9 place-items-center rounded-full border-2 border-[#8a5a36] bg-[#ffd36b] shadow-[0_3px_0_#8a5a36]">
      <img src="${iconUrl("pickaxe")}" alt="" class="h-6 w-6" />
    </div>
    <svg data-ref="arrow" viewBox="0 0 24 24" class="absolute h-5 w-5" style="display:none"><path fill="#8a5a36" d="M4 12 20 4l-4 8 4 8z"/></svg>`;
  ctx.overlay.appendChild(marker);
  const markerLabel = marker.querySelector<HTMLDivElement>('[data-ref="label"]');
  const markerArrow = marker.querySelector<SVGElement>('[data-ref="arrow"]');

  let shown = "";
  let clock = 0;
  /** Farms' stored carrots last frame, to spot the player collecting. */
  const farmStored = new Map<string, number>();

  function kbd(k: string) {
    return `<kbd class="rounded-md bg-[#f3e2c2] px-1.5 font-black">${k}</kbd>`;
  }

  function complete(id: ObjectiveId) {
    const { objectives, player } = ctx.state;
    if (objectives.done.includes(id)) return;
    const def = OBJECTIVES.find((o) => o.id === id);
    if (!def) return;
    objectives.done.push(id);
    for (const [item, n] of Object.entries(def.reward)) addItem(player, item as ItemId, n);
    ctx.events.emit("objective:done", { id, title: def.title });
    celebrate(def.title, def.reward);
  }

  function celebrate(title: string, reward: Cost) {
    const el = document.createElement("div");
    el.className = `${CARD} pointer-events-none absolute inset-0 z-10 flex items-center gap-2 !border-[#5fb357] !bg-[#eaf7dc] px-3 py-2 text-sm font-black`;
    el.innerHTML = `<span class="grid h-6 w-6 place-items-center rounded-full bg-[#5fb357] text-white">✓</span><span class="flex-1">${title}</span><span class="text-xs">${rewardHtml(reward)}</span>`;
    root.appendChild(el);
    el.animate(
      [
        { transform: "scale(0.6)", opacity: 0 },
        { transform: "scale(1.08)", opacity: 1, offset: 0.15 },
        { transform: "scale(1)", opacity: 1, offset: 0.3 },
        { transform: "scale(1)", opacity: 1, offset: 0.8 },
        { transform: "translateY(-8px)", opacity: 0 },
      ],
      { duration: 1700, easing: "ease-out" },
    ).onfinish = () => el.remove();
  }

  function hint(h: Hint) {
    const { hints } = ctx.state.objectives;
    if (hints.includes(h.id)) return;
    hints.push(h.id);
    const el = document.createElement("div");
    el.className = `${CARD} pointer-events-auto flex max-w-[calc(var(--spacing)*90)] items-center gap-2 px-3 py-1.5 text-sm font-bold`;
    el.innerHTML = `<span class="text-base">💡</span><span class="flex-1">${h.text(keys)}</span><button aria-label="Dismiss" class="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#f3e2c2] font-black">×</button>`;
    toasts.appendChild(el);
    el.animate([{ transform: "translateY(-10px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 250, easing: "ease-out" });
    const remove = () => {
      el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250 }).onfinish = () => el.remove();
    };
    el.querySelector("button")?.addEventListener("click", remove, { once: true });
    setTimeout(remove, 7000);
  }

  function toggle() {
    const { objectives } = ctx.state;
    objectives.collapsed = !objectives.collapsed;
  }

  root.addEventListener("click", (e) => {
    if (!(e.target instanceof Element)) return;
    if (e.target.closest("[data-collapse]") || e.target.closest("button") === pill) toggle();
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.code !== "KeyG" || e.repeat || e.metaKey || e.ctrlKey || e.altKey || ctx.paused) return;
    toggle();
  };
  window.addEventListener("keydown", onKey);

  const offs = [
    ctx.events.on("resource:gathered", ({ type }) => {
      const item = RESOURCES[type].gather?.item;
      if (item === "wood") complete("chop");
      if (item === "stone") complete("stone");
    }),
    ctx.events.on("turret:loaded", () => complete("load")),
    ctx.events.on("day:dawn", () => complete("night")),
    ctx.events.on("build:placed", ({ id }) => {
      const type = ctx.state.builds[id]?.type;
      if (type === "wall") complete("wall");
      if (type === "turret") complete("turret");
    }),
    ctx.events.on("day:dusk", () => hint(HINTS.dusk)),
    ctx.events.on("build:damaged", ({ type }) => {
      if (type === "house") hint(HINTS.house);
    }),
    ctx.events.on("scene:changed", ({ scene }) => {
      if (scene !== "overworld") hint(HINTS.mine);
    }),
    ctx.events.on("state:replaced", () => {
      shown = "";
      farmStored.clear();
    }),
  ];

  function poll() {
    const { state } = ctx;
    const { player } = state;
    if (player.scene !== "overworld") complete("find-mine");
    if (count(player, "copper") >= 1) complete("copper");
    if (state.time.day >= 4) complete("day4");

    for (const b of Object.values(state.builds)) {
      if (b.type !== "carrot-farm") continue;
      const before = farmStored.get(b.id) ?? b.stored;
      // A drop while the player stands at the farm is a harvest; a Dweller's theft happens without them.
      if (b.stored < before && player.scene === "overworld" && worldDistanceInCells(player.pos, cellToWorld(b.anchor)) < 3) {
        complete("harvest");
      }
      farmStored.set(b.id, b.stored);
    }

    if (player.hunger < 3) hint(HINTS.hungry);
    if (player.health < 6 && player.health > 0) hint(HINTS.hurt);
    const turrets = Object.values(state.builds).filter((b) => b.type === "turret");
    if (state.time.phase === "night" && turrets.some((t) => t.ammo <= 0)) hint(HINTS.empty);
    if (state.time.phase === "night" && player.scene === "overworld") {
      const plot = state.plots[key(cellToPlot(worldToCell(player.pos.x, player.pos.z)).plot)];
      if (plot && !plot.claimed) hint(HINTS.wild);
    }
  }

  function renderTracker() {
    const { objectives } = ctx.state;
    const current = currentObjective(objectives.done);
    const doneCount = OBJECTIVES.filter((o) => objectives.done.includes(o.id)).length;
    const signature = `${current?.id}|${doneCount}|${objectives.collapsed}`;
    if (signature === shown) return;
    shown = signature;
    const collapsed = objectives.collapsed || !current;
    card.style.display = collapsed ? "none" : "flex";
    pill.style.display = collapsed ? "flex" : "none";
    pill.innerHTML = current
      ? `🎯 Goals ${doneCount}/${OBJECTIVES.length}${ctx.touch ? "" : ` <span class="opacity-50">G</span>`}`
      : `🏆 All goals done`;
    if (!current) return;
    const dots = OBJECTIVES.map((o) => {
      let colour = "bg-[#ecdcbc]";
      if (objectives.done.includes(o.id)) colour = "bg-[#5fb357]";
      else if (o.id === current.id) colour = "bg-[#f6c453]";
      return `<span class="h-1.5 flex-1 rounded-full ${colour}"></span>`;
    }).join("");
    card.innerHTML = `
      <div class="flex items-center gap-2">
        <span class="text-[calc(var(--spacing)*2.75)] font-black uppercase tracking-wide opacity-60">Goal ${doneCount + 1}/${OBJECTIVES.length}</span>
        <span class="ml-auto text-[calc(var(--spacing)*2.75)] font-bold opacity-70">${rewardHtml(current.reward)}</span>
        <button data-collapse aria-label="Hide goals" class="grid h-5 w-5 place-items-center rounded-full bg-[#f3e2c2] text-xs font-black">×</button>
      </div>
      <div class="text-sm font-black leading-tight">${current.title}</div>
      <div class="text-xs font-semibold leading-snug opacity-80">${current.hint(keys)}</div>
      <div class="mt-0.5 flex gap-0.5">${dots}</div>`;
    card.animate([{ transform: "translateX(-6px)", opacity: 0.4 }, { transform: "none", opacity: 1 }], { duration: 300, easing: "ease-out" });
  }

  function needsStone(state: GameState) {
    const current = currentObjective(state.objectives.done)?.id;
    if (current === "find-mine" || current === "stone" || current === "copper") return true;
    if (count(state.player, "stone") > 0) return false;
    return Object.values(state.builds).some((b) => b.type === "turret" && b.ammo < TURRET.maxAmmo / 4);
  }

  function renderMarker() {
    const { state } = ctx;
    const target = state.player.scene === "overworld" && state.scene === "overworld" && needsStone(state) ? compassTarget(state) : null;
    if (!target || target.d < 1.5) {
      marker.style.opacity = "0";
      return;
    }
    marker.style.opacity = "1";
    const width = ctx.overlay.clientWidth;
    const height = ctx.overlay.clientHeight;
    const at = screenPos(ctx, target.pos, 2.2);
    // Kept clear of the HUD bands (vitals/clock/buttons on top, hotbar below).
    const margin = 64;
    const top = Math.min(170, height / 4);
    const bottom = Math.min(210, height / 3);
    const inside = at.x > margin && at.x < width - margin && at.y > top + 60 && at.y < height - bottom + 60;
    if (markerLabel) markerLabel.textContent = `${target.label} · ${Math.round(target.d)} cells`;
    const bob = Math.sin(clock * 4) * 4;
    if (inside) {
      if (markerArrow) markerArrow.style.display = "none";
      marker.style.translate = `${at.x}px ${at.y + bob}px`;
      marker.style.transform = `translate(-50%, -100%) scale(${ctx.rig.zoom})`;
      return;
    }
    // Clamp to the screen edge along the ray from the screen centre, with the arrow pointing outward.
    const cx = width / 2;
    const cy = (top + height - bottom) / 2;
    const dx = at.x - cx;
    const dy = at.y - cy;
    const scale = Math.min((cx - margin) / Math.abs(dx || 1e-6), (cy - top) / Math.abs(dy || 1e-6));
    const angle = Math.atan2(dy, dx);
    marker.style.translate = `${cx + dx * scale}px ${cy + dy * scale}px`;
    marker.style.transform = "translate(-50%, -50%)";
    if (markerArrow) {
      markerArrow.style.display = "block";
      markerArrow.style.left = "50%";
      markerArrow.style.top = "50%";
      markerArrow.style.transform = `translate(-50%, -50%) rotate(${angle + Math.PI}rad) translateX(${-34 - bob}px)`;
    }
  }

  return {
    update(dt) {
      clock += dt;
      poll();
      renderTracker();
      renderMarker();
    },
    dispose() {
      for (const off of offs) off();
      window.removeEventListener("keydown", onKey);
      root.remove();
      toasts.remove();
      marker.remove();
    },
  };
};

