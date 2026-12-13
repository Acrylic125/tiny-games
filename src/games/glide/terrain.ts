import * as THREE from "three/webgpu";
import {
  cameraPosition,
  color,
  dot,
  exp,
  float,
  floor,
  fract,
  hash,
  length,
  max,
  mix,
  mx_fractal_noise_float,
  mx_noise_float,
  mx_noise_vec3,
  normalViewGeometry,
  normalWorldGeometry,
  normalize,
  positionView,
  positionWorld,
  reflect,
  sin,
  smoothstep,
  step,
  texture,
  time,
  vec2,
  vec3,
} from "three/tsl";
import type { Course } from "./course";
import type { Atmosphere } from "./sky";
import { tileIndex, type TerrainData } from "./terrain-data";
import type { TerrainRequest, TerrainResponse } from "./terrain.worker";

export interface TerrainDef {
  size: number;
  cell: number;
  height: (x: number, z: number) => number;
  /** Vertex colour from height, steepness (0 flat … 1 vertical) and position. Blend smoothly: it is interpolated. */
  paint: (h: number, steep: number, x: number, z: number, out: THREE.Color) => void;
  /** Minimum gap between the course and the ground directly beneath it. */
  clearance: number;
  /**
   * Bakes cast shadows from a low sun into the vertex colours (terrain doesn't cast into the shadow map, which
   * only covers ~90 m around the glider). `darkness` 0…1 is how much albedo a fully shadowed vertex loses.
   */
  shadow?: { direction: [number, number, number]; darkness: number; reach: number };
  /** Glinting flecks on flat ground, e.g. snow crystals or sugar. */
  sparkle?: string;
  /**
   * Relief finer than the 8 m mesh, drawn only by the fragment shader: bowl craters at four scales (2–70 m cells)
   * and rough grain, bump-shaded so a low sun rakes across them. `craters` and `grain` scale their depth
   * (1 = lunar proportions). Fresh craters get bright rims. It fades with distance before it can alias.
   */
  microRelief?: { craters: number; grain: number };
  water?: {
    level: number;
    deep: string;
    shallow: string;
    foam: string;
    /** Wave normal strength; 0 is a mirror. */
    waves: number;
    /** How strongly the surface mirrors the sky at grazing angles. */
    reflect: number;
  };
}

/** Heightfield data from `terrain.worker.ts`, keeping the ~0.25–1 s build off the main thread. */
function computeInWorker(levelId: string, path: Float32Array, signal: AbortSignal, onProgress: (fraction: number) => void) {
  return new Promise<TerrainData>((resolve, reject) => {
    const worker = new Worker(new URL("./terrain.worker.ts", import.meta.url), { type: "module", name: "glide-terrain" });
    const finish = () => {
      worker.terminate();
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      finish();
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort);
    worker.addEventListener("message", (event: MessageEvent<TerrainResponse>) => {
      const msg = event.data;
      if (msg.kind === "progress") {
        onProgress(msg.fraction);
        return;
      }
      finish();
      if (msg.kind === "done") resolve(msg.data);
      else reject(new Error(msg.message));
    });
    worker.addEventListener("error", (event) => {
      finish();
      reject(new Error(event.message || "glide: terrain worker failed to start"));
    });
    const request: TerrainRequest = { levelId, path };
    worker.postMessage(request, [path.buffer]);
  });
}

