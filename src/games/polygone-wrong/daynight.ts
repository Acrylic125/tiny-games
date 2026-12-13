import * as THREE from "three/webgpu";
import type { SystemFactory } from "./context";
import { DAYLIGHT } from "./render/scene";
import { DAY, type GameState } from "./state";

/**
 * Day/night clock, lighting and the HUD clock. Day `daySeconds`, then night `nightSeconds`; dusk fires as night
 * begins, dawn as the next day begins (with the day number incremented).
 *
 * Debug (`?debug` in the URL): `N` jumps to the end of the current phase (day → dusk, night → dawn).
 */

type Look = {
  sky: string;
  water: string;
  sun: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  /** Sun (or moon) height above the horizon, radians. */
  elevation: number;
  /** Bearing of the light around +y, radians from +x toward +z. */
  azimuth: number;
};

// Elevation/azimuth match render/scene.ts SUN_DIRECTION, so noon looks exactly like the scene defaults.
const NOON: Look = { ...DAYLIGHT, elevation: 0.99, azimuth: 2.575 };
const SUNSET: Look = {
  sky: "#f2b48a",
  water: "#c98f87",
  sun: "#ff9a52",
  sunIntensity: 1.8,
  hemiSky: "#ffd0a8",
  hemiGround: "#6b5a4a",
  hemiIntensity: 1.0,
  elevation: 0.35,
  azimuth: 3.4,
};
// Kept bright enough to play: blue moonlight with real shadows rather than darkness.
const NIGHT: Look = {
  sky: "#1d2a4f",
  water: "#25406a",
  sun: "#9db8ff",
  sunIntensity: 0.9,
  hemiSky: "#5c74b8",
  hemiGround: "#2a3040",
  hemiIntensity: 0.75,
  elevation: 0.9,
  azimuth: 2.3,
};
const SUNRISE: Look = {
  sky: "#f3c3c7",
  water: "#a7b8cf",
  sun: "#ffc8a0",
  sunIntensity: 1.6,
  hemiSky: "#ffe1dc",
  hemiGround: "#6d6c5a",
  hemiIntensity: 1.0,
  elevation: 0.35,
  azimuth: 1.9,
};

const CYCLE = DAY.daySeconds + DAY.nightSeconds;
/** Seconds into the day+night cycle → look. Wraps: the last key equals the first. */
const KEYS: { at: number; look: Look }[] = [
  { at: 0, look: SUNRISE },
  { at: 30, look: NOON },
  { at: DAY.daySeconds - 50, look: NOON },
  { at: DAY.daySeconds, look: SUNSET },
  { at: DAY.daySeconds + 30, look: NIGHT },
  { at: CYCLE - 35, look: NIGHT },
  { at: CYCLE, look: SUNRISE },
];

function cycleTime(time: GameState["time"]) {
  if (time.phase === "day") return time.phaseTime;
  return DAY.daySeconds + time.phaseTime;
}

