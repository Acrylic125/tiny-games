import * as THREE from "three/webgpu";
import { float, length, luminance, mix, mrt, normalView, output, pass, renderOutput, screenUV, smoothstep, vec2, vec3, vec4 } from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { fxaa } from "three/addons/tsl/display/FXAANode.js";
import { ao } from "three/addons/tsl/display/GTAONode.js";
import { enterFullscreen, exitFullscreen, isFullscreen, onFullscreenChange } from "@/lib/fullscreen";
import { holdPortrait } from "@/lib/orientation";
import { bestKey, parseBest } from "../bests";
import type { GameModule } from "../types";
import { loadAssets } from "./assets";
import { grabPreview, previewCaptureId } from "./capture";
import { buildCourse, crossingDistance } from "./course";
import { FLIGHT, createFlightState, headingOf, stepFlight } from "./flight";
import { WINGTIPS, createGliderModel, createTrail } from "./glider";
import { createGuide } from "./guide";
import { createHud } from "./hud";
import { createMobileSteering } from "./mobile-steering";
import { reachesLanding } from "./landing";
import { calderaMist } from "./levels/caldera-mist";
import { levels } from "./levels";
import { createCourseVisuals, type RingState } from "./rings";
import { createAtmosphere, createParticles } from "./sky";
import { createSlicer, nextFrame } from "./loading";
import { buildTerrain } from "./terrain";
import { createWorld, disposeTree, volumeHit } from "./world";

type Mode = "loading" | "menu" | "countdown" | "flying" | "paused" | "crashed" | "done";

const STICK_SENSITIVITY = 1 / 240;
const OFF_COURSE_WARN = 170;
const OFF_COURSE_FAIL = 260;
const LOW_POWER_MAX_PIXEL_RATIO = 1.5;
const LOW_POWER_MIN_PIXEL_RATIO = 1;
/** Average flight frame time above which a phone steps its render scale down (below ~50 fps). */
const SLOW_FRAME = 1 / 50;
/** Cruise speed while the autopilot cheat flies the course. */
const AUTOPILOT_SPEED = 40;
/** Seconds between crossing a portal and the result card. */
const PORTAL_SWALLOW = 1.5;

/** Overall progress range and label of each load stage. Weights roughly follow measured time. */
const STAGES = {
  models: { from: 0, to: 0.2, label: "Downloading models" },
  course: { from: 0.2, to: 0.22, label: "Laying out the course" },
  terrain: { from: 0.22, to: 0.55, label: "Shaping terrain" },
  world: { from: 0.55, to: 0.7, label: "Building scenery" },
  compile: { from: 0.7, to: 0.97, label: "Compiling shaders" },
  warmup: { from: 0.97, to: 1, label: "Warming up" },
};

type Report = (fraction: number, label: string) => void;

function stage(report: Report, name: keyof typeof STAGES) {
  const s = STAGES[name];
  report(s.from, s.label);
  return (fraction: number) => report(s.from + (s.to - s.from) * Math.min(Math.max(fraction, 0), 1), s.label);
}

/**
 * Builds a level's CPU and scene-graph side without long main-thread tasks: the heightfield runs in a
 * worker, main-thread stages are time-sliced, and every stage boundary yields a frame. Aborting disposes
 * whatever was already built.
 */
async function loadLevel(index: number, signal: AbortSignal, report: Report) {
  const def = levels[index];
  const slice = createSlicer();
  const cleanup: (() => void)[] = [];
  const dispose = () => {
    for (const c of cleanup.reverse()) c();
  };
  const checkpoint = async () => {
    await nextFrame();
    if (!signal.aborted) return;
    dispose();
    throw signal.reason;
  };

  const assets = await loadAssets(def.models, stage(report, "models"), slice);
  cleanup.push(() => assets.dispose());
  await checkpoint();

  stage(report, "course");
  const course = buildCourse(def.course);
  let panorama: THREE.Texture | undefined;
  if (def.sky.panorama) {
    try {
      const map = await new THREE.TextureLoader().loadAsync(def.sky.panorama.url);
      map.colorSpace = THREE.SRGBColorSpace;
      cleanup.push(() => map.dispose());
      panorama = map;
    } catch (err) {
      dispose();
      throw err;
    }
  }
  const atmosphere = createAtmosphere(def.sky, panorama);
  await checkpoint();

  let terrain;
  try {
    terrain = await buildTerrain(def.terrain, def.id, course, atmosphere, { signal, onProgress: stage(report, "terrain") });
  } catch (err) {
    dispose();
    throw err;
  }
  const { group: terrainGroup, textures } = terrain;
  cleanup.push(() => {
    disposeTree(terrainGroup);
    for (const t of textures) t.dispose();
  });
  await checkpoint();

  const buildProgress = stage(report, "world");
  const world = createWorld(course, terrain.ground, assets, def.sky.rim);
  cleanup.push(() => disposeTree(world.group));
  const runtime = await def.build(world);
  buildProgress(0.7);
  await checkpoint();
  const visuals = await createCourseVisuals(course, terrain.ground, {
    launchRings: !!runtime.battle,
    gate: !runtime.landing && !runtime.portalRadius && !runtime.hideFinishGate,
  });
  cleanup.push(() => visuals.dispose());
  const guide = createGuide(course);
  cleanup.push(() => guide.dispose());
  const particles = createParticles(def.particles);
  cleanup.push(() => particles.object.material.dispose());
  buildProgress(1);
  await checkpoint();

  const root = new THREE.Group();
  root.add(terrain.group, world.group, visuals.group, guide.mesh, particles.object);
  return { index, def, course, atmosphere, terrain, world, runtime, visuals, guide, particles, root, dispose };
}

type Level = Awaited<ReturnType<typeof loadLevel>>;

function readBest(id: string) {
  try {
    return parseBest(localStorage.getItem(bestKey("glide", id)));
  } catch {
    // Storage can be unavailable (private mode, blocked site data); bests are a nicety.
  }
  return { score: 0, stars: 0 };
}

function writeBest(id: string, score: number, stars: number) {
  try {
    localStorage.setItem(bestKey("glide", id), `${score}:${stars}`);
  } catch {
    // See readBest.
  }
}

