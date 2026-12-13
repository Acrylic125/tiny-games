import * as THREE from "three/webgpu";
import {
  abs,
  atan,
  cameraPosition,
  color,
  cos,
  float,
  fract,
  instanceIndex,
  length,
  luminance,
  max,
  mix,
  normalView,
  positionLocal,
  positionWorld,
  sin,
  smoothstep,
  step,
  time,
  uniform,
  uniformArray,
  uv,
  varying,
  vec3,
  vec4,
  vertexColor,
} from "three/tsl";
import { loadAssets, type AssetLibrary } from "./assets";
import type { Course, SpecialKind } from "./course";
import { createSlicer } from "./loading";

export type RingState = "pending" | "next" | "passed" | "missed";

/** Built by `blender/rings.py`. Rings are normalised to an inner radius of 1, so they scale by their hit radius. */
const RINGS_URL = "/games/glide/rings.glb";

const SPECIAL_COLORS: Record<SpecialKind, string> = {
  boost: "#29e6ff",
  lift: "#5dff7a",
  redirect: "#ff4fd8",
};

/**
 * Light-strip colour per ring state, pre-multiplied into HDR so bloom (threshold 1) picks up the next ring
 * strongly and pending rings faintly. The dark shell gives the silhouette against bright skies; the strips
 * carry it against black ones.
 */
const STATE_LOOK: Record<RingState, { color: THREE.Color; dim: number; chase: number }> = {
  pending: { color: new THREE.Color("#ffad33").multiplyScalar(1.4), dim: 0, chase: 0 },
  next: { color: new THREE.Color("#ffe39a").multiplyScalar(4.5), dim: 0, chase: 1 },
  passed: { color: new THREE.Color("#7dffbf").multiplyScalar(5), dim: 0, chase: 0 },
  missed: { color: new THREE.Color("#ff3d3d").multiplyScalar(0.7), dim: 1, chase: 0 },
};

const PASS_TIME = 0.5;
const BURST_TIME = 0.6;
const BURST_POOL = 4;
/** Fraction of the ring radius that counts as a perfect pass; must match `stepRun` in index.ts. */
const PERFECT = 0.35;
/** Score rings per course that share the common ring pipeline; longer courses still work but compile their own. */
const MAX_RINGS = 64;
/** Burst quads span ±BURST_SPAN ring radii. */
const BURST_SPAN = 2;

const centered = uv().sub(0.5).mul(2);
const radial = length(centered);
const discEdge = smoothstep(1.0, 0.82, radial);
/** Angle around a ring's axis, 0 at the top, 0..1. */
const ringAngle = atan(positionLocal.x, positionLocal.y).div(Math.PI * 2).add(0.5);

function specialDisc(kind: SpecialKind) {
  let alpha;
  if (kind === "boost") {
    alpha = step(0.55, fract(radial.mul(3).add(time.mul(2.5)))).mul(0.5);
  } else if (kind === "lift") {
    const chevron = fract(centered.y.sub(time.mul(1.2)).sub(abs(centered.x).mul(0.9)).mul(2.2));
    alpha = step(0.62, chevron).mul(0.55);
  } else {
    const angle = atan(centered.y, centered.x).div(Math.PI * 2);
    alpha = step(0.6, fract(angle.mul(3).add(radial.mul(1.5)).sub(time))).mul(0.5);
  }
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  material.colorNode = vec4(color(SPECIAL_COLORS[kind]).mul(2), alpha.mul(discEdge));
  return material;
}

/**
 * The "go here" membrane inside the next ring: a faint fill with ripples drawn inwards and a circle marking the
 * perfect zone. Alpha-blended with a dark halo on every line, so it reads on bright and black skies alike.
 */
function focusMaterial(launchRings: boolean) {
  const appear = uniform(0);
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  material.fog = false;
  const ripple = smoothstep(0.82, 1, fract(radial.mul(2.5).add(time.mul(0.9)))).mul(smoothstep(0.2, 0.9, radial));
  const chevron = fract(centered.y.add(abs(centered.x).mul(0.8)).sub(time.mul(0.85)).mul(2));
  const pattern = launchRings ? step(0.74, chevron).mul(0.32) : ripple.mul(0.1);
  const fill = smoothstep(0.25, 1, radial).mul(0.08).add(pattern);
  const ringLine = abs(radial.sub(PERFECT));
  const core = smoothstep(0.016, 0.006, ringLine);
  const halo = smoothstep(0.045, 0.016, ringLine);
  const alpha = max(max(fill, halo.mul(0.4)), core.mul(0.95)).mul(smoothstep(1, 0.96, radial)).mul(appear);
  const gold = color("#ffe39a");
  material.colorNode = vec4(mix(mix(vec3(0.03, 0.025, 0.02), gold.mul(1.6), max(fill.mul(4), core)), gold.mul(2.2), core), alpha);
  return { material, appear };
}

