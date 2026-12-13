import * as T from "three/webgpu";
import {
  attribute,
  fract,
  atan,
  cameraWorldMatrix,
  color,
  cos,
  length,
  mix,
  modelScale,
  modelWorldMatrixInverse,
  mx_noise_float,
  normalView,
  positionView,
  positionGeometry,
  positionLocal,
  sin,
  smoothstep,
  time,
  uniform,
  uv,
  vec3,
  vec4,
} from "three/tsl";

function luminous() {
  return new T.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
  });
}

// The halo always faces the viewer, even when the glider passes under the crown.
// Keep depth testing so the wall still masks light from a spell on the far side.
export function plasma(violet: boolean) {
  const group = new T.Group();
  const hot = color(violet ? "#ee35ff" : "#ff9c29");
  const cold = color(violet ? "#6720ff" : "#ff3006");
  const core = new T.MeshBasicNodeMaterial({ fog: false });
  const edge = normalView.z.abs().oneMinus();
  core.colorNode = mix(vec3(3.5, 2.8, 2.2), hot.mul(3), smoothstep(0.28, 0.92, edge));
  group.add(new T.Mesh(new T.IcosahedronGeometry(1, 3), core));

  const m = luminous();
  m.positionNode = modelWorldMatrixInverse.mul(cameraWorldMatrix.mul(vec4(positionLocal.mul(modelScale), 0))).xyz;
  const p = uv().sub(0.5).mul(2);
  const r = length(p);
  const a = atan(p.y, p.x);
  const noise = mx_noise_float(vec3(p.mul(5), time.mul(0.76)));
  const fine = mx_noise_float(vec3(p.mul(23), time.mul(1.7)));
  const twist = a.add(noise.mul(0.24)).add(fine.mul(0.046)).add(r.mul(0.86));
  const pulse = sin(time.mul(3.6)).mul(0.08).add(1);
  const arc = r.add(noise.mul(0.045)).add(fine.mul(0.013)).sub(pulse.mul(0.285)).abs();
  const ring = smoothstep(0.026, 0.002, arc).mul(smoothstep(-0.6, 0.15, sin(a.mul(3).add(time))));
  // Twisting forks with a fine white filament inside a broad violet discharge.
  const arm = sin(twist.mul(5).sub(time.mul(1.3))).abs();
  const branch = sin(twist.mul(9).add(time).add(r.mul(5))).abs();
  const taper = smoothstep(0.96, 0.23, r).mul(smoothstep(-0.6, 0.35, noise.add(cos(a.mul(7).add(time)))));
  const forks = smoothstep(0.24, 0.008, arm)
    .add(smoothstep(0.085, 0, branch).mul(0.48))
    .mul(taper);
  const haze = smoothstep(1, 0.12, r).pow(3).mul(pulse);
  const sparks = smoothstep(0.58, 0.76, mx_noise_float(vec3(p.mul(47), time.mul(2)))).mul(
    smoothstep(0.89, 0.34, r),
  );
  m.colorNode = cold
    .mul(haze.mul(1.35).add(smoothstep(0.8, 0, arm).mul(taper)))
    .add(hot.mul(ring.mul(3).add(forks.mul(4)).add(haze.pow(2).mul(2))))
    .add(vec3(1, 0.75, 0.55).mul(forks.pow(3).add(sparks).mul(3)));
  group.add(new T.Mesh(new T.PlaneGeometry(violet ? 11 : 8, violet ? 11 : 8), m));
  return group;
}

// Local +Y points downstream. Width is measured at the glider's predicted lane.
export const breathRadius = 10;

const flameStrength = () => uniform(0);

