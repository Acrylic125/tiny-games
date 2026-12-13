import * as T from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  length,
  positionLocal,
  vertexColor,
  normalView,
  uv,
  sin,
  color,
  mix,
  mx_noise_float,
  positionWorld,
  smoothstep,
  time,
  vec3,
} from "three/tsl";
import { underworldCourse } from "../courses";
import { model, models, rng, type LevelDef, type LevelRuntime } from "../level";
import type { World } from "../world";
import { strata, aura, city, riftEye } from "./chained-city";
import { buildChase, lift } from "./lava-worm";

const V = T.Vector3;
const tau = Math.PI * 2;
const { smoothstep: ease, lerp } = T.MathUtils;
const offsets = [0, 0, 12, -12, 0, 0, 0, 0, -13, 13, -13, 13, -13, 13, 0, -9, 10, 0, 0, 0, 0];
const startZ = 1000;
const chamber = (d: number) => ease(d, 405, 530) * (1 - ease(d, 675, 780));
const width = (d: number) => 40 + chamber(d) * 58 + ease(d, 1580, 1700) * 50;
const height = (d: number) => 120 - d / 10 + lift * ease(d, 540, 675);

export const underworld: LevelDef = {
  ...underworldCourse,
  models: "/games/glide/underworld.glb",
  quota: 11,
  par: 82,
  course: {
    startY: 120,
    slope: 10,
    nodes: offsets.map((x, i) => ({
      x,
      z: startZ - 100 * i,
      rise: i === 6 ? lift : 0,
      ring: i > 0 && i < 20 && i !== 6 && i !== 7,
    })),
  },
  sky: {
    panorama: { url: "/games/glide/storm-eye.webp", elevation: 0.327, width: 1.98, pupilRadius: 0.086 },
    top: "#080619",
    horizon: "#825165",
    fog: "#1c2439",
    fogNear: 74,
    fogFar: 864,
    sun: { direction: [-0.6, 0.7, 0.45], color: "#ffd4ae", intensity: 2.4, disc: 0 },
    hemi: { sky: "#c4bcff", ground: "#a66091", intensity: 1.72 },
    rim: { color: "#a697f6", strength: 0.081 },

    stars: true,
    mist: { height: -142, falloff: 44, density: 0.007 },
  },
  particles: { count: 830, size: 0.15, color: "#ff9f4b", drift: [0.6, 2.3, 0.4], wobble: 1.5 },
  terrain: { size: 3584, cell: 8, clearance: 40, height: () => -260, paint: (_h, _s, _x, _z, c) => c.setHex(0x210f27) },
  showcase: { center: [0, -44 + lift, -1230], radius: 287, height: -4, sweep: 0.17 },
  build,
};

type Batch = Parameters<typeof models>[2];

function glow(hex: number, strength = 2) {
  return new T.MeshBasicNodeMaterial({ color: new T.Color(hex).multiplyScalar(strength) });
}

