import * as THREE from "three/webgpu";
import type { SystemFactory } from "./context";
import type { Events } from "./events";
import {
  cellToPlot,
  cellToWorld,
  distance,
  footprintCells,
  key,
  neighbours,
  plotCells,
  rotationYaw,
  worldToCell,
  type Axial,
  type Rotation,
} from "./hex";
import { showLevel } from "./builds";
import { iconUrl } from "./hud/layout";
import { canAfford, count, pay } from "./inventory";
import {
  BUILDS,
  ITEMS,
  buildCells,
  newId,
  occupiedCells,
  TURRET,
  type BuildType,
  type GameState,
  type ItemId,
} from "./state";
import { lockedUntil, missingItems } from "./upgrades";

/** Builds the player can place, in menu order. The house is never buildable. */
export const BUILDABLE = [
  "wall",
  "spikes",
  "turret",
  "ballista",
  "carrot-farm",
  "workbench",
] as const satisfies readonly BuildType[];
export type BuildableType = (typeof BUILDABLE)[number];

/** Build menu sections. Every buildable appears in exactly one; menu order (and hotkeys 1–6) follow BUILDABLE. */
export const BUILD_TABS = [
  { name: "Defence", types: ["wall", "spikes", "turret", "ballista"] },
  { name: "Base", types: ["carrot-farm", "workbench"] },
] as const satisfies readonly { name: string; types: readonly BuildableType[] }[];

const BLURB: Record<BuildableType, string> = {
  wall: "Blocks the way. Monsters stop to break it.",
  spikes: "Hurts every monster next to it. Stack them.",
  turret: "Shoots the nearest monster. Load stone.",
  ballista: "Long range, heavy bolts. Load wood.",
  "carrot-farm": "Grows carrots by day.",
  workbench: "Craft better axes and pickaxes.",
};

/** Single-cell non-attack builds can be painted: hold the mouse and drag to lay a line. */
const PAINTABLE: ReadonlySet<BuildableType> = new Set(["wall", "spikes"]);

/**
 * Whether `type` may go at `anchor`/`rotation`, ignoring cost. `problem` is a short player-facing reason or
 * null when valid; `claims` are the unclaimed plots this placement would claim.
 */
export function checkPlacement(
  state: GameState,
  type: BuildType,
  anchor: Axial,
  rotation: Rotation,
) {
  const cells = footprintCells(BUILDS[type].footprint, anchor, rotation);
  const claims = new Set<string>();
  const invalid = (problem: string) => ({ problem, claims: [] as string[] });

  if (state.scene !== "overworld") return invalid("Can't build here");
  const locked = lockedUntil(state, type);
  if (locked !== null) return invalid(`Needs house level ${locked}`);
  for (const c of cells) {
    const plotCoord = cellToPlot(c).plot;
    const plot = state.plots[key(plotCoord)];
    if (!plot) return invalid("Unexplored land");
    if (plot.claimed) continue;
    if (!neighbours(plotCoord).some((n) => state.plots[key(n)]?.claimed))
      return invalid("Too far from your land");
    claims.add(key(plotCoord));
  }

  const occupied = occupiedCells(state, "overworld");
  if (cells.some((c) => occupied.has(key(c)))) return invalid("Blocked");

  const { player } = state;
  if (player.scene === "overworld") {
    const standing = worldToCell(player.pos.x, player.pos.z);
    if (cells.some((c) => c.q === standing.q && c.r === standing.r))
      return invalid("You're standing there");
  }

  if (BUILDS[type].attackUnit) {
    for (const other of Object.values(state.builds)) {
      if (!BUILDS[other.type].attackUnit) continue;
      const near = buildCells(other).some((o) =>
        cells.some((c) => distance(o, c) <= TURRET.attackUnitSpacing),
      );
      if (near)
        return invalid(`Too close to another ${BUILDS[other.type].name}`);
    }
  }
  return { problem: null, claims: [...claims] };
}

