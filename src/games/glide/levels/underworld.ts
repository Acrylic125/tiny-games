import * as T from "three/webgpu";
import {
  vertexColor,
  normalView,
  sin,
  color,
  mx_noise_float,
  positionWorld,
  smoothstep,
  time,
  uniform,
  vec3,
} from "three/tsl";
import { underworldCourse } from "../courses";
import { model, models, rng, type LevelDef, type LevelRuntime } from "../level";
import type { World } from "../world";
import { strata, aura, city } from "./chained-city";
import { bump } from "../terrain";
import { fireglass, lavaSurface, spatter, torrent, ventFlow, ventPressure } from "./magma";
import { arc, core, distanceFromCore, escapeNodes, greatCaldera, lap, outer, summit } from "./caldera";
import { buildChase, lift } from "./lava-worm";

const V = T.Vector3;
const tau = Math.PI * 2;
const { smoothstep: ease, lerp } = T.MathUtils;
const startZ = 1000;
const width = (d: number) => 40 + 42 * ease(d, 405, 520);
const height = (d: number) => 120 - d / 10;

export const underworld: LevelDef = {
  ...underworldCourse,
  models: "/games/glide/underworld.glb",
  quota: 14,
  par: 106,
  course: {
    startY: 120,
    slope: 10,
    nodes: [
      ...[0, 0, 12, -12, 0, 0, 0, -14].map((x, i) => ({
        x, z: startZ - 100 * i, rise: i === 6 ? lift : 0, ring: i > 0 && i < 6,
      })),
      ...escapeNodes(),
    ],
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
  showcase: { center: [240, 120, 300], radius: 330, height: 200, sweep: 0.065, fov: 75 },
  build,
};

type Batch = Parameters<typeof models>[2];

async function build(world: World): Promise<LevelRuntime> {
  const random = rng(745);
  const rocks: Batch = [],
    fissures: Batch = [];
  const beds: Parameters<typeof fireglass>[1] = [];
  const vertices: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const sides = 72;
  const radial = (d: number, a: number, r: number) =>
    new V(r * Math.cos(a), height(d) + r * 0.85 * Math.sin(a), startZ - d);
  for (let d = -40; d <= 520; d += 4) {
    const r = width(d);
    for (let i = 0; i < sides; i++) {
      const a = (tau * i) / sides;
      const muscle = Math.sin(5 * a - 0.061 * d + Math.cos(7 * a + 0.04 * d));
      // Long fluted basalt faces, terraced by warped seams of cooled lava.
      const flute = Math.cos(17 * a + 0.015 * d + 1.4 * muscle);
      const shelf = Math.sin(d * 0.116 + 2.8 * Math.sin(3 * a + d * 0.021));
      const relief = 2.4 * flute + 2 * muscle + 1.8 * shelf + random() * 1.5;
      const radius = r + 4 + Math.max(-4, relief);
      vertices.push(...radial(d, a, radius).toArray());
      const basalt = new T.Color(0x25182e).lerp(new T.Color(0x665357), 0.45 + shelf * 0.32);
      basalt.multiplyScalar(0.84 - flute * 0.28);
      colors.push(...basalt.multiplyScalar(0.65 + 0.32 * muscle + 0.24 * random()).toArray());
      const k = vertices.length / 3 - 1,
        next = k + 1 - (i === sides - 1 ? sides : 0);
      if (d > -40) indices.push(k - sides, next - sides, k, k, next - sides, next);
    }
    if (d < 456 && d % 8 === 0) {
      // Interlock outcrops into uneven buttresses. Leave the channel open below.
      for (const side of [-1, 1]) {
        const span = 0.5 + 0.5 * Math.cos(d * 0.052 + side * 2);
        const a = (side < 0 ? Math.PI : 0) + side * (random() * 1.55 - 0.76);
        rocks.push({
          position: radial(d, a, r + 9),
          rotation: new T.Euler(0, 0, a + Math.PI / 2),
          scale: new V(13, 13 + 9 * span, 13),
        });
        if (d % 24 === 0) {
          const root = radial(d, a, r - 4 - span * 6);
          beds.push({ position: root, normal: new V(-Math.cos(a), -Math.sin(a), 0), size: 0.62 });
          const light = aura(world, "#ff491e", 19);
          light.position.copy(root).z += 3;
        }
      }
      const a = Math.PI / 2 + Math.sin(d * 0.075) * 0.54;
      rocks.push({
        position: radial(d, a, r + 9),
        rotation: new T.Euler(0, 0, a + Math.PI / 2),
        scale: new V(12, 12 + 10 * random(), 14),
      });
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
          scale: new V(scale, 10 + random() * 6, scale * 1.45),
        });
        if (random() < 0.22)
          fissures.push({ position: radial(d, a, r - 4), rotation, scale: new V(4, 3, 6) });
      }
    }
    await world.slice();
  }
  fireglass(world, beds);
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const lining = new T.MeshStandardNodeMaterial({ roughness: 0.71, side: T.DoubleSide });
  const p = positionWorld;
  const grit = mx_noise_float(p.mul(vec3(1.1, 2.2, 0.94)));
  const grain = mx_noise_float(p.mul(vec3(0.46, 0.56, 0.22))).add(grit.mul(0.28));
  const veins = mx_noise_float(p.mul(vec3(0.17, 0.16, 0.06)).add(grain.mul(0.24))).abs();
  const channelLight = smoothstep(640, 720, p.z).mul(smoothstep(7, -24, p.y.sub(p.z.mul(0.1)).sub(20)));
  const pulse = sin(p.z.mul(0.064).add(time.mul(2.2)))
    .mul(0.38)
    .add(0.57);
  const faults = mx_noise_float(p.mul(vec3(0.057, 0.13, 0.046)).add(grain.mul(0.11))).abs();
  const molten = smoothstep(0.055, 0.004, faults).pow(3)
    .mul(smoothstep(-770, -490, p.z)).mul(smoothstep(0.12, 0.59, veins));
  const glowField = smoothstep(0.29, 0.01, faults);
  const reflected = smoothstep(100, 35, p.y).mul(smoothstep(125, 55, p.z.sub(400).abs()));
  lining.normalNode = bump(grain.mul(0.32).add(faults.mul(0.7)));
  lining.colorNode = vertexColor().rgb.mul(grain.mul(0.56).add(0.84));
  lining.emissiveNode = color("#ff400b").mul(channelLight).mul(0.12)
    .add(color("#ffb02e").mul(molten).mul(1.45))
    .add(color("#ff3411").mul(glowField.pow(3)).mul(pulse.mul(0.12).add(0.055)))
    .add(color("#ff471c").mul(reflected).mul(0.22))
    .add(vertexColor().rgb.mul(0.22))
    .add(color("#514875").mul(normalView.z.abs().oneMinus().pow(4)).mul(0.31));
  world.add(new T.Mesh(geo, lining)).castShadow = false;
  const lava = lavaSurface();
  const river = new T.PlaneGeometry(125, 560, 48, 160);
  const bedrock = river.getAttribute("position");
  for (let i = 0; i < bedrock.count; i++) {
    const d = 240 + bedrock.getY(i);
    bedrock.setXYZ(i, bedrock.getX(i), height(d) - 24 - 8 * ease(d, 430, 520), startZ - d);
  }
  river.computeVertexNormals();
  world.add(new T.Mesh(river, lava)).castShadow = false;
  const stone = strata();
  stone.normalNode = bump(grain.mul(0.38));
  const lakeLight = smoothstep(140, 50, p.z.sub(400).abs()).mul(smoothstep(115, 40, p.y));
  stone.emissiveNode = color("#ff3514").mul(lakeLight.add(channelLight)).mul(grain.mul(0.13).add(0.17))
    .add(color("#994899").mul(normalView.z.abs().oneMinus().pow(4)).mul(0.17));
  models(world, "escarpment", rocks, { basalt: stone });
  models(world, "caldera", fissures, { basalt: stone });
  const column = new T.CylinderGeometry(1, 1, 1, 26, 72);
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
    const segment = new T.Vector2();
    const jet = world.add(new T.Mesh(column, torrent(false, uniform(segment))));
    jet.name = "vent-jet";
    jet.quaternion.copy(nozzle.quaternion);
    jet.castShadow = false;
    const spray = spatter(world, 86, span);
    const halo = aura(world, "#ff4c0b", 23);
    halo.position.copy(nozzle.position).addScaledVector(dir, 6);
    const impact = aura(world, "#ff6520", 17);
    impact.position.copy(source).addScaledVector(dir, 2 * extent - 4);
    return { d, dir, source, jet, spray, halo, impact, span, segment };
  });
  const center = world.course.points[6];
  const floor = center.y - 17 - lift;
  const updateFurnace = greatCaldera(world, floor);
  const { cutscene, pursue } = buildChase(world, center);
  let progress = 0;
  // Lift is earned by turning around the spire, even on the return leg.
  const liftAt = (x: number, z: number) =>
    T.MathUtils.clamp(arc(x, z, progress) / lap, 0, 1) * (summit - 68 + 151);

  // Keep the full city out of the shadow and colour passes while inside the cave.
  const firstCityObject = world.group.children.length;
  const skyline = city(world);
  const district = new T.Group();
  district.add(...world.group.children.slice(firstCityObject));
  world.group.add(district);
  const bend = new V(), aim = new V(), pilot = new V();
  return {
    cutscene: {
      ...cutscene,
      reset() {
        progress = 0;
        cutscene.reset();
      },
    },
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
    cameraLift: (z) => progress >= lap ? 6 * ease(-z, 80, 200) : 0,
    showcase() {
      district.visible = true;
    },
    updraft: liftAt,
    update(t) {
      skyline.update(t + 0.8);
      updateFurnace(t);
      for (const v of vents) {
        const elapsed = ventFlow(t, v.d, v.segment);
        const { x: tail, y: front } = v.segment;
        v.impact.scale.setScalar(0.65 * ease(front, 0.83, 1) * (1 - ease(tail, 0.78, 1)));
        v.halo.scale.setScalar(0.4 + 0.55 * ease(front, 0, 0.4) * (1 - ease(tail, 0, 0.18)));
        v.jet.visible = front > tail;
        const thickness = lerp(1.2, 5, ventPressure(elapsed));
        v.jet.scale.set(thickness, (front - tail) * v.span, thickness);
        v.jet.position.copy(v.source).addScaledVector(v.dir, (front + tail) * v.span * 0.5);
        v.spray(t + v.d, v.source, v.dir, v.segment, elapsed);
      }
    },
    encounter(p, radius, dt) {
      const d = startZ - p.z;
      progress = arc(p.x, p.z, progress);
      district.visible = progress > lap * 0.68;
      if (progress > 0 || d >= 520) {
        const r = distanceFromCore(p.x, p.z);
        if (p.y < floor + radius) return "You plunged into the magma.";
        if (r < core + radius && p.y < 392) return "You hit the volcanic spire.";
        if (r > outer - radius && (progress < lap || p.y < 468)) return "You hit the caldera wall.";
        return pursue(p, radius, dt, progress);
      }
      const y = p.y - height(d);
      if (Math.hypot(p.x, y / 0.85) > width(d) - radius - 2) return "You grazed the cavern wall.";
      if (y < -24 - 8 * ease(d, 430, 520) + radius) return "You plunged into the magma.";
      for (const v of vents) {
        pilot.copy(p).sub(v.source);
        const along = pilot.dot(v.dir);
        if (
          v.jet.visible &&
          along >= v.segment.x * v.span - radius &&
          along < v.segment.y * v.span + radius &&
          pilot.addScaledVector(v.dir, -along).length() < radius + v.jet.scale.x * (1 - (0.6 * along) / v.span)
        )
          return "A magma vent engulfed you.";
      }
    },
  };
}
