import * as THREE from "three/webgpu";
import {
  abs,
  attribute,
  cameraPosition,
  clamp,
  color,
  cross,
  fract,
  length,
  max,
  mix,
  normalize,
  positionGeometry,
  smoothstep,
  time,
  uniform,
  uv,
  varying,
  vec3,
  vec4,
} from "three/tsl";
import type { Course } from "./course";

/** Chevron spacing along the course, metres. */
const SPACING = 7;
/** How far past the target ring the guide fades out, metres. */
const LOOKAHEAD = 150;
/** Over this many metres the guide eases from the glider onto the course line. */
const MERGE = 70;
/** Ribbon width as a fraction of camera distance, so it keeps a constant on-screen size (phones included). */
const ANGULAR_WIDTH = 0.02;
/**
 * The ribbon runs this far below the racing line and rises into the target ring's centre. On the line itself
 * the glider and canopy would hide it from the chase camera.
 */
const DROP = 3.5;

/**
 * Racing-line guide: chevrons along the course spline from the glider to the next ring, brightest at the
 * ring and fading beyond it. The ribbon is built once per course; each frame only writes four uniforms,
 * and the vertex shader billboards it towards the camera and bends its start onto the glider.
 */
export function createGuide(course: Course) {
  const { samples, distances } = course;
  const n = samples.length;
  const positions = new Float32Array(n * 6);
  const tangents = new Float32Array(n * 6);
  const uvs = new Float32Array(n * 4);
  const index: number[] = [];
  const t = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const p = samples[i];
    t.subVectors(samples[Math.min(i + 1, n - 1)], samples[Math.max(i - 1, 0)]).normalize();
    positions.set([p.x, p.y, p.z, p.x, p.y, p.z], i * 6);
    tangents.set([t.x, t.y, t.z, t.x, t.y, t.z], i * 6);
    uvs.set([distances[i], 0, distances[i], 1], i * 4);
    if (i < n - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("pathTangent", new THREE.BufferAttribute(tangents, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(index);

  const head = uniform(0);
  const target = uniform(0);
  const offset = uniform(new THREE.Vector3());
  const opacity = uniform(0);

  const along = uv().x;
  const side = uv().y.mul(2).sub(1);
  const merge = smoothstep(head, head.add(MERGE), along);
  const drop = smoothstep(0, 45, abs(along.sub(target))).mul(DROP);
  const centre = positionGeometry.add(offset.mul(merge.oneMinus())).sub(vec3(0, drop, 0));
  const toCamera = cameraPosition.sub(centre);
  const distance = length(toCamera);
  const width = clamp(distance.mul(ANGULAR_WIDTH), 0.5, 6);
  const across = normalize(cross(attribute("pathTangent", "vec3"), toCamera));

  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  material.fog = false;
  material.positionNode = centre.add(across.mul(side.mul(width)));

  const v = abs(side);
  const vDistance = varying(distance);
  // Chevrons point along the course and flow towards the ring. The skew is in metres, so their shape holds
  // as the ribbon widens with distance.
  const phase = fract(along.sub(v.mul(varying(width)).mul(0.9)).div(SPACING).sub(time.mul(1.4)));
  const band = smoothstep(0, 0.04, phase).mul(smoothstep(0.42, 0.36, phase)).mul(smoothstep(1, 0.85, v));
  const core = smoothstep(0.08, 0.12, phase).mul(smoothstep(0.3, 0.26, phase)).mul(smoothstep(0.62, 0.5, v));
  // Far away the chevrons would alias, so they melt into a soft line.
  const far = smoothstep(90, 220, vDistance);
  const line = smoothstep(1, 0.2, v).mul(0.45);
  const shape = mix(max(band.mul(0.7), core), line, far);
  const coreMix = mix(core, line, far);

  const fadeIn = smoothstep(head.add(8), head.add(26), along);
  const fadeOut = smoothstep(target.add(LOOKAHEAD), target, along);
  const ramp = mix(0.4, 1, smoothstep(head, target, along));
  const alpha = shape.mul(fadeIn).mul(fadeOut).mul(ramp).mul(smoothstep(520, 300, vDistance)).mul(opacity);
  // A dark halo around a pale core keeps it legible on bright haze and on a black sky.
  material.colorNode = vec4(mix(color("#0b1d33"), color("#eafaff").mul(1.4), coreMix), alpha.mul(0.9));

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;

  const seg = new THREE.Vector3();
  const rel = new THREE.Vector3();

  return {
    mesh,
    /**
     * `progress` is the glider's nearest course sample and `nextRing` the index of the ring to fly next. Rings
     * already behind the glider are skipped ahead of the game marking them missed, so the guide reroutes at once.
     */
    update(dt: number, position: THREE.Vector3, progress: number, nextRing: number, visible: boolean) {
      opacity.value += ((visible ? 1 : 0) - opacity.value) * Math.min(1, dt * 4);
      if (opacity.value < 0.002) {
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      const i = Math.min(progress, n - 2);
      seg.subVectors(samples[i + 1], samples[i]);
      rel.subVectors(position, samples[i]);
      const k = THREE.MathUtils.clamp(rel.dot(seg) / Math.max(seg.lengthSq(), 1e-6), 0, 1);
      const at = distances[i] + (distances[i + 1] - distances[i]) * k;
      head.value = at;
      offset.value.copy(rel).addScaledVector(seg, -k);

      let ring = nextRing;
      while (ring < course.rings.length && distances[course.rings[ring].sample] < at + 4) ring++;
      target.value = ring < course.rings.length ? distances[course.rings[ring].sample] : course.length;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
