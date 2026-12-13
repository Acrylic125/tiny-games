import type { SystemFactory } from "./context";
import { worldDistanceInCells, type World } from "./hex";
import { CARD } from "./hud/layout";
import type { ItemId } from "./state";

const MUTE_KEY = "polygone-wrong:muted";
/** World sounds fade out with distance from the player (cells); off-screen fights stay faintly audible. */
const HEARING = 26;

const PICKUP_PITCH: Partial<Record<ItemId, number>> = { wood: 520, stone: 440, copper: 620, carrot: 700 };

const SPEAKER_ON = `<svg viewBox="0 0 24 24" class="h-5 w-5"><path fill="#8a5a36" d="M4 9h4l5-4v14l-5-4H4z"/><path fill="none" stroke="#8a5a36" stroke-width="2" stroke-linecap="round" d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/></svg>`;
const SPEAKER_OFF = `<svg viewBox="0 0 24 24" class="h-5 w-5"><path fill="#8a5a36" d="M4 9h4l5-4v14l-5-4H4z"/><path fill="none" stroke="#c0503a" stroke-width="2.2" stroke-linecap="round" d="m16 9 5 6m0-6-5 6"/></svg>`;

function readMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeMuted(muted: boolean) {
  try {
    localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    // Private mode / blocked storage: the toggle still works for this session.
  }
}

type Tone = {
  type?: OscillatorType;
  freq: number;
  /** Pitch at the end of the sound (exponential glide). */
  to?: number;
  dur: number;
  gain: number;
  attack?: number;
  delay?: number;
};

type Noise = {
  dur: number;
  gain: number;
  filter: BiquadFilterType;
  freq: number;
  q?: number;
  to?: number;
  delay?: number;
};

/**
 * Procedural sound: every effect is synthesised with oscillators and filtered noise (no asset files), driven by
 * game and feedback events. Ambience crossfades between a warm day pad with birdsong, a tense night drone with
 * crickets and a heartbeat that quickens with live monsters, and cave drips in mines.
 *
 * Browsers block audio until a gesture, so the AudioContext is created on the first key or pointer press.
 * Mute: the speaker button (top right) or M, remembered in localStorage.
 */