/** An expanding shockwave with radial sparks; perfect passes add a gold core flash and more sparks. */
function burstMaterial() {
  const progress = uniform(1);
  const tint = uniform(new THREE.Color());
  const perfect = uniform(0);
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  material.fog = false;
  const q = centered.mul(BURST_SPAN);
  const r = length(q);
  const fade = progress.oneMinus();
  const grow = float(1).sub(fade.pow(3));
  const front = grow.mul(0.6).add(1);
  const shock = smoothstep(progress.mul(0.05).add(0.03), 0, abs(r.sub(front))).mul(fade);
  const rays = mix(float(12), float(20), perfect);
  const spark = max(cos(atan(q.y, q.x).mul(rays).add(perfect.mul(0.7))), 0).pow(60);
  const sparkBand = smoothstep(front.mul(0.7), front.mul(0.98), r).mul(smoothstep(front.mul(1.25), front.mul(1.04), r));
  const flash = perfect.mul(fade.pow(2)).mul(smoothstep(1, 0, r)).mul(0.5);
  const glow = shock.add(spark.mul(sparkBand).mul(fade));
  // The chase camera flies through the burst a moment after the glider; fade it as it closes in so the
  // screen never whites out.
  const near = smoothstep(6, 24, positionWorld.distance(cameraPosition));
  material.colorNode = vec4(tint.mul(glow.mul(0.5)).add(color("#ffd65a").mul(flash.mul(1.5))).mul(near), 1);
  return { material, progress, tint, perfect };
}

function basis(normal: THREE.Vector3) {
  const right = new THREE.Vector3().crossVectors(normal, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, normal).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, normal.clone().negate()));
}