function formatClock(seconds: number) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const createDayNight: SystemFactory = (ctx) => {
  const { lights } = ctx;
  const colours = { a: new THREE.Color(), b: new THREE.Color() };

  function mix(target: THREE.Color, from: string, to: string, t: number) {
    // Lerp in linear space; ColorManagement converts the hex strings.
    target.copy(colours.a.set(from)).lerp(colours.b.set(to), t);
  }

  function applyLight(s: number) {
    let i = 0;
    while (i < KEYS.length - 2 && s >= KEYS[i + 1].at) i++;
    const from = KEYS[i];
    const to = KEYS[i + 1];
    const raw = (s - from.at) / (to.at - from.at);
    const t = raw * raw * (3 - 2 * raw);
    const a = from.look;
    const b = to.look;
    mix(lights.background, a.sky, b.sky, t);
    mix(lights.water.material.color, a.water, b.water, t);
    mix(lights.sun.color, a.sun, b.sun, t);
    mix(lights.hemi.color, a.hemiSky, b.hemiSky, t);
    mix(lights.hemi.groundColor, a.hemiGround, b.hemiGround, t);
    lights.sun.intensity = THREE.MathUtils.lerp(a.sunIntensity, b.sunIntensity, t);
    lights.hemi.intensity = THREE.MathUtils.lerp(a.hemiIntensity, b.hemiIntensity, t);
    const elevation = THREE.MathUtils.lerp(a.elevation, b.elevation, t);
    const azimuth = THREE.MathUtils.lerp(a.azimuth, b.azimuth, t);
    lights.direction.set(Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.sin(azimuth) * Math.cos(elevation));
  }

  // HUD clock, top centre.
  const clock = document.createElement("div");
  clock.className =
    "absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-2.5 rounded-full bg-[#2b2320]/70 py-1.5 pl-2 pr-4 font-sans text-sm font-bold text-white shadow-lg backdrop-blur-sm transition-colors duration-700";
  const icon = document.createElement("div");
  icon.className = "grid size-7 place-items-center rounded-full text-base leading-none transition-colors duration-700";
  const label = document.createElement("div");
  label.className = "flex flex-col leading-tight";
  const title = document.createElement("span");
  const sub = document.createElement("span");
  sub.className = "text-[calc(var(--spacing)*2.75)] font-semibold tabular-nums text-white/75";
  const track = document.createElement("div");
  track.className = "h-1.5 w-16 overflow-hidden rounded-full bg-white/20";
  const fill = document.createElement("div");
  fill.className = "h-full rounded-full transition-colors duration-700";
  track.append(fill);
  label.append(title, sub);
  clock.append(icon, label, track);
  ctx.overlay.append(clock);
  let shown = "";
  // Turrets usually kill a wave just as it comes on screen, so the clock tallies the night to show it happening.
  let slain = 0;
  const offKilled = ctx.events.on("enemy:killed", () => slain++);
  const offDuskTally = ctx.events.on("day:dusk", () => {
    slain = 0;
  });

  function renderClock(time: GameState["time"]) {
    const length = time.phase === "day" ? DAY.daySeconds : DAY.nightSeconds;
    const left = length - time.phaseTime;
    fill.style.width = `${Math.min(100, (time.phaseTime / length) * 100)}%`;
    let phaseName = "Day";
    if (time.phase === "night") phaseName = "Night";
    else if (left <= 50) phaseName = "Dusk soon";
    const alive = Object.keys(ctx.state.enemies).length;
    const text = `${time.day}|${phaseName}|${formatClock(left)}|${alive}|${slain}`;
    if (text === shown) return;
    shown = text;
    title.textContent = `Day ${time.day} · ${phaseName}`;
    if (time.phase === "day") {
      sub.textContent = `${formatClock(left)} until night`;
    } else {
      sub.textContent = `${formatClock(left)} until dawn · ${alive} monsters · ${slain} slain`;
    }
    const night = time.phase === "night";
    icon.textContent = night ? "☾" : "☀";
    icon.style.background = night ? "#5c74b8" : "#f6c453";
    icon.style.color = night ? "#e8eeff" : "#7a4a12";
    fill.style.background = night ? "#9db8ff" : "#f6c453";
  }

  const debug = new URLSearchParams(location.search).has("debug");
  const onKey = (e: KeyboardEvent) => {
    // Unmodified only: Shift+N is the checkpoint system's "force dawn".
    if (e.code !== "KeyN" || e.repeat || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const { time } = ctx.state;
    time.phaseTime = time.phase === "day" ? DAY.daySeconds : DAY.nightSeconds;
  };
  if (debug) window.addEventListener("keydown", onKey);

  return {
    update(dt) {
      const { time } = ctx.state;
      time.phaseTime += dt;
      if (time.phase === "day" && time.phaseTime >= DAY.daySeconds) {
        time.phase = "night";
        time.phaseTime -= DAY.daySeconds;
        ctx.events.emit("day:dusk", { day: time.day });
      } else if (time.phase === "night" && time.phaseTime >= DAY.nightSeconds) {
        time.phase = "day";
        time.phaseTime -= DAY.nightSeconds;
        time.day++;
        ctx.events.emit("day:dawn", { day: time.day });
      }
      applyLight(cycleTime(ctx.state.time));
      renderClock(ctx.state.time);
    },
    dispose() {
      offKilled();
      offDuskTally();
      window.removeEventListener("keydown", onKey);
      clock.remove();
    },
  };
};
