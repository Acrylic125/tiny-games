import * as T from "three/webgpu";
import {
  attribute, color, length, mix, mx_noise_float, normalView, positionLocal, positionWorld,
  smoothstep, time, uv, vec3,
} from "three/tsl";
import { instanced, rng } from "../level";
import type { World } from "../world";
import { aura } from "./chained-city";

const V = T.Vector3;
const tau = Math.PI * 2;

// Long currents advect cooler rafts of basalt over a much hotter liquid bed.
export function lavaSurface(lake = false) {
  const mat = new T.MeshBasicNodeMaterial();
  if (lake) {
    const swell = mx_noise_float(vec3(positionLocal.xy.mul(0.19), time.mul(0.55)));
    mat.positionNode = positionLocal.add(vec3(0, 0, swell.mul(0.54)));
  }
  const p = positionWorld.mul(lake ? 0.52 : 1);
  const flow = vec3(p.x.mul(0.075), time.mul(0.085), p.z.mul(0.069).add(time.mul(0.21)));
  const curl = mx_noise_float(flow);
  const streak = mx_noise_float(flow.mul(vec3(3.8, 1, 1.7)).add(curl.mul(1.5)));
  const grit = mx_noise_float(p.mul(vec3(1.7, 0.3, 0.86)).add(streak).add(vec3(0, 0, time)));
  const flecks = mx_noise_float(p.mul(vec3(0.72, 0.26, 1.16)).add(curl).add(vec3(0, 0, time.mul(0.36))));
  const temperature = curl.add(streak.mul(0.44)).add(grit.mul(0.12)).add(flecks.mul(0.23));
  const skin = mix(color("#160e1d"), color("#632032"), grit.mul(0.53).add(0.42));
  const liquid = mix(color("#981b0e"), color("#ff861e").mul(1.22), smoothstep(-0.18, 0.54, temperature));
  mat.colorNode = mix(skin, liquid, smoothstep(-0.22, -0.07, temperature))
    .add(color("#ffce4a").mul(smoothstep(0.53, 0.97, temperature)));
  return mat;
}

// Dark rafts break the surface and catch a thin line of light at the waterline.
export function slag(world: World, surface: T.Vector3) {
  const random = rng(731);
  const rock = new T.MeshBasicNodeMaterial();
  const edge = positionWorld.y.sub(surface.y);
  const cracks = mx_noise_float(positionWorld.mul(1.83));
  rock.colorNode = mix(color("#1c1125"), color("#562638"), cracks.mul(0.55).add(0.38))
    .add(color("#ff6013").mul(smoothstep(0.33, 0, edge.add(cracks.mul(0.15)))));
  const rafts = Array.from({ length: 68 }, () => {
    const x = (random() - 0.5) * 158;
    const z = (random() - 0.5) * 163;
    const size = 0.6 + random() ** 2 * 4.8;
    return {
      position: surface.clone().add(new V(x, -0.13, z)),
      scale: new V(size, size * 0.22, size * 1.52),
      rotation: new T.Euler(0.07, random() * tau, -0.05),
    };
  });
  instanced(world, new T.DodecahedronGeometry(), rock, rafts).castShadow = false;
}

// The brittle skin and the furnace underneath share a moving fracture field.
function magma(core = false) {
  const mat = new T.MeshBasicNodeMaterial();
  const p = core ? positionLocal : positionWorld;
  const drift = vec3(time.mul(0.09), time.mul(0.16), time.mul(-0.05));
  const eddy = mx_noise_float(p.mul(0.12).add(drift));
  const grit = mx_noise_float(p.mul(1.45).sub(drift).add(eddy));
  const plates = mx_noise_float(p.mul(0.064).add(eddy.mul(0.31)).sub(drift.mul(0.38)));
  const shards = mx_noise_float(p.mul(0.39).add(eddy.mul(0.67)).add(drift));
  const fault = plates.add(grit.mul(0.081)).add(shards.mul(0.24)).abs();
  const heat = smoothstep(core ? 0.32 : 0.16, 0.015, fault);
  const ash = mix(color("#110d23"), color("#562137"), grit.mul(0.5).add(0.43));
  const melt = mix(color("#bc1430"), color("#ff5109").mul(1.5), heat.pow(3));
  mat.colorNode = mix(ash, melt, heat)
    .add(color("#ffe990").mul(smoothstep(0.032, 0.002, fault)).mul(core ? 2.6 : 1.4))
    .add(color("#ff5924").mul(normalView.z.abs().oneMinus().pow(4)).mul(core ? 2 : 0.035));
  return mat;
}