/** Height (m) and albedo offset of `TerrainDef.microRelief` at the fragment. */
function microRelief({ craters, grain }: { craters: number; grain: number }) {
  const wp = positionWorld;
  const dist = length(wp.sub(cameraPosition));
  let height: THREE.Node<"float"> = float(0);
  let albedo: THREE.Node<"float"> = float(0);
  // [cell size m, fade-out distance m, rotation rad, share of cells with a crater]
  const scales = [
    [70, 1500, 0.4, 0.4],
    [22, 650, 1.3, 0.45],
    [7, 240, 2.1, 0.5],
    [2.4, 90, 2.9, 0.45],
  ] as const;
  scales.forEach(([cell, fadeAt, angle, share], i) => {
    // Each scale is rotated so the cell grids never line up.
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    let p = vec2(wp.x.mul(c).sub(wp.z.mul(s)), wp.x.mul(s).add(wp.z.mul(c))).div(cell);
    // Warp the cells so craters don't sit on a visible lattice.
    p = p.add(mx_noise_vec3(vec3(p.mul(0.31), i * 5.1)).xy.mul(0.9));
    const id = floor(p);
    const f = fract(p);
    const seed = id.x.mul(127.1).add(id.y.mul(311.7)).add(i * 74.7);
    const h1 = hash(seed);
    const h2 = hash(seed.add(19.19));
    const h3 = hash(seed.add(47.47));
    const h4 = hash(seed.add(83.83));
    // One crater per cell, kept inside it (rim and halo included) so neighbours never need checking. Sizes
    // follow a steep power law, like real crater fields: mostly small, a few large.
    const r = mix(float(0.06), float(0.27), h1.mul(h1).mul(h1));
    const margin = r.mul(1.7);
    const center = vec2(mix(margin, margin.oneMinus(), h2), mix(margin, margin.oneMinus(), h3));
    const d = length(f.sub(center)).div(r);
    const present = step(h4, share).mul(smoothstep(fadeAt, fadeAt * 0.45, dist));
    // Old craters are worn shallow with soft rims; fresh ones are deep and crisp, with bright ejecta.
    const age = hash(seed.add(5.31));
    const fresh = smoothstep(0.62, 0.85, age);
    const depth = mix(float(0.12), float(0.36), age);
    const rimWidth = mix(float(2), float(4.5), age);
    const bowl = d.mul(d).sub(1).mul(depth).mul(step(d, 1));
    const rim = exp(d.sub(1).mul(rimWidth).pow(2).negate()).mul(depth.mul(0.22));
    height = height.add(bowl.add(rim).mul(r).mul(cell * craters).mul(present));
    const halo = smoothstep(1.7, 1.0, d).mul(step(0.9, d));
    albedo = albedo.add(step(d, 0.85).mul(-0.05).add(halo.mul(fresh).mul(0.22)).mul(present));
  });
  const grainFade = smoothstep(160, 30, dist);
  const grit = mx_fractal_noise_float(vec3(wp.x.mul(0.9), 0, wp.z.mul(0.9)), 3, 2.2, 0.5);
  height = height.add(grit.mul(0.18 * grain).mul(grainFade));
  return { height, albedo };
}

/**
 * Perturbs the view-space geometry normal by a height field (metres) using screen-space derivatives
 * (Mikkelsen, "Bump Mapping Unparametrized Surfaces on the GPU"). Unlike three's `bumpMap`, it takes any scalar
 * node and keeps world units, so a 1 m bump looks 1 m deep at every distance.
 */
export function bump(height: THREE.Node<"float">) {
  const n = normalViewGeometry;
  const dpx = positionView.dFdx();
  const dpy = positionView.dFdy();
  const r1 = dpy.cross(n);
  const r2 = n.cross(dpx);
  const det = dpx.dot(r1);
  const grad = det.sign().mul(height.dFdx().mul(r1).add(height.dFdy().mul(r2)));
  return det.abs().mul(n).sub(grad).normalize();
}

/**
 * Smooth heightfield, carved below the course (ground stays at least `clearance` under the path,
 * rising with a bank away from it) so every course is flyable. The mesh is split into tiles so it
 * frustum-culls in flight and uploads to the GPU in small pieces during the compile stage.
 */
