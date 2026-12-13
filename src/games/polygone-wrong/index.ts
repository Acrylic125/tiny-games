import * as THREE from "three/webgpu";
import type { GameModule } from "../types";
import { loadAssets } from "./assets";
import type { GameCtx } from "./context";
import { createEvents } from "./events";
import { createCameraRig } from "./render/camera";
import { createLights } from "./render/scene";
import { createWorldView } from "./render/view";
import { systems } from "./systems";
import { createWorld } from "./worldgen";

/** Long frames (tab switches, GC) are clamped so timers and movement never jump. */
const MAX_DT = 1 / 20;

const polygoneWrong: GameModule = {
  async mount({ renderer, canvas, width, height }) {
    const container = canvas.parentElement ?? document.body;
    const touch = matchMedia("(pointer: coarse)").matches;

    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const scene = new THREE.Scene();
    const rig = createCameraRig(width, height);
    const lights = createLights(scene, touch);
    const assets = await loadAssets();
    const view = createWorldView(scene, assets);

    const overlay = document.createElement("div");
    overlay.className = "pointer-events-none absolute inset-0 select-none";
    // Every HUD panel is sized with Tailwind's spacing and text scales, so redefining them here grows the whole
    // HUD together: ~1.6× on a large desktop window, unchanged on a phone held landscape.
    overlay.style.setProperty("--spacing", "clamp(0.25rem, 0.62vmin, 0.4rem)");
    for (const [name, steps] of [["xs", 3], ["sm", 3.5], ["base", 4], ["lg", 4.5], ["xl", 5], ["2xl", 6]] as const) {
      overlay.style.setProperty(`--text-${name}`, `calc(var(--spacing) * ${steps})`);
    }
    container.appendChild(overlay);

    // Checkpoints: createCheckpoints swaps this for the autosaved run (and re-snaps the camera) when one exists.
    const state = createWorld(Math.floor(Math.random() * 2 ** 31));
    rig.focus.set(state.player.pos.x, 0, state.player.pos.z);
    rig.snap();

    const ctx: GameCtx = {
      renderer,
      canvas,
      scene,
      camera: rig.camera,
      rig,
      lights,
      state,
      assets,
      events: createEvents(),
      view,
      overlay,
      touch,
      paused: false,
    };
    const running = systems.map((create) => create(ctx));
    // Lets scripted browser checks read and drive the live state (`?debug` only).
    if (new URLSearchParams(location.search).has("debug")) Object.assign(window, { polygone: ctx });

    let last = performance.now();
    renderer.setAnimationLoop((now: number) => {
      const dt = Math.min((now - last) / 1000, MAX_DT);
      last = now;
      if (!ctx.paused) for (const s of running) s.update(dt);
      view.sync(ctx.state);
      rig.update(dt);
      lights.follow(rig.centre);
      renderer.render(scene, rig.camera);
    });

    return {
      resize(w, h) {
        rig.resize(w, h);
      },
      dispose() {
        renderer.setAnimationLoop(null);
        for (const s of [...running].reverse()) s.dispose();
        view.dispose();
        lights.dispose();
        assets.dispose();
        overlay.remove();
      },
    };
  },
};

export default polygoneWrong;