async function build(world: World, panorama?: T.Texture): Promise<LevelRuntime> {
  const random = rng(745);
  const ribs: Batch = [],
    rocks: Batch = [],
    fissures: Batch = [];
  const vertices: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const sides = 72;
  const radial = (d: number, a: number, r: number) =>
    new V(r * Math.cos(a), height(d) + r * 0.85 * Math.sin(a), startZ - d);
  for (let d = -40; d <= 1700; d += 4) {
    const mineral = ease(d, 380, 530),
      night = ease(d, 1150, 1430);
    const r = width(d);
    for (let i = 0; i < sides; i++) {
      const a = (tau * i) / sides;
      const sinew = Math.sin(12 * a + 0.037 * d + Math.sin(0.083 * d + 3 * a) * 2);
      const muscle = Math.sin(5 * a - 0.061 * d + Math.cos(7 * a + 0.04 * d));
      const fold = 2 * sinew + 3 * muscle + 2.8 * Math.sin(0.21 * d + Math.sin(3 * a));
      const radius = r + 4 + fold + mineral * random() * 6;
      vertices.push(...radial(d, a, radius).toArray());
      const tissue = new T.Color(0x351432).lerp(new T.Color(0xa83e50), 0.48 + 0.34 * muscle + 0.17 * sinew);
      tissue.lerp(new T.Color(0x44314b), mineral).lerp(new T.Color(0x111934), night);
      colors.push(...tissue.multiplyScalar(0.65 + 0.32 * muscle + 0.24 * random()).toArray());
      const k = vertices.length / 3 - 1,
        next = k + 1 - (i === sides - 1 ? sides : 0);
      if (d > -40) indices.push(k - sides, next - sides, k, k, next - sides, next);
    }
    if (d >= 456 && d % 8 === 0) {
      for (let j = 0; j < 3; j++) {
        const a = ((j + random()) * tau) / 3;
        const scale = 4 + random() * 7;
        const rotation = new T.Euler(0, 0, a + Math.PI / 2);
        rocks.push({ position: radial(d, a, r + 6), rotation, scale: new V(scale, 9 + random() * 10, scale * 1.4) });
        if (random() < 0.22 && d < 1370)
          fissures.push({ position: radial(d, a, r - 4), rotation, scale: new V(4, 3, 6) });
      }
    }
    await world.slice();
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const lining = new T.MeshStandardNodeMaterial({ roughness: 0.5, side: T.DoubleSide });
  const p = positionWorld;
  const grain = mx_noise_float(p.mul(vec3(0.46, 0.56, 0.22)));
  const veins = mx_noise_float(p.mul(vec3(0.17, 0.16, 0.06)).add(grain.mul(0.24))).abs();
  const seam = smoothstep(0.046, 0.002, veins);
  const organic = smoothstep(495, 605, p.z);
  const pulse = sin(p.z.mul(0.064).add(time.mul(2.2)))
    .mul(0.38)
    .add(0.57);
  lining.colorNode = vertexColor().rgb.mul(grain.mul(0.56).add(0.84));
  lining.emissiveNode = color("#ff2441")
    .mul(seam.mul(organic).mul(pulse).mul(0.36))
    .add(vertexColor().rgb.mul(0.18))
    .add(color("#60498d").mul(normalView.z.abs().oneMinus().pow(4)).mul(0.31));
  world.add(new T.Mesh(geo, lining)).castShadow = false;
  // Uneven vertebrae and braided vessels enclose the first chamber.
  for (let i = 0; i < 15; i++) {
    const d = i * 29 + 8;
    const k = 0.93 + 0.1 * random();
    ribs.push({
      position: new V(0, height(d), startZ - d),
      rotation: new T.Euler(0.07, 0, 0.31 * Math.sin(i * 0.67)),
      scale: new V(k, k, 1.3),
    });
  }
  models(world, "cage", ribs);
  const roots: T.BufferGeometry[] = [];
  const capillaries: T.BufferGeometry[] = [];
  for (let i = 0; i < 49; i++) {
    const phase = random() * tau;
    const start = random() * 390 - 40;
    const trail = Array.from({ length: 25 }, (_, j) => {
      const d = start + j * 5;
      const a = phase + 0.18 * Math.sin(d * 0.044 + i) + 0.38 * Math.sin(d * 0.021 + phase);
      return radial(d, a, width(d) - 3 + 1.7 * Math.sin(i + j * 0.6));
    });
    const path = new T.CatmullRomCurve3(trail);
    roots.push(new T.TubeGeometry(path, 48, 0.38 + 1.36 * random(), 7));
    if (i % 3 === 0) {
      trail.forEach((v, j) => {
        v.y = lerp(v.y, height(start + j * 5), 0.046);
        v.x *= 0.954;
      });
      capillaries.push(new T.TubeGeometry(new T.CatmullRomCurve3(trail), 48, 0.17, 5));
    }
  }
  for (const [batch, material] of [
    [roots, world.mat(0x591332, { roughness: 0.24 })],
    [capillaries, glow(0xff2846, 1.65)],
  ] as const) {
    world.add(new T.Mesh(mergeGeometries(batch), material));
    batch.forEach((g) => g.dispose());
  }
  const stone = strata();
  models(world, "escarpment", rocks, { basalt: stone });
  models(world, "caldera", fissures, { basalt: stone });
  const throat = model(world, "maw");
  throat.position.set(0, 120, startZ + 1);
  throat.rotation.y = Math.PI;
  // The portal uses the open ring of teeth. Discard its centre so flight can pass through.
  for (const mesh of throat.children) {
    if (!(mesh instanceof T.Mesh)) continue;
    const mat = mesh.material.clone();
    mat.transparent = false;
    mat.alphaTest = 0.5;
    mat.opacityNode = smoothstep(0.52, 0.56, length(positionLocal.xy));
    mesh.material = mat;
  }
  const flame = new T.MeshBasicNodeMaterial({
    transparent: true,
    side: T.DoubleSide,
    blending: T.AdditiveBlending,
    depthWrite: false,
  });
  const flow = mx_noise_float(vec3(p.x.add(p.z).mul(0.7), uv().y.mul(4).sub(time.mul(5)), p.y.mul(0.6)));
  const heat = flow.mul(0.46).add(uv().y.oneMinus().mul(0.56)).add(0.39);
  flame.colorNode = mix(color("#ff2708"), color("#ffca4d"), smoothstep(0.24, 0.95, heat)).mul(2.1);
  flame.opacityNode = smoothstep(0.08, 0.48, heat);
  const vents = [0, 0, Math.PI / 2, Math.PI * 1.5, Math.PI, 0, Math.PI / 2].map((a, i) => {
    const d = [95, 200, 250, 300, 365, 420, 465][i];
    const dir = new V(Math.cos(a), Math.sin(a), 0);
    // Offset each chord above, below or beside the racing line. The flame crosses
    // the entire chamber, but there is always a clear route through the ring.
    const vertical = Math.abs(dir.y) > 0.5;
    const offset = [12, -12, 13, 12, 12, -12, -13][i];
    const axis = new V(vertical ? offset : 0, height(d) + (vertical ? 0 : offset), startZ - d);
    const r = width(d);
    const extent = vertical ? 0.85 * Math.sqrt(r * r - offset * offset) : Math.sqrt(r * r - (offset / 0.85) ** 2);
    const source = axis.addScaledVector(dir, -extent);
    const span = 2 * extent + 14;
    const nozzle = model(world, "caldera", { basalt: stone });
    nozzle.position.copy(source).addScaledVector(dir, 3);
    nozzle.scale.set(9, 12, 9);
    nozzle.quaternion.setFromUnitVectors(new V(0, 1, 0), dir);
    const jets = [0, 1, 2].map((j) => {
      const jet = world.add(new T.Mesh(new T.CylinderGeometry(0.52 + j * 0.09, 1, 1, 12, 1, true), flame));
      jet.quaternion.copy(nozzle.quaternion);
      jet.castShadow = false;
      return jet;
    });
    const halo = aura(world, "#ff4c0b", 23);
    halo.position.copy(nozzle.position).addScaledVector(dir, 6);
    const impact = aura(world, "#ff6520", 17);
    impact.position.copy(source).addScaledVector(dir, 2 * extent - 4);
    return { d, dir, source, jets, halo, impact, span, reach: 0 };
  });
  const center = world.course.points[6];
  const { hunter, cutscene, pursue } = buildChase(world, center);
  const lava = new T.MeshBasicNodeMaterial();
  const drift = vec3(0, time.mul(0.14), 0);
  const noise = mx_noise_float(p.mul(0.083).add(drift))
    .add(mx_noise_float(p.mul(0.43).sub(drift)).mul(0.29))
    .add(mx_noise_float(p.mul(1.71)).mul(0.107));
  const crust = noise.abs();
  lava.colorNode = mix(color("#130f24"), color("#c51e11"), smoothstep(0.32, 0.025, crust)).add(
    color("#ff9319")
      .mul(smoothstep(0.064, 0.003, crust).pow(2))
      .mul(2.4),
  );
  // Roll the crust down into the cave floor at both shores.
  const basin = new T.PlaneGeometry(210, 246, 56, 72);
  const bed = basin.getAttribute("position");
  for (let i = 0; i < bed.count; i++) {
    const distance = Math.abs(bed.getY(i));
    const shelf = ease(distance, 88, 122);
    bed.setZ(i, -shelf * (48 + random() * 7) + 0.14 * Math.sin(bed.getX(i) + bed.getY(i) * 0.3));
  }
  const lake = world.add(new T.Mesh(basin, lava));
  lake.rotation.x = -Math.PI / 2;
  lake.position.copy(center);
  lake.position.y -= 17 + lift;

  const watcher = riftEye(world, panorama);
  // Keep the full city out of the shadow and colour passes while inside the cave.
  const firstCityObject = world.group.children.length;
  const skyline = city(world);
  const district = new T.Group();
  district.add(...world.group.children.slice(firstCityObject));
  world.group.add(district);
  const base = new V(),
    bend = new V(),
    jaw = new V(),
    aim = new V();
  const pilot = new V();
  hunter.root.visible = watcher.visible = false;
  return {
    cutscene,
    landing: skyline.landing,
    landingYaw: 0,
    landingRadius: 21,
    requireLanding: true,
    showcase() {
      district.visible = true;
    },
    touchdownView(camera, progress) {
      // Rise past the harness so the city opens out behind the pilot.
      const t = ease(progress, 0, 1);
      const { x, y, z } = skyline.landing;
      camera.position.lerp(new V(x + 7, y + 17, z + 32), t);
      const gaze = camera.getWorldDirection(new V()).multiplyScalar(100).add(camera.position);
      camera.lookAt(gaze.lerp(new V(x, y + 17, z - 168), t));
    },
    update(t) {
      skyline.update(t + 0.8);
      throat.scale.setScalar(16 + 0.58 * Math.sin(t * 2));
      for (const v of vents) {
        const pulse = ease(Math.sin(t * 2.4 + v.d), -0.7, 0.4);
        v.reach = lerp(3, v.span, pulse);
        v.impact.scale.setScalar(ease(pulse, 0.83, 1));
        v.halo.scale.setScalar(0.65 + pulse);
        v.jets.forEach((jet, j) => {
          const length = j === 0 ? v.reach : v.reach * (1 - 0.045 * j + 0.06 * Math.sin(t * 17 + j));
          const radius = j === 0 ? 6.7 : 3.4;
          jet.scale.set(radius, length, radius);
          jet.position.copy(v.source).addScaledVector(v.dir, length * 0.5);
          jet.position.z += j ? Math.sin(j * 2 + t * 6) * 3 : 0;
          jet.position.x += j ? Math.sin(j + t * 7) * 2 : 0;
          jet.position.y += j ? Math.cos(j + t * 7) * 2 : 0;
        });
      }
    },
    encounter(p, radius, dt) {
      const d = startZ - p.z;
      district.visible = d > 1080;
      const y = p.y - height(d);
      if (d < 1700 && Math.hypot(p.x, y / 0.85) > width(d) - radius - 2) return "You grazed the cavern wall.";
      if (
        Math.abs(p.z - center.z) < 123 &&
        p.y < lake.position.y - 48 * ease(Math.abs(p.z - center.z), 88, 122) + radius
      )
        return "You plunged into the magma.";
      for (const v of vents) {
        pilot.copy(p).sub(v.source);
        const along = pilot.dot(v.dir);
        if (
          along >= 0 &&
          along < v.reach + radius &&
          pilot.addScaledVector(v.dir, -along).length() < radius + 5 - (3 * along) / v.reach
        )
          return "A magma vent engulfed you.";
      }
      if (d < 744) return pursue(p, dt);
      // Each lunge sweeps across the previous lane, then burrows through the opposite wall.
      hunter.root.visible = d < 1420;
      if (hunter.root.visible) {
        const index = Math.max(0, Math.min(5, Math.floor((d - 750) / 100)));
        const side = index % 2 === 0 ? 1 : -1;
        const station = 800 + index * 100;
        const advance = d - station;
        const u = 0.46 * ease(advance, -50, -17) + 0.54 * ease(advance, 3, 46);
        const flee = ease(d, 1306, 1350);
        base.set(side * 58, height(station) - 6, startZ - station - 15);
        bend.set(side * 28, height(station) + 13, startZ - station - 8);
        jaw.set(side * lerp(43, -39, u), height(station) + 3 * Math.sin(u * tau), startZ - station);
        // Draw the tail through the stone before emerging from the new side.
        const burrow = ease(advance, 14, 49);
        base.x = side * lerp(58, -58, burrow);
        bend.x = side * lerp(28, -56, burrow);
        // The worm races ahead along the roof and disappears into the rock.
        if (flee > 0) {
          const retreat = ease(d, 1380, 1420);
          const roof = height(d + 60) + 23 + retreat * 30;
          jaw.lerp(aim.set(16 * Math.sin(d * 0.09), roof, p.z - 82), flee);
          bend.lerp(aim.set(-16 * Math.sin(d * 0.09), roof + 4, p.z - 53), flee);
          base.lerp(aim.set(12 * Math.cos(d * 0.09), roof, p.z - 27), flee);
        }
        aim.set(jaw.x - side * 16, jaw.y, jaw.z + 18 - 40 * flee);
        hunter.pose(base, bend, jaw, aim, 6.4);
        if (jaw.distanceTo(p) < 8 + radius || (Math.abs(advance) < 6 && p.x * side >= jaw.x * side && Math.abs(y) < 8))
          return "The burrowing worm struck you.";
      }
      watcher.visible = d >= 1400 && d < 1660;
      if (watcher.visible) {
        const a = 0.24 + (Math.PI - 0.48) * (0.5 + 0.5 * Math.sin((d - 1320) * 0.036));
        watcher.position.set(32 * Math.cos(a), height(d + 64) + 26 * Math.sin(a), p.z - 64);
        watcher.lookAt(p);
        watcher.scale.setScalar(11 * ease(d, 1400, 1425) * (1 - ease(d, 1610, 1660)));
      }
    },
  };
}