export async function buildTerrain(
  def: TerrainDef,
  levelId: string,
  course: Course,
  atmosphere: Atmosphere,
  { signal, onProgress }: { signal: AbortSignal; onProgress: (fraction: number) => void },
) {
  const pathPts = course.samples.filter((_, i) => i % 6 === 0);
  const path = new Float32Array(pathPts.length * 3);
  pathPts.forEach((p, i) => path.set([p.x, p.y, p.z], i * 3));
  const data = await computeInWorker(levelId, path, signal, onProgress);
  const { n, stride, heights } = data;
  const half = def.size / 2;

  const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 });
  const wp = positionWorld;
  // Geometry normal, so colour doesn't follow the bump detail below.
  const steep = float(1).sub(normalWorldGeometry.y);
  const macro = mx_fractal_noise_float(vec3(wp.x.mul(0.004), 0, wp.z.mul(0.004)), 3, 2, 0.5);
  const mid = mx_noise_float(wp.xz.mul(0.045));
  const fine = mx_noise_float(wp.xz.mul(0.4));
  // Wavy horizontal bands on cliffs read as rock strata.
  const strata = sin(wp.y.mul(0.8).add(mid.mul(4))).mul(smoothstep(0.22, 0.55, steep));
  let shade = float(1).add(macro.mul(0.16)).add(mid.mul(0.07)).add(fine.mul(0.06)).add(strata.mul(0.09));
  if (def.microRelief) {
    const relief = microRelief(def.microRelief);
    shade = shade.add(relief.albedo);
    material.normalNode = bump(relief.height);
  }
  material.colorNode = vec3(shade);
  if (def.sparkle) {
    const cell = floor(wp.mul(2.2));
    const fleck = hash(cell.x.add(cell.y.mul(57.1)).add(cell.z.mul(113.7)));
    const glint = smoothstep(0.994, 1, fleck).mul(smoothstep(0.35, 0.1, steep));
    const twinkle = sin(time.mul(3).add(fleck.mul(200)).add(cameraPosition.x.mul(0.3)).add(cameraPosition.z.mul(0.3)));
    material.emissiveNode = color(def.sparkle).mul(glint.mul(twinkle.max(0)).mul(1.6));
  }
  const group = new THREE.Group();
  const indices = new Map<string, Uint16Array>();
  for (const tile of data.tiles) {
    const key = `${tile.w}x${tile.h}`;
    let index = indices.get(key);
    if (!index) {
      index = tileIndex(tile.w, tile.h);
      indices.set(key, index);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(tile.position, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(tile.normal, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(tile.color, 3));
    // Separate attribute objects over one shared array: three frees an attribute's GPU buffer when any
    // geometry using it is disposed.
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    const x0 = tile.position[0];
    const z0 = tile.position[2];
    const x1 = tile.position[tile.position.length - 3];
    const z1 = tile.position[tile.position.length - 1];
    geometry.boundingBox = new THREE.Box3(new THREE.Vector3(x0, tile.minY, z0), new THREE.Vector3(x1, tile.maxY, z1));
    geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const textures: THREE.Texture[] = [];

  if (def.water && data.water) {
    const w = def.water;
    const heightTex = new THREE.DataTexture(data.water, stride, stride, THREE.RedFormat, THREE.HalfFloatType);
    heightTex.magFilter = THREE.LinearFilter;
    heightTex.minFilter = THREE.LinearFilter;
    heightTex.needsUpdate = true;
    textures.push(heightTex);

    // Map world xz onto texel centres of the height grid.
    const grid = wp.xz.add(half).div(def.cell);
    const ground = texture(heightTex, grid.add(0.5).div(stride)).r;
    const depth = float(w.level).sub(ground);

    const p = wp.xz;
    const big = mx_noise_vec3(vec3(p.x.mul(0.035), p.y.mul(0.035), time.mul(0.18)));
    const small = mx_noise_vec3(vec3(p.x.mul(0.19), p.y.mul(0.19), time.mul(0.45)));
    const ripple = vec2(big.x.mul(0.6).add(small.x.mul(0.4)), big.y.mul(0.6).add(small.y.mul(0.4))).mul(w.waves);
    const normal = normalize(vec3(ripple.x, 1, ripple.y));
    const view = normalize(wp.sub(cameraPosition));
    const r = reflect(view, normal);
    const mirrored = vec3(r.x, max(r.y, 0.01), r.z);
    const facing = max(dot(view.negate(), normal), 0);
    const fresnel = float(0.04).add(float(0.96).mul(facing.oneMinus().pow(5))).mul(w.reflect);

    const body = mix(color(w.shallow), color(w.deep), smoothstep(0, 9, depth));
    let surface = mix(body, atmosphere.skyAt(mirrored), fresnel);
    const glint = max(dot(mirrored, atmosphere.sunDir), 0);
    surface = surface.add(atmosphere.sunColor.mul(glint.pow(420).mul(6).add(glint.pow(40).mul(0.25))));
    const lap = sin(depth.mul(2.2).sub(time.mul(1.6)).add(big.z.mul(4))).mul(0.5).add(0.5);
    const foam = smoothstep(2.2, 0.2, depth).mul(smoothstep(0.35, 0.8, lap).mul(0.6).add(smoothstep(0.5, 0, depth)));
    surface = mix(surface, color(w.foam), foam.clamp(0, 1).mul(0.85));

    const waterMat = new THREE.MeshBasicNodeMaterial();
    waterMat.colorNode = surface;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(def.size, def.size).rotateX(-Math.PI / 2), waterMat);
    water.position.y = w.level;
    group.add(water);
  }

  function terrainHeight(x: number, z: number) {
    const fx = (x + half) / def.cell;
    const fz = (z + half) / def.cell;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= n || j >= n) return def.height(x, z);
    const tx = fx - i;
    const tz = fz - j;
    const h00 = heights[j * stride + i];
    const h10 = heights[j * stride + i + 1];
    const h01 = heights[(j + 1) * stride + i];
    const h11 = heights[(j + 1) * stride + i + 1];
    if (tx + tz <= 1) return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
    return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
  }

  const waterLevel = def.water?.level ?? -Infinity;
  const ground = (x: number, z: number) => Math.max(terrainHeight(x, z), waterLevel);

  return { group, ground, textures };
}
