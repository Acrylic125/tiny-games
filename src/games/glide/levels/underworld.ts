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
import { strata, aura, city } from "./chained-city";
import { buildChase, lift } from "./lava-worm";

const V = T.Vector3;
const tau = Math.PI * 2;
const { smoothstep: ease, lerp } = T.MathUtils;
const offsets = [0, 0, 12, -12, 0, 0, 0, 0, -13, 13, -21, 24, -18, 23, -25, 19, -22, 13, 0];
const startZ = 1000;
const rim = 1760;
const chamber = (d: number) => ease(d, 405, 530) * (1 - ease(d, 675, 780));
const pipe = (d: number) => ease(d, 880, 1030);
const width = (d: number) => 40 + chamber(d) * 58 - 19 * pipe(d) + ease(d, 1700, rim) * 24;
const updraft = (d: number) => 480 * ease(d, 760, rim);
const height = (d: number) => 120 - d / 10 + lift * ease(d, 540, 675) + updraft(d);
function axisX(d: number) {
  if (d <= 900) return 0;
  const i = Math.min(Math.floor(d / 100), offsets.length - 2);
  return lerp(offsets[i], offsets[i + 1], ease(d, i * 100, i * 100 + 100)) * ease(d, 900, 975);
}

export const underworld: LevelDef = {
  ...underworldCourse,
  models: "/games/glide/underworld.glb",
  quota: 11,
  par: 76,
  course: {
    startY: 120,
    slope: 10,
    nodes: offsets.map((x, i) => ({
      x,
      z: startZ - 100 * i,
      // The pipe climbs by depth. Cancel the extra glide drop from lateral bends.
      rise: i < 8
        ? (i === 6 ? lift : 0)
        : updraft(i * 100) - updraft(i * 100 - 100) + (Math.hypot(x - offsets[i - 1], 100) - 100) / 10,
      ring: i > 0 && i < offsets.length - 1 && i !== 6 && i !== 7,
    })),
  },
  sky: {
    panorama: { url: "/games/glide/storm-eye.webp", elevation: 1.364, width: 1.66 },
    top: "#160e1c",
    horizon: "#614465",
    fog: "#46354e",
    fogNear: 74,
    fogFar: 3540,
    sun: { direction: [-0.6, 0.7, 0.45], color: "#ffd4ae", intensity: 2.4, disc: 0 },
    hemi: { sky: "#c4bcff", ground: "#a66091", intensity: 1.72 },
    rim: { color: "#a697f6", strength: 0.081 },

    stars: false,
    mist: { height: -142, falloff: 44, density: 0.007 },
  },
  particles: { count: 830, size: 0.15, color: "#ff9f4b", drift: [0.6, 2.3, 0.4], wobble: 1.5 },
  terrain: { size: 3584, cell: 8, clearance: 40, height: () => -260, paint: (_h, _s, _x, _z, c) => c.setHex(0x210f27) },
  showcase: { center: [0, height(1800) + 451, -1310], radius: 480, height: -446, sweep: 0.065, fov: 88 },
  build,
};

type Batch = Parameters<typeof models>[2];

function glow(hex: number, strength = 2) {
  return new T.MeshBasicNodeMaterial({ color: new T.Color(hex).multiplyScalar(strength) });
}