/** Pays, claims and creates the build. Returns its id, or null when invalid or unaffordable. */
export function placeBuild(
  state: GameState,
  events: Events,
  type: BuildableType,
  anchor: Axial,
  rotation: Rotation,
) {
  const { problem, claims } = checkPlacement(state, type, anchor, rotation);
  if (problem) return null;
  if (!pay(state.player, BUILDS[type].cost)) return null;
  for (const k of claims) {
    state.plots[k].claimed = true;
    events.emit("plot:claimed", { key: k });
  }
  const id = newId(state, type);
  state.builds[id] = {
    id,
    type,
    anchor,
    rotation,
    hp: BUILDS[type].hp,
    ammo: 0,
    stored: 0,
    timer: 0,
    level: 1,
  };
  events.emit("build:placed", { id });
  return id;
}

/** Cell keys inside claimed plots, and inside unclaimed plots that a build could claim. */
export function territory(state: GameState) {
  const claimed = new Set<string>();
  const claimable = new Set<string>();
  for (const plot of Object.values(state.plots)) {
    let target: Set<string> | null = null;
    if (plot.claimed) {
      target = claimed;
    } else if (
      neighbours(plot.coord).some((n) => state.plots[key(n)]?.claimed)
    ) {
      target = claimable;
    }
    if (!target) continue;
    for (const c of plotCells(plot.coord)) target.add(key(c));
  }
  return { claimed, claimable };
}

const SQRT3 = Math.sqrt(3);
const BORDER_WIDTH = 0.12;
/** Pulled inside the outer cell so the line sits on the tile rather than in the grout gap. */
const BORDER_INSET = 0.12;