/** Score rings, special rings and the finish gate for one course. Loads its meshes from `rings.glb`. */
export async function createCourseVisuals(course: Course, ground: (x: number, z: number) => number, { gate = true, launchRings = false } = {}) {
  // Sliced like the level's own GLB so baking ring transforms never becomes one long task.
  const assets = await loadAssets(RINGS_URL, undefined, createSlicer());
  const group = new THREE.Group();
  const materials: THREE.Material[] = [];
  const geometries: THREE.BufferGeometry[] = [];

  // ---------- score rings: one instanced mesh per slot, state in per-ring uniforms ----------

  const count = course.rings.length;
  // The array length is baked into the shader, so a fixed size lets every course share one compiled pipeline.
  const slots = Math.max(count, MAX_RINGS);
  const looks = Array.from({ length: slots }, () => new THREE.Vector4());
  const fx = Array.from({ length: slots }, () => new THREE.Vector4());
  const lookNode = varying(uniformArray<"vec4">(looks, "vec4").element(instanceIndex));
  const fxNode = varying(uniformArray<"vec4">(fx, "vec4").element(instanceIndex));
  const lightColor = lookNode.rgb;
  const dim = lookNode.w;
  const flash = fxNode.y;
  const fresnel = normalView.z.abs().oneMinus().pow(2.5);

  const shell = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.2 });
  const painted = vertexColor().rgb;
  shell.colorNode = mix(painted, vec3(luminance(painted)).mul(vec3(0.45, 0.28, 0.28)), dim);
  // Edges glow in the state colour so the silhouette survives a black sky; passing flashes the whole shell.
  shell.emissiveNode = lightColor.mul(fresnel.mul(0.35).add(flash.mul(0.2)));
  const strips = new THREE.MeshBasicNodeMaterial();
  // Next ring: four bright heads chase around the strips and the whole ring breathes.
  const chase = smoothstep(0.7, 1, fract(ringAngle.mul(4).sub(time.mul(0.9)))).mul(fxNode.x);
  const breathe = sin(time.mul(6)).mul(0.18).mul(fxNode.x).add(1);
  strips.colorNode = vec4(lightColor.mul(breathe.mul(0.7).add(chase.mul(1.2)).add(flash)), 1);
  materials.push(shell, strips);

  const ringMeshes: THREE.InstancedMesh[] = [];
  for (const [slot, geometry] of assets.slots("ring")) {
    const mesh = new THREE.InstancedMesh(geometry, slot === "light" ? strips : shell, count);
    mesh.castShadow = slot !== "light";
    ringMeshes.push(mesh);
    group.add(mesh);
  }
  const rings = course.rings.map((r) => ({
    state: "pending" as RingState,
    anim: -1,
    quaternion: basis(r.normal),
    position: r.position,
    radius: r.radius,
  }));

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const spin = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);

  function placeRing(i: number, scale: number, twist: number) {
    const r = rings[i];
    q.copy(r.quaternion).multiply(spin.setFromAxisAngle(zAxis, twist));
    m.compose(r.position, q, s.setScalar(r.radius * scale));
    for (const mesh of ringMeshes) {
      mesh.setMatrixAt(i, m);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  for (let i = 0; i < count; i++) placeRing(i, 1, 0);
  for (const mesh of ringMeshes) mesh.computeBoundingSphere();

  // ---------- next-ring focus and pass bursts (built now so they compile with the level) ----------

  const focusGeo = new THREE.CircleGeometry(1, 64);
  const { material: focusMat, appear } = focusMaterial(launchRings);
  const focus = new THREE.Mesh(focusGeo, focusMat);
  focus.visible = false;
  focus.renderOrder = 1;
  group.add(focus);

  const burstGeo = new THREE.PlaneGeometry(2, 2);
  geometries.push(focusGeo, burstGeo);
  materials.push(focusMat);
  const bursts = Array.from({ length: BURST_POOL }, () => {
    const b = burstMaterial();
    materials.push(b.material);
    const mesh = new THREE.Mesh(burstGeo, b.material);
    mesh.visible = false;
    mesh.renderOrder = 2;
    group.add(mesh);
    return { ...b, mesh, age: BURST_TIME };
  });
  let nextBurst = 0;

  function burst(position: THREE.Vector3, quaternion: THREE.Quaternion, radius: number, tint: THREE.Color, perfect: boolean) {
    const b = bursts[nextBurst];
    nextBurst = (nextBurst + 1) % BURST_POOL;
    b.age = 0;
    b.progress.value = 0;
    b.tint.value.copy(tint);
    b.perfect.value = perfect ? 1 : 0;
    b.mesh.position.copy(position);
    b.mesh.quaternion.copy(quaternion);
    b.mesh.scale.setScalar(radius * BURST_SPAN);
    b.mesh.visible = true;
    return b;
  }

  // ---------- specials ----------

  const specialShell = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.15 });
  specialShell.emissiveNode = vec3(0.6, 0.7, 0.8).mul(fresnel.mul(0.25));
  materials.push(specialShell);
  const specialMats = new Map<SpecialKind, { light: THREE.Material; disc: THREE.Material }>();
  const discGeo = new THREE.CircleGeometry(1, 48);
  geometries.push(discGeo);

  const specials = course.specials.map((sp) => {
    let mats = specialMats.get(sp.kind);
    if (!mats) {
      const light = new THREE.MeshBasicNodeMaterial();
      light.colorNode = vec4(color(SPECIAL_COLORS[sp.kind]).mul(sin(time.mul(4)).mul(0.6).add(3.2)), 1);
      mats = { light, disc: specialDisc(sp.kind) };
      materials.push(light, mats.disc);
      specialMats.set(sp.kind, mats);
    }
    const holder = new THREE.Group();
    holder.position.copy(sp.position);
    holder.quaternion.copy(basis(sp.normal));
    holder.scale.setScalar(sp.radius);
    for (const [slot, geometry] of assets.slots(sp.kind)) {
      const mesh = new THREE.Mesh(geometry, slot === "light" ? mats.light : specialShell);
      mesh.castShadow = slot !== "light";
      holder.add(mesh);
    }
    holder.add(new THREE.Mesh(discGeo, mats.disc));
    group.add(holder);
    return { holder, kind: sp.kind, base: holder.quaternion.clone(), used: false, anim: 0, tint: new THREE.Color(SPECIAL_COLORS[sp.kind]).multiplyScalar(5) };
  });

  const finish = gate ? createFinishGate(course, ground, assets) : null;
  if (finish) group.add(finish.group);

  function setRing(i: number, state: RingState) {
    const r = rings[i];
    const look = STATE_LOOK[state];
    r.state = state;
    looks[i].set(look.color.r, look.color.g, look.color.b, look.dim);
    fx[i].set(look.chase, 0, 0, 0);
    r.anim = -1;
    placeRing(i, 1, 0);
    if (state === "next") {
      focus.position.copy(r.position);
      focus.quaternion.copy(r.quaternion);
      focus.scale.setScalar(r.radius);
      focus.visible = true;
      appear.value = 0;
    } else if (focus.visible && focus.position.equals(r.position)) {
      focus.visible = false;
    }
    if (state === "passed") {
      r.anim = 0;
      burst(r.position, r.quaternion, r.radius, look.color, false);
    }
  }

  return {
    group,
    setRing,
    /** Upgrades the pass feedback of ring `i` (just passed) to a perfect pass. */
    perfect(i: number) {
      const r = rings[i];
      const b = bursts[(nextBurst + BURST_POOL - 1) % BURST_POOL];
      if (b.mesh.position.equals(r.position)) {
        b.perfect.value = 1;
        b.tint.value.set("#ffe066").multiplyScalar(5);
      }
      looks[i].set(b.tint.value.r, b.tint.value.g, b.tint.value.b, 0);
    },
    useSpecial(i: number) {
      const sp = specials[i];
      sp.used = true;
      sp.anim = 0;
      burst(sp.holder.position, sp.holder.quaternion, course.specials[i].radius, sp.tint, false);
    },
    reset() {
      for (let i = 0; i < count; i++) setRing(i, i === 0 ? "next" : "pending");
      for (const b of bursts) {
        b.age = BURST_TIME;
        b.mesh.visible = false;
      }
      specials.forEach((sp, i) => {
        sp.used = false;
        sp.holder.visible = true;
        sp.holder.quaternion.copy(sp.base);
        sp.holder.scale.setScalar(course.specials[i].radius);
      });
    },
    update(dt: number, t: number) {
      appear.value = Math.min(1, appear.value + dt * 3);
      for (let i = 0; i < count; i++) {
        const r = rings[i];
        if (r.anim < 0) continue;
        r.anim += dt;
        const k = Math.min(r.anim / PASS_TIME, 1);
        // Pop outwards, then spin closed and vanish.
        const pop = Math.min(k / 0.2, 1);
        const close = Math.max((k - 0.2) / 0.8, 0);
        placeRing(i, (1 + 0.12 * pop) * (1 - close * close), close * close * 2.5);
        fx[i].y = 1 - k;
        if (k >= 1) r.anim = -1;
      }
      for (const b of bursts) {
        if (b.age >= BURST_TIME) continue;
        b.age += dt;
        b.progress.value = Math.min(b.age / BURST_TIME, 1);
        if (b.age >= BURST_TIME) b.mesh.visible = false;
      }
      for (let i = 0; i < specials.length; i++) {
        const sp = specials[i];
        // Lift arrows must keep pointing up, so only boost and redirect spin.
        if (sp.kind !== "lift") sp.holder.rotateZ(dt * (sp.kind === "redirect" ? 0.9 : 0.4));
        if (!sp.used || !sp.holder.visible) continue;
        sp.anim += dt;
        const k = Math.min(sp.anim / 0.4, 1);
        sp.holder.scale.setScalar(course.specials[i].radius * (1 + k * 0.5) * (1 - k * k));
        if (k >= 1) sp.holder.visible = false;
      }
      finish?.update(t);
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const mat of materials) mat.dispose();
      for (const mesh of ringMeshes) mesh.dispose();
      finish?.dispose();
      assets.dispose();
    },
  };
}

