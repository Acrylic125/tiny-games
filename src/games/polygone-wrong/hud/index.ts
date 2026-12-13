import type { SystemFactory } from "../context";
import { assignHotbar, count } from "../inventory";
import { ITEMS, PLAYER, type ItemId } from "../state";
import { eat } from "../vitals";
import { CARD, HUD_FONT, iconUrl } from "./layout";

const ITEM_IDS = Object.keys(ITEMS) as ItemId[];

const HEART = `<svg viewBox="0 0 24 24" class="h-5 w-5 drop-shadow-[0_1px_0_#a8323a]"><path fill="#ef5d6a" d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.7 4.5c2.1 0 3.6 1.2 4.4 2.5h1.8c.8-1.3 2.3-2.5 4.4-2.5 3.7 0 5.8 3.8 4.3 7.2C19.5 16.4 12 21 12 21z"/><ellipse cx="8" cy="8.5" rx="2" ry="1.3" fill="#fff" opacity=".55"/></svg>`;

function bar(name: string, icon: string, fill: string) {
  return `
    <div class="flex items-center gap-2">
      <div class="grid h-6 w-6 place-items-center">${icon}</div>
      <div class="relative h-4 w-36 overflow-hidden rounded-full bg-[#ecdcbc] shadow-[inset_0_2px_0_rgba(90,60,30,0.18)] sm:w-44">
        <div data-ref="${name}-ghost" class="absolute inset-y-0 left-0 rounded-full bg-white/80 transition-[width] delay-300 duration-500"></div>
        <div data-ref="${name}-fill" class="absolute inset-y-0 left-0 rounded-full transition-[width] duration-200" style="background:${fill}">
          <div class="absolute inset-x-1.5 top-[3px] h-[3px] rounded-full bg-white/45"></div>
        </div>
      </div>
      <span data-ref="${name}-text" class="w-8 text-right text-xs font-black tabular-nums"></span>
    </div>`;
}

/**
 * Health and hunger, the 5-slot hotbar (1–5 / tap; tap the selected carrot, or press F with nothing to interact with, to eat), and the backpack
 * (E / button) for assigning any held item to a hotbar slot. The day/night clock and checkpoint button live in
 * the reserved slots from `hudSlot` (hud/layout.ts), not here.
 */