// Local +Y runs downstream, including for inverted falls. Carry the ridges
// through the silhouette so rotation and changing jet length don't slide the skin.
export function torrent(fall = false, segment?: T.Node<"vec2">) {
  const mat = new T.MeshBasicNodeMaterial();
  // Keep the texture and taper anchored to the whole path as the tail moves downstream.
  const along = segment ? mix(segment.x, segment.y, uv().y) : uv().y;
  const stream = vec3(positionLocal.xz.mul(2.4), along.mul(7).sub(time.mul(segment ? 7 / transit : 3.8)));
  const rolling = mx_noise_float(stream);
  const ripple = mx_noise_float(stream.mul(3.9).add(rolling));
  let width = rolling.mul(0.28).add(ripple.mul(0.1)).add(1);
  if (segment) {
    const behind = along.sub(segment.x).add(rolling.mul(0.055));
    const pinch = smoothstep(0, 0.32, behind.add(ripple.mul(0.09)));
    const toTip = segment.y.sub(along).add(rolling.mul(0.065));
    const nose = smoothstep(0, 0.12, toTip).sqrt();
    width = width.mul(nose).mul(along.mul(-0.6).add(1)).mul(mix(1, pinch, smoothstep(0, 0.09, segment.x)));
  }
  const surface = positionLocal.mul(vec3(width, 1, width));
  mat.positionNode = fall ? surface.add(vec3(0, 0, uv().y.oneMinus().pow(12).mul(4))) : surface;
  const heat = rolling.mul(0.56).add(ripple.mul(0.23)).add(along.oneMinus().mul(0.26)).add(0.41);
  const hot = mix(color("#ff5108"), color("#ffda69").mul(1.95), smoothstep(0.57, 1.04, heat));
  if (fall) {
    const strands = mx_noise_float(stream.mul(vec3(5, 5, 0.47)).add(rolling.mul(0.36)));
    const melt = rolling.mul(0.41).add(strands.mul(0.64)).add(ripple.mul(0.19));
    mat.colorNode = mix(color("#971306"), color("#ff660a"), smoothstep(-0.62, 0.35, melt))
      .add(color("#ffb32e").mul(smoothstep(0.24, 0.87, melt)));
    return mat;
  }
  mat.colorNode = mix(color("#730e23"), hot, smoothstep(0.05, 0.5, heat))
    .add(color("#ff701c").mul(normalView.z.abs().oneMinus().pow(3)).mul(0.65));
  return mat;
}

const ventRate = 2.4;
const period = tau / ventRate;
const windDown = 0.58;
const opening = Math.asin(-0.7);
const transit = (Math.asin(0.4) - opening) / ventRate;
const duration = (Math.PI - Math.asin(0.4) - opening) / ventRate;

// The first and last parcels of lava take the same time to cross the tunnel.
export function ventFlow(t: number, offset: number, segment: T.Vector2) {
  const age = T.MathUtils.euclideanModulo(t * ventRate + offset - opening, tau) / ventRate;
  const elapsed = age - duration;
  segment.set(T.MathUtils.clamp(elapsed / transit, 0, 1), Math.min(age / transit, 1));
  // Keep negative times during the pressure drop so runoff overlaps the live jet.
  return elapsed;
}

export function ventPressure(elapsed: number) {
  return 1 - T.MathUtils.smoothstep(elapsed, -windDown, transit);
}

