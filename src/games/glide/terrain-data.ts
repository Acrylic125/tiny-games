import { Color, DataUtils, MathUtils } from "three/webgpu";
import type { TerrainDef } from "./terrain";

/** Cells per tile edge. Tiles frustum-cull and upload independently; 64² cells keeps Uint16 indices. */
export const TILE_CELLS = 64;

/**
 * CPU half of the terrain: carved heightfield, smooth normals, painted vertex colours, cut into tiles.
 * Runs in `terrain.worker.ts`, so it must stay free of DOM and GPU objects. Every array is transferable.
 */
export function computeTerrainData(def: TerrainDef, path: Float32Array, onProgress: (fraction: number) => void) {
  const n = Math.round(def.size / def.cell);
  const half = def.size / 2;
  const stride = n + 1;
  const heights = new Float32Array(stride * stride);

  const bank = 0.9;
  const inner = 30;
  let lowestPath = Infinity;
  for (let p = 1; p < path.length; p += 3) lowestPath = Math.min(lowestPath, path[p]);
  for (let j = 0; j <= n; j++) {
    const z = -half + j * def.cell;
    for (let i = 0; i <= n; i++) {
      const x = -half + i * def.cell;
      let h = def.height(x, z);
      // Path points further than this can't carve this vertex, so most of the loop is skipped.
      const reach = inner + Math.max(0, h - lowestPath + def.clearance) / bank;
      for (let p = 0; p < path.length; p += 3) {
        const px = path[p];
        const pz = path[p + 2];
        if (Math.abs(px - x) > reach || Math.abs(pz - z) > reach) continue;
        const limit = path[p + 1] - def.clearance + Math.max(0, Math.hypot(px - x, pz - z) - inner) * bank;
        if (limit < h) h = limit;
      }
      heights[j * stride + i] = h;
    }
    if (j % 32 === 0) onProgress((j / n) * 0.75);
  }

  // Same area-weighted face normals as BufferGeometry.computeVertexNormals over the triangles
  // (a, b, a+1) and (a+1, b, b+1), b = a + stride, so shading matches the old single-mesh build.
  const normals = new Float32Array(stride * stride * 3);
  const c = def.cell;
  const addFace = (a: number, b: number, d: number, ax: number, az: number, bx: number, bz: number, dx: number, dz: number) => {
    const ha = heights[a];
    const hb = heights[b];
    const hd = heights[d];
    // cross(d - b, a - b)
    const ux = dx - bx;
    const uy = hd - hb;
    const uz = dz - bz;
    const vx = ax - bx;
    const vy = ha - hb;
    const vz = az - bz;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    normals[a * 3] += nx;
    normals[a * 3 + 1] += ny;
    normals[a * 3 + 2] += nz;
    normals[b * 3] += nx;
    normals[b * 3 + 1] += ny;
    normals[b * 3 + 2] += nz;
    normals[d * 3] += nx;
    normals[d * 3 + 1] += ny;
    normals[d * 3 + 2] += nz;
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * stride + i;
      const b = a + stride;
      addFace(a, b, a + 1, 0, 0, 0, c, c, 0);
      addFace(a + 1, b, b + 1, c, 0, 0, c, c, c);
    }
  }
  for (let v = 0; v < stride * stride; v++) {
    const x = normals[v * 3];
    const y = normals[v * 3 + 1];
    const z = normals[v * 3 + 2];
    const len = Math.hypot(x, y, z) || 1;
    normals[v * 3] = x / len;
    normals[v * 3 + 1] = y / len;
    normals[v * 3 + 2] = z / len;
  }
  onProgress(0.8);

  // Horizon march towards the sun from every vertex: lit fraction 0…1, softened by how far the horizon
  // pokes above the sun so shadow edges don't alias on the grid.
  let shade: Float32Array | null = null;
  if (def.shadow) {
    shade = new Float32Array(stride * stride);
    const [sx, sy, sz] = def.shadow.direction;
    const flat = Math.hypot(sx, sz);
    const dx = sx / flat;
    const dz = sz / flat;
    const rise = sy / flat;
    let top = -Infinity;
    for (let v = 0; v < heights.length; v++) top = Math.max(top, heights[v]);
    const steps = Math.ceil(def.shadow.reach / def.cell);
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const h0 = heights[j * stride + i];
        let excess = -Infinity;
        for (let k = 1; k <= steps; k++) {
          const dist = k * def.cell;
          if (h0 + rise * dist > top) break;
          const fi = i + dx * k;
          const fj = j + dz * k;
          if (fi < 0 || fj < 0 || fi >= n || fj >= n) break;
          const i0 = Math.floor(fi);
          const j0 = Math.floor(fj);
          const tx = fi - i0;
          const tz = fj - j0;
          const a = heights[j0 * stride + i0];
          const b = heights[j0 * stride + i0 + 1];
          const c2 = heights[(j0 + 1) * stride + i0];
          const d = heights[(j0 + 1) * stride + i0 + 1];
          const hs = (a + (b - a) * tx) * (1 - tz) + (c2 + (d - c2) * tx) * tz;
          excess = Math.max(excess, (hs - h0) / dist - rise);
        }
        shade[j * stride + i] = 1 - MathUtils.smoothstep(excess, -0.015, 0.02);
      }
      if (j % 32 === 0) onProgress(0.8 + (j / n) * 0.1);
    }
  }

  const colors = new Float32Array(stride * stride * 3);
  const col = new Color();
  const at = (i: number, j: number) => heights[MathUtils.clamp(j, 0, n) * stride + MathUtils.clamp(i, 0, n)];
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const v = j * stride + i;
      const h = heights[v];
      def.paint(h, 1 - normals[v * 3 + 1], -half + i * def.cell, -half + j * def.cell, col);
      // Baked cavity shading: hollows darken, crests catch light. Cheap stand-in for ambient occlusion.
      const around = (at(i - 2, j) + at(i + 2, j) + at(i, j - 2) + at(i, j + 2)) / 4;
      let k = MathUtils.clamp(1 + (h - around) * 0.035, 0.68, 1.12);
      if (shade && def.shadow) k *= 1 - def.shadow.darkness * (1 - shade[v]);
      colors[v * 3] = col.r * k;
      colors[v * 3 + 1] = col.g * k;
      colors[v * 3 + 2] = col.b * k;
    }
  }
  onProgress(0.95);

  const tiles = [];
  for (let j0 = 0; j0 < n; j0 += TILE_CELLS) {
    for (let i0 = 0; i0 < n; i0 += TILE_CELLS) {
      const w = Math.min(TILE_CELLS, n - i0);
      const h = Math.min(TILE_CELLS, n - j0);
      const count = (w + 1) * (h + 1);
      const position = new Float32Array(count * 3);
      const normal = new Float32Array(count * 3);
      const color = new Float32Array(count * 3);
      let minY = Infinity;
      let maxY = -Infinity;
      let k = 0;
      for (let j = j0; j <= j0 + h; j++) {
        for (let i = i0; i <= i0 + w; i++) {
          const v = j * stride + i;
          const y = heights[v];
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
          position[k] = -half + i * def.cell;
          position[k + 1] = y;
          position[k + 2] = -half + j * def.cell;
          normal.set(normals.subarray(v * 3, v * 3 + 3), k);
          color.set(colors.subarray(v * 3, v * 3 + 3), k);
          k += 3;
        }
      }
      tiles.push({ w, h, position, normal, color, minY, maxY });
    }
  }

  let water: Uint16Array | null = null;
  if (def.water) {
    water = new Uint16Array(stride * stride);
    for (let v = 0; v < water.length; v++) water[v] = DataUtils.toHalfFloat(heights[v]);
  }
  onProgress(1);

  return { n, stride, heights, tiles, water };
}

export type TerrainData = ReturnType<typeof computeTerrainData>;

/** Index buffer for a tile of w×h cells. Diagonal runs (i, j+1)–(i+1, j), matching `terrainHeight`. */
export function tileIndex(w: number, h: number) {
  const index = new Uint16Array(w * h * 6);
  const row = w + 1;
  let k = 0;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const a = j * row + i;
      const b = a + row;
      index[k++] = a;
      index[k++] = b;
      index[k++] = a + 1;
      index[k++] = a + 1;
      index[k++] = b;
      index[k++] = b + 1;
    }
  }
  return index;
}
