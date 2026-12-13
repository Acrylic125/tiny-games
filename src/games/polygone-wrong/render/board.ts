import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { cellToWorld, key, plotCells, type Axial } from "../hex";
import type { Biome } from "../state";

type Ground = Biome | "mine";

/**
 * Per-biome ground look. `tops` are tile colours picked per cell by a hash (the first is the most common), so
 * biomes read as patchy fields rather than flat paint. `grout` is the darker slab between cells (a soft
 * outline) and `side` the bank colour on tile sides, which shows around lakes and on raised tiles.
 */
export const BIOME_COLOURS: Record<Ground, { tops: readonly string[]; grout: string; side: string }> = {
  plains: { tops: ["#8fd16a", "#8fd16a", "#9bd872"], grout: "#5f9e45", side: "#7a5a3a" },
  forest: { tops: ["#5fb357", "#5fb357", "#55a84f"], grout: "#3f7f3c", side: "#6b4a30" },
  desert: { tops: ["#ecd08f", "#ecd08f", "#e4c27c"], grout: "#c9a463", side: "#c49a5c" },
  meadow: { tops: ["#bfe46a", "#c9e774", "#b2de62"], grout: "#86ad45", side: "#7a5a3a" },
  lake: { tops: ["#86cf74", "#86cf74", "#94d47e"], grout: "#5a9a4c", side: "#8a6a46" },
  highlands: { tops: ["#9fb78a", "#a9ae9c", "#93ad80"], grout: "#6c7a63", side: "#7d766e" },
  tundra: { tops: ["#eef4fb", "#e3edf7", "#f6f9fd"], grout: "#b5c6d8", side: "#9fb0c4" },
  mine: { tops: ["#7a6a5c"], grout: "#3d332c", side: "#3d332c" },
};

const WATER = {
  lake: { surface: "#5cb8d8", bed: "#3f8fa8" },
  ice: { surface: "#9fd9ef", bed: "#6fb0cc" },
};

const TILE_RADIUS = 0.94;
const TILE_HEIGHT = 0.45;
const GROUT_HEIGHT = 0.5;
/** Water sits below the tile tops so lakes read as sunken, with the tile sides as banks. */
const WATER_LEVEL = -0.17;
const ICE_LEVEL = -0.07;
/** Tile top raise range by biome: rocky highlands are bumpy, the rest flat. Small, since units stand at y = 0. */
const BUMP: Partial<Record<Ground, number>> = { highlands: 0.1, tundra: 0.04 };

/** Deterministic per-cell hash in [0, 1); `salt` gives independent values for the same cell. */
function hash(c: Axial, salt = 0) {
  const h = Math.sin(c.q * 127.1 + c.r * 311.7 + salt * 74.7) * 43758.5453;
  return h - Math.floor(h);
}

/**
 * Non-indexed (so cylinders and polyhedra can merge) and vertex-coloured: `colour` on faces that point up or
 * down, `side` on vertical faces.
 */
function tinted(geometry: THREE.BufferGeometry, colour: THREE.Color, side = colour) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  g.deleteAttribute("uv");
  const normals = g.getAttribute("normal");
  const count = g.getAttribute("position").count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) (Math.abs(normals.getY(i)) > 0.5 ? colour : side).toArray(colours, i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  return g;
}

/** Little things on the grass, merged into the plot mesh. Kept under ~0.15 tall so builds cover them. */
function decor(ground: Ground, c: Axial, x: number, y: number, z: number, tone: (hex: string) => THREE.Color) {
  const parts: THREE.BufferGeometry[] = [];
  const roll = hash(c, 1);
  const spot = (i: number) => {
    const a = hash(c, 10 + i) * Math.PI * 2;
    const d = 0.2 + hash(c, 20 + i) * 0.45;
    return { x: x + Math.cos(a) * d, z: z + Math.sin(a) * d };
  };
  const add = (g: THREE.BufferGeometry, colour: string, at: { x: number; z: number }, lift: number, scaleY = 1) => {
    g.scale(1, scaleY, 1);
    g.translate(at.x, y + lift, at.z);
    parts.push(tinted(g, tone(colour)));
  };
  const tuft = (i: number, colour: string) => {
    const at = spot(i);
    for (let k = 0; k < 3; k++) {
      const blade = new THREE.ConeGeometry(0.045, 0.2, 3);
      blade.rotateZ((k - 1) * 0.35);
      add(blade, colour, { x: at.x + (k - 1) * 0.05, z: at.z }, 0.09);
    }
  };
  const pebble = (i: number, colour: string, size: number) => add(new THREE.DodecahedronGeometry(size), colour, spot(i), 0.01, 0.55);

  if (ground === "plains" && roll < 0.3) tuft(0, "#6fb64f");
  if (ground === "lake" && roll < 0.2) tuft(0, "#64ad52");
  if (ground === "meadow") {
    const petals = ["#ff8fb8", "#ffd75e", "#ffffff", "#c9a0ff", "#ff9e5e"];
    const flowers = roll < 0.85 ? 3 + Math.floor(hash(c, 2) * 3) : 0;
    for (let i = 0; i < flowers; i++) {
      const at = spot(i);
      add(new THREE.CylinderGeometry(0.015, 0.015, 0.12, 3), "#4f9a3a", at, 0.06);
      add(new THREE.IcosahedronGeometry(0.09), petals[Math.floor(hash(c, 30 + i) * petals.length)], at, 0.13, 0.5);
    }
    if (hash(c, 3) < 0.35) tuft(5, "#7fbf52");
  }
  if (ground === "forest") {
    if (roll < 0.18) {
      const at = spot(0);
      add(new THREE.CylinderGeometry(0.03, 0.035, 0.09, 5), "#fbecd0", at, 0.045);
      add(new THREE.ConeGeometry(0.085, 0.07, 6), "#ee6f6c", at, 0.12);
    } else if (roll < 0.45) {
      tuft(0, "#4a9a45");
    }
  }
  if (ground === "desert" && roll < 0.25) {
    pebble(0, "#d9b066", 0.08);
    pebble(1, "#cfa45e", 0.05);
  }
  if (ground === "highlands") {
    if (roll < 0.35) {
      pebble(0, "#9b9aab", 0.1);
      pebble(1, "#b7b6c4", 0.06);
    } else if (roll < 0.5) {
      tuft(0, "#a77bc4");
    }
  }
  if (ground === "tundra" && roll < 0.35) {
    add(new THREE.SphereGeometry(0.16, 6, 3), "#ffffff", spot(0), 0.0, 0.45);
    if (hash(c, 4) < 0.5) add(new THREE.SphereGeometry(0.1, 6, 3), "#f4f8ff", spot(1), 0.0, 0.5);
  }
  return parts;
}