export const createAudio: SystemFactory = (ctx) => {
  let muted = readMuted();
  let audio: AudioContext | null = null;
  let master: GainNode | null = null;
  let sfx: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  const layers: Partial<Record<"day" | "night" | "cave" | "pulse", GainNode>> = {};
  const lastPlayed = new Map<string, number>();
  const timers = { bird: 3, cricket: 0, drip: 2, beat: 0 };

  const button = document.createElement("button");
  // Under the checkpoint button (absolute at the top right, outside the shared hud slot).
  button.className = `${CARD} pointer-events-auto absolute right-3 z-10 grid h-10 w-10 place-items-center active:translate-y-[2px]`;
  button.style.top = "calc(var(--spacing) * 17)";
  button.setAttribute("aria-label", "Toggle sound");
  button.dataset.hud = "mute";
  ctx.overlay.appendChild(button);
  function renderButton() {
    button.innerHTML = muted ? SPEAKER_OFF : SPEAKER_ON;
    button.title = muted ? "Sound off (M)" : "Sound on (M)";
  }
  renderButton();

  function setMuted(value: boolean) {
    muted = value;
    writeMuted(muted);
    renderButton();
    if (audio && master) master.gain.setTargetAtTime(muted ? 0 : 1, audio.currentTime, 0.05);
  }

  function start() {
    if (audio) {
      if (audio.state === "suspended") void audio.resume();
      return;
    }
    audio = new AudioContext();
    const compressor = audio.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.ratio.value = 4;
    compressor.connect(audio.destination);
    master = audio.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(compressor);
    sfx = audio.createGain();
    sfx.gain.value = 0.55;
    sfx.connect(master);

    noiseBuffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    buildAmbience(audio, master);
  }

  function buildAmbience(a: AudioContext, out: GainNode) {
    // Day: an open fifth plus a third, breathing slowly through a soft lowpass.
    const day = a.createGain();
    day.gain.value = 0;
    const dayFilter = a.createBiquadFilter();
    dayFilter.type = "lowpass";
    dayFilter.frequency.value = 900;
    dayFilter.connect(day);
    day.connect(out);
    for (const [freq, level] of [
      [130.81, 0.022],
      [196, 0.016],
      [329.63, 0.009],
    ]) {
      const osc = a.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      const g = a.createGain();
      g.gain.value = level;
      const lfo = a.createOscillator();
      lfo.frequency.value = 0.07 + freq / 9000;
      const depth = a.createGain();
      depth.gain.value = level * 0.6;
      lfo.connect(depth).connect(g.gain);
      osc.connect(g).connect(dayFilter);
      osc.start();
      lfo.start();
    }
    layers.day = day;

    // Night: two detuned low saws beating against each other under a dark filter that slowly opens and closes.
    const night = a.createGain();
    night.gain.value = 0;
    const nightFilter = a.createBiquadFilter();
    nightFilter.type = "lowpass";
    nightFilter.frequency.value = 260;
    nightFilter.Q.value = 4;
    const sweep = a.createOscillator();
    sweep.frequency.value = 0.05;
    const sweepDepth = a.createGain();
    sweepDepth.gain.value = 120;
    sweep.connect(sweepDepth).connect(nightFilter.frequency);
    sweep.start();
    nightFilter.connect(night);
    night.connect(out);
    for (const freq of [55, 55.6, 82.4]) {
      const osc = a.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = freq;
      const g = a.createGain();
      g.gain.value = 0.03;
      osc.connect(g).connect(nightFilter);
      osc.start();
    }
    layers.night = night;

    // Cave: filtered noise "air".
    const cave = a.createGain();
    cave.gain.value = 0;
    const air = a.createBufferSource();
    air.buffer = noiseBuffer;
    air.loop = true;
    const airFilter = a.createBiquadFilter();
    airFilter.type = "bandpass";
    airFilter.frequency.value = 320;
    airFilter.Q.value = 0.7;
    const airGain = a.createGain();
    airGain.gain.value = 0.035;
    air.connect(airFilter).connect(airGain).connect(cave);
    cave.connect(out);
    air.start();
    layers.cave = cave;

    // Heartbeat/crickets/birds/drips are one-shots routed through this layer so they follow the mute.
    const pulse = a.createGain();
    pulse.gain.value = 1;
    pulse.connect(out);
    layers.pulse = pulse;
  }

  /** Throttles a named sound; returns false when it played too recently. */
  function gate(name: string, gap: number) {
    if (!audio) return false;
    const now = audio.currentTime;
    if (now - (lastPlayed.get(name) ?? -1) < gap) return false;
    lastPlayed.set(name, now);
    return true;
  }

  function near(pos: World) {
    const { player } = ctx.state;
    if (player.scene !== "overworld") return 0.25;
    return Math.max(0.15, 1 - worldDistanceInCells(player.pos, pos) / HEARING);
  }

  function tone(t: Tone, out: AudioNode | null = sfx) {
    if (!audio || !out) return;
    const at = audio.currentTime + (t.delay ?? 0);
    const osc = audio.createOscillator();
    osc.type = t.type ?? "sine";
    osc.frequency.setValueAtTime(t.freq, at);
    if (t.to) osc.frequency.exponentialRampToValueAtTime(t.to, at + t.dur);
    const g = audio.createGain();
    const attack = t.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(t.gain, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + t.dur);
    osc.connect(g).connect(out);
    osc.start(at);
    osc.stop(at + attack + t.dur + 0.05);
  }

  function noise(n: Noise, out: AudioNode | null = sfx) {
    if (!audio || !out || !noiseBuffer) return;
    const at = audio.currentTime + (n.delay ?? 0);
    const src = audio.createBufferSource();
    src.buffer = noiseBuffer;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const filter = audio.createBiquadFilter();
    filter.type = n.filter;
    filter.frequency.setValueAtTime(n.freq, at);
    if (n.to) filter.frequency.exponentialRampToValueAtTime(n.to, at + n.dur);
    filter.Q.value = n.q ?? 1;
    const g = audio.createGain();
    g.gain.setValueAtTime(n.gain, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + n.dur);
    src.connect(filter).connect(g).connect(out);
    src.start(at, Math.random() * 0.5);
    src.stop(at + n.dur + 0.05);
  }

  const play = {
    chop() {
      noise({ dur: 0.12, gain: 0.5, filter: "bandpass", freq: 700, q: 2 });
      tone({ type: "sine", freq: 150, to: 70, dur: 0.12, gain: 0.5 });
    },
    mine() {
      const pitch = 1 + (Math.random() - 0.5) * 0.12;
      tone({ type: "triangle", freq: 1250 * pitch, to: 1100 * pitch, dur: 0.18, gain: 0.25 });
      tone({ type: "sine", freq: 2380 * pitch, dur: 0.1, gain: 0.12 });
      noise({ dur: 0.05, gain: 0.35, filter: "highpass", freq: 2500 });
    },
    pickup(item: ItemId) {
      const base = PICKUP_PITCH[item] ?? 560;
      tone({ type: "sine", freq: base, dur: 0.07, gain: 0.22 });
      tone({ type: "sine", freq: base * 1.5, dur: 0.12, gain: 0.2, delay: 0.06 });
    },
    place() {
      tone({ type: "sine", freq: 130, to: 55, dur: 0.22, gain: 0.6 });
      noise({ dur: 0.18, gain: 0.35, filter: "lowpass", freq: 900 });
      tone({ type: "triangle", freq: 880, dur: 0.1, gain: 0.12, delay: 0.08 });
      tone({ type: "triangle", freq: 1320, dur: 0.14, gain: 0.1, delay: 0.14 });
    },
    shot(gain: number) {
      tone({ type: "square", freq: 640, to: 200, dur: 0.09, gain: 0.07 * gain });
      noise({ dur: 0.05, gain: 0.15 * gain, filter: "bandpass", freq: 1800, q: 1.5 });
    },
    hit(gain: number) {
      noise({ dur: 0.07, gain: 0.35 * gain, filter: "bandpass", freq: 1100, q: 1.2 });
      tone({ type: "sine", freq: 320, to: 180, dur: 0.08, gain: 0.25 * gain });
    },
    death(gain: number) {
      tone({ type: "triangle", freq: 520, to: 110, dur: 0.3, gain: 0.25 * gain });
      noise({ dur: 0.2, gain: 0.3 * gain, filter: "lowpass", freq: 1600, to: 300 });
      tone({ type: "sine", freq: 1400, to: 2100, dur: 0.08, gain: 0.08 * gain, delay: 0.12 });
    },
    houseHit() {
      noise({ dur: 0.28, gain: 0.6, filter: "lowpass", freq: 600, to: 200 });
      tone({ type: "sine", freq: 80, to: 45, dur: 0.25, gain: 0.7 });
    },
    buildHit(gain: number) {
      noise({ dur: 0.12, gain: 0.3 * gain, filter: "bandpass", freq: 500, q: 1 });
    },
    destroyed(gain: number) {
      noise({ dur: 0.7, gain: 0.7 * gain, filter: "lowpass", freq: 2000, to: 150 });
      tone({ type: "sine", freq: 90, to: 35, dur: 0.6, gain: 0.6 * gain });
    },
    hurt() {
      tone({ type: "sawtooth", freq: 240, to: 140, dur: 0.16, gain: 0.12 });
      noise({ dur: 0.1, gain: 0.25, filter: "lowpass", freq: 900 });
    },
    horn(low: boolean) {
      const base = low ? 98 : 146.8;
      for (const [freq, detune] of [
        [base, 0],
        [base * 1.5, 4],
        [base, -6],
      ]) {
        if (!audio || !sfx) return;
        const at = audio.currentTime;
        const osc = audio.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(freq * 0.97, at);
        osc.frequency.linearRampToValueAtTime(freq, at + 0.3);
        osc.detune.value = detune;
        const filter = audio.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(300, at);
        filter.frequency.linearRampToValueAtTime(900, at + 0.6);
        filter.frequency.linearRampToValueAtTime(400, at + 2);
        const g = audio.createGain();
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.12, at + 0.35);
        g.gain.setValueAtTime(0.12, at + 1.3);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 2.2);
        osc.connect(filter).connect(g).connect(sfx);
        osc.start(at);
        osc.stop(at + 2.3);
      }
    },
    chime() {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, i) => {
        tone({ type: "triangle", freq, dur: 0.9, gain: 0.14, delay: i * 0.11 });
        tone({ type: "sine", freq: freq * 2, dur: 0.5, gain: 0.04, delay: i * 0.11 });
      });
    },
    goal() {
      [659.25, 830.6, 987.77].forEach((freq, i) => tone({ type: "triangle", freq, dur: 0.25, gain: 0.16, delay: i * 0.07 }));
    },
    click() {
      tone({ type: "sine", freq: 1100, to: 900, dur: 0.035, gain: 0.12 });
    },
    boom(gain: number) {
      noise({ dur: 0.6, gain: 0.8 * gain, filter: "lowpass", freq: 1200, to: 80 });
      tone({ type: "sine", freq: 70, to: 30, dur: 0.5, gain: 0.7 * gain });
    },
  };

  const offs = [
    ctx.events.on("player:swing", ({ id }) => {
      const r = ctx.state.resources[id];
      if (!r) return;
      if (r.type === "tree" || r.type === "pine") play.chop();
      else if (r.type === "berry-bush") noise({ dur: 0.1, gain: 0.25, filter: "highpass", freq: 3000 });
      else play.mine();
    }),
    ctx.events.on("item:gained", ({ item }) => {
      if (gate("pickup", 0.06)) play.pickup(item);
    }),
    ctx.events.on("build:placed", () => play.place()),
    ctx.events.on("turret:fired", ({ pos }) => {
      if (gate("shot", 0.05)) play.shot(near(pos));
    }),
    ctx.events.on("enemy:hurt", ({ pos }) => {
      if (gate("hit", 0.04)) play.hit(near(pos));
    }),
    ctx.events.on("enemy:died", ({ pos }) => {
      if (gate("death", 0.05)) play.death(near(pos));
    }),
    ctx.events.on("build:damaged", ({ type, pos }) => {
      if (type === "house") {
        if (gate("house", 0.5)) play.houseHit();
      } else if (gate("build", 0.3)) {
        play.buildHit(near(pos));
      }
    }),
    ctx.events.on("build:destroyed", () => play.destroyed(1)),
    ctx.events.on("player:hurt", () => {
      if (gate("hurt", 0.4)) play.hurt();
    }),
    ctx.events.on("day:dusk", () => play.horn(true)),
    ctx.events.on("night:horn", ({ kind }) => {
      if (kind !== "dusk" && gate("horn", 1.5)) play.horn(kind === "boss");
    }),
    ctx.events.on("enemy:exploded", ({ pos }) => play.boom(near(pos))),
    ctx.events.on("day:dawn", () => play.chime()),
    ctx.events.on("objective:done", () => play.goal()),
    ctx.events.on("turret:loaded", () => {
      noise({ dur: 0.25, gain: 0.3, filter: "bandpass", freq: 400, q: 0.8 });
      tone({ type: "sine", freq: 300, to: 500, dur: 0.15, gain: 0.15 });
    }),
  ];

  const onGesture = () => start();
  const onPointer = (e: PointerEvent) => {
    start();
    if (e.target instanceof Element && e.target.closest("button")) play.click();
  };
  const onKey = (e: KeyboardEvent) => {
    start();
    if (e.code === "KeyM" && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) setMuted(!muted);
  };
  window.addEventListener("keydown", onKey);
  window.addEventListener("pointerdown", onPointer, true);
  window.addEventListener("touchend", onGesture, true);
  button.addEventListener("click", () => setMuted(!muted));

  function ambience(dt: number) {
    if (!audio) return;
    const { state } = ctx;
    const inMine = state.scene !== "overworld";
    const night = state.time.phase === "night";
    const now = audio.currentTime;
    layers.day?.gain.setTargetAtTime(!inMine && !night ? 1 : 0, now, 1.5);
    layers.night?.gain.setTargetAtTime(!inMine && night ? 1 : 0, now, 1.5);
    layers.cave?.gain.setTargetAtTime(inMine ? 1 : 0, now, 0.6);
    const out = layers.pulse ?? null;
    if (muted) return;

    timers.bird -= dt;
    if (!inMine && !night && timers.bird <= 0) {
      timers.bird = 2.5 + Math.random() * 6;
      const base = 2200 + Math.random() * 1400;
      const notes = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < notes; i++) {
        tone({ type: "sine", freq: base, to: base * (1.15 + Math.random() * 0.2), dur: 0.07, gain: 0.025, delay: i * 0.11 }, out);
      }
    }
    timers.cricket -= dt;
    if (!inMine && night && timers.cricket <= 0) {
      timers.cricket = 0.9 + Math.random() * 1.6;
      for (let i = 0; i < 3; i++) tone({ type: "sine", freq: 4400 + Math.random() * 300, dur: 0.025, gain: 0.012, delay: i * 0.05 }, out);
    }
    timers.drip -= dt;
    if (inMine && timers.drip <= 0) {
      timers.drip = 1.2 + Math.random() * 3.5;
      tone({ type: "sine", freq: 1500 + Math.random() * 600, to: 700, dur: 0.12, gain: 0.05 }, out);
    }
    // Heartbeat that tightens as the night fills with monsters: tension without a melody to tire of.
    const alive = Object.keys(state.enemies).length;
    timers.beat -= dt;
    if (!inMine && night && alive > 0 && timers.beat <= 0) {
      const t = Math.min(1, alive / 12);
      timers.beat = 1.3 - t * 0.6;
      tone({ type: "sine", freq: 62, to: 40, dur: 0.14, gain: 0.08 + t * 0.12 }, out);
      tone({ type: "sine", freq: 58, to: 38, dur: 0.12, gain: 0.05 + t * 0.08, delay: 0.2 }, out);
    }
  }

  return {
    update(dt) {
      ambience(dt);
    },
    dispose() {
      for (const off of offs) off();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("touchend", onGesture, true);
      button.remove();
      void audio?.close();
      audio = null;
    },
  };
};
