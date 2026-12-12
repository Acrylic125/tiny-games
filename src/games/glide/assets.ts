import * as THREE from "three/webgpu";
import { color, float, normalView, vec3, vertexColor } from "three/tsl";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Slice } from "./loading";

/**
 * Meshes built in Blender (`src/games/glide/blender/*.py`). Each top-level GLB node is one asset; its
 * primitives are grouped by material name, which only names a shading model (matte, gloss, glow, stone…).
 * Albedo and baked AO live in vertex colours, so the game supplies its own TSL materials per slot.
 */
export async function loadAssets(url: string, onProgress?: (fraction: number) => void, slice?: Slice) {
  const gltf = await new GLTFLoader().loadAsync(url, (e) => {
    if (e.lengthComputable && e.total > 0) onProgress?.(e.loaded / e.total);
  });
  onProgress?.(1);
  const assets = new Map<string, Map<string, THREE.BufferGeometry>>();
  const loaderMaterials = new Set<THREE.Material>();
  gltf.scene.updateMatrixWorld(true);

  for (const node of gltf.scene.children) {
    const bySlot = new Map<string, THREE.BufferGeometry[]>();
    node.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const material = o.material as THREE.Material;
      loaderMaterials.add(material);
      const geometry = o.geometry.clone().applyMatrix4(o.matrixWorld);
      o.geometry.dispose();
      const list = bySlot.get(material.name) ?? [];
      list.push(geometry);
      bySlot.set(material.name, list);
    });
    const slots = new Map<string, THREE.BufferGeometry>();
    for (const [slot, list] of bySlot) {
      const merged = list.length === 1 ? list[0] : mergeGeometries(list);
      if (list.length > 1) for (const g of list) g.dispose();
      if (merged) slots.set(slot, merged);
    }
    assets.set(node.name, slots);
    // Baking transforms and merging is per-asset CPU work; a large prop library would otherwise be one long task.
    await slice?.();
  }
  for (const m of loaderMaterials) m.dispose();

  return {
    /** Material slot → geometry for one asset. Throws on a typo so missing assets fail loudly. */
    slots(name: string) {
      const slots = assets.get(name);
      if (!slots) throw new Error(`glide: missing asset "${name}" in ${url}`);
      return slots;
    },
    /** Geometries are shared by every mesh made from them; disposing twice is harmless. */
    dispose() {
      for (const slots of assets.values()) for (const g of slots.values()) g.dispose();
    },
  };
}

export type AssetLibrary = Awaited<ReturnType<typeof loadAssets>>;

export type Rim = { color: string; strength: number };

/**
 * Stylised rim light: silhouettes pick up the sky colour, so dark shapes read against haze instead of
 * flattening into black cut-outs (the backlit look of games like Sky).
 */
export function rimLight(rim: Rim) {
  return color(rim.color).mul(float(1).sub(normalView.z.abs()).pow(3).mul(rim.strength));
}

/**
 * Default shading for the slot names the Blender scripts emit. Levels override slots they style themselves;
 * any other name (trim, iron, rock…) is matte, since its colour is already painted.
 */
export function createSlotMaterial(slot: string, rim: Rim) {
  if (slot === "gloss") {
    const gloss = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.28 });
    gloss.emissiveNode = rimLight(rim);
    return gloss;
  }
  if (slot === "glow" || slot === "window") {
    // Unlit and pushed into HDR so bloom picks panes up in their painted colour.
    const glow = new THREE.MeshBasicNodeMaterial();
    glow.colorNode = vertexColor().rgb.mul(3);
    return glow;
  }
  if (slot === "snow") {
    const snow = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75 });
    snow.emissiveNode = vec3(0.02, 0.03, 0.06).add(rimLight(rim));
    return snow;
  }
  if (slot === "ice") {
    const ice = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.12 });
    ice.emissiveNode = vec3(0.08, 0.14, 0.22);
    return ice;
  }
  const matte = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.88 });
  matte.emissiveNode = rimLight(rim);
  return matte;
}
