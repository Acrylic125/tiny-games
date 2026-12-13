import * as THREE from "three/webgpu";
import { ASSET_NAMES, type AssetName } from "./assets";
import type { SystemFactory } from "./context";
import { cellToPlot, cellToWorld, key, type World } from "./hex";
import { CARD, HUD_FONT, popItem, screenPos } from "./hud/layout";
import { isBossNight, SPAWN } from "./spawning";
import { ENEMIES } from "./state";

/** Overlay pixels kept clear at the screen edge for off-screen marker labels; more at the top for the clock. */
const EDGE = 52;
// Clear of the clock / tips / goal cards at the top and the hotbar at the bottom.
const EDGE_TOP = 250;
const EDGE_BOTTOM = 130;
/** Seconds a horn banner stays up. */
const BANNER_SECONDS = 3.2;
/** Drops blink for their last this-many seconds. */
const DROP_BLINK = 10;
const DROP_SCALE = 1.5;

function isAsset(name: string): name is AssetName {
  return (ASSET_NAMES as readonly string[]).includes(name);
}

/**
 * What makes a night readable: a beam and countdown over each front of the next wave (arrowed from the screen
 * edge when off view), banners on the dusk horn / boss / dawn, the boss's health bar, a red vignette while
 * anything hunts the player, and loot lying on the ground (bobbing item models that blink before expiring).
 * Pure presentation over `state.night` and the night-threat events from `enemies.ts`.
 */
