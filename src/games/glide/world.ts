import * as THREE from "three/webgpu";
import { createSlotMaterial, rimLight, type AssetLibrary, type Rim } from "./assets";
import type { Course } from "./course";
import { createSlicer } from "./loading";

/** Shapes used both for solid scenery and for hazard volumes. */
export type Volume =
  | { kind: "cylinder"; x: number; z: number; radius: number; bottom: number; top: number; topRadius?: number }
  | { kind: "sphere"; center: THREE.Vector3; radius: number }
  | { kind: "box"; center: THREE.Vector3; half: THREE.Vector3; yaw: number };

export type Hazard =
  /** Moving object that knocks the glider away. The level animates `position`. */
  | { kind: "knock"; position: THREE.Vector3; radius: number }
  /** Constant acceleration (m/s²) while inside, e.g. updrafts, downdrafts and gusts. */
  | { kind: "wind"; volume: Volume; accel: THREE.Vector3 }
  /** Extra drag while inside, e.g. sticky clouds. */
  | { kind: "slow"; volume: Volume; drag: number };

const local = new THREE.Vector3();

export function volumeHit(v: Volume, p: THREE.Vector3, r: number) {
  if (v.kind === "sphere") return v.center.distanceTo(p) < v.radius + r;
  if (v.kind === "cylinder") {
    if (p.y < v.bottom - r || p.y > v.top + r) return false;
    const t = THREE.MathUtils.clamp((p.y - v.bottom) / (v.top - v.bottom), 0, 1);
    const radius = THREE.MathUtils.lerp(v.radius, v.topRadius ?? v.radius, t);
    return Math.hypot(p.x - v.x, p.z - v.z) < radius + r;
  }
  local.copy(p).sub(v.center);
  const c = Math.cos(-v.yaw);
  const s = Math.sin(-v.yaw);
  const lx = local.x * c + local.z * s;
  const lz = -local.x * s + local.z * c;
  const dx = Math.max(Math.abs(lx) - v.half.x, 0);
  const dy = Math.max(Math.abs(local.y) - v.half.y, 0);
  const dz = Math.max(Math.abs(lz) - v.half.z, 0);
  return dx * dx + dy * dy + dz * dz < r * r;
}

function footprint(v: Volume) {
  if (v.kind === "sphere") return { x: v.center.x, z: v.center.z, r: v.radius };
  if (v.kind === "cylinder") return { x: v.x, z: v.z, r: Math.max(v.radius, v.topRadius ?? 0) };
  return { x: v.center.x, z: v.center.z, r: Math.hypot(v.half.x, v.half.z) };
}

const GRID_CELL = 64;
const cellKey = (ix: number, iz: number) => ix * 73856093 + iz;

/** Uniform xz grid so levels can have hundreds of solid props without per-frame cost. */
function createColliderGrid() {
  const cells = new Map<number, Volume[]>();
  return {
    add(v: Volume) {
      const f = footprint(v);
      const x0 = Math.floor((f.x - f.r) / GRID_CELL);
      const x1 = Math.floor((f.x + f.r) / GRID_CELL);
      const z0 = Math.floor((f.z - f.r) / GRID_CELL);
      const z1 = Math.floor((f.z + f.r) / GRID_CELL);
      for (let ix = x0; ix <= x1; ix++) {
        for (let iz = z0; iz <= z1; iz++) {
          const key = cellKey(ix, iz);
          const list = cells.get(key);
          if (list) list.push(v);
          else cells.set(key, [v]);
        }
      }
    },
    hits(p: THREE.Vector3, r: number) {
      const list = cells.get(cellKey(Math.floor(p.x / GRID_CELL), Math.floor(p.z / GRID_CELL)));
      return list?.some((v) => volumeHit(v, p, r)) ?? false;
    },
  };
}

type MatOptions = {
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  roughness?: number;
  metalness?: number;
  flat?: boolean;
  transparent?: boolean;
  opacity?: number;
  vertexColors?: boolean;
};

/** Everything a level's scenery builder needs. Materials are cached per level and disposed with it. */
export function createWorld(course: Course, ground: (x: number, z: number) => number, assets: AssetLibrary, rim: Rim) {
  const group = new THREE.Group();
  const colliders = createColliderGrid();
  const hazards: Hazard[] = [];
  const materials = new Map<string, THREE.MeshStandardNodeMaterial>();
  const slotMaterials = new Map<string, THREE.Material>();

  function mat(color: THREE.ColorRepresentation, opts: MatOptions = {}) {
    const key = JSON.stringify([color, opts]);
    let m = materials.get(key);
    if (!m) {
      m = new THREE.MeshStandardNodeMaterial({
        color,
        roughness: opts.roughness ?? 0.85,
        metalness: opts.metalness ?? 0,
        flatShading: opts.flat ?? false,
        emissive: opts.emissive ?? 0x000000,
        emissiveIntensity: opts.emissiveIntensity ?? 1,
        transparent: opts.transparent ?? false,
        opacity: opts.opacity ?? 1,
        vertexColors: opts.vertexColors ?? false,
      });
      if (opts.emissive === undefined) m.emissiveNode = rimLight(rim);
      materials.set(key, m);
    }
    return m;
  }

  /** Adds a mesh that casts and receives shadows. */
  function add<T extends THREE.Object3D>(obj: T, parent: THREE.Object3D = group) {
    obj.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    parent.add(obj);
    return obj;
  }

  function solid(v: Volume) {
    colliders.add(v);
  }

  /** Shared default material for a Blender slot name (see `createSlotMaterial`). */
  function slot(name: string) {
    let m = slotMaterials.get(name);
    if (!m) {
      m = createSlotMaterial(name, rim);
      slotMaterials.set(name, m);
    }
    return m;
  }

  return { group, course, ground, assets, rim, colliders, hazards, mat, slot, add, solid, slice: createSlicer() };
}

export type World = ReturnType<typeof createWorld>;

/** Disposes every geometry and material under `root`. Shared resources are disposed once. */
export function disposeTree(root: THREE.Object3D) {
  const seen = new Set<{ dispose(): void }>();
  root.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
      if (o instanceof THREE.InstancedMesh) seen.add(o);
      seen.add(o.geometry);
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) seen.add(m);
    }
  });
  for (const d of seen) d.dispose();
}