export function fireStream() {
  const group = new T.Group();
  const strength = flameStrength();
  const radius = breathRadius;
  const inlet = 0.25;
  const outlet = 1.3375;
  const segments = 160;
  const geo = new T.CylinderGeometry(outlet * radius, inlet * radius, 1, 24, segments, true);
  const u = uv().y;
  const flow = vec3(positionGeometry.xz.div(radius).mul(1.55), u.mul(52).sub(time.mul(9)));
  const eddy = mx_noise_float(flow);
  const curls = mx_noise_float(flow.mul(2.85).add(eddy.mul(1.3)));
  const turbulence = eddy.mul(0.65).add(curls.mul(0.35));
  const core = new T.MeshBasicNodeMaterial({ fog: false, transparent: true, depthWrite: false });
  core.opacityNode = smoothstep(3, 24, positionView.z.negate()).mul(strength);
  const swell = turbulence.mul(0.22).add(0.93);
  core.positionNode = positionLocal.mul(vec3(swell, 1, swell));
  const grain = mx_noise_float(flow.mul(8).add(curls.mul(1.8)));
  const heat = turbulence.mul(0.89).add(grain.mul(0.24)).add(normalView.z.abs().mul(0.48));
  const fire = mix(color("#ff3904").mul(1.8), color("#ffb52b").mul(2), smoothstep(-0.1, 0.56, heat)).add(
    vec3(1.8, 1.9, 2.1).mul(smoothstep(0.49, 0.88, heat)),
  );
  core.colorNode = mix(color("#939dff").mul(4), fire, smoothstep(0.02, 0.29, u));
  group.add(new T.Mesh(geo, core));

  // Detached billows curl around the incandescent jet. Fade to sparse embers at the edges.
  const visibility = smoothstep(12, 78, positionView.z.negate()).mul(strength);
  const mantle = luminous();
  const billow = turbulence.mul(0.69).add(1.52);
  mantle.positionNode = positionLocal.mul(vec3(billow, 1, billow));
  const flame = turbulence.add(curls.mul(0.25)).add(grain.mul(0.35));
  mantle.colorNode = mix(color("#fd2500"), color("#ffad26").mul(2.6), smoothstep(0.06, 0.63, flame));
  mantle.opacityNode = smoothstep(-0.33, 0.37, flame).mul(0.72).mul(visibility);
  group.add(new T.Mesh(geo, mantle));

  // Two feathered sheets carry the glow beyond the 3D flame surface.
  const aura = luminous();
  const x = uv().x.sub(0.5).mul(2);
  const width = u.mul(outlet - inlet).add(inlet);
  aura.positionNode = positionLocal.mul(vec3(width, 1, 1));
  const wisps = mx_noise_float(vec3(x.mul(5), flow.z, time.mul(2)));
  const falloff = x.abs().add(wisps.mul(0.15));
  aura.colorNode = color("#ff520a").mul(smoothstep(1, 0.12, falloff).pow(3).mul(1.5));
  aura.opacityNode = visibility;
  const plane = new T.PlaneGeometry(radius * 7, 1);
  const glow = new T.Mesh(plane, aura);
  const cross = glow.clone();
  cross.rotation.y = Math.PI / 2;
  group.add(glow, cross);
  group.add(plume(strength));
  return { group, strength };
}

// Advect sheets of burning gas down the cone. Each sheet travels in world metres
// across the jet and in fractions of the current mouth-to-target length along it.
function plume(strength: ReturnType<typeof flameStrength>) {
  const geo = new T.BufferGeometry();
  const positions: number[] = [],
    seeds: number[] = [],
    indices: number[] = [];
  for (let i = 0; i < 240; i++) {
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      positions.push(x, y, 0);
      seeds.push(i / 240, i * 2.39996, (i * 0.61803) % 1);
    }
    const k = i * 4;
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute("seed", new T.Float32BufferAttribute(seeds, 3));
  geo.setIndex(indices);
  const m = luminous();
  const seed = attribute("seed", "vec3");
  const t = fract(seed.x.add(time.mul(seed.z.mul(0.09).add(0.18))));
  const angle = seed.y.add(t.mul(8));
  const spread = t.mul(t).mul(42).add(1);
  const distance = spread.mul(seed.z.mul(1.3).add(0.32));
  const center = vec3(cos(angle).mul(distance), t.sub(0.5), sin(angle).mul(distance));
  const size = spread.mul(seed.z.oneMinus().mul(1.6).add(0.42));
  const corner = cameraWorldMatrix.mul(vec4(positionLocal.mul(size), 0));
  m.positionNode = center.add(modelWorldMatrixInverse.mul(corner).xyz);
  const q = positionGeometry.xy;
  const swirl = vec3(q.mul(2.3), seed.y.add(time.mul(2.4)));
  const curl = mx_noise_float(swirl);
  const shred = mx_noise_float(swirl.mul(3).add(curl));
  const d = length(q).add(curl.mul(0.45)).add(shred.mul(0.17));
  const fire = mix(color("#fe2100"), color("#ff9b0a").mul(2.1), smoothstep(0.6, 0.15, d));
  m.colorNode = fire.add(color("#ffe673").mul(smoothstep(0.085, 0, d.sub(0.49).abs())));
  m.opacityNode = smoothstep(0.81, 0.35, d)
    .mul(smoothstep(1, 0.78, t))
    .mul(smoothstep(0.16, 0.32, t))
    .mul(strength)
    .mul(0.56)
    .mul(smoothstep(24, 95, positionView.z.negate()));
  const mesh = new T.Mesh(geo, m);
  mesh.frustumCulled = false;
  return mesh;
}

