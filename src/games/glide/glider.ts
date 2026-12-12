import * as THREE from "three/webgpu";
import { color, normalView, uniform, uv, vec4, vertexColor } from "three/tsl";
import type { AssetLibrary } from "./assets";

const GLIDER_SCALE = 0.75;
// Must match `blender/glider.py`.
const CANOPY_RADIUS = 4;
const CANOPY_LIFT = 0.8;
const HALF_ARC = 1.1;
const chordAt = (s: number) => 2.7 * Math.sqrt(Math.max(1 - 0.72 * s * s, 0.05));
const sweepAt = (s: number) => -0.55 * s * s;

/** A point on the canopy's lower surface: `s` spanwise (-1…1), `t` along the chord (0 leading … 1 trailing). */
function canopyPoint(s: number, t: number) {
  const a = s * HALF_ARC;
  // Blender +y is three -z, so the chord runs towards +z here.
  return new THREE.Vector3(CANOPY_RADIUS * Math.sin(a), CANOPY_LIFT + CANOPY_RADIUS * Math.cos(a) - 0.04, -(sweepAt(s) + chordAt(s) * (0.38 - t)));
}

/** Trailing-edge wingtips, where the speed trails stream from. */
export const WINGTIPS = [-1, 1].map((side) => canopyPoint(side, 0.97));

/** Paraglider from `glider.glb`: inflated-cell canopy, suspension lines and a pilot in a pod harness. Forward is -z. */
export function createGliderModel(assets: AssetLibrary) {
  const root = new THREE.Group();
  root.rotation.order = "YXZ";
  root.scale.setScalar(GLIDER_SCALE);

  // Fabric glows faintly where it faces away from the camera, as if the sun shines through it.
  const canopyMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55 });
  canopyMat.emissiveNode = vertexColor().rgb.mul(normalView.z.oneMinus().mul(0.12).add(0.04));
  const matte = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8 });
  const gloss = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.1 });
  const materials: Record<string, THREE.Material> = { canopy: canopyMat, matte, gloss };

  for (const name of ["canopy", "pilot"]) {
    for (const [slot, geometry] of assets.slots(name)) {
      const mesh = new THREE.Mesh(geometry, materials[slot]);
      mesh.castShadow = true;
      root.add(mesh);
    }
  }

  // Lines fan from each riser to several points along the span and chord.
  const linePoints: number[] = [];
  for (const side of [-1, 1]) {
    const riser = [side * 0.22, 0.1, 0];
    for (const s of [0.12, 0.38, 0.62, 0.86]) {
      for (const t of [0.18, 0.5, 0.8]) {
        const p = canopyPoint(side * s, t);
        linePoints.push(...riser, p.x, p.y, p.z);
      }
    }
  }
  const lines = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(linePoints, 3)),
    new THREE.LineBasicNodeMaterial({ color: "#2b2b38", transparent: true, opacity: 0.55 }),
  );
  root.add(lines);

  return {
    root,
    dispose() {
      lines.geometry.dispose();
      lines.material.dispose();
      for (const m of Object.values(materials)) m.dispose();
      assets.dispose();
    },
  };
}

const TRAIL_LENGTH = 40;

/** Ribbon that follows a point; its opacity is driven by `strength` (0–1). */
export function createTrail(tint: string) {
  const positions = new Float32Array(TRAIL_LENGTH * 2 * 3);
  const uvs = new Float32Array(TRAIL_LENGTH * 2 * 2);
  const index: number[] = [];
  for (let i = 0; i < TRAIL_LENGTH; i++) {
    uvs.set([i / (TRAIL_LENGTH - 1), 0, i / (TRAIL_LENGTH - 1), 1], i * 4);
    if (i < TRAIL_LENGTH - 1) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(positions, 3);
  attr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", attr);
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(index);

  const strength = uniform(0);
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const fade = uv().x.oneMinus().pow(1.5);
  material.colorNode = vec4(color(tint).mul(1.6), fade.mul(strength));

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;

  const history: THREE.Vector3[] = Array.from({ length: TRAIL_LENGTH }, () => new THREE.Vector3());
  const widthDir = new THREE.Vector3();

  return {
    mesh,
    strength,
    reset(p: THREE.Vector3) {
      for (const h of history) h.copy(p);
    },
    push(p: THREE.Vector3, up: THREE.Vector3, width: number) {
      const last = history.pop() ?? new THREE.Vector3();
      history.unshift(last.copy(p));
      widthDir.copy(up).multiplyScalar(width);
      history.forEach((h, i) => {
        const w = 1 - i / TRAIL_LENGTH;
        positions.set(
          [h.x + widthDir.x * w, h.y + widthDir.y * w, h.z + widthDir.z * w, h.x - widthDir.x * w, h.y - widthDir.y * w, h.z - widthDir.z * w],
          i * 6,
        );
      });
      attr.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
