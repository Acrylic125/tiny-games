import * as THREE from "three/webgpu";
import type { CourseDef, CourseNode } from "./course";
import type { ParticleDef, SkyDef } from "./sky";
import type { TerrainDef } from "./terrain";
import type { World } from "./world";
import type { FlightState } from "./flight";

export type Cutscene = {
  reset(): void;
  /** True while the sequence owns flight and camera. */
  step(flight: FlightState, dt: number): boolean;
  frame(camera: THREE.PerspectiveCamera): void;
};

export type LevelRuntime = {
  cutscene?: Cutscene;
  /** Flight effects and objectives for levels with an active opponent. */
  battle?: {
    reset(): void;
    step(flight: FlightState, dt: number): string | undefined;
    fly(flight: FlightState, input: { x: number; y: number }, dt: number): void;
    /** False when the ring starts an unpowered glide. */
    launch(flight: FlightState, ring: number): boolean;
    steer(flight: { readonly position: Readonly<THREE.Vector3>; readonly yaw: number }): { x: number; y: number };
    /** Previously scored ring to revisit without awarding points again. */
    detour: number | null;
    warning: string | null;
    shake: number;
    shielded: boolean;
    won: boolean;
  };
  update?: (t: number, dt: number) => void;
  /** Initial upward velocity for a level starting on a stationary deck. */
  launchLift?: number;
  /** Advance proximity effects and check moving scenery at the current flight position. */
  encounter?: (position: THREE.Vector3, radius: number, dt: number) => string | undefined;
  /** Custom finish opening. The glider must cross within this radius. */
  portalRadius?: number;
  /** Touchdown point after the finish (e.g. on a landing pad the level built). Replaces the finish gate. */
  landing?: THREE.Vector3;
  landingYaw?: number;
  /** Usable deck radius. Touching down from above also finishes, before scenery collision checks. */
  landingRadius?: number;
  /** Cumulative lift at a horizontal position, shared by flight and the chase camera. */
  updraft?: (x: number, z: number) => number;
  finishView?: { duration: number; frame(camera: THREE.PerspectiveCamera, progress: number): void };
  cameraYaw?: (flight: FlightState, aspect: number) => number;
  cameraLift?: (z: number) => number;
  hideFinishGate?: boolean;
  showcase?: () => void;
};

export interface LevelDef {
  id: string;
  /** Blender-built GLB with this level's props (see `assets.ts`). */
  models: string;
  name: string;
  tagline: string;
  /** CSS colour for HUD text and the menu card's focus/hover ring. */
  accent: string;
  /** CSS colour/gradient behind the menu preview; it is all that shows when `preview` is missing. */
  card: string;
  /**
   * Menu preview still, captured from the showcase view's opening angle with `pnpm previews:glide <id>`
   * (written to `public/games/glide/previews/<id>.webp`). Omit until captured.
   */
  preview?: string;
  /** Score rings needed to pass. */
  quota: number;
  /** Target time in seconds; finishing faster earns a time bonus. */
  par: number;
  course: CourseDef;
  sky: SkyDef;
  particles: ParticleDef;
  terrain: TerrainDef;
  /** Point the menu camera orbits. */
  showcase: { center: [number, number, number]; radius: number; height: number; sweep?: number; fov?: number };
  /**
   * Places scenery. Runs on the main thread during loading: keep it cheap, or make it async and
   * `await world.slice()` inside long loops so the loading screen stays smooth.
   */
  build: (world: World) => LevelRuntime | Promise<LevelRuntime>;
}

/** Course nodes on a circle around (cx, cz). Angles in degrees; θ=90 sits at +x heading -z. */
export function arc(cx: number, cz: number, radius: number, from: number, to: number, step: number, ringEvery: number) {
  const nodes: CourseNode[] = [];
  for (let a = from; a <= to + 1e-6; a += step) {
    const rad = THREE.MathUtils.degToRad(a);
    nodes.push({ x: cx + radius * Math.sin(rad), z: cz + radius * Math.cos(rad), ring: (a - from) % ringEvery === 0 });
  }
  return nodes;
}

function gradient(ix: number, iz: number, dx: number, dz: number) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  const a = (((h ^ (h >>> 16)) >>> 0) / 4294967296) * Math.PI * 2;
  return Math.cos(a) * dx + Math.sin(a) * dz;
}

