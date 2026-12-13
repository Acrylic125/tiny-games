import * as THREE from "three/webgpu";
import type { SystemFactory } from "./context";
import { cellToWorld, worldDistanceInCells, type World } from "./hex";
import { CARD, HUD_FONT } from "./hud/layout";
import { BUILDS, PLAYER, type ItemId, type ResourceType } from "./state";

/** Shake decays this much trauma per second; offset = trauma² × `SHAKE_AMPLITUDE`, so small hits stay subtle. */
const SHAKE_DECAY = 1.6;
const SHAKE_AMPLITUDE = 0.45;
const MAX_PARTICLES = 220;
/** Cells walked between footstep puffs. */
const STEP = 0.85;
const BOUNCE_SECONDS = 0.55;

const CHIP_COLOURS: Partial<Record<ResourceType, string[]>> = {
  tree: ["#9a6a3d", "#c9965c", "#5d9b46"],
  pine: ["#9a6a3d", "#c9965c", "#3f7d4a"],
  "stone-ore": ["#a7a29a", "#d6d1c7", "#7d7870"],
  boulder: ["#a7a29a", "#d6d1c7", "#7d7870"],
  "copper-ore": ["#d9844a", "#f0b27a", "#8d7f74"],
  "iron-ore": ["#8f8c97", "#c9c5cf", "#6f5c55"],
  "clay-deposit": ["#c4794f", "#e0a07a"],
  "berry-bush": ["#d6405a", "#5d9b46"],
};

type Particle = { mesh: THREE.Mesh; velocity: THREE.Vector3; age: number; life: number; size: number; gravity: number; spin: number };

function easeOutBack(t: number) {
  const c = 2.2;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
}

/**
 * Game feel: camera shake on house hits and explosions, a red vignette when the player is hurt (and a pulse
 * while low), footstep dust, wood/stone chips while gathering, enemy death poofs, a squash-and-stretch bounce
 * on newly placed builds, a pop on the hotbar slot that just received an item, and the dawn "Night N survived"
 * card with the night's tallies. Purely presentational: reads state and feedback events, never changes state.
 */