async function build(world: World): Promise<LevelRuntime> {
  const random = rng(745);
  const ribs: Batch = [],
    rocks: Batch = [],
    fissures: Batch = [];
  const vertices: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const sides = 72;
  const radial = (d: number, a: number, r: number) =>
    new V(axisX(d) + r * Math.cos(a), height(d) + r * 0.85 * Math.sin(a), startZ - d);
  for (let d = -40; d <= rim; d += 4) {
    const mineral = ease(d, 380, 530),
      night = ease(d, 1150, 1430);
    const r = width(d);
    for (let i = 0; i < sides; i++) {
      const a = (tau * i) / sides;
      const sinew = Math.sin(12 * a + 0.037 * d + Math.sin(0.083 * d + 3 * a) * 2);
      const muscle = Math.sin(5 * a - 0.061 * d + Math.cos(7 * a + 0.04 * d));
      const fold = 2 * sinew + 3 * muscle + 2.8 * Math.sin(0.21 * d + Math.sin(3 * a));
      // Long fluted basalt faces, terraced by warped seams of cooled lava.
      const flute = Math.cos(17 * a + 0.015 * d + 1.4 * muscle);
      const shelf = Math.sin(d * 0.116 + 2.8 * Math.sin(3 * a + d * 0.021));
      const relief = 2.4 * flute + 2 * muscle + 1.8 * shelf + random() * 1.5;
      const radius = r + 4 + lerp(fold, Math.max(-4, relief), mineral);
      vertices.push(...radial(d, a, radius).toArray());
      const tissue = new T.Color(0x28142a).lerp(new T.Color(0x77343d), 0.48 + 0.34 * muscle + 0.17 * sinew);
      const basalt = new T.Color(0x25182e).lerp(new T.Color(0x665357), 0.45 + shelf * 0.32);
      basalt.lerp(new T.Color(0x343452), night * 0.64);
      basalt.lerp(new T.Color(0x967da2), ease(d, 1630, rim) * 0.52);
      tissue.lerp(basalt.multiplyScalar(0.84 - flute * 0.28), mineral);
      colors.push(...tissue.multiplyScalar(0.65 + 0.32 * muscle + 0.24 * random()).toArray());
      const k = vertices.length / 3 - 1,
        next = k + 1 - (i === sides - 1 ? sides : 0);
      if (d > -40) indices.push(k - sides, next - sides, k, k, next - sides, next);
    }
    if (d >= 456 && d % 8 === 0) {
      for (let j = 0; j < 3; j++) {
        const a = ((j + random()) * tau) / 3;
        const scale = 6 + random() * 6;
        const rotation = new T.Euler(0, 0, a + Math.PI / 2);
        // Bury the root beyond the deepest fold. Only the split tips break through.
        rocks.push({
          position: radial(d, a, r + 12),
          rotation,
          scale: new V(scale, 10 + random() * (6 - 3 * pipe(d)), scale * (1.45 - 0.85 * pipe(d))),
        });
        if (random() < 0.22 && d < 960)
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
  const lining = new T.MeshStandardNodeMaterial({ roughness: 0.86, flatShading: true, side: T.DoubleSide });
  const p = positionWorld;
  const grain = mx_noise_float(p.mul(vec3(0.46, 0.56, 0.22)));
  const veins = mx_noise_float(p.mul(vec3(0.17, 0.16, 0.06)).add(grain.mul(0.24))).abs();
  const seam = smoothstep(0.046, 0.002, veins);
  const organic = smoothstep(495, 605, p.z);
  const pulse = sin(p.z.mul(0.064).add(time.mul(2.2)))
    .mul(0.38)
    .add(0.57);
  const faults = mx_noise_float(p.mul(vec3(0.057, 0.13, 0.046)).add(grain.mul(0.11))).abs();
  const molten = smoothstep(0.078, 0.004, faults).pow(3).mul(organic.oneMinus())
    .mul(smoothstep(-770, -490, p.z)).mul(smoothstep(0.01, 0.55, veins));
  lining.colorNode = vertexColor().rgb.mul(grain.mul(0.56).add(0.84));
  lining.emissiveNode = color("#ff2441")
    .mul(seam.mul(organic).mul(pulse).mul(0.36))
    .add(color("#ff5019").mul(molten).mul(0.64))
    .add(vertexColor().rgb.mul(0.22))
    .add(color("#514875").mul(normalView.z.abs().oneMinus().pow(4)).mul(0.31));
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
    forceSinglePass: true,
    depthWrite: false,
  });
  const ripple = mx_noise_float(vec3(positionLocal.xz.mul(1.7), uv().y.mul(9).sub(time.mul(4))));
  const taper = ripple.mul(0.36).add(0.87);
  flame.positionNode = positionLocal.mul(vec3(taper, 1, taper));
  const flow = mx_noise_float(vec3(p.x.add(p.z).mul(0.7), uv().y.mul(9).sub(time.mul(4)), p.y.mul(0.6)));
  const heat = flow.mul(0.46).add(uv().y.oneMinus().mul(0.56)).add(0.39);
  flame.colorNode = mix(color("#8f1720"), color("#ff8732"), smoothstep(0.32, 1.05, heat));
  flame.opacityNode = smoothstep(0.18, 0.72, heat).mul(0.54);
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
      const jet = world.add(new T.Mesh(new T.CylinderGeometry(0.34 + j * 0.09, 1, 1, 14, 32, true), flame));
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
  hunter.root.visible = false;
  return {
    cutscene,
    hideFinishGate: true,
    // The player clears the lip before the camera sweeps up the full facade.
    finishView: {
      duration: 3.8,
      frame(camera, progress) {
        const t = ease(progress, 0, 0.87);
        camera.getWorldDirection(aim);
        bend.copy(skyline.foundation).sub(camera.position);
        bend.y = Math.hypot(bend.x, bend.z) * 0.94;
        camera.lookAt(aim.lerp(bend.normalize(), t).add(camera.position));
        camera.fov = lerp(68, 89, t);
        camera.updateProjectionMatrix();
      },
    },
    cameraLift: (z) => 6 * ease(startZ - z, 1690, 1790),
    showcase() {
      district.visible = true;
    },
    updraft(z) {
      return updraft(startZ - z);
    },
    update(t) {
      skyline.update(t + 0.8);
      throat.scale.setScalar(16 + 0.58 * Math.sin(t * 2));
      for (const v of vents) {
        const pulse = ease(Math.sin(t * 2.4 + v.d), -0.7, 0.4);
        v.reach = lerp(3, v.span, pulse);
        v.impact.scale.setScalar(0.65 * ease(pulse, 0.83, 1));
        v.halo.scale.setScalar(0.4 + pulse * 0.55);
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
      if (d < rim && Math.hypot(p.x - axisX(d), y / 0.85) > width(d) - radius - 2) return "You grazed the cavern wall.";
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
      // The jaw crosses the old lane at speed. The tail follows through the
      // opposite wall before the next breach, clear of the climbing pipe.
      hunter.root.visible = d < 950;
      if (!hunter.root.visible) return;
      const side = d < 850 ? 1 : -1;
      const station = side === 1 ? 800 : 900;
      const advance = d - station;
      const u = ease(advance, -38, 50);
      const burrow = ease(advance, -5, 48);
      const level = height(station);
      base.set(side * lerp(62, -62, burrow), level - 8, startZ - station - 15);
      bend.set(side * lerp(34, -60, burrow), level + 12, startZ - station - 8);
      jaw.set(side * lerp(57, -57, u), level + 4 * Math.sin(u * tau), startZ - station);
      aim.set(jaw.x - side * 22, jaw.y, jaw.z + 7);
      hunter.pose(base, bend, jaw, aim, 6.4);
      if (jaw.distanceTo(p) < 8 + radius || (Math.abs(advance) < 6 && p.x * side >= jaw.x * side && Math.abs(y) < 8))
        return "The burrowing worm struck you.";
    },
  };
}