const glide: GameModule = {
  async mount({ renderer, canvas, width, height }) {
    const container = canvas.parentElement ?? document.body;
    let viewW = width;
    let viewH = height;

    // Phones are fill-rate bound at desktop settings, so they drop GTAO (and its normal MRT), swap 4x
    // MSAA on half-float targets for FXAA, halve the shadow map and render at a lower, adaptive scale.
    const lowPower = matchMedia("(pointer: coarse)").matches;
    let pixelRatio = renderer.getPixelRatio();
    if (lowPower) {
      pixelRatio = Math.min(window.devicePixelRatio, LOW_POWER_MAX_PIXEL_RATIO);
      renderer.setPixelRatio(pixelRatio);
    }

    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(70, width / height, 0.5, 4000);

    const pipeline = new THREE.RenderPipeline(renderer);
    const scenePass = pass(scene, camera, lowPower ? { samples: 0 } : {});
    const sceneColor = scenePass.getTextureNode("output");
    let lit = sceneColor.rgb;
    let aoPass: ReturnType<typeof ao> | null = null;
    if (!lowPower) {
      // Screen-space AO grounds props on the terrain and in each other's crevices. It fades out with
      // distance so fogged scenery and the sky stay clean.
      scenePass.setMRT(mrt({ output, normal: normalView }));
      aoPass = ao(scenePass.getTextureNode("depth"), scenePass.getTextureNode("normal"), camera);
      aoPass.resolutionScale = 0.5;
      aoPass.radius.value = 5;
      aoPass.thickness.value = 6;
      const aoFade = smoothstep(260, 60, scenePass.getViewZNode().negate());
      lit = lit.mul(mix(float(1), aoPass.getTextureNode().r, aoFade.mul(0.8)));
    }
    const bloomPass = bloom(sceneColor, 0.65, 0.45, 1.0);
    lit = lit.add(bloomPass.rgb);
    const mist = calderaMist(camera, scenePass.getTextureNode("depth").r, lit, lowPower);
    lit = mist.color;
    // Gentle saturation lift and vignette: pulls the eye to the glider and makes colours less flat.
    const graded = mix(vec3(luminance(lit)), lit, 1.12);
    const edge = length(screenUV.sub(0.5).mul(vec2(1.25, 1)));
    const finalColor = vec4(graded.mul(mix(float(0.72), float(1), smoothstep(0.85, 0.3, edge))), 1);
    let fxaaPass: ReturnType<typeof fxaa> | null = null;
    if (lowPower) {
      // FXAA expects tone-mapped sRGB input, so the colour transform moves into the graph.
      fxaaPass = fxaa(renderOutput(finalColor));
      pipeline.outputColorTransform = false;
      pipeline.outputNode = fxaaPass;
    } else {
      pipeline.outputNode = finalColor;
    }

    const hemi = new THREE.HemisphereLight();
    const sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(lowPower ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 10, far: 800 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.6;
    const sunDir = new THREE.Vector3();
    scene.add(hemi, sun, sun.target);

    const glider = createGliderModel(await loadAssets("/games/glide/glider.glb"));
    scene.add(glider.root);
    const trails = [createTrail("#ffffff"), createTrail("#ffffff")];
    for (const t of trails) scene.add(t.mesh);

    const hud = createHud(container);

    let mode: Mode = "loading";
    let pausedFrom: Mode = "flying";
    let level: Level | null = null;
    let levelTime = 0;
    /** The in-flight level load, shared by the background menu preload and a pick of the same level. */
    let pending: { index: number; promise: Promise<boolean>; abort: AbortController } | null = null;
    let progress = { fraction: 0, label: "" };
    /** Rendering pauses while a loaded level compiles, so no frame builds its pipelines synchronously. */
    let busy = false;
    let compileLock = Promise.resolve();
    let pipelineRendered = false;
    /** Fullscreen is held while a map is played (loading, flight, pause, results) and released on the menu. */
    let wantFullscreen = false;
    let fullscreenLost = false;
    let releasePortrait: (() => void) | null = null;
    let inCutscene = false;

    const stick = { x: 0, y: 0 };
    /** Cheat: flies the course spline through every ring and ignores crashes. Persists across runs. */
    let autopilot = false;
    const mobile = createMobileSteering({
      container,
      stick,
      isSteering: () => (mode === "flying" && !inCutscene) || mode === "countdown",
      onPause: pause,
      autopilot: () => autopilot,
      onToggleAutopilot: toggleAutopilot,
    });
    const env = { wind: new THREE.Vector3(), drag: 0 };
    const run = {
      flight: createFlightState(new THREE.Vector3(), 0),
      ringStates: [] as RingState[],
      nextRing: 0,
      ringsPassed: 0,
      score: 0,
      time: 0,
      progress: 0,
      countdown: 0,
      knockCooldown: 0,
      offCourse: 0,
      crashTimer: 0,
      doneTimer: 0,
      shake: 0,
      fovKick: 0,
      crashReason: "",
      usedSpecials: [] as boolean[],
      /** Arc length along the course the autopilot has flown. */
      autoDistance: 0,
      /** Any autopilot use this run keeps its result off the best scores. */
      cheated: false,
    };

    // ---------- level lifecycle ----------

    function unload() {
      if (!level) return;
      scene.remove(level.root);
      level.dispose();
      level = null;
    }

    function report(fraction: number, label: string) {
      progress = { fraction, label };
      hud.setLoading(fraction, label);
    }

    /**
     * Compiles exactly what flight draws, in the background: every object regardless of frustum or
     * visibility (hidden ring discs, the glider, trails), into the scene pass's MRT target. Compiling
     * against the canvas would build variants the pass never uses, and the first real frame would then
     * compile synchronously. three time-slices this and uploads each object's buffers as it goes.
     */
    async function compileLevel(report: Report) {
      while (!pipelineRendered) await nextFrame();
      const restore: (() => void)[] = [];
      scene.traverse((o) => {
        if (!o.visible) {
          o.visible = true;
          restore.push(() => (o.visible = false));
        }
        if (o.frustumCulled) {
          o.frustumCulled = false;
          restore.push(() => (o.frustumCulled = true));
        }
      });
      const target = renderer.getRenderTarget();
      const targetMRT = renderer.getMRT();
      renderer.setRenderTarget(scenePass.renderTarget);
      renderer.setMRT(scenePass.getMRT());
      const compileProgress = stage(report, "compile");
      try {
        await renderer.compileAsync(scene, camera, null, (e) => compileProgress(e.loaded / Math.max(e.total, 1)));
      } finally {
        renderer.setRenderTarget(target);
        renderer.setMRT(targetMRT);
        for (const r of restore) r();
      }
    }

    /** Loads level `index` as the current scene. Resolves false if superseded by another load or unmount. */
    function show(index: number) {
      if (pending?.index === index) return pending.promise;
      pending?.abort.abort();
      unload();
      const abort = new AbortController();
      const { signal } = abort;
      // A superseded load keeps running until its next checkpoint; it must not move the new load's bar.
      const loadReport: Report = (fraction, label) => {
        if (!signal.aborted) report(fraction, label);
      };
      loadReport(0, "Starting");
      const promise = (async () => {
        let l: Level;
        try {
          l = await loadLevel(index, signal, loadReport);
        } catch (err) {
          if (signal.aborted) return false;
          throw err;
        }
        // An aborted load can still be compiling (compileAsync can't be cancelled); wait for it so two
        // levels never share the scene or the busy window.
        const prior = compileLock;
        let release = () => {};
        compileLock = new Promise<void>((resolve) => (release = resolve));
        await prior;
        if (signal.aborted) {
          release();
          l.dispose();
          return false;
        }
        busy = true;
        try {
          scene.add(l.root);
          scene.backgroundNode = l.atmosphere.background;
          scene.fogNode = l.atmosphere.fogNode;
          hemi.color.set(l.def.sky.hemi.sky);
          hemi.groundColor.set(l.def.sky.hemi.ground);
          hemi.intensity = l.def.sky.hemi.intensity;
          sun.color.set(l.def.sky.sun.color);
          sun.intensity = l.def.sky.sun.intensity;
          sunDir.set(...l.def.sky.sun.direction).normalize();
          sun.target.position.set(...l.def.showcase.center);
          sun.position.copy(sun.target.position).addScaledVector(sunDir, 400);
          await compileLevel(loadReport);
        } catch (err) {
          scene.remove(l.root);
          l.dispose();
          throw err;
        } finally {
          busy = false;
          release();
        }
        if (signal.aborted) {
          scene.remove(l.root);
          l.dispose();
          return false;
        }
        level = l;
        levelTime = 0;
        placeMenuCamera(0);
        return true;
      })();
      const load = { index, promise, abort };
      pending = load;
      void promise
        .finally(() => {
          if (pending === load) pending = null;
        })
        .catch(() => {});
      return promise;
    }

    /** Bumped by every backdrop change and by play, so a stale selection never reveals over a newer one. */
    let backdropToken = 0;

    /** Swaps the menu's live backdrop to course `index` behind a fade through its preview still. */
    async function showBackdrop(index: number, instant = false) {
      const token = ++backdropToken;
      const current = () => token === backdropToken && mode === "menu";
      // The outgoing course keeps rendering under the fade, so it is only unloaded once covered.
      if (!(await hud.coverBackdrop(levels[index], instant)) || !current()) return;
      try {
        if (!(await show(index))) return;
      } catch (err) {
        console.error("glide: level failed to load", err);
        return;
      }
      // Let the course draw its first frames under the cover before revealing it.
      await nextFrame();
      await nextFrame();
      if (current()) hud.revealBackdrop();
    }

    /** Runs inside the gesture that starts or resumes play: fullscreen and pointer lock both need one. */
    function enterPlay() {
      wantFullscreen = true;
      fullscreenLost = false;
      // Pointer lock and the iOS motion-permission prompt need the gesture's activation, which a
      // fullscreen request can consume, so they go first.
      capturePointer();
      releasePortrait ??= holdPortrait(container);
      void enterFullscreen(container).then((native) => {
        if (!native || !wantFullscreen) return;
        const orientation = screen.orientation as ScreenOrientation & { lock?: (o: "portrait") => Promise<void> };
        orientation.lock?.("portrait").catch(() => {});
      });
    }

    // Returning from a course keeps it selected, matching the backdrop that is already loaded.
    function openMenu(selected = pending?.index ?? level?.index ?? 0) {
      mode = "menu";
      wantFullscreen = false;
      exitFullscreen(container);
      releasePortrait?.();
      releasePortrait = null;
      inCutscene = false;
      glider.root.visible = false;
      for (const t of trails) t.mesh.visible = false;
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      hud.showMenu(levels, levels.map((l) => readBest(l.id)), selected, {
        select: (i) => void showBackdrop(i),
        fly: (i) => {
          enterPlay();
          void play(i);
        },
      });
    }

    async function play(index: number) {
      backdropToken++;
      hud.hideOverlay();
      const loaded = level?.index === index;
      if (!loaded) {
        mode = "loading";
        hud.setFlightVisible(false);
        hud.showLoading(levels[index]);
        const load = show(index);
        hud.setLoading(progress.fraction, progress.label);
        let current = false;
        try {
          current = await load;
        } catch (err) {
          console.error("glide: level failed to load", err);
          hud.hideLoading();
          openMenu();
          return;
        }
        if (!current) return;
        report(STAGES.warmup.from, STAGES.warmup.label);
      }
      startRun();
      if (!loaded) {
        // A couple of real frames from the start camera behind the loading screen: anything compileAsync
        // could not predict (render target resizes, first-use uploads) is paid here, not in flight.
        await nextFrame();
        await nextFrame();
        report(1, STAGES.warmup.label);
        hud.hideLoading();
        // Esc during loading left fullscreen; resuming from pause is the gesture that re-enters it.
        if (fullscreenLost) pause();
      }
    }

    function startRun() {
      if (!level) return;
      inCutscene = false;
      level.runtime.cutscene?.reset();
      level.runtime.battle?.reset();
      const c = level.course;
      const t = c.start.tangent;
      run.flight = createFlightState(c.start.position, Math.atan2(-t.x, -t.z));
      run.flight.pitch = Math.asin(THREE.MathUtils.clamp(t.y, -1, 1));
      run.ringStates = c.rings.map((_, i) => (i === 0 ? "next" : "pending"));
      run.usedSpecials = c.specials.map(() => false);
      Object.assign(run, {
        nextRing: 0,
        ringsPassed: 0,
        score: 0,
        time: 0,
        progress: 0,
        countdown: 3,
        knockCooldown: 0,
        offCourse: 0,
        crashTimer: 0,
        doneTimer: 0,
        shake: 0,
        fovKick: 0,
        autoDistance: 0,
        cheated: autopilot,
      });
      stick.x = 0;
      stick.y = 0;
      run.flight.impulse.y = level.runtime.launchLift ?? 0;
      level.runtime.encounter?.(c.start.position, FLIGHT.radius, 0);
      level.visuals.reset();
      hud.hideOverlay();
      hud.setLevel(level.def, c.rings.length);
      run.ringStates.forEach((s, i) => hud.setPip(i, s));
      hud.setFlightVisible(true);
      glider.root.visible = true;
      glider.root.rotation.set(0, 0, 0);
      for (const tr of trails) {
        tr.mesh.visible = true;
        tr.reset(c.start.position);
      }
      syncGlider();
      camera.position.copy(c.start.position).addScaledVector(t, -14).add(new THREE.Vector3(0, 5.5, 0));
      hud.countdown("3");
      mode = "countdown";
    }

    // ---------- input ----------

    function capturePointer() {
      if (mobile.active || document.pointerLockElement === canvas) return;
      try {
        Promise.resolve(canvas.requestPointerLock()).catch(() => {});
      } catch {
        // Pointer lock unsupported: absolute cursor steering still works.
      }
    }

    const onMouseMove = (e: MouseEvent) => {
      // Touch taps emit compatibility mouse events that would yank the absolute-cursor stick.
      if (inCutscene || mobile.active || (mode !== "flying" && mode !== "countdown")) return;
      if (document.pointerLockElement === canvas) {
        stick.x += e.movementX * STICK_SENSITIVITY;
        stick.y -= e.movementY * STICK_SENSITIVITY;
      } else {
        const rect = canvas.getBoundingClientRect();
        const reach = Math.min(rect.width, rect.height) * 0.3;
        stick.x = (e.clientX - rect.left - rect.width / 2) / reach;
        stick.y = -(e.clientY - rect.top - rect.height / 2) / reach;
      }
      const len = Math.hypot(stick.x, stick.y);
      if (len > 1) {
        stick.x /= len;
        stick.y /= len;
      }
    };

    const onCanvasClick = () => {
      if (mode === "flying" || mode === "countdown") capturePointer();
    };

    function toggleAutopilot() {
      autopilot = !autopilot;
      stick.x = stick.y = 0;
      if (autopilot && level) {
        run.cheated = true;
        run.autoDistance = level.course.distances[run.progress];
      }
      hud.toast(autopilot ? "AUTOPILOT ON" : "AUTOPILOT OFF", "#c9a7ff");
    }

    function pause() {
      if (mode !== "flying" && mode !== "countdown") return;
      pausedFrom = mode;
      mode = "paused";
      hud.showPause({
        autopilot,
        toggleAutopilot: () => {
          toggleAutopilot();
          hud.hideOverlay();
          mode = pausedFrom;
          enterPlay();
        },
        resume: () => {
          hud.hideOverlay();
          mode = pausedFrom;
          enterPlay();
        },
        restart: () => {
          enterPlay();
          startRun();
        },
        menu: () => openMenu(),
      });
    }

    const onPointerLockChange = () => {
      if (document.pointerLockElement !== canvas) pause();
    };

    const stopFullscreenWatch = onFullscreenChange(() => {
      if (!wantFullscreen || isFullscreen(container)) return;
      fullscreenLost = true;
      // The pause overlay needs a visible cursor to click "resume", which re-enters fullscreen.
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      pause();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "KeyR" && level && mode !== "menu" && mode !== "loading") {
        enterPlay();
        startRun();
      } else if (e.code === "KeyC" && (mode === "flying" || mode === "countdown")) {
        toggleAutopilot();
      } else if (e.code === "Escape" && document.pointerLockElement !== canvas) {
        if (mode === "paused") {
          hud.hideOverlay();
          mode = pausedFrom;
        } else {
          pause();
        }
      }
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("keydown", onKeyDown);
    canvas.addEventListener("click", onCanvasClick);
    document.addEventListener("pointerlockchange", onPointerLockChange);

    // ---------- run events ----------

    function setRing(i: number, state: RingState) {
      run.ringStates[i] = state;
      level?.visuals.setRing(i, state);
      hud.setPip(i, state);
    }

    function advanceRing(missed: boolean) {
      setRing(run.nextRing, missed ? "missed" : "passed");
      run.nextRing++;
      if (run.nextRing < run.ringStates.length) setRing(run.nextRing, "next");
    }

    function finish(crashed: boolean) {
      if (!level) return;
      const def = level.def;
      const total = level.course.rings.length;
      const success = !crashed && run.ringsPassed >= def.quota;
      let score = run.score;
      if (success) score += Math.max(0, Math.round((def.par - run.time) * 20));
      let stars = 0;
      if (success) {
        stars = 1;
        if (run.ringsPassed >= def.quota + Math.ceil((total - def.quota) / 2)) stars++;
        if (run.ringsPassed === total) stars++;
      }
      run.score = score;
      const best = readBest(def.id);
      const newBest = success && !run.cheated && (score > best.score || stars > best.stars);
      if (newBest) writeBest(def.id, Math.max(score, best.score), Math.max(stars, best.stars));

      let title = "Not enough rings";
      let reason = `You threaded ${run.ringsPassed} of the ${def.quota} rings needed.`;
      if (crashed) {
        title = "Crashed";
        reason = run.crashReason;
      } else if (success) {
        title = stars === 3 ? "Flawless" : "Nice flying";
        reason = `${run.ringsPassed} of ${total} rings in ${run.time.toFixed(1)}s.`;
      }

      if (document.pointerLockElement === canvas) document.exitPointerLock();
      hud.setFlightVisible(false);
      hud.showResult(
        {
          success,
          title,
          reason,
          rings: run.ringsPassed,
          total,
          quota: def.quota,
          time: run.time,
          score,
          stars,
          best: Math.max(best.score, newBest ? score : 0),
          newBest,
          hasNext: level.index < levels.length - 1,
        },
        {
          retry: () => {
            enterPlay();
            startRun();
          },
          next: () => {
            enterPlay();
            void play((level?.index ?? 0) + 1);
          },
          menu: () => openMenu(),
        },
      );
    }

    function crash(reason: string) {
      run.crashReason = reason;
      run.crashTimer = 1.4;
      run.shake = 1.4;
      mode = "crashed";
      hud.toast("CRASH", "#ff6b6b");
    }

    // ---------- simulation ----------

    const prev = new THREE.Vector3();
    const tmp = new THREE.Vector3();

    function stepRun(dt: number) {
      if (!level) return;
      const f = run.flight;
      const { course, world, terrain } = level;
      const scripted = level.runtime.cutscene?.step(f, dt) ?? false;
      if (scripted !== inCutscene) {
        inCutscene = scripted;
        stick.x = stick.y = 0;
        hud.setFlightVisible(!scripted);
        for (const trail of trails) trail.reset(f.position);
        if (!scripted) {
          run.progress = course.nearest(f.position, run.progress).index;
          run.autoDistance = course.distances[run.progress];
        }
      }
      if (scripted) return;
      prev.copy(f.position);

      env.wind.set(0, 0, 0);
      env.drag = 0;
      run.knockCooldown -= dt;
      for (const h of world.hazards) {
        if (h.kind === "wind") {
          if (volumeHit(h.volume, f.position, 0)) env.wind.add(h.accel);
        } else if (h.kind === "slow") {
          if (volumeHit(h.volume, f.position, 0)) env.drag += h.drag;
        } else if (run.knockCooldown <= 0 && h.position.distanceTo(f.position) < h.radius + FLIGHT.radius) {
          tmp.copy(f.position).sub(h.position).normalize();
          f.impulse.addScaledVector(tmp, 26).y += 5;
          f.speed *= 0.7;
          run.knockCooldown = 0.8;
          run.shake = 1;
          hud.toast("BONK!", "#ff9b9b");
        }
      }

      const { battle, updraft } = level.runtime;
      const previousDetour = battle?.detour ?? null;
      const followSpline = autopilot && !battle;
      if (followSpline) {
        flyAutopilot(dt);
      } else {
        if (autopilot && battle) Object.assign(stick, battle.steer(f));
        if (battle) battle.fly(f, stick, dt);
        else stepFlight(f, stick, dt, env, updraft);
      }
      run.time += dt;

      const near = course.nearest(f.position, run.progress);
      run.progress = near.index;

      // Keep forward scoring suspended while the pilot revisits earlier rings.
      const limit = previousDetour === null ? Math.min(run.nextRing + 3, course.rings.length) : run.nextRing;
      for (let i = run.nextRing; i < limit; i++) {
        const ring = course.rings[i];
        const d = crossingDistance(prev, f.position, ring.position, ring.normal);
        if (d === null || d > ring.radius) continue;
        while (run.nextRing < i) advanceRing(true);
        const perfect = d < ring.radius * 0.35;
        run.ringsPassed++;
        const launched = battle?.launch(f, i);
        if (launched) run.fovKick = 0.7;
        run.score += perfect ? 150 : 100;
        const points = perfect ? "PERFECT +150" : "+100";
        hud.toast(launched ? "LAUNCH · " + points : points, perfect ? "#ffe066" : "#ffffff");
        advanceRing(false);
        if (perfect) level.visuals.perfect(i);
        break;
      }
      const spr = course.samplesPerSegment;
      while (previousDetour === null && run.nextRing < course.rings.length && run.progress > course.rings[run.nextRing].sample + spr * 0.45) {
        advanceRing(true);
        hud.toast("MISSED", "#ff7b7b");
      }

      course.specials.forEach((s, i) => {
        if (run.usedSpecials[i] || s.position.distanceToSquared(f.position) > 900) return;
        const d = crossingDistance(prev, f.position, s.position, s.normal);
        if (d === null || d > s.radius + 1) return;
        run.usedSpecials[i] = true;
        level?.visuals.useSpecial(i);
        run.score += 25;
        if (s.kind === "boost") {
          f.speed = Math.min(Math.max(f.speed + 24, 55), FLIGHT.maxSpeed);
          run.fovKick = 1;
          hud.toast("BOOST", "#5ef0ff");
        } else if (s.kind === "lift") {
          f.impulse.y += 26;
          f.speed += 4;
          hud.toast("LIFT", "#7dff95");
        } else {
          f.lock = 0.9;
          f.lockYaw = Math.atan2(-s.normal.x, -s.normal.z);
          f.lockPitch = Math.asin(THREE.MathUtils.clamp(s.normal.y, -1, 1));
          f.speed = Math.max(f.speed, 46);
          f.impulse.addScaledVector(s.normal, 10);
          run.fovKick = 0.7;
          hud.toast("LAUNCH", "#ff7ae6");
        }
        run.shake = Math.max(run.shake, 0.35);
      });

      const { landing, landingRadius, portalRadius, encounter } = level.runtime;
      const impact = battle?.step(f, dt) ?? encounter?.(f.position, FLIGHT.radius, dt);
      if (battle) {
        run.shake = Math.max(run.shake, battle.shake);
        // Replay the ring visuals without changing the score, pips or next uncollected ring.
        if (previousDetour !== battle.detour) {
          if (previousDetour !== null) level.visuals.setRing(previousDetour, "passed");
          if (battle.detour !== null) {
            if (course.rings[run.nextRing]) level.visuals.setRing(run.nextRing, "pending");
            level.visuals.setRing(battle.detour, "next");
          } else {
            if (course.rings[run.nextRing]) level.visuals.setRing(run.nextRing, "next");
            run.fovKick = 0.7;
            hud.toast("LAUNCH", "#ffe066");
          }
        }
      }
      if (impact && !followSpline) {
        crash(impact);
        return;
      }
      if (landing && landingRadius && reachesLanding(prev, f.position, landing, landingRadius, FLIGHT.radius)) {
        completeRun();
        return;
      }

      const ground = terrain.ground(f.position.x, f.position.z);
      if (!followSpline && f.position.y - ground < FLIGHT.radius * 0.6) {
        crash(level.def.terrain.water && ground <= level.def.terrain.water.level + 0.01 ? "Splash! You glided into the water." : "You ran out of sky.");
        return;
      }
      if (!followSpline && world.colliders.hits(f.position, FLIGHT.radius)) {
        crash("You clipped the scenery.");
        return;
      }

      run.offCourse = near.distance > OFF_COURSE_FAIL ? run.offCourse + dt : 0;
      if (run.offCourse > 2 && !followSpline) {
        crash("You strayed too far from the course.");
        return;
      }

      if (battle) {
        if (battle.won) completeRun();
        return;
      }
      const end = course.finish;
      const finishD = crossingDistance(prev, f.position, end.position, end.tangent);
      if (portalRadius) {
        if (finishD !== null) {
          if (finishD < portalRadius) completeRun();
          else crash("You missed the portal.");
        }
        return;
      }
      if ((finishD !== null && finishD < 40) || run.progress >= course.samples.length - 2) {
        completeRun();
      }
    }

    const portalSink = new THREE.Vector3();
    const autoTangent = new THREE.Vector3();
    const autoTarget = new THREE.Vector3();

    /**
     * Rides the course spline, which passes through every ring and special centre. Position eases onto
     * the spline so switching on mid-flight doesn't teleport the glider.
     */
    function flyAutopilot(dt: number) {
      if (!level) return;
      const f = run.flight;
      const course = level.course;
      f.speed += (AUTOPILOT_SPEED - f.speed) * (1 - Math.exp(-1.5 * dt));
      f.stalled = false;
      f.lock = 0;
      f.impulse.set(0, 0, 0);
      stick.x = 0;
      stick.y = 0;
      run.autoDistance += f.speed * dt;
      // Past the end, carry straight on so the eased position actually crosses the finish/portal plane.
      const u = Math.min(run.autoDistance / course.length, 1);
      course.curve.getPointAt(u, autoTarget);
      course.curve.getTangentAt(u, autoTangent).normalize();
      autoTarget.addScaledVector(autoTangent, Math.max(0, run.autoDistance - course.length));
      f.position.lerp(autoTarget, 1 - Math.exp(-6 * dt));
      f.velocity.copy(f.position).sub(prev).divideScalar(Math.max(dt, 1e-4));
      const yaw = Math.atan2(-autoTangent.x, -autoTangent.z);
      let turn = yaw - f.yaw;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      f.yaw = yaw;
      f.pitch = Math.asin(THREE.MathUtils.clamp(autoTangent.y, -1, 1));
      const targetRoll = THREE.MathUtils.clamp(-turn / Math.max(dt, 1e-4) * 0.5, -0.75, 0.75);
      f.roll += (targetRoll - f.roll) * (1 - Math.exp(-4 * dt));
    }

    function completeRun() {
      if (!level) return;
      while (run.nextRing < level.course.rings.length) advanceRing(true);
      mode = "done";
      run.doneTimer = level.runtime.finishView?.duration ?? 0.9;
      if (level.runtime.landing) run.doneTimer = 1.6;
      else if (level.runtime.portalRadius) {
        run.doneTimer = PORTAL_SWALLOW;
        run.fovKick = 1.6;
        run.shake = Math.max(run.shake, 0.5);
      }
      hud.toast(level.runtime.landing ? "TOUCHDOWN" : level.runtime.portalRadius ? "UNDERWORLD" : "FINISH", "#ffffff");
    }

    // ---------- presentation ----------

    const fwd = new THREE.Vector3();
    const look = new THREE.Vector3();
    const desired = new THREE.Vector3();
    const tipWorld = new THREE.Vector3();
    const upWorld = new THREE.Vector3();
    const projected = new THREE.Vector3();

    function climbAngle() {
      const lift = level?.runtime.updraft;
      if (!lift || (autopilot && !level?.runtime.battle)) return 0;
      const { position: { x, z }, yaw } = run.flight;
      return Math.atan2(lift(x - 25 * Math.sin(yaw), z - 25 * Math.cos(yaw)) - lift(x, z), 25);
    }

    function syncGlider() {
      const f = run.flight;
      glider.root.position.copy(f.position);
      glider.root.rotation.set(f.pitch + climbAngle(), f.yaw, f.roll, level?.runtime.updraft || level?.runtime.battle ? "YXZ" : "XYZ");
      glider.root.updateMatrixWorld(true);
    }

    const devCam = process.env.NODE_ENV === "development" ? new URLSearchParams(location.search).get("cam")?.split(",").map(Number) : undefined; // TMPCAM
    function placeMenuCamera(t: number) {
      if (!level) return;
      level.runtime.showcase?.();
      const s = level.def.showcase;
      const a = s.sweep ? Math.sin(t * 0.18) * s.sweep : t * 0.05;
      camera.position.set(s.center[0] + Math.sin(a) * s.radius, s.center[1] + s.height, s.center[2] + Math.cos(a) * s.radius);
      camera.lookAt(s.center[0], s.center[1], s.center[2]);
      const fov = s.fov ?? 60;
      if (camera.fov !== fov) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      sun.target.position.set(...s.center);
      if (devCam) {
        camera.position.set(devCam[0], devCam[1], devCam[2]);
        camera.lookAt(devCam[3], devCam[4], devCam[5]);
        camera.fov = 75;
        camera.updateProjectionMatrix();
      }
    }

    function chaseCamera(dt: number) {
      if (!level) return;
      const f = run.flight;
      const offset = level.runtime.cameraYaw?.(f, camera.aspect) ?? 0;
      headingOf(f.yaw + offset, f.pitch * 0.5 + climbAngle(), fwd);
      desired.copy(f.position).addScaledVector(fwd, -13);
      desired.y += 5.5;
      camera.position.lerp(desired, 1 - Math.exp(-9 * dt));
      const floor = level.terrain.ground(camera.position.x, camera.position.z) + 2;
      if (camera.position.y < floor) camera.position.y = floor;
      if (run.shake > 0) {
        camera.position.x += (Math.random() - 0.5) * run.shake * 0.8;
        camera.position.y += (Math.random() - 0.5) * run.shake * 0.8;
        run.shake = Math.max(0, run.shake - dt * 2);
      }
      look.copy(f.position).addScaledVector(fwd, 22);
      look.y += 2.5 + (level.runtime.cameraLift?.(f.position.z) ?? 0);
      camera.lookAt(look);
      camera.rotateZ(f.roll * 0.3);

      run.fovKick = Math.max(0, run.fovKick - dt * 1.2);
      const speedT = THREE.MathUtils.clamp((f.speed - FLIGHT.cruise) / 50, 0, 1);
      const fov = 68 + speedT * 22 + run.fovKick * 10;
      camera.fov += (fov - camera.fov) * (1 - Math.exp(-4 * dt));
      camera.updateProjectionMatrix();
      sun.target.position.copy(f.position);
    }

    function updateTrails() {
      const f = run.flight;
      upWorld.set(0, 1, 0).transformDirection(glider.root.matrixWorld);
      const strength = THREE.MathUtils.smoothstep(f.speed, 35, 70) * 0.7 + 0.04;
      trails.forEach((t, i) => {
        tipWorld.copy(WINGTIPS[i]).applyMatrix4(glider.root.matrixWorld);
        t.push(tipWorld, upWorld, 0.14);
        t.strength.value = mode === "crashed" ? 0 : strength;
      });
    }

    function updateHud() {
      if (!level) return;
      const f = run.flight;
      const course = level.course;
      const target = course.rings[level.runtime.battle?.detour ?? run.nextRing]?.position ?? course.finish.position;
      projected.copy(target).applyMatrix4(camera.matrixWorldInverse);
      const behind = projected.z > 0;
      projected.copy(target).project(camera);
      let x = (projected.x * 0.5 + 0.5) * viewW;
      let y = (-projected.y * 0.5 + 0.5) * viewH;
      if (behind) {
        x = viewW - x;
        y = viewH - y;
      }
      const margin = 48;
      const offscreen = behind || x < margin || x > viewW - margin || y < margin || y > viewH - margin;
      let angle = 0;
      if (offscreen) {
        const dx = x - viewW / 2;
        const dy = y - viewH / 2;
        const s = Math.min((viewW / 2 - margin) / Math.max(Math.abs(dx), 1e-3), (viewH / 2 - margin) / Math.max(Math.abs(dy), 1e-3));
        x = viewW / 2 + dx * s;
        y = viewH / 2 + dy * s;
        angle = Math.atan2(dy, dx);
      }

      const altitude = f.position.y - level.terrain.ground(f.position.x, f.position.z);
      const offCourse = course.nearest(f.position, run.progress).distance > OFF_COURSE_WARN;
      let warning: string | null = null;
      if (mode === "flying") {
        if (level.runtime.battle?.warning) warning = level.runtime.battle.warning;
        else if (altitude < 14 && f.velocity.y < -5) warning = "Pull up";
        else if (f.stalled) warning = "Stall — dive to recover";
        else if (offCourse) warning = "Off course";
        else if (env.wind.y < 0) warning = "Downdraft";
        else if (env.drag > 0) warning = "Sticky!";
      }

      hud.update({
        rings: run.ringsPassed,
        score: run.score,
        time: run.time,
        speed: f.velocity.length() || f.speed,
        altitude,
        stick,
        marker: mode === "flying" || mode === "countdown" ? { x, y, offscreen, angle, distance: f.position.distanceTo(target) } : null,
        warning,
        shielded: level.runtime.battle?.shielded ?? false,
      });
    }

    let last = performance.now();
    // Phones vary too much for one render scale, so flight steps it down while it can't hold ~50 fps.
    // It never steps back up: probing would oscillate, and a 30 Hz cap (iOS Low Power Mode) is
    // indistinguishable from a slow GPU, which is why the floor stays at 1.
    const frameWindow = { elapsed: 0, frames: 0 };

    renderer.setAnimationLoop((now: number) => {
      const elapsed = (now - last) / 1000;
      const dt = Math.min(elapsed, 1 / 20);
      last = now;
      mobile.update();

      if (lowPower && mode === "flying" && pixelRatio > LOW_POWER_MIN_PIXEL_RATIO) {
        frameWindow.elapsed += elapsed;
        frameWindow.frames++;
        if (frameWindow.elapsed > 2) {
          if (frameWindow.elapsed / frameWindow.frames > SLOW_FRAME) {
            pixelRatio = Math.max(LOW_POWER_MIN_PIXEL_RATIO, pixelRatio - 0.25);
            renderer.setPixelRatio(pixelRatio);
          }
          frameWindow.elapsed = 0;
          frameWindow.frames = 0;
        }
      } else {
        frameWindow.elapsed = 0;
        frameWindow.frames = 0;
      }

      if (level && mode !== "paused" && mode !== "loading") {
        levelTime += dt;
        level.runtime.update?.(levelTime, dt);
        level.visuals.update(dt, levelTime);
      }

      if (mode === "menu" || mode === "loading") {
        placeMenuCamera(levelTime);
      } else if (mode === "countdown") {
        const before = Math.ceil(run.countdown);
        run.countdown -= dt;
        const after = Math.ceil(run.countdown);
        if (run.countdown <= 0) {
          mode = "flying";
          hud.countdown(null);
          hud.toast("GLIDE!", "#ffffff");
        } else if (after !== before) {
          hud.countdown(String(after));
        }
        if (!level?.runtime.launchLift) run.flight.position.y += Math.sin(levelTime * 3) * 0.01;
        syncGlider();
        chaseCamera(dt);
      } else if (mode === "flying") {
        stepRun(dt);
        syncGlider();
        if (inCutscene) level?.runtime.cutscene?.frame(camera);
        else chaseCamera(dt);
      } else if (mode === "crashed") {
        const f = run.flight;
        f.velocity.multiplyScalar(Math.exp(-2.5 * dt)).y -= 20 * dt;
        f.position.addScaledVector(f.velocity, dt);
        const g = level ? level.terrain.ground(f.position.x, f.position.z) + 0.5 : -Infinity;
        if (f.position.y < g) f.position.y = g;
        f.roll += dt * 6;
        f.pitch -= dt * 2;
        syncGlider();
        chaseCamera(dt);
        run.crashTimer -= dt;
        if (run.crashTimer <= 0) {
          mode = "done";
          run.doneTimer = -1;
          finish(true);
        }
      } else if (mode === "done") {
        if (run.doneTimer > 0) {
          const landing = level?.runtime.landing;
          if (level?.runtime.portalRadius) {
            // Swallowed: the eye draws the glider down its axis, the chase camera follows it through the
            // iris into the void behind, and a vignette closes before the result card fades in over it.
            const f = run.flight;
            const end = level.course.finish;
            const elapsed = PORTAL_SWALLOW - run.doneTimer;
            portalSink.copy(end.position).addScaledVector(end.tangent, 55);
            f.position.lerp(portalSink, 1 - Math.exp(-2 * dt));
            f.yaw = Math.atan2(-end.tangent.x, -end.tangent.z);
            f.pitch += (Math.asin(THREE.MathUtils.clamp(end.tangent.y, -1, 1)) - f.pitch) * (1 - Math.exp(-5 * dt));
            f.roll += dt * (2 + elapsed * 7);
            hud.setVeil(THREE.MathUtils.smoothstep(elapsed, 0.25, PORTAL_SWALLOW - 0.1), "rgba(120, 8, 16, 0.55)", "#070010");
          } else if (landing) {
            // Flare and settle onto the level's landing spot instead of gliding on through.
            const f = run.flight;
            const yaw = level?.runtime.landingYaw ?? f.yaw;
            const turn = yaw - f.yaw;
            const settle = run.doneTimer <= dt ? 1 : 1 - Math.exp(-4 * dt);
            f.position.lerp(landing, settle);
            f.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * settle;
            f.pitch += (0.12 - f.pitch) * (1 - Math.exp(-3 * dt));
            f.roll *= Math.exp(-4 * dt);
          } else {
            stepFlight(run.flight, { x: 0, y: 0.1 }, dt, { wind: env.wind.set(0, 0, 0), drag: 0 });
          }
          syncGlider();
          chaseCamera(dt);
          const reveal = level?.runtime.finishView;
          if (reveal) reveal.frame(camera, 1 - run.doneTimer / reveal.duration);
          run.doneTimer -= dt;
          if (run.doneTimer <= 0) finish(false);
        }
      }

      if (mode !== "menu" && mode !== "loading") {
        updateTrails();
        if (mode !== "done" || run.doneTimer > 0) updateHud();
      }

      if (level) {
        const showcasing = mode === "menu" || mode === "loading";
        level.visuals.group.visible = !showcasing && !inCutscene;
        // Keep the shadow frustum on the architecture during the exit sweep.
        const framing = level.runtime.finishView && (showcasing || mode === "done");
        if (framing) sun.target.position.set(...level.def.showcase.center);
        const extent = framing ? 810 : showcasing ? level.def.showcase.radius * 0.8 : 90;
        const lightDistance = framing ? 1050 : 400;
        if (sun.shadow.camera.right !== extent) {
          Object.assign(sun.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, far: lightDistance * 2 });
          sun.shadow.camera.updateProjectionMatrix();
        }
        const showGuide = !inCutscene && level.runtime.battle?.detour == null && (mode === "flying" || mode === "countdown");
        level.guide.update(dt, run.flight.position, run.progress, run.nextRing, showGuide);
        level.particles.center.value.copy(camera.position);
        sun.position.copy(sun.target.position).addScaledVector(sunDir, lightDistance);
      }
      if (busy) return;
      mist.enabled.value = level?.def.id === "underworld";
      pipeline.render();
      pipelineRendered = true;
      afterRender?.();
    });

    // ---------- dev: menu preview capture (see capture.ts) ----------

    let afterRender: (() => void) | null = null;

    async function capturePreview(id: string) {
      const index = levels.findIndex((l) => l.id === id);
      if (index < 0) throw new Error(`No level with id "${id}"`);
      if (!(await show(index))) throw new Error("Level load was superseded");
      mode = "menu";
      glider.root.visible = false;
      for (const t of trails) t.mesh.visible = false;
      let frames = 0;
      return new Promise<string>((resolve, reject) => {
        afterRender = () => {
          // Pin the orbit to its opening angle so every capture of a level frames the same shot.
          levelTime = 0;
          if (++frames < 30) return;
          afterRender = null;
          grabPreview(canvas).then(resolve, reject);
        };
      });
    }

    const captureId = previewCaptureId();
    if (captureId !== null) {
      window.__glidePreview = capturePreview(captureId);
      window.__glidePreview.catch((err) => console.error("glide preview capture failed:", err));
    } else {
      // The menu is usable at once; the first course loads behind it as the live backdrop, and a pick
      // of that course joins the in-flight load instead of starting over.
      // `?course=<id>` comes from the home page's course panels; an unknown id falls back to the first course.
      const first = Math.max(0, levels.findIndex((l) => l.id === new URLSearchParams(location.search).get("course")));
      openMenu(first);
      if (levels.length > 0) void showBackdrop(first, true);
    }

    return {
      resize(w, h) {
        viewW = w;
        viewH = h;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      },
      dispose() {
        renderer.setAnimationLoop(null);
        pending?.abort.abort();
        stopFullscreenWatch();
        exitFullscreen(container);
        wantFullscreen = false;
        releasePortrait?.();
        window.removeEventListener("mousemove", onMouseMove);
        window.removeEventListener("keydown", onKeyDown);
        canvas.removeEventListener("click", onCanvasClick);
        document.removeEventListener("pointerlockchange", onPointerLockChange);
        if (document.pointerLockElement === canvas) document.exitPointerLock();
        unload();
        glider.dispose();
        for (const t of trails) t.dispose();
        hud.dispose();
        mobile.dispose();
        bloomPass.dispose();
        aoPass?.dispose();
        // fxaa() renders its input to an internal target that disposing the FXAA node leaves behind.
        fxaaPass?.textureNode.dispose();
        fxaaPass?.dispose();
        scenePass.dispose();
        pipeline.dispose();
        mist.dispose();
      },
    };
  },
};

export default glide;