export const createNightView: SystemFactory = (ctx) => {
  // Wave markers: a translucent beam visible from afar plus a ground ring, per front.
  const beamGeometry = new THREE.CylinderGeometry(0.55, 0.9, 9, 12, 1, true).translate(0, 4.5, 0);
  const markRingGeometry = new THREE.RingGeometry(1.4, 1.75, 6).rotateX(-Math.PI / 2);
  const waveMaterial = new THREE.MeshBasicNodeMaterial({ color: "#ff5a3c", transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
  const bossMaterial = new THREE.MeshBasicNodeMaterial({ color: "#ffb020", transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
  const markers: { group: THREE.Group; label: HTMLDivElement; pos: World }[] = [];
  let markedFor = "";

  function clearMarkers() {
    for (const m of markers) {
      ctx.scene.remove(m.group);
      m.label.remove();
    }
    markers.length = 0;
    markedFor = "";
  }

  // Loot on the ground.
  const dropRingGeometry = new THREE.RingGeometry(0.28, 0.4, 20).rotateX(-Math.PI / 2);
  const dropRingMaterial = new THREE.MeshBasicNodeMaterial({ color: "#ffe27a", transparent: true, opacity: 0.85, depthWrite: false });
  const drops = new Map<string, THREE.Group>();

  // Banner, boss bar and chase vignette.
  const banner = document.createElement("div");
  banner.className = "pointer-events-none absolute left-1/2 top-[36%] flex -translate-x-1/2 flex-col items-center gap-1 text-center opacity-0";
  banner.style.fontFamily = HUD_FONT;
  const bannerTitle = document.createElement("div");
  bannerTitle.className = "text-4xl font-black tracking-wide text-white [text-shadow:0_3px_0_#2b2320,0_6px_18px_rgba(0,0,0,0.45)]";
  const bannerSub = document.createElement("div");
  bannerSub.className = "text-lg font-bold text-white/90 [text-shadow:0_2px_0_#2b2320]";
  banner.append(bannerTitle, bannerSub);

  const bossBar = document.createElement("div");
  bossBar.className = `${CARD} pointer-events-none absolute left-1/2 top-[calc(var(--spacing)*18)] hidden w-[calc(var(--spacing)*90)] max-w-[80vw] -translate-x-1/2 flex-col gap-1 px-3 py-2`;
  bossBar.style.fontFamily = HUD_FONT;
  const bossName = document.createElement("div");
  bossName.className = "flex justify-between text-sm font-extrabold";
  const bossTrack = document.createElement("div");
  bossTrack.className = "h-3 overflow-hidden rounded-full bg-[#2b2320]/80";
  const bossFill = document.createElement("div");
  bossFill.className = "h-full rounded-full bg-gradient-to-r from-[#ff3b30] to-[#ffb020] transition-[width] duration-200";
  bossTrack.append(bossFill);
  bossBar.append(bossName, bossTrack);

  const vignette = document.createElement("div");
  vignette.className = "pointer-events-none absolute inset-0 opacity-0";
  vignette.style.boxShadow = "inset 0 0 120px 30px rgba(255, 40, 30, 0.55)";
  ctx.overlay.append(vignette, banner, bossBar);

  let bannerAnimation: Animation | null = null;
  function showBanner(title: string, sub: string, colour = "#ffffff") {
    bannerTitle.textContent = title;
    bannerTitle.style.color = colour;
    bannerSub.textContent = sub;
    bannerAnimation?.cancel();
    bannerAnimation = banner.animate(
      [
        { opacity: 0, transform: "translate(-50%, 12px) scale(0.85)" },
        { opacity: 1, transform: "translate(-50%, 0) scale(1.05)", offset: 0.12 },
        { opacity: 1, transform: "translate(-50%, 0) scale(1)", offset: 0.8 },
        { opacity: 0, transform: "translate(-50%, -8px) scale(1)" },
      ],
      { duration: BANNER_SECONDS * 1000, easing: "ease-out" },
    );
  }

  let chasers = 0;
  let clock = 0;
  const offs = [
    ctx.events.on("night:horn", ({ kind, day }) => {
      if (kind === "dusk") {
        const sub = isBossNight(day) ? `Boss night: the ${ENEMIES[SPAWN.boss.type].name} is coming` : "Watch the red beams: that's where they come from";
        showBanner(`Night ${day}`, sub, isBossNight(day) ? "#ffcf5a" : "#ffffff");
      } else if (kind === "boss") {
        showBanner(`${ENEMIES[SPAWN.boss.type].name}!`, "Follow the gold beam", "#ffcf5a");
      }
    }),
    ctx.events.on("boss:defeated", ({ type }) => showBanner(`${ENEMIES[type].name} defeated!`, "It dropped a pile of loot", "#ffcf5a")),
    ctx.events.on("day:dawn", ({ day }) => showBanner("Dawn", `You survived night ${day - 1}`, "#ffe1a8")),
    ctx.events.on("player:chased", (e) => {
      chasers = e.chasers;
    }),
    ctx.events.on("loot:collected", ({ item, amount, pos }) => popItem(ctx, item, amount, pos)),
    ctx.events.on("state:replaced", () => {
      clearMarkers();
      chasers = 0;
    }),
  ];

  return {
    update(dt) {
      const state = ctx.state;
      const visible = state.scene === "overworld";
      clock += dt;
      const w = ctx.overlay.clientWidth;
      const h = ctx.overlay.clientHeight;

      // Markers for the planned wave, one per front, at the middle of that front's spawn cells.
      const plan = state.night.plan;
      const planKey = plan ? `${plan.day}:${plan.wave}` : "";
      if (planKey !== markedFor) {
        clearMarkers();
        markedFor = planKey;
        if (plan) {
          for (const front of plan.fronts) {
            const cells = plan.spawns.filter((s) => key(cellToPlot(s.cell).plot) === key(front)).map((s) => cellToWorld(s.cell));
            if (cells.length === 0) continue;
            const boss = plan.spawns.some((s) => ENEMIES[s.type].boss && key(cellToPlot(s.cell).plot) === key(front));
            const pos = { x: cells.reduce((a, c) => a + c.x, 0) / cells.length, z: cells.reduce((a, c) => a + c.z, 0) / cells.length };
            const material = boss ? bossMaterial : waveMaterial;
            const group = new THREE.Group();
            const beam = new THREE.Mesh(beamGeometry, material);
            const ring = new THREE.Mesh(markRingGeometry, material);
            ring.position.y = 0.04;
            beam.renderOrder = 3;
            ring.renderOrder = 3;
            group.add(beam, ring);
            group.position.set(pos.x, 0, pos.z);
            ctx.scene.add(group);
            const label = document.createElement("div");
            label.className = `${CARD} absolute left-0 top-0 flex items-center gap-1 whitespace-nowrap px-2 py-0.5 text-sm font-black ${boss ? "!border-[#ffb020] !bg-[#fff3d6]" : "!border-[#ff5a3c] !bg-[#fff1ef]"}`;
            label.style.fontFamily = HUD_FONT;
            ctx.overlay.appendChild(label);
            markers.push({ group, label, pos });
          }
        }
      }
      if (plan) {
        const left = Math.max(0, SPAWN.firstWave + plan.wave * SPAWN.waveInterval - state.time.phaseTime);
        const pulse = 1 + Math.sin(clock * 6) * 0.08;
        for (const m of markers) {
          m.group.visible = visible;
          m.group.scale.set(pulse, 1, pulse);
          const p = screenPos(ctx, m.pos, 1.5);
          const off = p.x < 0 || p.x > w || p.y < 0 || p.y > h;
          const x = Math.min(Math.max(p.x, EDGE), w - EDGE);
          const y = Math.min(Math.max(p.y, EDGE_TOP), h - EDGE_BOTTOM);
          const arrow = off ? (Math.abs(p.x - x) > Math.abs(p.y - y) ? (p.x < x ? "◀ " : "▶ ") : p.y < y ? "▲ " : "▼ ") : "";
          m.label.textContent = `${arrow}⚠ ${Math.ceil(left)}`;
          m.label.style.display = visible ? "" : "none";
          m.label.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${ctx.rig.zoom})`;
        }
      }

      // Boss bar: the healthiest boss alive.
      const boss = Object.values(state.enemies).find((e) => ENEMIES[e.type].boss && e.mode !== "flee");
      if (boss) {
        const max = ENEMIES[boss.type].hp;
        bossBar.style.display = "flex";
        bossName.innerHTML = `<span>${ENEMIES[boss.type].name}</span><span class="tabular-nums">${Math.ceil(boss.hp)}/${max}</span>`;
        bossFill.style.width = `${Math.max(0, (boss.hp / max) * 100)}%`;
      } else {
        bossBar.style.display = "none";
      }

      // Red edge while hunted, throbbing faster with more on your tail.
      let alpha = 0;
      if (chasers > 0 && visible) alpha = Math.min(0.9, 0.35 + chasers * 0.12) * (0.75 + 0.25 * Math.sin(clock * (4 + chasers)));
      vignette.style.opacity = `${alpha}`;

      // Loot models.
      for (const d of Object.values(state.night.drops)) {
        let group = drops.get(d.id);
        if (!group) {
          group = new THREE.Group();
          if (isAsset(d.item)) group.add(ctx.assets.create(d.item));
          const ring = new THREE.Mesh(dropRingGeometry, dropRingMaterial);
          ring.position.y = 0.03;
          ring.renderOrder = 1;
          group.add(ring);
          ctx.scene.add(group);
          drops.set(d.id, group);
        }
        const model = group.children[0];
        const phase = clock * 3 + d.pos.x;
        if (model) {
          model.position.y = 0.15 + Math.sin(phase) * 0.08;
          model.rotation.y = clock * 1.6;
        }
        group.position.set(d.pos.x, 0, d.pos.z);
        group.scale.setScalar(DROP_SCALE);
        group.visible = visible && (d.ttl > DROP_BLINK || Math.sin(clock * 14) > -0.3);
      }
      for (const [id, group] of drops) {
        if (state.night.drops[id]) continue;
        ctx.scene.remove(group);
        drops.delete(id);
      }
    },
    dispose() {
      for (const off of offs) off();
      clearMarkers();
      for (const group of drops.values()) ctx.scene.remove(group);
      drops.clear();
      bannerAnimation?.cancel();
      vignette.remove();
      banner.remove();
      bossBar.remove();
      for (const g of [beamGeometry, markRingGeometry, dropRingGeometry]) g.dispose();
      for (const m of [waveMaterial, bossMaterial, dropRingMaterial]) m.dispose();
    },
  };
};