/** One flat strip along every edge between a cell in `cells` and a cell outside it. */
function borderGeometry(cells: Set<string>) {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const k of cells) {
    const [q, r] = k.split(",").map(Number);
    const centre = cellToWorld({ q, r });
    for (const n of neighbours({ q, r })) {
      if (cells.has(key(n))) continue;
      const other = cellToWorld(n);
      // Unit vector toward the neighbour; the shared edge is perpendicular to it at half the centre spacing.
      const nx = (other.x - centre.x) / SQRT3;
      const nz = (other.z - centre.z) / SQRT3;
      const tx = -nz;
      const tz = nx;
      const outer = SQRT3 / 2 - BORDER_INSET;
      const inner = outer - BORDER_WIDTH;
      // Edge length is one circumradius; the inner side is shortened so strips meet cleanly at corners.
      const half = 0.5 - BORDER_INSET / SQRT3;
      const halfIn = half - BORDER_WIDTH / SQRT3;
      const base = positions.length / 3;
      const y = 0.02;
      positions.push(
        centre.x + nx * outer + tx * half,
        y,
        centre.z + nz * outer + tz * half,
        centre.x + nx * outer - tx * half,
        y,
        centre.z + nz * outer - tz * half,
        centre.x + nx * inner - tx * halfIn,
        y,
        centre.z + nz * inner - tz * halfIn,
        centre.x + nx * inner + tx * halfIn,
        y,
        centre.z + nz * inner + tz * halfIn,
      );
      indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setIndex(indices);
  return geometry;
}

const GHOST_VALID = "#7bf08a";
const GHOST_INVALID = "#ff6b5e";

/**
 * Build mode: `Q` (or the Build button) opens a menu of buildables; picking one shows a tinted ghost snapped
 * to the cell under the mouse (desktop) or in front of the player and moved by tapping (touch). `R` / the
 * rotate button turns it 60°; click / ✓ places it. Also draws claimed-territory borders, plus the claimable
 * ring while building.
 */
export const createPlacement: SystemFactory = (ctx) => {
  let menuOpen = false;
  let selected: BuildableType | null = null;
  let rotation: Rotation = 0;
  let anchor: Axial | null = null;
  let pointerDown: { x: number; y: number } | null = null;

  // --- DOM ---
  const root = document.createElement("div");
  root.className =
    "pointer-events-none absolute inset-0 font-sans text-[#3b2a1d]";
  ctx.overlay.appendChild(root);

  const buildButton = document.createElement("button");
  buildButton.type = "button";
  buildButton.className =
    "pointer-events-auto shrink-0 rounded-2xl border-2 border-[#6e4526] bg-[#f6e7c8] px-4 py-2 text-sm font-black shadow-[0_4px_0_#6e4526] active:translate-y-[3px] active:shadow-none";
  buildButton.textContent = ctx.touch ? "🔨 Build" : "🔨 Build (Q)";

  // The menu opens beside the button, centred on it: above it, a longer menu ran off the top of the screen.
  const dock = document.createElement("div");
  dock.className =
    "absolute right-4 top-1/2 flex -translate-y-1/2 items-center gap-3";
  root.appendChild(dock);
  // A palette of icon tiles that stays open while a build is selected, so switching between walls, spikes and
  // turrets is one click or key (1–6) instead of close → reopen → pick.
  const menu = document.createElement("div");
  menu.className =
    "pointer-events-auto hidden w-[calc(var(--spacing)*60)] flex-col gap-1.5 rounded-2xl border-2 border-[#e7cfa4] bg-[#fff8e9]/95 p-2 text-[#5b3a1e] shadow-[0_4px_0_#d9b98a,0_8px_18px_rgba(70,45,20,0.18)]";
  dock.append(menu, buildButton);
  const options = new Map<BuildableType, HTMLButtonElement>();
  const lockLabels = new Map<BuildableType, HTMLSpanElement>();
  const costParts = new Map<BuildableType, [ItemId, number, HTMLSpanElement][]>();
  for (const section of BUILD_TABS) {
    const heading = document.createElement("div");
    heading.className = "px-1 text-[0.65rem] font-black uppercase tracking-wider opacity-50";
    heading.textContent = section.name;
    const grid = document.createElement("div");
    grid.className = "grid grid-cols-2 gap-1.5";
    menu.append(heading, grid);
    for (const type of section.types) {
      const option = document.createElement("button");
      option.type = "button";
      option.className =
        "relative flex flex-col items-center gap-0.5 rounded-xl border-2 border-[#ecdcbc] bg-white/70 px-1 pb-1.5 pt-1 text-xs font-extrabold shadow-[0_2px_0_#e2cda5] hover:border-[#a8703f] disabled:opacity-45";
      const key = document.createElement("span");
      key.className =
        "absolute left-1 top-1 grid h-4 w-4 place-items-center rounded bg-[#f3e2c2] text-[0.6rem] font-black";
      key.textContent = `${BUILDABLE.indexOf(type) + 1}`;
      if (ctx.touch) key.classList.add("hidden");
      const img = document.createElement("img");
      img.src = `/games/polygone-wrong/icons/builds/${type}.png`;
      img.alt = "";
      img.className = "h-12 w-12 drop-shadow-[0_2px_0_rgba(90,60,30,0.2)]";
      const name = document.createElement("span");
      name.textContent = BUILDS[type].name;
      const cost = document.createElement("span");
      cost.className = "flex items-center gap-1.5 tabular-nums";
      const parts: [ItemId, number, HTMLSpanElement][] = [];
      for (const [item, n] of Object.entries(BUILDS[type].cost)) {
        const part = document.createElement("span");
        part.className = "flex items-center gap-0.5";
        part.title = ITEMS[item as ItemId].name;
        const icon = document.createElement("img");
        icon.src = iconUrl(item as ItemId);
        icon.alt = "";
        icon.className = "h-4 w-4";
        part.append(icon, `${n}`);
        cost.appendChild(part);
        parts.push([item as ItemId, n, part]);
      }
      const lock = document.createElement("span");
      lock.className = "hidden text-[0.65rem] font-black";
      option.append(key, img, name, cost, lock);
      option.addEventListener("click", () => select(type));
      option.addEventListener("pointerenter", () => (hovered = type));
      option.addEventListener("pointerleave", () => (hovered = null));
      grid.appendChild(option);
      options.set(type, option);
      lockLabels.set(type, lock);
      costParts.set(type, parts);
    }
  }
  const blurb = document.createElement("p");
  blurb.className = "min-h-8 px-1 text-[0.7rem] font-bold leading-tight opacity-70";
  menu.appendChild(blurb);
  let hovered: BuildableType | null = null;

  const hint = document.createElement("div");
  hint.className =
    "absolute bottom-24 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-full bg-[#2b2320]/80 px-4 py-1.5 text-sm font-semibold text-white";
  root.appendChild(hint);

  // Touch has no hover or keyboard, so the ghost gets explicit controls.
  const touchBar = document.createElement("div");
  touchBar.className =
    "pointer-events-auto absolute bottom-36 left-1/2 hidden -translate-x-1/2 gap-3";
  const touchButton = (label: string, title: string, onClick: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.title = title;
    b.textContent = label;
    b.className =
      "h-12 w-12 rounded-full border-2 border-[#6e4526] bg-[#f6e7c8] text-xl font-black shadow-[0_3px_0_#6e4526] active:translate-y-[3px] active:shadow-none disabled:opacity-45";
    b.addEventListener("click", onClick);
    touchBar.appendChild(b);
    return b;
  };
  touchButton("✕", "Cancel", () => close());
  touchButton("⟳", "Rotate", () => turn());
  const confirmButton = touchButton("✓", "Place", () => confirm());
  root.appendChild(touchBar);

  // --- 3D ---
  const ghost = new THREE.Group();
  ghost.visible = false;
  ctx.scene.add(ghost);
  const ghostMaterial = new THREE.MeshBasicNodeMaterial({
    color: GHOST_VALID,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const cellMaterial = new THREE.MeshBasicNodeMaterial({
    color: GHOST_VALID,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
  });
  const cellGeometry = new THREE.CylinderGeometry(0.9, 0.9, 0.04, 6).translate(
    0,
    0.03,
    0,
  );
  let ghostModel: THREE.Object3D | null = null;
  const ghostCells: THREE.Mesh[] = [];

  const claimedMaterial = new THREE.MeshBasicNodeMaterial({
    color: "#fff4d6",
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const claimableMaterial = new THREE.MeshBasicNodeMaterial({
    color: "#ffffff",
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const claimedBorder = new THREE.Mesh(
    new THREE.BufferGeometry(),
    claimedMaterial,
  );
  const claimableBorder = new THREE.Mesh(
    new THREE.BufferGeometry(),
    claimableMaterial,
  );
  claimableBorder.visible = false;
  ctx.scene.add(claimedBorder, claimableBorder);
  let borderSignature = "";

  function setMode(open: boolean) {
    const wasActive = menuOpen || selected !== null;
    menuOpen = open;
    const active = menuOpen || selected !== null;
    if (active !== wasActive) ctx.events.emit("build:mode", { active });
  }

  function select(type: BuildableType) {
    if (!canAfford(ctx.state.player, BUILDS[type].cost)) return;
    if (lockedUntil(ctx.state, type) !== null) return;
    const keepAnchor = selected !== null && anchor !== null;
    selected = type;
    rotation = 0;
    if (!keepAnchor) anchor = defaultAnchor();
    setMode(false);
    if (ghostModel) ghost.remove(ghostModel);
    ghostModel = ctx.assets.create(type);
    showLevel(ghostModel, 1);
    ghostModel.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.material = ghostMaterial;
        o.castShadow = false;
      }
    });
    ghost.add(ghostModel);
    for (const m of ghostCells) ghost.remove(m);
    ghostCells.length = 0;
    for (
      let i = 0;
      i < footprintCells(BUILDS[type].footprint, { q: 0, r: 0 }, 0).length;
      i++
    ) {
      const m = new THREE.Mesh(cellGeometry, cellMaterial);
      ghostCells.push(m);
      ghost.add(m);
    }
  }

  function close() {
    selected = null;
    pointerDown = null;
    painting = null;
    if (ghostModel) ghost.remove(ghostModel);
    ghostModel = null;
    setMode(false);
  }

  function turn() {
    if (selected) rotation = ((rotation + 1) % 6) as Rotation;
  }

  function confirm() {
    if (!selected || !anchor) return false;
    const id = placeBuild(ctx.state, ctx.events, selected, anchor, rotation);
    if (!id) return false;
    // Stay in build mode for rows of walls, as long as the next one is affordable.
    if (!canAfford(ctx.state.player, BUILDS[selected].cost)) close();
    return true;
  }

  /** Two cells in front of the player: a sensible spot when there's no pointer to follow. */
  function defaultAnchor() {
    const { player } = ctx.state;
    const ahead = SQRT3 * 2;
    return worldToCell(
      player.pos.x + Math.sin(player.facing) * ahead,
      player.pos.z + Math.cos(player.facing) * ahead,
    );
  }

  const raycaster = new THREE.Raycaster();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();
  const ndc = new THREE.Vector2();
  function cellAt(clientX: number, clientY: number) {
    const rect = ctx.canvas.getBoundingClientRect();
    ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, ctx.camera);
    if (!raycaster.ray.intersectPlane(ground, hit)) return null;
    return worldToCell(hit.x, hit.z);
  }

  /** Mouse paint stroke: the last cell tried, so a held drag places once per new cell. */
  let painting: string | null = null;
  const onPointerMove = (e: PointerEvent) => {
    if (!selected || e.pointerType !== "mouse") return;
    anchor = cellAt(e.clientX, e.clientY) ?? anchor;
    if (painting === null || !anchor) return;
    const k = `${anchor.q},${anchor.r}`;
    if (k === painting) return;
    painting = k;
    confirm();
  };
  const onPointerDown = (e: PointerEvent) => {
    if (!selected || e.button !== 0) return;
    pointerDown = { x: e.clientX, y: e.clientY };
    if (e.pointerType === "mouse" && PAINTABLE.has(selected)) {
      anchor = cellAt(e.clientX, e.clientY) ?? anchor;
      if (!anchor) return;
      painting = `${anchor.q},${anchor.r}`;
      confirm();
    }
  };
  const onPointerUp = (e: PointerEvent) => {
    if (painting !== null) {
      painting = null;
      pointerDown = null;
      return;
    }
    if (!selected || !pointerDown) return;
    const moved = Math.hypot(
      e.clientX - pointerDown.x,
      e.clientY - pointerDown.y,
    );
    pointerDown = null;
    // A drag (e.g. a joystick that spilled onto the canvas) is not a placement.
    if (moved > 12) return;
    if (e.pointerType === "mouse") {
      confirm();
    } else {
      anchor = cellAt(e.clientX, e.clientY) ?? anchor;
    }
  };
  const onContextMenu = (e: MouseEvent) => {
    if (!selected) return;
    e.preventDefault();
    close();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement
    )
      return;
    if (e.code === "KeyQ") {
      e.preventDefault();
      if (selected) {
        close();
      } else {
        setMode(!menuOpen);
      }
    } else if (e.code === "KeyR" && selected) {
      e.preventDefault();
      turn();
    } else if (e.code === "Escape" && (selected || menuOpen)) {
      close();
    }
  };
  // Capture phase, ahead of the hotbar's 1–5: while building, digits pick builds instead of hotbar slots.
  const onDigit = (e: KeyboardEvent) => {
    if (!(selected || menuOpen)) return;
    const match = /^Digit([1-9])$/.exec(e.code);
    const type = match ? BUILDABLE[Number(match[1]) - 1] : undefined;
    if (!type) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    select(type);
  };
  buildButton.addEventListener("click", () => {
    if (selected) {
      close();
    } else {
      setMode(!menuOpen);
    }
  });
  ctx.canvas.addEventListener("pointermove", onPointerMove);
  ctx.canvas.addEventListener("pointerdown", onPointerDown);
  ctx.canvas.addEventListener("pointerup", onPointerUp);
  ctx.canvas.addEventListener("contextmenu", onContextMenu);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keydown", onDigit, true);
  const offReplaced = ctx.events.on("state:replaced", () => {
    borderSignature = "";
    close();
  });

  let shownHint = "";
  function setHint(text: string) {
    if (text === shownHint) return;
    shownHint = text;
    hint.textContent = text;
    hint.classList.toggle("hidden", text === "");
  }

  return {
    update() {
      const { state } = ctx;
      const overworld =
        state.scene === "overworld" && state.player.scene === "overworld";
      if (!overworld && (selected || menuOpen)) close();
      buildButton.classList.toggle("hidden", !overworld);
      buildButton.textContent =
        selected || menuOpen
          ? "✕ Close"
          : ctx.touch
            ? "🔨 Build"
            : "🔨 Build (Q)";
      const palette = menuOpen || selected !== null;
      menu.classList.toggle("hidden", !palette);
      menu.classList.toggle("flex", palette);
      if (palette) {
        for (const [type, option] of options) {
          const locked = lockedUntil(state, type);
          option.disabled =
            locked !== null || !canAfford(state.player, BUILDS[type].cost);
          const on = type === selected;
          // Swap rather than stack the bg classes: two Tailwind bg utilities on one element resolve by CSS order.
          option.classList.toggle("ring-3", on);
          option.classList.toggle("ring-[#5fb357]", on);
          option.classList.toggle("bg-[#eaf7dc]", on);
          option.classList.toggle("bg-white/70", !on);
          const label = lockLabels.get(type);
          if (label) {
            const text = locked === null ? "" : `🔒 House Lv ${locked}`;
            if (label.textContent !== text) label.textContent = text;
            label.classList.toggle("hidden", locked === null);
          }
          for (const [item, n, part] of costParts.get(type) ?? []) {
            part.classList.toggle("text-[#d2453b]", count(state.player, item) < n);
          }
        }
        const focus = hovered ?? selected;
        const text = focus ? BLURB[focus] : "Pick something to build.";
        if (blurb.textContent !== text) blurb.textContent = text;
      }

      // Territory borders only change when plots are claimed or generated.
      const { claimed, claimable } = territory(state);
      const signature = `${claimed.size}|${claimable.size}|${Object.keys(state.plots).length}`;
      if (signature !== borderSignature) {
        borderSignature = signature;
        claimedBorder.geometry.dispose();
        claimedBorder.geometry = borderGeometry(claimed);
        claimableBorder.geometry.dispose();
        claimableBorder.geometry = borderGeometry(claimable);
      }
      claimedBorder.visible = overworld;
      claimableBorder.visible = overworld && (selected !== null || menuOpen);

      ghost.visible = selected !== null && anchor !== null;
      touchBar.classList.toggle("hidden", !(ctx.touch && selected));
      touchBar.classList.toggle("flex", ctx.touch && selected !== null);
      if (!selected || !anchor) {
        setHint("");
        return;
      }

      const { problem } = checkPlacement(state, selected, anchor, rotation);
      const affordable = canAfford(state.player, BUILDS[selected].cost);
      const valid = problem === null && affordable;
      const colour = valid ? GHOST_VALID : GHOST_INVALID;
      ghostMaterial.color.set(colour);
      cellMaterial.color.set(colour);
      confirmButton.disabled = !valid;
      const { x, z } = cellToWorld(anchor);
      ghost.position.set(x, 0, z);
      if (ghostModel) ghostModel.rotation.y = rotationYaw(rotation);
      const footprint = footprintCells(
        BUILDS[selected].footprint,
        { q: 0, r: 0 },
        rotation,
      );
      footprint.forEach((offset, i) => {
        const w = cellToWorld(offset);
        ghostCells[i]?.position.set(w.x, 0, w.z);
      });

      let text = problem ?? "";
      if (!affordable) {
        text = `Need more ${missingItems(state.player, BUILDS[selected].cost)}`;
      }
      if (!text)
        text = ctx.touch
          ? "Tap to move · ✓ to build"
          : PAINTABLE.has(selected)
            ? "Click or drag to build · 1–6 switch · Esc done"
            : "Click to build · R rotate · 1–6 switch · Esc done";
      setHint(text);
    },
    dispose() {
      ctx.canvas.removeEventListener("pointermove", onPointerMove);
      ctx.canvas.removeEventListener("pointerdown", onPointerDown);
      ctx.canvas.removeEventListener("pointerup", onPointerUp);
      ctx.canvas.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keydown", onDigit, true);
      offReplaced();
      ctx.scene.remove(ghost, claimedBorder, claimableBorder);
      claimedBorder.geometry.dispose();
      claimableBorder.geometry.dispose();
      cellGeometry.dispose();
      ghostMaterial.dispose();
      cellMaterial.dispose();
      claimedMaterial.dispose();
      claimableMaterial.dispose();
      root.remove();
    },
  };
};