// The pressurised spray and the slower runoff share one draw per vent.
export function spatter(world: World, count: number, span: number) {
  const random = rng(913);
  const drops = Array.from({ length: count }, () => ({
    phase: random(), angle: random() * tau, radius: 0.08 + random() ** 2 * 0.38,
    spread: 2 + random() * 7, speed: 0.7 + random() * 0.6,
  }));
  // Some beads form under the live stream, others cling to the tail before
  // breaking free. The nozzle keeps dripping after the last parcel has passed.
  const runoff = Array.from({ length: 72 }, (_, i) => {
    const along = i < 56 ? T.MathUtils.lerp(8, span - 12, (i + random()) / 56) : 8;
    const delay = i < 56 ? transit * along / span - windDown + random() * 0.56 : random() * 0.83;
    const hang = 0.11 + random() * 0.26;
    const angle = random() * tau;
    const r = (0.56 + random() * 0.38) * (5 - 3 * along / span);
    return {
      delay, hang, along, lateral: r * Math.cos(angle), z: r * Math.sin(angle),
      radius: 0.16 + random() ** 2 * 0.84, speed: 2 + random() * 8, life: 0.57 + random() * 0.46,
    };
  });
  const material = new T.MeshBasicNodeMaterial();
  material.colorNode = mix(color("#b92a09"), color("#ffac35").mul(2.4), normalView.z.abs());
  const mesh = world.add(new T.InstancedMesh(new T.SphereGeometry(1, 8, 6), material, count + runoff.length));
  mesh.name = "vent-spatter";
  mesh.frustumCulled = mesh.castShadow = false;
  const drop = new T.Object3D();
  const forward = new V(0, 0, 1), velocity = new V();
  return (t: number, source: T.Vector3, dir: T.Vector3, segment: T.Vector2, elapsed: number) => {
    mesh.count = 0;
    const sprayScale = T.MathUtils.smoothstep((segment.y - segment.x) * span, 0, 18)
      * ventPressure(elapsed);
    if (sprayScale > 0) for (const d of drops) {
      const u = (d.phase + t * d.speed) % 1;
      if (u < segment.x || u > segment.y) continue;
      const r = 4.3 + d.spread * u;
      const lateral = Math.cos(d.angle) * r;
      drop.position.copy(source).addScaledVector(dir, span * u);
      drop.position.x -= dir.y * lateral;
      drop.position.y += dir.x * lateral - 7 * u * u;
      drop.position.z += Math.sin(d.angle) * r;
      const size = d.radius * Math.sin(Math.PI * u) * sprayScale;
      drop.scale.set(size, size, size * 2.8);
      drop.lookAt(drop.position.x + dir.x * span, drop.position.y + dir.y * span - 14 * u, drop.position.z);
      drop.updateMatrix();
      mesh.setMatrixAt(mesh.count++, drop.matrix);
    }
    for (const d of runoff) {
      // Late nozzle drips can outlive the pause between bursts.
      const forming = T.MathUtils.euclideanModulo(elapsed - d.delay, period);
      if (forming >= d.hang + d.life) continue;
      const growth = T.MathUtils.smoothstep(forming, 0, d.hang);
      const age = Math.max(0, forming - d.hang);
      drop.position.copy(source).addScaledVector(dir, d.along + d.speed * age);
      drop.position.x -= dir.y * d.lateral;
      drop.position.z += d.z;
      // Draw a pendant strand down from the underside before gravity takes over.
      drop.position.y -= Math.abs(dir.x) * (Math.abs(d.lateral) + d.radius * growth) + 32 * age * age;
      velocity.copy(dir).multiplyScalar(d.speed * T.MathUtils.smoothstep(age, 0, 0.12));
      velocity.y -= 4 + 64 * age;
      const stretch = 1 + growth + Math.min(1.4, age * 3);
      const size = d.radius * growth * (1 - T.MathUtils.smoothstep(age / d.life, 0.36, 1));
      const width = size / Math.sqrt(stretch);
      drop.scale.set(width, width, size * stretch);
      drop.quaternion.setFromUnitVectors(forward, velocity.normalize());
      drop.updateMatrix();
      mesh.setMatrixAt(mesh.count++, drop.matrix);
    }
    mesh.visible = mesh.count > 0;
    mesh.instanceMatrix.needsUpdate = mesh.visible;
  };
}

