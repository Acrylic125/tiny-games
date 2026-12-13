import * as THREE from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { cellToWorld, key, plotCells, type Axial } from "../hex";
import type { Biome } from "../state";

/** Top colour of a cell per biome, plus a darker grout between cells that reads as a soft outline. */
export const BIOME_COLOURS: Record<Biome | "mine", { top: string; grout: string }> = {
  plains: { top: "#8fd16a", grout: "#5f9e45" },
  forest: { top: "#5fb357", grout: "#3f7f3c" },
  desert: { top: "#ecd08f", grout: "#c9a463" },
  mine: { top: "#7a6a5c", grout: "#3d332c" },
};

const TILE_RADIUS = 0.94;
const TILE_HEIGHT = 0.45;
const GROUT_HEIGHT = 0.5;

/** Small deterministic per-cell jitter so fields of tiles don't look flat. */
function jitter(c: Axial) {
  const h = Math.sin(c.q * 127.1 + c.r * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

function tinted(geometry: THREE.BufferGeometry, colour: THREE.Color) {
  const count = geometry.getAttribute("position").count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colour.toArray(colours, i * 3);
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  return geometry;
}

/** One merged mesh per plot: a raised hex tile per cell sitting on a slightly darker grout slab. */
export function buildPlotGeometry(plot: Axial, palette: { top: string; grout: string }, claimed: boolean) {
  const top = new THREE.Color(palette.top);
  const grout = new THREE.Color(palette.grout);
  if (!claimed) {
    // Unclaimed land is a touch muted, so the player's territory pops.
    const grey = new THREE.Color("#b9b2a2");
    top.lerp(grey, 0.28);
    grout.lerp(grey, 0.2);
  }
  const parts: THREE.BufferGeometry[] = [];
  for (const c of plotCells(plot)) {
    const { x, z } = cellToWorld(c);
    const shade = 0.94 + jitter(c) * 0.1;
    const slab = new THREE.CylinderGeometry(1, 1, GROUT_HEIGHT, 6, 1);
    slab.translate(x, -GROUT_HEIGHT / 2 - 0.04, z);
    parts.push(tinted(slab, grout));
    const tile = new THREE.CylinderGeometry(TILE_RADIUS, TILE_RADIUS, TILE_HEIGHT, 6, 1);
    tile.translate(x, -TILE_HEIGHT / 2, z);
    parts.push(tinted(tile, top.clone().multiplyScalar(shade)));
  }
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error(`polygone-wrong: could not merge plot ${key(plot)}`);
  return merged;
}

export function createBoardMaterial() {
  return new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
}