export const createHud: SystemFactory = (ctx) => {
  const root = document.createElement("div");
  root.className = "absolute inset-0 select-none text-[#5b3a1e]";
  root.style.fontFamily = HUD_FONT;
  root.innerHTML = `
    <div data-ref="vitals" class="${CARD} absolute flex flex-col gap-1.5 px-3 py-2"
      style="left:max(0.75rem,env(safe-area-inset-left));top:max(0.75rem,env(safe-area-inset-top))">
      ${bar("health", HEART, "linear-gradient(#ff8a8f,#e9505d)")}
      ${bar("hunger", `<img src="${iconUrl("carrot")}" alt="" class="h-6 w-6" />`, "linear-gradient(#ffc069,#f08a2c)")}
    </div>
    <div class="absolute left-1/2 flex -translate-x-1/2 flex-col items-center gap-2" style="bottom:max(0.75rem,env(safe-area-inset-bottom))">
      <button data-ref="eat" class="${CARD} pointer-events-auto hidden items-center gap-1.5 px-3 py-1 text-sm font-black active:translate-y-[2px]">
        <img src="${iconUrl("carrot")}" alt="" class="h-5 w-5" /> Eat <kbd data-ref="eat-key" class="rounded-md bg-[#f3e2c2] px-1.5 text-xs">F</kbd>
      </button>
      <div class="flex items-end gap-2">
        <div data-ref="hotbar" class="${CARD} pointer-events-auto flex gap-1.5 p-1.5"></div>
        <button data-ref="bag" aria-label="Backpack" class="${CARD} pointer-events-auto grid h-14 w-14 place-items-center active:translate-y-[2px]">
          <svg viewBox="0 0 24 24" class="h-8 w-8"><path fill="#c98a4b" d="M5 9a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path fill="none" stroke="#8a5a36" stroke-width="2" stroke-linecap="round" d="M9 5V4a3 3 0 0 1 6 0v1"/><rect x="8" y="12" width="8" height="5" rx="1.5" fill="#e0a868"/><circle cx="12" cy="14.5" r="1" fill="#8a5a36"/></svg>
        </button>
      </div>
    </div>
    <div data-ref="backpack" class="pointer-events-auto absolute inset-0 z-20 hidden items-center justify-center bg-[#3b2a1d]/25">
      <div class="${CARD} flex max-h-[85%] w-[min(26rem,92%)] flex-col gap-3 overflow-y-auto p-4">
        <div class="flex items-center justify-between">
          <h2 class="text-lg font-black">Backpack</h2>
          <button data-ref="close" aria-label="Close" class="grid h-8 w-8 place-items-center rounded-full bg-[#f3e2c2] text-lg font-black active:translate-y-[1px]">×</button>
        </div>
        <div data-ref="items" class="grid grid-cols-3 gap-2 sm:grid-cols-4"></div>
        <div data-ref="assign" class="flex flex-col gap-1.5"></div>
      </div>
    </div>
  `;
  ctx.overlay.appendChild(root);
  const ref = <T extends Element>(name: string) => {
    const el = root.querySelector<T>(`[data-ref="${name}"]`);
    if (!el) throw new Error(`polygone-wrong: hud is missing ${name}`);
    return el;
  };
  const vitals = ref<HTMLDivElement>("vitals");
  const healthFill = ref<HTMLDivElement>("health-fill");
  const healthGhost = ref<HTMLDivElement>("health-ghost");
  const healthText = ref<HTMLSpanElement>("health-text");
  const hungerFill = ref<HTMLDivElement>("hunger-fill");
  const hungerGhost = ref<HTMLDivElement>("hunger-ghost");
  const hungerText = ref<HTMLSpanElement>("hunger-text");
  const eatButton = ref<HTMLButtonElement>("eat");
  const hotbar = ref<HTMLDivElement>("hotbar");
  const backpack = ref<HTMLDivElement>("backpack");
  const items = ref<HTMLDivElement>("items");
  const assign = ref<HTMLDivElement>("assign");
  if (ctx.touch) ref<HTMLElement>("eat-key").remove();

  let open = false;
  /** Item picked in the backpack, waiting for a hotbar slot. */
  let picked: ItemId | null = null;
  let hotbarShown = "";
  let backpackShown = "";
  let lastHealth = -1;
  let lastHunger = -1;

  function bump(el: HTMLElement) {
    el.animate([{ transform: "scale(1)" }, { transform: "scale(1.06)" }, { transform: "scale(1)" }], { duration: 220 });
  }

  /** The selected hotbar item when it is food (carrots, berries), else carrots. */
  function selectedFood() {
    const item = ctx.state.player.hotbar[ctx.state.player.selected];
    return item && ITEMS[item].food > 0 ? item : "carrot";
  }

  function tryEat(item: ItemId = selectedFood()) {
    const { player } = ctx.state;
    const full = player.hunger >= PLAYER.maxHunger && player.health >= PLAYER.maxHealth;
    if (full || !eat(player, item)) {
      eatButton.animate([{ translate: "0" }, { translate: "-4px" }, { translate: "4px" }, { translate: "0" }], { duration: 200 });
      return;
    }
    bump(vitals);
  }

  function select(slot: number) {
    const { player } = ctx.state;
    if (open && picked) {
      assignHotbar(player, picked, slot);
      picked = null;
      return;
    }
    const slotItem = player.hotbar[slot];
    if (player.selected === slot && slotItem && ITEMS[slotItem].food > 0) {
      tryEat();
      return;
    }
    player.selected = slot;
  }

  function setOpen(value: boolean) {
    open = value;
    picked = null;
    backpack.style.display = open ? "flex" : "none";
  }

  function renderHotbar() {
    const { player } = ctx.state;
    const signature = `${player.selected}|${player.hotbar.map((i) => (i ? `${i}:${count(player, i)}` : "-")).join(",")}|${picked ?? ""}`;
    if (signature === hotbarShown) return;
    hotbarShown = signature;
    hotbar.innerHTML = player.hotbar
      .map((item, slot) => {
        const selected = slot === player.selected;
        let ring = "border-[#ecdcbc] bg-[#fbf0da]";
        if (selected) ring = "-translate-y-1 border-[#5fb357] bg-[#eaf7dc] shadow-[0_3px_0_#3f7f3c]";
        if (picked) ring += " animate-pulse";
        const n = item ? count(player, item) : 0;
        return `
          <button data-slot="${slot}" class="relative grid h-14 w-14 place-items-center rounded-xl border-2 ${ring} transition-transform duration-100 active:scale-95">
            <span class="absolute left-1 top-0.5 text-[calc(var(--spacing)*2.75)] font-black opacity-50">${slot + 1}</span>
            ${item ? `<img src="${iconUrl(item)}" alt="${ITEMS[item].name}" class="h-10 w-10 drop-shadow-[0_2px_0_rgba(90,60,30,0.2)]" />` : ""}
            ${item && !ITEMS[item].tool ? `<span class="absolute bottom-0 right-1 text-xs font-black tabular-nums [text-shadow:0_1px_0_#fff,1px_0_0_#fff,-1px_0_0_#fff]">${n}</span>` : ""}
          </button>`;
      })
      .join("");
    const selectedItem = player.hotbar[player.selected];
    eatButton.style.display = selectedItem && ITEMS[selectedItem].food > 0 ? "flex" : "none";
  }

  function renderBackpack() {
    const { player } = ctx.state;
    const held = ITEM_IDS.filter((i) => count(player, i) > 0);
    const signature = `${held.map((i) => `${i}:${count(player, i)}`).join(",")}|${player.hotbar.join(",")}|${picked ?? ""}`;
    if (signature === backpackShown) return;
    backpackShown = signature;
    if (held.length === 0) {
      items.innerHTML = `<p class="col-span-full py-6 text-center text-sm font-bold opacity-60">Your backpack is empty.</p>`;
    } else {
      items.innerHTML = held
        .map((item) => {
          const slot = player.hotbar.indexOf(item);
          let ring = "border-[#ecdcbc] bg-[#fbf0da]";
          if (item === picked) ring = "border-[#5fb357] bg-[#eaf7dc] shadow-[0_3px_0_#3f7f3c]";
          return `
            <button data-item="${item}" class="relative flex flex-col items-center gap-0.5 rounded-xl border-2 ${ring} p-2 active:scale-95">
              ${slot !== -1 ? `<span class="absolute left-1.5 top-1 rounded bg-[#5b3a1e] px-1 text-[calc(var(--spacing)*2.75)] font-black text-white">${slot + 1}</span>` : ""}
              <img src="${iconUrl(item)}" alt="" class="h-10 w-10" />
              <span class="text-xs font-extrabold">${ITEMS[item].name}</span>
              <span class="text-[calc(var(--spacing)*2.75)] font-bold tabular-nums opacity-70">×${count(player, item)}</span>
            </button>`;
        })
        .join("");
    }
    if (!picked) {
      assign.innerHTML = held.length > 0 ? `<p class="text-center text-xs font-bold opacity-60">Pick an item, then a hotbar slot.</p>` : "";
      return;
    }
    assign.innerHTML = `
      <p class="text-center text-xs font-bold">Put <b>${ITEMS[picked].name}</b> in slot…</p>
      <div class="flex justify-center gap-1.5">
        ${player.hotbar
          .map(
            (item, slot) => `
          <button data-slot="${slot}" class="relative grid h-11 w-11 place-items-center rounded-lg border-2 border-[#ecdcbc] bg-[#fbf0da] active:scale-95">
            <span class="absolute left-0.5 top-0 text-[calc(var(--spacing)*2.75)] font-black opacity-50">${slot + 1}</span>
            ${item ? `<img src="${iconUrl(item)}" alt="" class="h-7 w-7 opacity-60" />` : ""}
          </button>`,
          )
          .join("")}
      </div>
      ${picked && ITEMS[picked].food > 0 ? `<button data-eat class="mx-auto rounded-full bg-[#f3e2c2] px-4 py-1 text-sm font-black active:translate-y-[1px]">Eat ${ITEMS[picked].name.toLowerCase()}</button>` : ""}`;
  }

  root.addEventListener("click", (e) => {
    if (!(e.target instanceof Element)) return;
    const slotButton = e.target.closest<HTMLElement>("[data-slot]");
    const itemButton = e.target.closest<HTMLElement>("[data-item]");
    if (slotButton) {
      select(Number(slotButton.dataset.slot));
    } else if (itemButton) {
      const item = ITEM_IDS.find((i) => i === itemButton.dataset.item) ?? null;
      picked = picked === item ? null : item;
    } else if (e.target.closest("[data-eat]") && picked) {
      tryEat(picked);
    } else if (e.target.closest('[data-ref="eat"]')) {
      tryEat();
    } else if (e.target.closest('[data-ref="bag"]')) {
      setOpen(!open);
    } else if (e.target.closest('[data-ref="close"]') || e.target === backpack) {
      setOpen(false);
    }
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || ctx.paused) return;
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (digit && Number(digit[1]) <= PLAYER.hotbarSize) {
      select(Number(digit[1]) - 1);
    } else if (e.code === "KeyE") {
      setOpen(!open);
    } else if (e.code === "Escape" && open) {
      setOpen(false);
    }
  };
  window.addEventListener("keydown", onKeyDown);

  return {
    update() {
      const { player } = ctx.state;
      if (player.health !== lastHealth) {
        const pct = `${(player.health / PLAYER.maxHealth) * 100}%`;
        healthFill.style.width = pct;
        healthGhost.style.width = pct;
        healthText.textContent = player.health.toFixed(1).replace(/\.0$/, "");
        if (player.health < lastHealth) {
          healthFill.parentElement?.animate([{ translate: "0" }, { translate: "-3px" }, { translate: "3px" }, { translate: "0" }], { duration: 180 });
        }
        lastHealth = player.health;
      }
      if (player.hunger !== lastHunger) {
        const pct = `${(player.hunger / PLAYER.maxHunger) * 100}%`;
        hungerFill.style.width = pct;
        hungerGhost.style.width = pct;
        hungerText.textContent = player.hunger.toFixed(1).replace(/\.0$/, "");
        hungerText.style.color = player.hunger < 2 ? "#d0453a" : "";
        lastHunger = player.hunger;
      }
      renderHotbar();
      if (open) renderBackpack();
      if (!open) backpackShown = "";
    },
    dispose() {
      window.removeEventListener("keydown", onKeyDown);
      root.remove();
    },
  };
};