// A suspended, fractured sun above the far shore, circled by streams of slag.
export function furnace(world: World, center: T.Vector3) {
  const random = rng(317);
  const origin = center;
  const sun = world.add(new T.Mesh(new T.IcosahedronGeometry(14, 5), magma(true)));
  sun.position.copy(origin);
  sun.scale.setScalar(3.8);
  sun.castShadow = false;
  const corona = aura(world, "#ff471d", 195);
  corona.position.copy(origin).z += 1;
  const orbit = world.add(new T.Group());
  orbit.position.copy(origin);
  orbit.scale.setScalar(3.8);
  orbit.rotation.set(0.83, 0.18, -0.39, "ZXY");
  const cinders = Array.from({ length: 210 }, (_, i) => {
    const a = tau * i / 210;
    const r = 20 + 10 * random() + 2 * Math.sin(3 * a);
    const size = 0.12 + random() ** 5 * 2.1;
    return {
      position: new V(Math.cos(a) * r, Math.sin(a) * r, random() * 4 - 2),
      scale: new V(size, size * 1.7, size * 0.84),
      rotation: new T.Euler(a, a * 4, a),
    };
  });
  const debris = instanced(world, new T.DodecahedronGeometry(), magma(), cinders);
  orbit.add(debris);
  const filament = new T.MeshBasicNodeMaterial({ color: new T.Color("#ff9a36").multiplyScalar(3) });
  for (const r of [19, 26, 28]) {
    const arc = new T.Mesh(new T.TorusGeometry(r, r === 26 ? 0.13 : 0.055, 5, 112, 4.9), filament);
    arc.rotation.set(0.09 * Math.sin(r), 0.14 * Math.cos(r), r * 2);
    orbit.add(arc);
  }
  // A low, drifting layer of illuminated vapour at the lake surface.
  const mist = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending });
  const cloud = mx_noise_float(positionWorld.mul(vec3(0.05, 0.19, 0.05)).sub(vec3(time.mul(0.19), time.mul(0.21), 0)));
  mist.colorNode = mix(color("#b41649"), color("#ff711d"), cloud.add(0.42));
  mist.opacityNode = smoothstep(0.5, 0.12, length(uv().sub(0.5))).mul(cloud.add(0.52)).mul(0.61);
  const veil = new T.PlaneGeometry(185, 42);
  for (let i = -2; i <= 2; i++) {
    const bank = world.add(new T.Mesh(veil, mist));
    bank.position.set(0, center.y - 32, center.z + i * 33);
    bank.castShadow = false;
  }
  return (t: number) => {
    sun.rotation.y = t * 0.17;
    sun.position.y = origin.y + Math.sin(t * 0.85) * 1.6;
    orbit.rotation.z = -0.39 + Math.sin(t * 0.34) * 0.18;
    debris.rotation.z = t * 0.19;
    corona.scale.setScalar(1 + Math.sin(t * 1.7) * 0.08);
  };
}

// Basalt spires split open to reveal cooling, translucent-looking blades.
export function fireglass(world: World, beds: { position: T.Vector3; normal: T.Vector3; size: number }[]) {
  const random = rng(457);
  const glass = new T.MeshStandardNodeMaterial({ roughness: 0.21, metalness: 0.34, flatShading: true });
  const facet = normalView.z.abs().oneMinus().pow(3);
  const grain = mx_noise_float(positionWorld.mul(vec3(0.6, 0.12, 0.6)));
  const tip = smoothstep(-0.46, 0.83, attribute("position", "vec3").y.add(grain.mul(0.21)));
  glass.colorNode = mix(color("#190f32"), color("#ff3240"), tip);
  glass.emissiveNode = color("#fc142a").mul(tip.pow(2)).mul(0.72)
    .add(color("#ffad36").mul(facet.add(tip.pow(6))).mul(tip));
  const blades = beds.flatMap(({ position, normal, size }) => Array.from({ length: 11 }, (_, i) => {
    const a = i * 2.4;
    const h = size * (1 - i / 16) * (9 + random() * 10);
    const spread = i * 0.085;
    const direction = new V(Math.sin(a) * spread, 1, Math.cos(a) * spread).normalize();
    direction.applyQuaternion(new T.Quaternion().setFromUnitVectors(new V(0, 1, 0), normal));
    const rotation = new T.Euler().setFromQuaternion(new T.Quaternion().setFromUnitVectors(new V(0, 1, 0), direction));
    return {
      position: position.clone().addScaledVector(direction, h * 0.46),
      rotation,
      scale: new V(h * 0.16, h * 0.74, h * 0.13),
    };
  }));
  const crystal = new T.OctahedronGeometry();
  instanced(world, crystal, glass, blades);
}