const up = new T.Vector3(0, 1, 0);
const axis = new T.Vector3();
export function span(stream: T.Group, source: T.Vector3, end: T.Vector3) {
  stream.visible = true;
  stream.position.lerpVectors(source, end, 0.5);
  stream.scale.y = Math.max(0.001, axis.subVectors(end, source).length());
  stream.quaternion.setFromUnitVectors(up, axis.normalize());
}

// A bowed front followed by spiralling ribbons of vapour. Local +Z points
// upstream, so the forward tips pass first and the streamers trail behind.
export function gale() {
  const group = new T.Group();
  const strength = uniform(0);
  const material = luminous();
  const u = uv().x;
  const v = uv().y;
  const grain = mx_noise_float(vec3(u.mul(11).add(time.mul(4)), v.mul(2), time));
  const edge = smoothstep(0, 0.48, v).mul(smoothstep(1, 0.52, v));
  const taper = smoothstep(0, 0.09, u).mul(smoothstep(1, 0.22, u));
  material.colorNode = mix(color("#308bff"), color("#c8ffff").mul(3), edge.mul(taper));
  material.opacityNode = edge.mul(taper).mul(strength).mul(grain.mul(0.45).add(0.72))
    .mul(smoothstep(2, 24, positionView.z.negate()));
  const vertices = [], coords = [], indices = [];
  for (let i = 0; i < 42; i++) {
    const base = vertices.length / 3;
    const seed = (i * 0.618034) % 1;
    for (let j = 0; j <= 36; j++) {
      const t = j / 36;
      const theta = i * 2.39996 + t * (1.8 + seed * 3.5);
      const radius = 0.3 + seed * 0.7 + t * 0.32;
      for (const side of [-1, 1]) {
        const r = radius + side * (i % 4 ? 0.026 : 0.12);
        vertices.push(Math.cos(theta) * r, Math.sin(theta) * r, seed * 0.38 + t * (1.6 + seed * 2));
        coords.push(t, (side + 1) / 2);
      }
      const k = base + j * 2;
      if (j < 36) indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(coords, 2));
  geo.setIndex(indices);
  group.add(new T.Mesh(geo, material));
  return { group, strength };
}

// Detached condensation streams off the shoulders during the fastest part
// of the dive. Keep this separate from the dragon's collision meshes.
export function slipstream() {
  const strength = uniform(0);
  const mat = luminous();
  const along = uv().y;
  const azimuth = positionGeometry.xy.normalize();
  const vapour = mx_noise_float(vec3(azimuth.mul(8), along.mul(4).add(time.mul(6))));
  const streak = mx_noise_float(vec3(azimuth.mul(41), along.add(time)));
  const mist = smoothstep(-0.35, 0.5, vapour.add(streak.mul(0.36)));
  const envelope = smoothstep(0, 0.72, along).mul(smoothstep(1, 0.88, along));
  mat.colorNode = mix(color("#996aff"), color("#fff0df").mul(2), mist);
  mat.opacityNode = envelope.mul(mist).mul(strength).mul(0.54).mul(smoothstep(3, 42, positionView.z.negate()));
  const geometry = new T.CylinderGeometry(11, 92, 115, 96, 1, true);
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, 0, -26);
  return { mesh: new T.Mesh(geometry, mat), strength };
}

// Billboards follow the bones, with hot inner wisps and a softer outer corona.
// Use the absolute scale because the left wing is mirrored.
export function dragonAura() {
  const m = luminous();
  const strength = uniform(1);
  m.positionNode = modelWorldMatrixInverse.mul(cameraWorldMatrix.mul(vec4(positionLocal.mul(modelScale.abs()), 0))).xyz;
  const p = uv().sub(0.5).mul(2);
  const flow = vec3(p.x.mul(3), p.y.mul(2).sub(time.mul(1.5)), time.mul(0.54));
  const curl = mx_noise_float(flow);
  const flame = mx_noise_float(flow.mul(2.7).add(curl));
  const r = length(p).add(curl.mul(0.13)).add(flame.mul(0.065));
  const halo = smoothstep(1, 0.05, r).pow(2);
  const filaments = smoothstep(0.22, 0.57, flame.add(curl.mul(0.5)));
  m.colorNode = mix(color("#b416ff"), color("#ff4817").mul(2), smoothstep(0.86, 0.24, r));
  m.opacityNode = halo.mul(filaments.mul(0.75).add(0.43)).mul(strength)
    .mul(smoothstep(22, 100, positionView.z.negate()));
  const geo = new T.PlaneGeometry(2, 2);
  function attach(parent: T.Group, x: number, y: number, z: number, radius: number) {
    const glow = new T.Mesh(geo, m);
    glow.name = "dragon-aura";
    glow.position.set(x, y, z);
    glow.scale.setScalar(radius);
    glow.raycast = () => {};
    parent.add(glow);
  }
  return { attach, strength };
}