export const createJuice: SystemFactory = (ctx) => {
  const geometry = new THREE.IcosahedronGeometry(1, 0);
  const materials = new Map<string, THREE.MeshStandardNodeMaterial>();
  const particles: Particle[] = [];
  const bounces = new Map<string, { age: number; strength: number }>();
  let trauma = 0;
  let clock = 0;
  let walked = 0;
  let lastPos: World | null = null;
  let lastScene = ctx.state.scene;
  const tally = { kills: 0, lost: 0, carrots: 0, stolen: 0 };
  /** Dwellers already counted as carrying stolen carrots. */
  const stolen = new Set<string>();

  function material(colour: string) {
    let m = materials.get(colour);
    if (!m) {
      m = new THREE.MeshStandardNodeMaterial({ color: colour, roughness: 1, flatShading: true });
      materials.set(colour, m);
    }
    return m;
  }

  function emit(
    at: { x: number; y: number; z: number },
    count: number,
    colours: string[],
    o: { speed: number; up: number; size: number; life: number; gravity?: number },
  ) {
    for (let i = 0; i < count; i++) {
      if (particles.length >= MAX_PARTICLES) particles.shift()?.mesh.removeFromParent();
      const mesh = new THREE.Mesh(geometry, material(colours[i % colours.length]));
      mesh.position.set(at.x, at.y, at.z);
      const angle = Math.random() * Math.PI * 2;
      const speed = o.speed * (0.5 + Math.random() * 0.7);
      const size = o.size * (0.6 + Math.random() * 0.6);
      mesh.scale.setScalar(size);
      mesh.castShadow = false;
      ctx.scene.add(mesh);
      particles.push({
        mesh,
        velocity: new THREE.Vector3(Math.cos(angle) * speed, o.up * (0.6 + Math.random() * 0.8), Math.sin(angle) * speed),
        age: 0,
        life: o.life * (0.7 + Math.random() * 0.6),
        size,
        gravity: o.gravity ?? 9,
        spin: (Math.random() - 0.5) * 12,
      });
    }
  }

  function clearParticles() {
    for (const p of particles) p.mesh.removeFromParent();
    particles.length = 0;
  }

  // Vignette: a red inner glow at the screen edges.
  const vignette = document.createElement("div");
  vignette.className = "pointer-events-none absolute inset-0";
  vignette.style.background = "radial-gradient(ellipse closest-side at center, transparent 62%, rgba(210, 25, 25, 0.7) 100%)";
  vignette.style.opacity = "0";
  ctx.overlay.prepend(vignette);
  let hurtFlash = 0;

  // The dawn card, centred and above the HUD; click/tap dismisses.
  const card = document.createElement("div");
  card.className = "pointer-events-none absolute inset-0 z-30 hidden items-center justify-center";
  card.style.fontFamily = HUD_FONT;
  ctx.overlay.appendChild(card);
  let cardTimer: ReturnType<typeof setTimeout> | null = null;

  function hideCard() {
    if (cardTimer) clearTimeout(cardTimer);
    cardTimer = null;
    card.style.display = "none";
    card.innerHTML = "";
  }

  function showDawnCard(day: number) {
    const house = Object.values(ctx.state.builds).find((b) => b.type === "house");
    const houseHp = house ? `${Math.ceil(house.hp)}/${BUILDS.house.hp}` : "—";
    const stats: [string, string][] = [
      ["Monsters slain", `${tally.kills}`],
      ["Carrots grown", `${tally.carrots}`],
      ["Builds lost", `${tally.lost}`],
      ["House", houseHp],
    ];
    if (tally.stolen > 0) stats.splice(2, 0, ["Carrots stolen", `${tally.stolen}`]);
    card.innerHTML = `
      <div data-dawn class="${CARD} pointer-events-auto relative flex w-[calc(var(--spacing)*80)] max-w-[90%] cursor-pointer flex-col items-center gap-2 overflow-hidden px-5 py-4 text-center">
        <div class="absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-[#ffd9a8] to-transparent"></div>
        <div class="relative text-3xl">🌅</div>
        <div class="relative text-[calc(var(--spacing)*2.75)] font-black uppercase tracking-[0.2em] opacity-60">Day ${day}</div>
        <div class="relative text-2xl font-black">Night ${day - 1} survived!</div>
        <dl class="relative grid w-full grid-cols-2 gap-x-4 gap-y-1 text-sm font-bold">
          ${stats.map(([k, v]) => `<dt class="text-left opacity-60">${k}</dt><dd class="text-right tabular-nums">${v}</dd>`).join("")}
        </dl>
      </div>`;
    card.style.display = "flex";
    const panel = card.firstElementChild;
    if (panel instanceof HTMLElement) {
      panel.animate(
        [
          { transform: "scale(0.5) translateY(30px)", opacity: 0 },
          { transform: "scale(1.06)", opacity: 1, offset: 0.6 },
          { transform: "scale(1)", opacity: 1 },
        ],
        { duration: 450, easing: "cubic-bezier(0.2, 0.9, 0.3, 1.2)" },
      );
      panel.addEventListener("click", hideCard, { once: true });
      for (let i = 0; i < 26; i++) {
        const bit = document.createElement("span");
        bit.className = "absolute h-2 w-1.5 rounded-sm";
        bit.style.left = `${Math.random() * 100}%`;
        bit.style.top = "-8px";
        bit.style.background = ["#f6c453", "#5fb357", "#ef5d6a", "#7ab8ff", "#f08a2c"][i % 5];
        panel.appendChild(bit);
        bit.animate(
          [
            { transform: `translateY(0) rotate(0deg)`, opacity: 1 },
            { transform: `translateY(${180 + Math.random() * 120}px) rotate(${Math.random() * 720 - 360}deg)`, opacity: 0 },
          ],
          { duration: 1400 + Math.random() * 900, delay: Math.random() * 300, easing: "cubic-bezier(0.3, 0.6, 0.6, 1)", fill: "forwards" },
        );
      }
    }
    if (cardTimer) clearTimeout(cardTimer);
    cardTimer = setTimeout(hideCard, 5200);
  }

  function popHotbar(item: ItemId) {
    const slot = ctx.state.player.hotbar.indexOf(item);
    if (slot === -1) return;
    const button = ctx.overlay.querySelector<HTMLElement>(`[data-ref="hotbar"] [data-slot="${slot}"]`);
    const icon = button?.querySelector("img");
    icon?.animate(
      [{ transform: "scale(1)" }, { transform: "scale(1.45) rotate(-8deg)" }, { transform: "scale(0.92)" }, { transform: "scale(1)" }],
      { duration: 380, easing: "ease-out" },
    );
    button?.animate([{ boxShadow: "0 0 0 0 rgba(246,196,83,0.9)" }, { boxShadow: "0 0 0 8px rgba(246,196,83,0)" }], { duration: 450 });
  }

  const offs = [
    ctx.events.on("build:damaged", ({ type, amount }) => {
      if (type === "house") trauma = Math.min(1, trauma + 0.18 + Math.min(0.3, amount * 0.15));
    }),
    ctx.events.on("build:destroyed", ({ id }) => {
      trauma = Math.min(1, trauma + 0.45);
      tally.lost++;
      bounces.delete(id);
    }),
    ctx.events.on("enemy:exploded", () => {
      trauma = Math.min(1, trauma + 0.6);
    }),
    ctx.events.on("player:hurt", ({ amount }) => {
      hurtFlash = Math.min(1, hurtFlash + 0.45 + amount * 0.2);
      trauma = Math.min(1, trauma + 0.12);
    }),
    ctx.events.on("player:swing", ({ id }) => {
      const r = ctx.state.resources[id];
      if (!r) return;
      const pos = cellToWorld(r.cell);
      emit({ x: pos.x, y: 0.7, z: pos.z }, 5, CHIP_COLOURS[r.type] ?? ["#d6d1c7"], { speed: 2.2, up: 3.5, size: 0.06, life: 0.6 });
    }),
    ctx.events.on("resource:gathered", ({ type, pos }) => {
      emit({ x: pos.x, y: 0.5, z: pos.z }, 14, CHIP_COLOURS[type] ?? ["#d6d1c7"], { speed: 3.2, up: 5, size: 0.08, life: 0.8 });
    }),
    ctx.events.on("enemy:died", ({ pos }) => {
      tally.kills++;
      if (ctx.state.scene !== "overworld") return;
      emit({ x: pos.x, y: 0.4, z: pos.z }, 10, ["#f4efe6", "#ddd5c8", "#ffd36b"], { speed: 2.6, up: 2.5, size: 0.12, life: 0.5, gravity: 2 });
    }),
    ctx.events.on("build:placed", ({ id }) => {
      bounces.set(id, { age: 0, strength: 1 });
      const b = ctx.state.builds[id];
      if (!b) return;
      const pos = cellToWorld(b.anchor);
      emit({ x: pos.x, y: 0.1, z: pos.z }, 12, ["#e8dcc4", "#cdbd9f"], { speed: 3, up: 1.2, size: 0.1, life: 0.5, gravity: 3 });
    }),
    ctx.events.on("turret:loaded", ({ id }) => {
      bounces.set(id, { age: 0, strength: 0.4 });
    }),
    ctx.events.on("item:gained", ({ item }) => popHotbar(item)),
    ctx.events.on("carrot:grown", ({ amount }) => {
      tally.carrots += amount;
    }),
    ctx.events.on("day:dusk", () => {
      tally.kills = 0;
      tally.lost = 0;
      tally.stolen = 0;
      stolen.clear();
    }),
    ctx.events.on("day:dawn", ({ day }) => {
      showDawnCard(day);
      tally.carrots = 0;
    }),
    ctx.events.on("state:replaced", () => {
      clearParticles();
      bounces.clear();
      hideCard();
      lastPos = null;
      trauma = 0;
    }),
    ctx.events.on("scene:changed", () => {
      clearParticles();
      lastPos = null;
    }),
  ];

  function footsteps() {
    const { player, scene } = ctx.state;
    if (scene !== lastScene) {
      lastScene = scene;
      lastPos = null;
    }
    if (!lastPos) {
      lastPos = { ...player.pos };
      return;
    }
    const moved = worldDistanceInCells(lastPos, player.pos);
    lastPos = { ...player.pos };
    if (moved <= 0 || moved > 1) return;
    walked += moved;
    if (walked < STEP) return;
    walked = 0;
    const colours = scene === "overworld" ? ["#e9dfc6", "#d8cba9"] : ["#8c8279", "#6f665e"];
    const back = { x: player.pos.x - Math.sin(player.facing) * 0.25, y: 0.05, z: player.pos.z - Math.cos(player.facing) * 0.25 };
    emit(back, 3, colours, { speed: 0.7, up: 0.9, size: 0.07, life: 0.45, gravity: 1.5 });
  }

  return {
    update(dt) {
      clock += dt;
      // Stolen carrots: Dwellers carry them while fleeing; count each thief once.
      for (const e of Object.values(ctx.state.enemies)) {
        if (e.carrying > 0 && !stolen.has(e.id)) {
          stolen.add(e.id);
          tally.stolen += e.carrying;
        }
      }

      footsteps();

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.age += dt;
        p.velocity.y -= p.gravity * dt;
        p.mesh.position.addScaledVector(p.velocity, dt);
        if (p.mesh.position.y < 0.03) {
          p.mesh.position.y = 0.03;
          p.velocity.set(p.velocity.x * 0.5, -p.velocity.y * 0.3, p.velocity.z * 0.5);
        }
        p.mesh.rotation.x += p.spin * dt;
        p.mesh.rotation.y += p.spin * 0.7 * dt;
        p.mesh.scale.setScalar(p.size * Math.max(0, 1 - (p.age / p.life) ** 2));
        if (p.age >= p.life) {
          p.mesh.removeFromParent();
          particles.splice(i, 1);
        }
      }

      for (const [id, b] of bounces) {
        b.age += dt;
        const object = ctx.view.objectFor(id);
        if (!object) {
          if (b.age > 1) bounces.delete(id);
          continue;
        }
        const t = Math.min(1, b.age / BOUNCE_SECONDS);
        // Grow from flat with an overshoot (placement), or a quick squash (loading); both settle at 1.
        const grow = b.strength >= 1 ? easeOutBack(t) : 1;
        const squash = Math.sin(t * Math.PI * 2) * (1 - t) * 0.25 * b.strength;
        object.scale.set(grow * (1 + squash), grow * (1 - squash), grow * (1 + squash));
        if (t >= 1) {
          object.scale.setScalar(1);
          bounces.delete(id);
        }
      }

      trauma = Math.max(0, trauma - SHAKE_DECAY * dt);
      const amount = trauma * trauma * SHAKE_AMPLITUDE;
      ctx.rig.shake.set(
        amount * (Math.sin(clock * 47) + Math.sin(clock * 31.7) * 0.5),
        0,
        amount * (Math.sin(clock * 43.3 + 1) + Math.sin(clock * 27.1) * 0.5),
      );

      const { player } = ctx.state;
      hurtFlash = Math.max(0, hurtFlash - dt * 1.8);
      const low = player.health > 0 && player.health < PLAYER.maxHealth * 0.3 ? 0.35 + Math.sin(clock * 5) * 0.15 : 0;
      vignette.style.opacity = `${Math.min(1, Math.max(hurtFlash, low))}`;
    },
    dispose() {
      for (const off of offs) off();
      clearParticles();
      geometry.dispose();
      for (const m of materials.values()) m.dispose();
      ctx.rig.shake.set(0, 0, 0);
      hideCard();
      vignette.remove();
      card.remove();
    },
  };
};