function createFinishGate(course: Course, ground: (x: number, z: number) => number, assets: AssetLibrary) {
  const { position, tangent, right } = course.finish;
  const group = new THREE.Group();
  const span = 24;
  // Must match `blender/rings.py`: banner centre at z=0, pylon heads start 3.4 m below it.
  const headBottom = 3.4;
  const top = position.y + 14;

  const glow = uniform(1);
  const shellMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.1 });
  shellMat.emissiveNode = vec3(0.5, 0.55, 0.6).mul(normalView.z.abs().oneMinus().pow(3).mul(0.3));
  const bannerMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.7 });
  const lightMat = new THREE.MeshBasicNodeMaterial();
  lightMat.colorNode = vec4(color("#ffe28a").mul(glow), 1);
  const slotMats: Record<string, THREE.Material> = { shell: shellMat, banner: bannerMat, light: lightMat };

  const forward = tangent.clone().setY(0).normalize();
  const flatRight = right.clone().setY(0).normalize();
  const orientation = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(flatRight, new THREE.Vector3(0, 1, 0), forward.clone().negate()),
  );

  const head = new THREE.Group();
  head.position.copy(position).setY(top);
  head.quaternion.copy(orientation);
  for (const [slot, geometry] of assets.slots("gate_top")) {
    const mesh = new THREE.Mesh(geometry, slotMats[slot] ?? shellMat);
    mesh.castShadow = slot !== "light";
    head.add(mesh);
  }
  group.add(head);

  for (const side of [-1, 1]) {
    const base = position.clone().addScaledVector(flatRight, side * span);
    const bottom = ground(base.x, base.z) - 2;
    const leg = new THREE.Group();
    leg.position.set(base.x, bottom, base.z);
    leg.quaternion.copy(orientation);
    leg.scale.set(1, Math.max(top - headBottom - bottom, 1), 1);
    for (const [slot, geometry] of assets.slots("gate_leg")) {
      const mesh = new THREE.Mesh(geometry, slotMats[slot] ?? shellMat);
      mesh.castShadow = slot !== "light";
      leg.add(mesh);
    }
    group.add(leg);
  }

  return {
    group,
    update(t: number) {
      glow.value = 2.6 + Math.sin(t * 4) * 0.9;
    },
    dispose() {
      shellMat.dispose();
      bannerMat.dispose();
      lightMat.dispose();
    },
  };
}