/** Deterministic 2D gradient noise, roughly in [-0.7, 0.7], unit feature size. */
export function perlin(x: number, z: number) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const a = gradient(ix, iz, fx, fz);
  const b = gradient(ix + 1, iz, fx - 1, fz);
  const c = gradient(ix, iz + 1, fx, fz - 1);
  const d = gradient(ix + 1, iz + 1, fx - 1, fz - 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Fractal gradient noise, mostly within [-1, 1] (σ ≈ 0.4). Each octave is rotated so the grid never shows. */
export function fbm(x: number, z: number, octaves = 5) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += perlin(x, z) * amp;
    norm += amp;
    amp *= 0.5;
    const nx = x * 1.6 - z * 1.2;
    z = x * 1.2 + z * 1.6;
    x = nx;
  }
  return (sum / norm) * 3;
}

/** Ridged fractal noise in [0, 1]: sharp crests and soft valleys, for mountain ranges. */
export function ridged(x: number, z: number, octaves = 5) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let weight = 1;
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(perlin(x, z) * 1.5);
    n *= n * weight;
    weight = Math.min(1, n * 1.6);
    sum += n * amp;
    norm += amp;
    amp *= 0.5;
    const nx = x * 1.6 - z * 1.2;
    z = x * 1.2 + z * 1.6;
    x = nx;
  }
  return sum / norm;
}

/**
 * A ring of ridged mountains starting `inner` metres from (cx, cz). They frame each level and fade into
 * the sky-coloured fog, instead of the world ending in a flat wall.
 */
export function mountainRim(x: number, z: number, cx: number, cz: number, inner: number, amplitude: number) {
  const d = Math.hypot(x - cx, z - cz);
  const t = THREE.MathUtils.smoothstep(d, inner, inner + 420);
  if (t <= 0) return 0;
  const crest = ridged(x * 0.0032 + 7.3, z * 0.0032 - 3.1);
  return t * amplitude * (0.25 + 0.95 * crest * crest) + Math.max(0, d - inner - 420) * 0.12;
}

/** Seeded PRNG so scenery is identical every run. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** True when a prop of `height` at (x, z) stays out of the course corridor. */
export function clearOfCourse(world: World, x: number, z: number, corridor: number, height: number) {
  const g = world.ground(x, z);
  const samples = world.course.samples;
  for (let i = 0; i < samples.length; i += 4) {
    const p = samples[i];
    if (Math.hypot(p.x - x, p.z - z) < corridor && p.y - g < height + 14) return false;
  }
  return true;
}

/** Frame at a (fractional) course node: position plus tangent/right/up basis. */
export function at(world: World, node: number, right = 0, up = 0, forward = 0) {
  const f = world.course.nodeFrame(node);
  const position = f.position
    .clone()
    .addScaledVector(f.right, right)
    .addScaledVector(f.up, up)
    .addScaledVector(f.tangent, forward);
  return { ...f, position };
}

type Placement = { position: THREE.Vector3; scale?: THREE.Vector3; rotation?: THREE.Euler; color?: THREE.ColorRepresentation };

/** Instanced mesh from a list of transforms, with optional per-instance colour. */
export function instanced(
  world: World,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  items: Placement[],
) {
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const c = new THREE.Color();
  items.forEach((it, i) => {
    q.setFromEuler(it.rotation ?? new THREE.Euler());
    m.compose(it.position, q, it.scale ?? new THREE.Vector3(1, 1, 1));
    mesh.setMatrixAt(i, m);
    if (it.color !== undefined) mesh.setColorAt(i, c.set(it.color));
  });
  mesh.computeBoundingSphere();
  return world.add(mesh);
}

/** One mesh per material slot of a Blender asset, grouped so it can be positioned as one object. */
export function model(world: World, name: string, materials: Record<string, THREE.Material> = {}) {
  const group = new THREE.Group();
  for (const [slot, geometry] of world.assets.slots(name)) {
    group.add(new THREE.Mesh(geometry, materials[slot] ?? world.slot(slot)));
  }
  return world.add(group);
}

/** Instances every material slot of a Blender asset. Per-instance `color` only tints the `tinted` slots. */
export function models(world: World, name: string, items: Placement[], materials: Record<string, THREE.Material> = {}, tinted: string[] = []) {
  const plain = items.map((it) => ({ ...it, color: undefined }));
  for (const [slot, geometry] of world.assets.slots(name)) {
    instanced(world, geometry, materials[slot] ?? world.slot(slot), tinted.includes(slot) ? items : plain);
  }
}
