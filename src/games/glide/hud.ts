import type { LevelDef } from "./level";
import type { RingState } from "./rings";

// No backdrop blur: over a canvas that changes every frame, phones re-blur each panel every frame.
const PANEL = "rounded-2xl bg-black/45 px-4 py-3 ring-1 ring-white/15";
const BUTTON =
  "pointer-events-auto rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-neutral-900 shadow-lg transition hover:scale-[1.03] hover:bg-white/90 active:scale-[0.98]";
const GHOST_BUTTON =
  "pointer-events-auto rounded-xl bg-white/10 px-5 py-2.5 text-sm font-semibold text-white ring-1 ring-white/25 transition hover:bg-white/20";

export function formatTime(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}

/** Assigning textContent replaces the text node even when unchanged, which re-lays out the HUD every frame. */
function setText(el: HTMLElement, text: string) {
  if (el.textContent !== text) el.textContent = text;
}

const stars = (n: number) => "★".repeat(n) + "☆".repeat(3 - n);

export function createHud(container: HTMLElement) {
  const root = document.createElement("div");
  root.className = "pointer-events-none absolute inset-0 select-none overflow-hidden font-sans text-white";
  root.innerHTML = `
    <div data-ref="backdrop" class="absolute inset-0 hidden opacity-0"></div>
    <div data-ref="flight" class="absolute inset-0 hidden">
      <div class="absolute left-4 top-4 ${PANEL} min-w-56 max-w-[calc(100%-10rem)]">
        <div data-ref="level" class="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/60"></div>
        <div class="mt-1 flex items-baseline gap-2">
          <span data-ref="rings" class="text-2xl font-bold tabular-nums">0</span>
          <span data-ref="ringsOf" class="text-sm text-white/60"></span>
        </div>
        <div data-ref="pips" class="mt-2 flex flex-wrap gap-1"></div>
      </div>
      <div class="absolute right-4 top-4 ${PANEL} text-right">
        <div data-ref="score" class="text-3xl font-black tabular-nums leading-none">0</div>
        <div data-ref="time" class="mt-1 font-mono text-sm text-white/70">0:00.0</div>
      </div>
      <div class="absolute bottom-5 left-1/2 flex -translate-x-1/2 items-end gap-3 pointer-coarse:bottom-[calc(max(0.5rem,env(safe-area-inset-bottom))+12.5rem)]">
        <div class="${PANEL} w-28 text-center">
          <div data-ref="speed" class="text-2xl font-bold tabular-nums leading-none">0</div>
          <div class="mt-1 text-[10px] uppercase tracking-[0.2em] text-white/55">km/h</div>
        </div>
        <div class="${PANEL} w-28 text-center">
          <div data-ref="alt" class="text-2xl font-bold tabular-nums leading-none">0</div>
          <div class="mt-1 text-[10px] uppercase tracking-[0.2em] text-white/55">m above ground</div>
        </div>
      </div>
      <div class="absolute left-1/2 top-1/2 h-36 w-36 -translate-x-1/2 -translate-y-1/2 rounded-full ring-1 ring-white/20">
        <div class="absolute left-1/2 top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/40"></div>
        <div data-ref="stick" class="absolute left-1/2 top-1/2 h-3.5 w-3.5 rounded-full bg-white shadow-[0_0_12px_rgba(255,255,255,0.8)]"></div>
      </div>
      <div data-ref="marker" class="absolute left-0 top-0 hidden">
        <div data-ref="markerIcon" class="-translate-x-1/2 -translate-y-1/2 text-2xl leading-none text-amber-300 drop-shadow-[0_0_6px_rgba(255,200,60,0.9)]">◆</div>
        <div data-ref="markerDist" class="mt-1 -translate-x-1/2 font-mono text-[11px] text-amber-100/90"></div>
      </div>
      <div data-ref="warning" class="absolute left-1/2 top-[30%] hidden w-max max-w-[94%] -translate-x-1/2 text-center rounded-full bg-red-500/85 px-4 py-1.5 text-sm font-bold uppercase tracking-[0.25em] shadow-lg"></div>
      <div data-ref="toasts" class="absolute left-1/2 top-[22%] flex -translate-x-1/2 flex-col items-center gap-1"></div>
      <div data-ref="countdown" class="absolute inset-0 grid place-items-center text-[9rem] font-black italic leading-none drop-shadow-[0_6px_30px_rgba(0,0,0,0.5)]"></div>
    </div>
    <div data-ref="veil" class="absolute inset-0 hidden"></div>
    <div data-ref="overlay" class="pointer-events-auto absolute inset-0 hidden overflow-y-auto"></div>
    <div data-ref="loading" role="status" aria-live="polite" class="pointer-events-auto absolute inset-0 hidden overflow-hidden bg-neutral-950">
      <div data-ref="loadingGlow" class="absolute -inset-1/4 opacity-70"></div>
      <div class="relative flex h-full flex-col items-center justify-center px-6 text-center">
        <div class="text-[11px] font-semibold uppercase tracking-[0.3em] text-white/55">Loading course</div>
        <h2 data-ref="loadingName" class="mt-2 text-5xl font-black italic leading-none tracking-tighter drop-shadow-[0_6px_24px_rgba(0,0,0,0.45)] sm:text-7xl"></h2>
        <p data-ref="loadingTagline" class="mt-3 max-w-sm text-sm text-white/70"></p>
        <div class="mt-10 w-[min(80vw,26rem)]">
          <div class="relative h-2 overflow-hidden rounded-full bg-white/10">
            <div data-ref="loadingBar" class="absolute inset-0 origin-left scale-x-0 rounded-full bg-(--accent) transition-transform duration-300 ease-out"></div>
            <div data-ref="loadingSheen" class="absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/55 to-transparent"></div>
          </div>
          <div class="mt-3 flex justify-between gap-4 text-xs text-white/60">
            <span data-ref="loadingStage"></span>
            <span data-ref="loadingPct" class="tabular-nums"></span>
          </div>
        </div>
      </div>
    </div>
  `;
  container.appendChild(root);

  const ref = <T extends HTMLElement = HTMLElement>(name: string) => {
    const el = root.querySelector<T>(`[data-ref="${name}"]`);
    if (!el) throw new Error(`HUD element ${name} missing`);
    return el;
  };
  const flight = ref("flight");
  const overlay = ref("overlay");
  const veil = ref("veil");
  const backdrop = ref("backdrop");
  let backdropFade: Animation | null = null;
  let flightFade: Animation | null = null;
  const els = {
    level: ref("level"),
    rings: ref("rings"),
    ringsOf: ref("ringsOf"),
    pips: ref("pips"),
    score: ref("score"),
    time: ref("time"),
    speed: ref("speed"),
    alt: ref("alt"),
    stick: ref("stick"),
    marker: ref("marker"),
    markerIcon: ref("markerIcon"),
    markerDist: ref("markerDist"),
    warning: ref("warning"),
    toasts: ref("toasts"),
    countdown: ref("countdown"),
  };
  const loading = {
    root: ref("loading"),
    glow: ref("loadingGlow"),
    name: ref("loadingName"),
    tagline: ref("loadingTagline"),
    bar: ref("loadingBar"),
    sheen: ref("loadingSheen"),
    stage: ref("loadingStage"),
    pct: ref("loadingPct"),
  };
  // Web Animations on transform/opacity run on the compositor, so the loading screen keeps moving even if
  // the main thread is briefly busy.
  let loadingAnims: Animation[] = [];
  let loadingShown = 0;
  let loadingFade: Animation | null = null;

  function clearVeil() {
    veil.classList.add("hidden");
    veil.style.background = "";
  }

  /** Resolves true once the fade completes, false if another fade or a clear superseded it. */
  function fadeBackdrop(to: number, duration: number) {
    const from = getComputedStyle(backdrop).opacity;
    backdropFade?.cancel();
    backdrop.classList.remove("hidden");
    backdrop.style.opacity = String(to);
    const fade = backdrop.animate([{ opacity: from }, { opacity: to }], { duration, easing: "ease-in-out" });
    backdropFade = fade;
    return fade.finished.then(
      () => backdropFade === fade,
      () => false,
    );
  }

  function clearBackdrop() {
    backdropFade?.cancel();
    backdropFade = null;
    backdrop.classList.add("hidden");
    backdrop.style.opacity = "0";
  }

  // The result card keeps the veil a closing transition left behind as its backdrop.
  function showOverlay(html: string, keepVeil = false) {
    if (!keepVeil) clearVeil();
    overlay.innerHTML = html;
    overlay.classList.remove("hidden");
  }

  function bind(name: string, handler: () => void) {
    overlay.querySelector(`[data-action="${name}"]`)?.addEventListener("click", (e) => {
      e.stopPropagation();
      handler();
    });
  }

  return {
    showMenu(
      levels: LevelDef[],
      bests: { score: number; stars: number }[],
      initial: number,
      handlers: { select: (index: number) => void; fly: (index: number) => void },
    ) {
      flight.classList.add("hidden");
      // Cards sit in a strip along the bottom so the live showcase scene stays visible above them. Phones swipe
      // the strip (the next card peeks in); wide screens wrap it. Short landscape phones get smaller cards.
      const single = levels.length === 1;
      const cards = levels
        .map((l, i) => {
          const best = bests[i];
          let width = "w-[min(78vw,19rem)] lg:w-[min(25vw-2rem,19rem)] [@media(max-height:500px)]:w-56";
          if (single) width = "w-[min(88vw,26rem)] [@media(max-height:500px)]:w-64";
          return `
            <li class="shrink-0 snap-center ${width}">
              <button data-action="pick-${i}" aria-pressed="${i === initial}" style="--accent:${l.accent}" class="group block w-full overflow-hidden rounded-2xl bg-black/50 text-left shadow-2xl ring-1 ring-white/15 backdrop-blur-md transition hover:ring-2 hover:ring-(--accent) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--accent) aria-pressed:ring-[3px] aria-pressed:ring-(--accent) motion-safe:hover:-translate-y-1 motion-safe:aria-pressed:-translate-y-1">
                <span class="relative block aspect-video" style="background:${l.card}">
                  ${l.preview ? `<img src="${l.preview}" alt="" width="960" height="540" loading="lazy" decoding="async" class="absolute inset-0 h-full w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-105">` : ""}
                  <span class="absolute inset-x-0 bottom-0 h-3/4 bg-gradient-to-t from-black/75 to-transparent"></span>
                  <span class="absolute inset-x-3 bottom-2.5 block text-2xl font-black italic leading-none tracking-tight drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)] [@media(max-height:500px)]:text-xl">${l.name}</span>
                </span>
                <span class="block px-3 pb-3 pt-2">
                  <span class="line-clamp-2 block text-sm text-white/75 [@media(max-height:500px)]:hidden">${l.tagline}</span>
                  <span class="mt-2.5 flex items-center gap-3 [@media(max-height:500px)]:mt-0">
                    <span class="text-lg leading-none tracking-wider text-amber-300" aria-label="${best.stars} of 3 stars">${stars(best.stars)}</span>
                    <span class="min-w-0 flex-1 truncate text-xs tabular-nums text-white/65">${best.score > 0 ? `Best ${best.score}` : "Not flown yet"}</span>
                    <span class="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white/80 transition group-hover:bg-white/25 group-aria-pressed:bg-(--accent) group-aria-pressed:text-neutral-900"><span class="group-aria-pressed:hidden">Select</span><span class="hidden group-aria-pressed:inline">Selected</span></span>
                  </span>
                </span>
              </button>
            </li>`;
        })
        .join("");

      showOverlay(`
        <div class="flex min-h-full flex-col bg-[linear-gradient(to_bottom,rgba(0,0,0,0.4),transparent_28%,transparent_45%,rgba(0,0,0,0.7))]">
          <div class="px-5 pt-5 sm:px-8 sm:pt-7 [@media(max-height:500px)]:pt-3">
            <h2 class="text-6xl font-black italic leading-none tracking-tighter drop-shadow-[0_6px_24px_rgba(0,0,0,0.45)] sm:text-8xl [@media(max-height:500px)]:text-5xl">glide</h2>
            <p class="mt-2 max-w-xs text-sm text-white/80 [@media(max-height:500px)]:hidden">Ride the air. Thread the rings. Don't touch the scenery.</p>
          </div>
          <div class="min-h-8 flex-1 [@media(max-height:500px)]:min-h-2"></div>
          ${
            levels.length > 0
              ? `<div class="snap-x snap-mandatory overflow-x-auto py-2 [scrollbar-width:none] lg:overflow-visible">
                  <ul aria-label="Courses" class="mx-auto flex w-max gap-4 px-5 lg:w-auto lg:flex-wrap lg:justify-center lg:px-8">${cards}</ul>
                </div>
                <div class="flex justify-center px-5 pt-3 [@media(max-height:500px)]:pt-1">
                  <button data-action="fly" class="min-w-48 rounded-xl bg-(--accent) px-8 py-3 text-base font-black italic text-neutral-900 shadow-lg transition hover:scale-[1.03] hover:brightness-110 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white [@media(max-height:500px)]:py-2">Fly <span data-ref="flyName"></span> →</button>
                </div>`
              : `<p class="mx-5 max-w-sm self-center rounded-2xl bg-black/50 px-5 py-4 text-center text-sm text-white/80 ring-1 ring-white/15 backdrop-blur-md">No courses are available yet.</p>`
          }
          <p class="mx-auto max-w-2xl px-5 pb-5 pt-3 text-center text-xs leading-relaxed text-white/70 [@media(max-height:500px)]:pb-3 [@media(max-height:500px)]:pt-1">
            <span class="pointer-coarse:hidden"><span class="font-semibold text-white">Mouse</span> steers (click to capture it): <span class="font-semibold text-white">down</span> dives for speed, <span class="font-semibold text-white">up</span> climbs but bleeds speed. </span>Fly through
            <span class="text-amber-300">gold rings</span> in order; <span class="text-cyan-300">boost</span>, <span class="text-green-300">lift</span> and <span class="text-pink-300">launch</span> rings help.
            <span class="pointer-coarse:hidden"><span class="font-semibold text-white">R</span> restarts, <span class="font-semibold text-white">Esc</span> pauses.</span>
          </p>
        </div>`);
      // A missing or broken preview falls back to the card's gradient.
      for (const img of overlay.querySelectorAll("img")) img.addEventListener("error", () => img.remove());
      if (levels.length === 0) return;
      const fly = overlay.querySelector<HTMLButtonElement>('[data-action="fly"]');
      const flyName = overlay.querySelector<HTMLElement>('[data-ref="flyName"]');
      const cardButtons = [...overlay.querySelectorAll<HTMLButtonElement>('[data-action^="pick-"]')];
      let selected = initial;
      // Selection updates in place: re-rendering would reset the strip's scroll and drop focus.
      const markSelected = (index: number) => {
        selected = index;
        cardButtons.forEach((b, i) => b.setAttribute("aria-pressed", String(i === index)));
        fly?.style.setProperty("--accent", levels[index].accent);
        if (flyName) flyName.textContent = levels[index].name;
      };
      markSelected(selected);
      cardButtons[selected]?.scrollIntoView({ block: "nearest", inline: "center" });
      levels.forEach((_, i) =>
        bind(`pick-${i}`, () => {
          if (i === selected) return;
          markSelected(i);
          handlers.select(i);
        }),
      );
      bind("fly", () => handlers.fly(selected));
    },

    showPause(handlers: { autopilot: boolean; toggleAutopilot: () => void; resume: () => void; restart: () => void; menu: () => void }) {
      showOverlay(`
        <div data-action="resume" class="grid min-h-full cursor-pointer place-items-center bg-black/45 backdrop-blur-sm">
          <div class="text-center">
            <h2 class="text-5xl font-black italic tracking-tight">Paused</h2>
            <p class="mt-2 text-sm text-white/70">Click anywhere to resume</p>
            <div class="mt-6 flex justify-center gap-3">
              <button data-action="restart" class="${GHOST_BUTTON}">Restart (R)</button>
              <button data-action="menu" class="${GHOST_BUTTON}">Courses</button>
            </div>
            <button data-action="autopilot" class="mt-4 text-xs font-semibold uppercase tracking-[0.2em] text-white/50 hover:text-white">
              Autopilot (C): ${handlers.autopilot ? "on" : "off"}
            </button>
          </div>
        </div>`);
      bind("autopilot", handlers.toggleAutopilot);
      bind("restart", handlers.restart);
      bind("menu", handlers.menu);
      bind("resume", handlers.resume);
    },

    showResult(
      r: {
        success: boolean;
        title: string;
        reason: string;
        rings: number;
        total: number;
        quota: number;
        time: number;
        score: number;
        stars: number;
        best: number;
        newBest: boolean;
        hasNext: boolean;
      },
      handlers: { retry: () => void; next: () => void; menu: () => void },
    ) {
      const headline = r.success ? "text-emerald-300" : "text-rose-300";
      showOverlay(`
        <div class="grid min-h-full place-items-center bg-black/50 px-4 py-10 backdrop-blur-sm">
          <div data-ref="card" class="w-full max-w-md rounded-3xl bg-neutral-950/70 p-7 text-center shadow-2xl ring-1 ring-white/15">
            <div class="text-[11px] font-semibold uppercase tracking-[0.25em] text-white/55">${r.success ? "Course complete" : "Course failed"}</div>
            <h2 class="mt-1 text-4xl font-black italic tracking-tight ${headline}">${r.title}</h2>
            <p class="mt-1 text-sm text-white/70">${r.reason}</p>
            <div class="mt-4 text-4xl tracking-widest text-amber-300">${stars(r.stars)}</div>
            <div class="mt-5 grid grid-cols-3 gap-2 text-left">
              <div class="rounded-xl bg-white/5 p-3"><div class="text-[10px] uppercase tracking-widest text-white/50">Rings</div><div class="text-xl font-bold tabular-nums">${r.rings}/${r.total}</div><div class="text-[11px] text-white/50">${r.quota ? `need ${r.quota}` : "bonus"}</div></div>
              <div class="rounded-xl bg-white/5 p-3"><div class="text-[10px] uppercase tracking-widest text-white/50">Time</div><div class="text-xl font-bold tabular-nums">${formatTime(r.time)}</div></div>
              <div class="rounded-xl bg-white/5 p-3"><div class="text-[10px] uppercase tracking-widest text-white/50">Score</div><div class="text-xl font-bold tabular-nums">${r.score}</div><div class="text-[11px] ${r.newBest ? "text-amber-300" : "text-white/50"}">${r.newBest ? "new best!" : `best ${r.best}`}</div></div>
            </div>
            <div class="mt-6 flex flex-wrap justify-center gap-3">
              <button data-action="retry" class="${BUTTON}">Retry (R)</button>
              ${r.hasNext && r.success ? `<button data-action="next" class="${BUTTON}">Next course →</button>` : ""}
              <button data-action="menu" class="${GHOST_BUTTON}">Courses</button>
            </div>
          </div>
        </div>`, true);
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const ease = "cubic-bezier(0.2, 0.8, 0.2, 1)";
      overlay.firstElementChild?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 350, easing: "ease-out" });
      overlay.querySelector("[data-ref=card]")?.animate(
        reduced
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { opacity: 0, transform: "translateY(18px) scale(0.96)" },
              { opacity: 1, transform: "none" },
            ],
        { duration: 500, delay: 120, easing: ease, fill: "backwards" },
      );
      bind("retry", handlers.retry);
      bind("next", handlers.next);
      bind("menu", handlers.menu);
    },

    hideOverlay() {
      clearVeil();
      clearBackdrop();
      overlay.classList.add("hidden");
      overlay.innerHTML = "";
    },

    /**
     * Fades the menu backdrop to the course's preview still, which is the showcase's opening frame, so a
     * course can load behind it and appear without a cut. Resolves true once fully covered.
     */
    coverBackdrop(level: LevelDef, instant = false) {
      const still = level.preview ? `center / cover no-repeat url("${level.preview}"), ` : "";
      backdrop.style.background = `${still}${level.card}`;
      return fadeBackdrop(1, instant ? 0 : 280);
    },

    revealBackdrop() {
      void fadeBackdrop(0, 700).then((done) => {
        if (done) clearBackdrop();
      });
    },

    setFlightVisible(visible: boolean) {
      flightFade?.cancel();
      flightFade = null;
      if (visible || flight.classList.contains("hidden")) {
        flight.classList.toggle("hidden", !visible);
        return;
      }
      flightFade = flight.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, easing: "ease-out" });
      flightFade.onfinish = () => {
        flightFade = null;
        flight.classList.add("hidden");
      };
    },

    /** Closes a vignette from the screen edges toward the centre: 0 is open, 1 is fully covered. */
    setVeil(amount: number, tint: string, dark: string) {
      if (amount <= 0) {
        clearVeil();
        return;
      }
      veil.classList.remove("hidden");
      const r = 100 - amount * 145;
      veil.style.background = `radial-gradient(circle at 50% 50%, transparent ${r}%, ${tint} ${r + 20}%, ${dark} ${r + 45}%)`;
    },

    setLevel(level: LevelDef, total: number) {
      els.level.textContent = level.name;
      els.level.style.color = level.accent;
      els.ringsOf.textContent = `/ ${total} · ${level.quota ? `need ${level.quota}` : "bonus"}`;
      els.pips.innerHTML = Array.from({ length: total }, (_, i) => {
        const quotaEdge = i === level.quota - 1 ? " mr-2" : "";
        return `<span data-pip="${i}" class="h-2 w-2 rounded-full bg-white/20 transition-colors${quotaEdge}"></span>`;
      }).join("");
    },

    setPip(index: number, state: RingState) {
      const pip = els.pips.querySelector<HTMLElement>(`[data-pip="${index}"]`);
      if (!pip) return;
      let color = "rgba(255,255,255,0.2)";
      if (state === "passed") color = "#4ade80";
      else if (state === "missed") color = "#f87171";
      else if (state === "next") color = "#fcd34d";
      pip.style.backgroundColor = color;
    },

    update(f: {
      rings: number;
      score: number;
      time: number;
      speed: number;
      altitude: number;
      stick: { x: number; y: number };
      marker: { x: number; y: number; offscreen: boolean; angle: number; distance: number } | null;
      warning: string | null;
      shielded: boolean;
    }) {
      setText(els.rings, String(f.rings));
      setText(els.score, String(f.score));
      setText(els.time, formatTime(f.time));
      setText(els.speed, String(Math.round(f.speed * 3.6)));
      setText(els.alt, String(Math.max(0, Math.round(f.altitude))));
      els.stick.style.transform = `translate(calc(-50% + ${f.stick.x * 72}px), calc(-50% + ${-f.stick.y * 72}px))`;
      if (f.marker) {
        els.marker.classList.remove("hidden");
        els.marker.style.transform = `translate(${f.marker.x}px, ${f.marker.y}px)`;
        setText(els.markerIcon, f.marker.offscreen ? "➤" : "◆");
        els.markerIcon.style.rotate = f.marker.offscreen ? `${f.marker.angle}rad` : "0rad";
        setText(els.markerDist, `${Math.round(f.marker.distance)} m`);
      } else {
        els.marker.classList.add("hidden");
      }
      els.warning.classList.toggle("hidden", !f.warning);
      els.warning.style.backgroundColor = f.shielded ? "#047857" : "";
      if (f.warning) setText(els.warning, f.warning);
    },

    toast(text: string, color = "#ffffff") {
      const el = document.createElement("div");
      el.className = "text-3xl font-black italic tracking-tight drop-shadow-[0_3px_12px_rgba(0,0,0,0.55)]";
      el.style.color = color;
      el.textContent = text;
      els.toasts.appendChild(el);
      el.animate(
        [
          { opacity: 0, transform: "translateY(12px) scale(0.9)" },
          { opacity: 1, transform: "translateY(0) scale(1.05)", offset: 0.15 },
          { opacity: 1, transform: "translateY(-6px) scale(1)", offset: 0.7 },
          { opacity: 0, transform: "translateY(-24px) scale(1)" },
        ],
        { duration: 1100, easing: "ease-out" },
      ).onfinish = () => el.remove();
    },

    countdown(text: string | null) {
      els.countdown.textContent = text ?? "";
    },

    showLoading(level: LevelDef) {
      loadingFade?.cancel();
      for (const a of loadingAnims) a.cancel();
      loading.root.style.setProperty("--accent", level.accent);
      loading.glow.style.background = `radial-gradient(40% 35% at 50% 45%, ${level.accent}55, transparent 70%), ${level.card}`;
      loading.name.textContent = level.name;
      loading.name.style.color = level.accent;
      loading.tagline.textContent = level.tagline;
      loadingShown = 0;
      loading.bar.style.transform = "scaleX(0)";
      loading.stage.textContent = "Starting";
      loading.pct.textContent = "0%";
      loading.root.classList.remove("hidden");
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      loadingAnims = [
        loading.sheen.animate(
          reduced
            ? [{ opacity: 0.2 }, { opacity: 0.8 }, { opacity: 0.2 }]
            : [{ transform: "translateX(-100%)" }, { transform: "translateX(300%)" }],
          { duration: reduced ? 1600 : 1100, iterations: Infinity, easing: "ease-in-out" },
        ),
        loading.glow.animate(
          [
            { transform: "translate(-3%, -2%) scale(1)" },
            { transform: "translate(3%, 2%) scale(1.08)" },
          ],
          { duration: 4000, iterations: Infinity, direction: "alternate", easing: "ease-in-out" },
        ),
      ];
    },

    /** `fraction` is overall progress 0…1; it never moves backwards. */
    setLoading(fraction: number, stage: string) {
      loadingShown = Math.max(loadingShown, Math.min(fraction, 1));
      loading.bar.style.transform = `scaleX(${loadingShown})`;
      loading.stage.textContent = stage;
      loading.pct.textContent = `${Math.floor(loadingShown * 100)}%`;
    },

    hideLoading() {
      if (loading.root.classList.contains("hidden")) return;
      loadingFade = loading.root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, easing: "ease-out" });
      loadingFade.onfinish = () => {
        loadingFade = null;
        loading.root.classList.add("hidden");
        for (const a of loadingAnims) a.cancel();
        loadingAnims = [];
      };
    },

    dispose() {
      clearBackdrop();
      root.remove();
    },
  };
}

export type Hud = ReturnType<typeof createHud>;