/**
 * One merged mesh per plot: a raised hex tile per cell sitting on a slightly darker grout slab, with ground
 * decor. `water` cells (global cell keys) become a sunken pool: open water, or ice in the tundra.
 */
export function buildPlotGeometry(plot: Axial, ground: Ground, claimed: boolean, water: ReadonlySet<string> = new Set()) {
  const palette = BIOME_COLOURS[ground];
  // Unclaimed land is a touch muted, so the player's territory pops. Snow mutes less, or it reads as dirty grey.
  const grey = new THREE.Color("#b9b2a2");
  const mute = ground === "tundra" ? 0.35 : 1;
  const tone = (hex: string, amount = 0.28) => {
    const colour = new THREE.Color(hex);
    if (!claimed) colour.lerp(grey, amount * mute);
    return colour;
  };
  const grout = tone(palette.grout, 0.2);
  const side = tone(palette.side, 0.2);
  const pool = ground === "tundra" ? WATER.ice : WATER.lake;
  const level = ground === "tundra" ? ICE_LEVEL : WATER_LEVEL;
  const bump = BUMP[ground] ?? 0;

  const parts: THREE.BufferGeometry[] = [];
  for (const c of plotCells(plot)) {
    const { x, z } = cellToWorld(c);
    if (water.has(key(c))) {
      const bed = new THREE.CylinderGeometry(1, 1, GROUT_HEIGHT, 6, 1);
      bed.translate(x, level - 0.12 - GROUT_HEIGHT / 2, z);
      parts.push(tinted(bed, tone(pool.bed, 0.15)));
      const surface = new THREE.CylinderGeometry(1, 1, 0.04, 6, 1);
      surface.translate(x, level - 0.02, z);
      parts.push(tinted(surface, tone(pool.surface, 0.15).multiplyScalar(0.96 + hash(c) * 0.06)));
      if (ground === "tundra") {
        // A glint across the ice so the frozen pond reads as solid, not water.
        const glint = new THREE.BoxGeometry(0.9, 0.012, 0.09);
        glint.rotateY(0.6 + hash(c, 6) * 0.5);
        glint.translate(x + (hash(c, 7) - 0.5) * 0.4, level + 0.006, z);
        parts.push(tinted(glint, tone("#f4fbff", 0.1)));
      }
      if (ground === "lake" && hash(c, 5) < 0.3) {
        const pad = new THREE.CylinderGeometry(0.22, 0.22, 0.02, 7);
        pad.translate(x + (hash(c, 6) - 0.5) * 0.8, level + 0.01, z + (hash(c, 7) - 0.5) * 0.8);
        parts.push(tinted(pad, tone("#5fae43")));
        if (hash(c, 8) < 0.4) {
          const bloom = new THREE.IcosahedronGeometry(0.06);
          bloom.translate(x + (hash(c, 6) - 0.5) * 0.8, level + 0.05, z + (hash(c, 7) - 0.5) * 0.8);
          parts.push(tinted(bloom, tone("#ffc2d8")));
        }
      }
      continue;
    }
    const lift = bump * hash(c, 9);
    const slab = new THREE.CylinderGeometry(1, 1, GROUT_HEIGHT, 6, 1);
    slab.translate(x, -GROUT_HEIGHT / 2 - 0.04, z);
    parts.push(tinted(slab, grout));
    const height = TILE_HEIGHT + lift;
    const tile = new THREE.CylinderGeometry(TILE_RADIUS, TILE_RADIUS, height, 6, 1);
    tile.translate(x, lift - height / 2, z);
    const top = palette.tops[Math.floor(hash(c, 11) * palette.tops.length)];
    parts.push(tinted(tile, tone(top).multiplyScalar(0.94 + hash(c) * 0.1), side));
    parts.push(...decor(ground, c, x, lift, z, (hex) => tone(hex)));
  }
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error(`polygone-wrong: could not merge plot ${key(plot)}`);
  return merged;
}

export function createBoardMaterial() {
  return new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
}
