import * as THREE from "three/webgpu";
import { atan, cameraPosition, color, length, mix, mx_noise_float, normalView, positionLocal, positionWorld, sin, smoothstep, time, uv, vec2, vec3, vertexColor } from "three/tsl";
import { instanced, model, models, rng, type LevelDef } from "../level";
import { mineMouth, mineSlope as slope, mineYaw, moonBase, moonPad, mouthDistance } from "./moon-base";
import { volumeHit, type Volume, type World } from "../world";

const { lerp, smoothstep: ease } = THREE.MathUtils;
const startZ = 1200;
const distances = [0, 120, 225, 377, 470, 588, 720, 840, 960, 1085, 1224, 1315, 1445, 1540, 1680, 1830, 1940, 2050, 2168, 2265, 2400];
const startY = moonPad.elevation + moonPad.deck + moonPad.rideHeight;
const tau = Math.PI * 2;
const portalRadius = 15;

// Each sign picks the safe side. The ring and the obstruction share a cross section.
const stations = [
  0, 0, 1, -1, 1, 0, -1, 1, -1, 1, 1, -1, 1, -1, -1, 1, -1, 0, 1, -1, 0,
];
// Angles from vertical toward the open lane. The wall strikes stop short of it.
const strikes = new Map([[9, 90], [10, 0], [11, 131], [12, 180], [13, 90], [18, 43], [19, 90]]
  .map(([index, degrees]) => [index, THREE.MathUtils.degToRad(degrees)]));
function axis(d: number) {
  const bend = ease(d, 1020, 1150) * (1 - ease(d, 1420, 1540));
  return 56 * Math.sin(d * Math.PI / 600) ** 2 * Math.sin(d * Math.PI / 1200)
    + bend * 34 * Math.sin((d - 1030) / 85);
}
function ravineDepth(d: number) {
  return ease(d, 1010, 1130) * (1 - ease(d, 1430, 1510));
}

function chamber(d: number) {
  return ease(d, 60, 215) * (1 - ease(d, 485, 675))
    + ease(d, 1510, 1670) * (1 - ease(d, 1950, 2120));
}

export const mythrilMine: LevelDef = {
  id: "mythril-mine",
  models: "/games/glide/mythril-mine.glb",
  name: "Mythril Mine",
  tagline: "Weave past falling stone and ore carts to the eye of the Underworld",
  accent: "#79ffeb",
  card: "linear-gradient(150deg, #150e32, #324087, #33baba)",
  preview: "/games/glide/previews/mythril-mine.webp",
  quota: 13,
  par: 95,
  course: {
    startY, slope,
    nodes: stations.map((side, i) => ({
      x: axis(distances[i]) + side * 14,
      z: startZ - distances[i],
      ring: i > 0 && i < stations.length - 1,
    })),
  },
  sky: {
    top: "#151039", horizon: "#27345c", fog: "#153654", fogNear: 62, fogFar: 470,
    sun: { direction: [-0.5, 0.8, 0.4], color: "#baddff", intensity: 2.75, disc: 0 },
    hemi: { sky: "#99aaff", ground: "#6698c9", intensity: 1.65 },
    rim: { color: "#92efff", strength: 0.095 },
    space: true, stars: true, aurora: true, planets: moonBase.sky.planets,
  },
  particles: { count: 580, size: 0.19, color: "#96fff3", drift: [0.2, 1.6, 0], wobble: 0.9 },
  terrain: {
    size: 3072, cell: 8, clearance: 20,
    height: (_, z) => startY - (startZ - z) / slope - 44 - 112 * chamber(startZ - z),
    paint: (_h, _s, _x, _z, out) => out.setHex(0x171634),
  },
  showcase: { center: [34, -54, 885], radius: 178, height: 10, sweep: 0.13 },
  build: buildMine,
};

type Placements = Parameters<typeof instanced>[3];

// Jagged elliptical sections follow the descent. Keep the sampled radii for wall contact.
async function carve(world: World, slots: Finishes) {
  const random = rng(102);
  const vertices = [], colors = [], indices = [];
  const sides = 48;
  const step = 10;
  const sections: { width: number; height: number; x: number; y: number; radii: number[] }[] = [];
  for (let d = mouthDistance; d <= 2520; d += step) {
    const open = chamber(d);
    const fissure = ravineDepth(d);
    const throat = ease(d, 2050, 2170);
    const width = 42 + open * 135 + fissure * (7 + 9 * Math.sin(d / 43)) + throat * 10;
    const height = 34 + open * 100 + fissure * (24 + 15 * Math.cos(d / 61)) + throat * 8;
    const x = axis(d);
    const y = startY - d / slope;
    const radii = [];
    for (let j = 0; j < sides; j++) {
      const a = tau * j / sides;
      const r = 1 + random() * 0.11 + 0.055 * Math.sin(a * 7 + d / 35);
      radii.push(r);
      vertices.push(x + width * r * Math.cos(a), y + height * r * Math.sin(a), startZ - d);
      const vein = Math.pow(0.5 + 0.5 * Math.cos(a * 5 + d / 46), 5);
      const tint = new THREE.Color(0x21193d).lerp(new THREE.Color(d > 2200 ? 0xbf224f : 0x367ba1), vein * 0.65);
      colors.push(...tint.multiplyScalar(0.45 + random() * 0.85).toArray());
      if (sections.length) {
        const k = sections.length * sides + j;
        const next = sections.length * sides + (j + 1) % sides;
        indices.push(k - sides, next - sides, k, k, next - sides, next);
      }
    }
    sections.push({ width, height, x, y, radii });
    await world.slice();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const wall = world.add(new THREE.Mesh(geo, slots.shale));
  wall.castShadow = false;
  return (p: THREE.Vector3, radius: number) => {
    if (p.z > startZ - mouthDistance) return false;
    const f = (startZ - p.z - mouthDistance) / step;
    const i = Math.floor(f);
    const a = sections[i], b = sections[i + 1];
    if (!a || !b) return true;
    const u = f - i;
    const x = (p.x - lerp(a.x, b.x, u)) / (lerp(a.width, b.width, u) - radius);
    const y = (p.y - lerp(a.y, b.y, u)) / (lerp(a.height, b.height, u) - radius);
    const j = (Math.atan2(y, x) / tau + 1) * sides % sides;
    const k = Math.floor(j);
    const edge = (s: typeof a) => lerp(s.radii[k], s.radii[(k + 1) % sides], j - k);
    return Math.hypot(x, y) > lerp(edge(a), edge(b), u);
  };
}

function finishes() {
  const mineral = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.28 });
  const edge = normalView.z.abs().oneMinus().pow(3);
  const light = sin(positionWorld.y.mul(0.23).sub(time.mul(1.7))).mul(0.22).add(1.15);
  mineral.emissiveNode = vertexColor().rgb.mul(light.add(edge.mul(1.6)));
  const shale = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, flatShading: true });
  const p = positionWorld;
  const grain = mx_noise_float(p.mul(vec3(0.39, 1.3, 0.39)));
  const beds = sin(p.y.mul(2.7).add(grain.mul(4)).add(p.x.mul(0.32)).add(p.z.mul(0.25)));
  const base = vertexColor().rgb.mul(beds.mul(0.14).add(grain.mul(0.5)).add(0.65));
  shale.colorNode = base;
  // Warm pools beneath the railway lamps give way to red fissures by the mouth.
  const depth = p.z.negate().add(startZ);
  const rail = smoothstep(570, 660, depth).mul(smoothstep(1110, 1020, depth));
  const ember = smoothstep(-1180, -950, p.z).oneMinus();
  const tint = mix(mix(color("#645f92"), color("#ff8132"), rail), color("#ff122c"), ember);
  shale.emissiveNode = base.mul(tint).mul(edge.add(0.38)).add(tint.mul(smoothstep(0.62, 0.75, grain)).mul(0.42));
  return { mineral, shale };
}

type Finishes = ReturnType<typeof finishes>;

function center(d: number) {
  return new THREE.Vector3(axis(d), startY - d / slope, startZ - d);
}

// The narrow passages are cut into tilted shelves. In the two chambers the rock
// falls away to expose vaulted galleries and large, free-standing crystal beds.
async function deposits(world: World, slots: Finishes) {
  const random = rng(880);
  const lights: Placements = [], dust: Placements = [];
  const crags: Placements = [], fangs: Placements = [], quartz: Placements = [], violet: Placements = [];
  function garden(root: THREE.Vector3, h: number, down: boolean, purple: boolean) {
    const rotation = new THREE.Euler(down ? Math.PI : 0, random() * tau, (random() - 0.5) * 0.35);
    const direction = new THREE.Vector3(0, 1, 0).applyEuler(rotation);
    (purple ? violet : quartz).push({ position: root, scale: new THREE.Vector3().setScalar(h), rotation });
    for (let k = 0; k < 5; k++) {
      world.solid({ kind: "sphere", center: root.clone().addScaledVector(direction, h * (0.1 + k * 0.19)), radius: h * (k < 3 ? 0.23 : 0.1) });
    }
    lights.push({ position: root.clone().addScaledVector(direction, h * 0.62), scale: new THREE.Vector3(h * 1.6, h * 1.9, 1), color: purple ? 0x956aff : 0x25ffef });
  }

  for (let d = 87; d < 2440; d += 8 + random() * 14) {
    const open = chamber(d);
    const c = center(d);
    for (const s of [-1, 1]) {
      const down = random() < (d > 2100 ? 0.16 : 0.43);
      const depth = 38 + 110 * open + (down ? ravineDepth(d) * (24 + 15 * Math.cos(d / 61)) : 0);
      const width = 5 + random() * 6 + open * 24;
      const x = s * (38 + random() * 8 + open * (55 + random() * 58) + (d > 2100 ? 9 : 0));
      const root = c.clone().add(new THREE.Vector3(x, down ? depth : -depth, 0));
      const naturalHeight = (0.55 + 1.32 * random()) * depth;
      const h = down ? naturalHeight * (1 - open * (d < 600 ? 0.77 : 0.5)) : naturalHeight;
      const rotation = new THREE.Euler(down ? Math.PI : 0, random() * tau, s * (random() - 0.5) * 0.12);
      (down ? fangs : crags).push({ position: root, scale: new THREE.Vector3(width, h, width * 1.55), rotation });
      const tip = root.clone().addScaledVector(new THREE.Vector3(0, 1, 0).applyEuler(rotation), h);
      world.solid({ kind: "cylinder", x: root.x, z: root.z, radius: width * (down ? 0.4 : 0.8),
        topRadius: width * (down ? 0.8 : 0.45), bottom: Math.min(root.y, tip.y), top: Math.max(root.y, tip.y) });
      if (random() < 0.68 && (d < 625 || d > 1050) && d < 2070) {
        const outcrop = c.clone().add(new THREE.Vector3(s * (28 + open * (33 + random() * 48)), (down ? 1 : -1) * (29 + 96 * open + (down ? ravineDepth(d) * 14 : 0)), 0));
        const size = (14 + open * (d > 1500 ? 85 : down ? 12 : 49)) * (0.45 + random() * 0.6);
        garden(outcrop, size, down, random() < (d > 1050 && d < 1500 ? 0.92 : 0.28));
      }
    }
    for (let j = 0; j < (open ? 32 : 3); j++) {
      const position = c.clone().add(new THREE.Vector3((random() - 0.5) * (62 + 150 * open), (random() - 0.5) * (55 + 145 * open), random() * 13));
      const s = random() ** 3 * 0.28 + 0.065;
      dust.push({ position, scale: new THREE.Vector3(s, s * 1.45, s), color: d > 2200 || random() < 0.4 ? 0xffc472 : 0x9effff });
    }
    await world.slice();
  }
  // Split long runs into local batches so the GPU can cull the rock behind the pilot.
  for (const [name, items] of Object.entries({ crag: crags, fang: fangs, geode: quartz, amethyst: violet })) {
    for (let i = 0; i < items.length; i += 32) {
      models(world, name, items.slice(i, i + 32), slots);
      await world.slice();
    }
  }
  const glow = new THREE.MeshBasicNodeMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  glow.opacityNode = smoothstep(0.5, 0, length(uv().sub(0.5))).pow(3).mul(0.32);
  instanced(world, new THREE.PlaneGeometry(), glow, lights).castShadow = false;
  const motes = instanced(world, new THREE.OctahedronGeometry(), new THREE.MeshBasicNodeMaterial(), dust);
  motes.castShadow = false;
  return (t: number) => { motes.position.y = Math.sin(t * 0.42) * 4; };
}

function depositHeart(world: World, slots: Finishes) {
  const origin = center(1740).add(new THREE.Vector3(0, 56, 0));
  const heart = model(world, "heart", slots);
  const dial = model(world, "reliquary", slots);
  dial.position.copy(origin).z -= 8;
  heart.position.copy(origin);
  world.solid({ kind: "sphere", center: origin, radius: 34 });
  const aura = new THREE.MeshBasicNodeMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  aura.colorNode = mix(color("#5238e3"), color("#46ffe6"), uv().y);
  aura.opacityNode = smoothstep(0.5, 0, length(uv().sub(0.5))).pow(2);
  const halo = world.add(new THREE.Mesh(new THREE.PlaneGeometry(158, 158), aura));
  halo.position.copy(origin);
  halo.castShadow = false;
  const fragments: Placements = [];
  const random = rng(73);
  for (let j = 0; j < 65; j++) {
    const a = j * tau / 65;
    const r = 46 + random() * 20;
    const size = 0.024 + random() ** 3 * 0.12;
    fragments.push({
      position: new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r * 0.58, random() * 30 - 15),
      rotation: new THREE.Euler(0, a, a * 2),
      scale: new THREE.Vector3().setScalar(size),
    });
  }
  const satellites = world.add(new THREE.Group());
  for (const [, geometry] of world.assets.slots("heart")) {
    satellites.add(instanced(world, geometry, slots.mineral, fragments));
  }
  satellites.position.copy(origin);
  for (const side of [-1, 1]) {
    const bed = model(world, side > 0 ? "amethyst" : "geode", slots);
    bed.position.copy(center(1780)).add(new THREE.Vector3(side * 88, -138, 0));
    bed.scale.set(115, 183, 115);
    world.solid({ kind: "cylinder", x: bed.position.x, z: bed.position.z, bottom: bed.position.y,
      top: bed.position.y + 180, radius: 43, topRadius: 14 });
  }
  return (t: number) => {
    heart.position.y = origin.y + Math.sin(t * 0.8) * 2;
    heart.rotation.y = t * 0.23;
    dial.rotation.z = -t * 0.065;
    satellites.rotation.y = t * 0.15;
  };
}

// The crossing has lost its roadway. Light from the cleft beyond silhouettes
// the surviving masonry and gives the pilot a clear line under the arch.
function crossing(world: World, slots: Finishes) {
  const masonry = new THREE.MeshStandardNodeMaterial({ roughness: 0.93 });
  const strata = mx_noise_float(positionWorld.mul(vec3(0.34, 1.2, 0.31)));
  const patina = mx_noise_float(positionWorld.mul(0.13));
  const stone = vertexColor().rgb.mul(strata.mul(0.54).add(patina.mul(0.45)).add(0.82));
  masonry.colorNode = stone;
  masonry.emissiveNode = stone.mul(color("#588994")).mul(0.43);
  const c = center(315);
  model(world, "span", { ...slots, masonry }).position.copy(c);
  for (let j = 0; j <= 22; j++) {
    const a = j * Math.PI / 22;
    const position = c.clone().add(new THREE.Vector3(53 * Math.cos(a), 53 * Math.sin(a) - 5, 0));
    world.solid({ kind: "box", center: position, half: new THREE.Vector3(6, 6, 8), yaw: 0 });
  }
  for (const side of [-1, 1]) {
    const pier = c.clone().add(new THREE.Vector3(side * 59, -31, 0));
    world.solid({ kind: "box", center: pier, half: new THREE.Vector3(13, 105, 15), yaw: 0 });
  }
  const glow = new THREE.MeshBasicNodeMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  glow.opacityNode = smoothstep(0.5, 0, length(uv().sub(0.5))).pow(2).mul(0.38);
  const halos: Placements = [];
  for (const [d, offset, h, w, hue] of [
    [267, -97, 35, 57, 0x9759ff], [300, 92, 12, 50, 0x44ffee],
    [334, -59, -20, 45, 0x3fffd9], [364, 87, 70, 62, 0x8866ff],
    [399, -55, 7, 43, 0x4ceaff], [462, 55, 38, 46, 0x68ffee],
    [503, -55, 9, 44, 0x9477ff],
  ]) {
    const pos = center(d).add(new THREE.Vector3(offset, -116, 0));
    const rock = model(world, "crag", slots);
    rock.position.copy(pos);
    rock.scale.set(w * 0.58, 118 + h - w * 0.67, w * 0.55);
    const cluster = model(world, hue === 0x9759ff || hue === 0x8866ff ? "amethyst" : "geode", slots);
    cluster.position.copy(pos).y += 110 + h - w * 0.8;
    cluster.scale.setScalar(w);
    cluster.rotation.z = Math.sign(offset) * 0.19;
    world.solid({ kind: "cylinder", x: pos.x, z: pos.z, radius: w * 0.54, topRadius: w * 0.23, bottom: pos.y, top: pos.y + 116 + h });
    halos.push({ position: cluster.position.clone().add(new THREE.Vector3(0, w * 0.64, 4)), scale: new THREE.Vector3(w * 1.6, w * 2.1, 1), color: hue });
  }
  const light = center(486);
  halos.push({ position: light, scale: new THREE.Vector3(188, 236, 1), color: 0x164966 });
  instanced(world, new THREE.PlaneGeometry(), glow, halos).castShadow = false;

  // Light through fractures high in the vault, broken up by the rock overhead.
  const rays = new THREE.MeshBasicNodeMaterial({ fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const st = uv();
  const shift = time.mul(0.046);
  const cross = st.x.add(st.y.mul(0.42)).sub(0.24);
  const bands = mx_noise_float(vec2(cross.mul(18), shift)).mul(0.55).add(0.45);
  const streak = mx_noise_float(vec2(cross.mul(70), shift)).mul(0.21).add(0.79);
  const fade = smoothstep(0, 0.81, st.y).mul(smoothstep(1, 0.9, st.y)).mul(smoothstep(0.5, 0, st.x.sub(0.5).abs()));
  rays.colorNode = mix(color("#4749ac"), color("#7efff7"), st.y);
  const distance = cameraPosition.z.sub(positionWorld.z);
  rays.opacityNode = bands.mul(streak).mul(fade).mul(0.58).mul(smoothstep(10, 110, distance));
  const shafts = new THREE.PlaneGeometry(220, 264);
  for (const [d, x] of [[368, -38], [455, 34]]) {
    const light = world.add(new THREE.Mesh(shafts, rays));
    light.position.copy(center(d)).x += x;
    light.castShadow = false;
  }
}


function galleries(world: World, slots: Finishes) {
  crossing(world, slots);
  const d = 1810;
  const c = center(d);
  for (const side of [-1, 1]) {
    const foot = c.clone().add(new THREE.Vector3(side * 66, -78, 0));
    model(world, "sentinel", slots).position.copy(foot);
    world.solid({ kind: "cylinder", x: foot.x, z: foot.z, radius: 20, bottom: foot.y - 200, top: foot.y + 82 });
    for (const offset of [-124, 125]) {
      const outpost = model(world, "sentinel", slots);
      outpost.position.copy(center(d + offset)).add(new THREE.Vector3(side * 73, -42, 0));
      outpost.scale.setScalar(0.63);
      const { x, y, z } = outpost.position;
      world.solid({ kind: "cylinder", x, z, bottom: y - 126, top: y + 55, radius: 13 });
    }
  }
}

type Encounter = (p: THREE.Vector3, r: number, dt: number) => string | undefined;

// Keep the grime in object space so it travels with the cart and the drums.
function foundry(slots: Finishes) {
  const p = positionLocal;
  const mottling = mx_noise_float(p.mul(vec3(1.24, 0.36, 1.27)));
  const pits = mx_noise_float(p.mul(3.8));
  const oxide = smoothstep(-0.38, 0.68, mottling.add(pits.mul(0.56)));
  const gloss = new THREE.MeshStandardNodeMaterial({ roughness: 0.84, metalness: 0.24 });
  gloss.colorNode = mix(vertexColor().rgb.mul(0.44), color("#74422c"), oxide.mul(0.63))
    .mul(pits.mul(0.56).add(0.78));
  gloss.emissiveNode = color("#86401b").mul(oxide).mul(0.095);
  const timber = new THREE.MeshStandardNodeMaterial({ roughness: 1 });
  const grain = mx_noise_float(p.mul(vec3(3.3, 2.1, 0.19)));
  const split = smoothstep(0.28, 0.6, grain.add(pits.mul(0.19)));
  timber.colorNode = vertexColor().rgb.mul(grain.mul(0.55).add(mottling.mul(0.32)).add(0.85)).mul(split.oneMinus());
  timber.emissiveNode = vertexColor().rgb.mul(0.2);
  const lamp = new THREE.MeshBasicNodeMaterial();
  const flicker = mx_noise_float(vec2(time.mul(6.3), positionWorld.z));
  lamp.colorNode = vertexColor().rgb.mul(smoothstep(-0.65, -0.15, flicker).mul(2.8).add(0.17));
  return { ...slots, timber, gloss, matte: timber, lamp };
}

function shaft(world: World, slots: Finishes) {
  const bents: Placements[] = [[], [], []];
  const trestles: Placements = [], lamps: Placements = [], ruins: Placements = [];
  const wheels: THREE.Group[] = [];
  // Timber entry, open lift pit, then a compressed double-truss exit.
  for (const [i, d] of [643, 681, 720, 746, 940, 960, 987, 1001, 1036].entries()) {
    const c = center(d);
    const variant = [1, 2, 0, 1, 2, 1, 0, 2, 1][i];
    const rotation = new THREE.Euler(0, Math.sin(i * 3.6) * 0.12, Math.cos(i * 2.4) * 0.092);
    bents[variant].push({ position: c, rotation });
    world.solid({ kind: "box", center: c.clone().add(new THREE.Vector3(0, 25, 0)), half: new THREE.Vector3(37, 4, 1.5), yaw: 0 });
    for (const sign of [-1, 1]) {
      const post = new THREE.Vector3(sign * 33, 0, 0).applyEuler(rotation).add(c);
      world.solid({ kind: "box", center: post, half: new THREE.Vector3(2, 40, 1.5), yaw: rotation.y });
      if (variant === 0 || sign === (variant === 1 ? -1 : 1)) {
        const position = new THREE.Vector3(sign * 24, 16, 3).applyEuler(rotation).add(c);
        lamps.push({ position, scale: new THREE.Vector3(19, 23, 1) });
      }
      if (d === 720 || d === 960) {
        const wheel = model(world, "winch", slots);
        wheel.position.copy(c).add(new THREE.Vector3(sign * 35, 5, -9));
        wheels.push(wheel);
        world.solid({ kind: "cylinder", x: wheel.position.x, z: wheel.position.z, radius: 10, bottom: c.y - 8, top: c.y + 18 });
      }
    }
    if (d === 720 || d === 960) {
      const track = c.clone().setY(world.course.points[d === 720 ? 6 : 8].y);
      trestles.push({ position: track });
      world.solid({ kind: "box", center: track.clone().add(new THREE.Vector3(0, -8.3, 0)), half: new THREE.Vector3(48, 3.2, 3.7), yaw: 0 });
    }
  }
  for (const [i, items] of bents.entries()) models(world, "bent_" + i, items, slots);
  const random = rng(430);
  for (const [i, d] of [650, 683, 752, 802, 833, 864, 922, 982, 1020].entries()) {
    const side = i % 3 ? -1 : 1;
    const position = center(d).add(new THREE.Vector3(side * 32, -17 + random() * 18, 0));
    const rotation = new THREE.Euler(random() * 0.31, side < 0 ? Math.PI : 0, random() * 0.38 - 0.19);
    ruins.push({ position, rotation });
    world.solid({ kind: "box", center: position, half: new THREE.Vector3(4, 1, 16), yaw: 0 });
  }
  models(world, "ruin", ruins, slots);
  // Lines strung between the frames droop under their own weight. A few have snapped.
  const wire = world.mat(0x251e1a, { roughness: 0.82 });
  const supports = [643, 681, 720, 746, 781, 840, 901, 940, 960, 987, 1001, 1036];
  for (const side of [-1, 1]) {
    for (let i = 1; i < supports.length; i++) {
      const a = center(supports[i - 1]), b = center(supports[i]);
      const x = side * (22 + random() * 6);
      const drop = 4 + random() * 9;
      const snapped = random() < 0.24;
      const path = [];
      for (let j = 0; j <= 10; j++) {
        const t = j / 10;
        const point = a.clone().lerp(b, snapped ? 0.36 * t : t);
        point.x += x + Math.sin(t * Math.PI);
        point.y += 22 - (snapped ? 20 * t * t : drop * 4 * t * (1 - t));
        path.push(point);
      }
      world.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 16, 0.19, 5), wire));
    }
  }
  models(world, "trestle", trestles, slots);
  const halo = new THREE.MeshBasicNodeMaterial({ color: 0xff8b23, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  halo.opacityNode = smoothstep(0.5, 0, length(uv().sub(0.5))).pow(3).mul(0.6);
  instanced(world, new THREE.PlaneGeometry(), halo, lamps).castShadow = false;
  return (t: number) => wheels.forEach((wheel, i) => { wheel.rotation.z = (i % 2 ? -1 : 1) * t * 0.43; });
}

function carts(world: World, slots: Finishes): Encounter[] {
  const cable = new THREE.CylinderGeometry(0.19, 0.19, 1, 6);
  const steel = world.mat(0xa69880, { metalness: 0.6 });
  return [6, 6.5, 7, 7.5, 8].map((node, i) => {
    const path = world.course.nodeFrame(node).position;
    const lift = i > 0 && i < 4;
    const side = i === 2 || i === 3 ? 1 : -1;
    const cart = model(world, "cart", slots);
    cart.name = "cart-" + node;
    const body: Volume = { kind: "box", center: cart.position, half: new THREE.Vector3(6.5, 5.1, 3.5), yaw: 0 };
    const sparks = lift ? null : debris(world, true, false, i);
    const pulley = lift ? model(world, "pulley", slots) : null;
    const ropes: THREE.Mesh[] = [];
    if (pulley) {
      const gantry = model(world, "gantry", slots);
      gantry.position.copy(center(startZ - path.z)).y = path.y;
      for (const sign of [-1, 1]) {
        const post = gantry.position.clone().add(new THREE.Vector3(29 * sign, 0, 0));
        world.solid({ kind: "box", center: post, half: new THREE.Vector3(2, 35, 5.6), yaw: 0 });
        ropes.push(world.add(new THREE.Mesh(cable, steel), cart));
      }
      world.solid({ kind: "box", center: gantry.position.clone().add(new THREE.Vector3(0, 26, 0)), half: new THREE.Vector3(34, 4, 5), yaw: 0 });
    }
    return (p, r) => {
      const gap = p.z - path.z;
      const phase = THREE.MathUtils.clamp(gap / (lift ? 78 : 87), -1, 1);
      // The outer hoists descend while the middle hoist rises.
      // At the crossing plane the nearest edge passes 6 m from the guide.
      const sweep = phase * (0.44 + 0.56 * Math.abs(phase));
      const lateral = lift ? 9 * Math.sin(sweep * Math.PI * 1.65) : 34 * Math.sin(sweep * Math.PI / 2);
      const rise = lift ? (i === 2 ? -1 : 1) * 13 * Math.sin(phase * Math.PI / 2) : 0;
      cart.position.set(path.x - side * (12.5 + lateral), path.y + rise, path.z);
      sparks?.(gap, cart.position, side);
      if (pulley) {
        pulley.position.set(cart.position.x, path.y + 23, path.z);
        const h = pulley.position.y - cart.position.y - 4;
        ropes.forEach((rope, j) => {
          rope.scale.y = h;
          rope.position.set(j ? 5 : -5, 2.2 + h / 2, -2.2);
        });
        if (p.y > cart.position.y + 2 && p.y < pulley.position.y && ropes.some(rope =>
          Math.hypot(p.x - cart.position.x - rope.position.x, gap - rope.position.z) < r + 0.19)) {
          return "You clipped a hoist cable.";
        }
      }
      if (volumeHit(body, p, r)) return "You hit an ore cart.";
    };
  });
}

// Vertical distance from the guide line to the carved shell, so stone hangs from
// and comes to rest on the visible rock rather than the idealised ellipse.
function shellHeight(outside: Shell, x: number, z: number, sign: 1 | -1) {
  const y = startY - (startZ - z) / slope;
  const probe = new THREE.Vector3(x, y, z);
  let inside = 0, beyond = 400;
  for (let k = 0; k < 20; k++) {
    probe.y = y + sign * (inside + beyond) / 2;
    if (outside(probe, 0)) beyond = (inside + beyond) / 2;
    else inside = (inside + beyond) / 2;
  }
  return y + sign * beyond;
}

type Shell = Awaited<ReturnType<typeof carve>>;

// A broad shower of falling stone in the chambers, then successive fans of
// mythril in the passages. Each mesh and its hit test use the same axis and tip.
function cascade(world: World, slots: Finishes, outside: Shell, name: "fang" | "shard" | "splinter"): Encounter {
  const stone = name === "fang";
  const falling = name !== "splinter";
  const random = rng(stone ? 703 : falling ? 809 : 611);
  const pieces: { anchor: THREE.Vector3; direction: THREE.Vector3; rotation: THREE.Quaternion;
    scale: THREE.Vector3; width: number; length: number; trigger: number; duration: number;
    clearance: number; age: number; hanging: number; resting: number }[] = [];
  for (const [index, side] of stations.entries()) {
    if (!side || (index >= 6 && index <= 8) || strikes.has(index) === stone) continue;
    if (name === "shard" && index > 13) continue;
    const count = stone ? 8 : falling ? 10 : 9;
    for (let j = 0; j < count; j++) {
      const lane = j % 2 ? side : -side;
      const node = index + ((j + random()) / count - 0.5) * 0.73;
      const anchor = world.course.nodeFrame(node).position;
      const width = stone ? 1.25 + random() * 2.4 : falling ? 0.48 + random() * 0.92 : 1.7 + random() * 1.4;
      const length = stone ? 15 + random() * 31 : falling ? 5 + random() * 10 : 67 + random() * 14;
      const angle = falling ? Math.PI : (j * 2.4 + index * 0.76 + random() * 0.48);
      const direction = new THREE.Vector3(Math.sin(angle), Math.cos(angle), 0);
      const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
      const scale = new THREE.Vector3(width, length, width);
      if (!falling) scale.x = scale.z = width / 0.115;
      if (falling) {
        // Alternate the close drops with a much wider curtain in the background.
        anchor.x += lane * (width + (j % 5 < 2 ? 4.3 + random() * 4 : 10 + random() * (stone ? 37 : 12)));
      }
      // Stone waits with its root buried in the roof and finishes with its tip
      // driven into the floor, so every drop has a visible source and landing.
      let hanging = 0, resting = 0;
      if (falling) {
        hanging = anchor.y + length - shellHeight(outside, anchor.x, anchor.z, 1) - 3;
        resting = anchor.y - shellHeight(outside, anchor.x, anchor.z, -1) + length * 0.12;
      }
      pieces.push({ anchor, direction, rotation, scale, width, length,
        trigger: stone ? 38 + random() * 42 : falling ? 74 + random() * 57 : 54 + random() * 17,
        duration: (stone ? 1.05 : 0.68) + random() * 0.42,
        clearance: 4.5 + random() * 3.5, age: -1, hanging, resting });
    }
  }
  const batches = Array.from(world.assets.slots(name), ([, geometry]) => {
    const mesh = world.add(new THREE.InstancedMesh(geometry, stone ? slots.shale : slots.mineral, pieces.length));
    mesh.name = stone ? "rockfall" : falling ? "shard-rain" : "crystal-wave";
    mesh.castShadow = false;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    return mesh;
  });
  const matrix = new THREE.Matrix4();
  const base = new THREE.Vector3();
  const local = new THREE.Vector3();
  return (p, radius, dt) => {
    let count = 0;
    let impact;
    for (const piece of pieces) {
      const { anchor, direction, rotation, scale, width, length, trigger, duration, hanging, resting } = piece;
      const gap = p.z - anchor.z;
      if (dt === 0) piece.age = -1;
      if (!dt) continue;
      if (falling) {
        if (gap > 450 && piece.age < 0) continue;
        if (gap <= trigger) piece.age = Math.max(0, piece.age) + dt;
      } else {
        if (gap > trigger || gap < -38 || (piece.age < 0 && gap < 0)) continue;
        piece.age = Math.max(0, piece.age) + dt;
      }
      let travel;
      if (falling) {
        const t = THREE.MathUtils.clamp(piece.age / duration, 0, 1);
        travel = lerp(hanging, resting, t * t);
      } else {
        travel = -piece.clearance - 85 * (1 - ease(piece.age, 0, 0.17) + ease(-gap, 4, 14));
      }
      base.copy(anchor).addScaledVector(direction, travel - length);
      matrix.compose(base, rotation, scale);
      for (const batch of batches) batch.setMatrixAt(count, matrix);
      count++;
      if (Math.abs(gap) > width + radius) continue;
      local.subVectors(p, base);
      const along = local.dot(direction);
      if (along < -radius || along > length + radius) continue;
      const reach = radius + width * (1 - ease(along / length, 0.7, 1));
      if (local.addScaledVector(direction, -along).lengthSq() < reach ** 2) {
        impact = stone ? "Caught in the rockfall." : "You clipped the mythril cascade.";
      }
    }
    for (const mesh of batches) {
      mesh.count = count;
      if (count) mesh.instanceMatrix.needsUpdate = true;
    }
    return impact;
  };
}

// The fragments share the strike clock and follow its local axis.
function debris(world: World, cart: boolean, falling: boolean, seed: number) {
  const random = rng(seed);
  const particles = Array.from({ length: cart ? 26 : 42 }, () => ({
    phase: random(), angle: random() * tau, speed: 0.45 + random() * 0.55,
  }));
  const material = new THREE.MeshBasicNodeMaterial({ color: cart ? 0xffae43 : falling ? 0xe5b599 : 0x69fff5 });
  material.color.multiplyScalar(cart ? 3 : 1.5);
  const pieces = world.add(new THREE.InstancedMesh(new THREE.OctahedronGeometry(), material, particles.length));
  pieces.visible = false;
  pieces.castShadow = false;
  pieces.frustumCulled = false;
  const piece = new THREE.Object3D();
  return (gap: number, origin: THREE.Vector3, side: number, rotation?: THREE.Quaternion, age = 0) => {
    pieces.visible = cart ? gap < 108 && gap > -14 : age > 0 && age < 0.74;
    if (rotation) pieces.quaternion.copy(rotation);
    if (!pieces.visible) return;
    pieces.position.copy(origin);
    particles.forEach(({ phase, angle, speed }, i) => {
      const t = cart ? (phase + (180 - gap) / 12) % 1 : ease(age, phase * 0.19, 0.48 + phase * 0.26);
      const size = (cart ? 0.13 : 0.48) * speed * Math.sin(t * Math.PI);
      if (cart) {
        piece.position.set((i % 2 ? 4 : -4) - side * t * 6, -5 + t * (7 * speed - 8 * t), 2.8 + t * speed);
        piece.scale.set(size * 3, size, size);
      } else {
        const spread = 4 + speed * t * 10;
        // The fang's frame points down, so its chips leap back up off the stalagmite.
        const y = falling ? 74 - t * (30 * speed - 26 * t) : 48 + t * (40 * speed - 14 * t);
        piece.position.set(Math.cos(angle) * spread, y, Math.sin(angle) * spread);
        piece.scale.set(size, size * 2.4, size);
      }
      piece.rotation.set(angle, 0, cart ? side * (t - 0.3) : t * 4 + angle);
      piece.updateMatrix();
      pieces.setMatrixAt(i, piece.matrix);
    });
    pieces.instanceMatrix.needsUpdate = true;
  };
}

function obstacles(world: World, slots: Finishes, industrial: Finishes, outside: Shell) {
  const moves = carts(world, industrial);
  stations.forEach((side, i) => {
    if (!side) return;
    const d = distances[i];
    const { y, z } = world.course.points[i];
    const x = axis(d);
    if (i >= 6 && i <= 8) return;
    const tilt = strikes.get(i);
    const falling = tilt === undefined;
    const chips = debris(world, false, falling, i);
    const spike = model(world, falling ? "fang" : "splinter", slots);
    spike.name = "strike-" + i;
    // Rotate the entire local frame, including the shower of chips and hit test.
    const direction = falling ? new THREE.Vector3(0, -1, 0)
      : new THREE.Vector3(side * Math.sin(tilt), Math.cos(tilt), 0);
    spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
    const reach = falling ? 78 : 84;
    const overshoot = falling ? 54 : 7 + 17 * direction.y ** 2;
    spike.scale.set(falling ? 8 : 63, reach, falling ? 8 : 63);
    const target = new THREE.Vector3(x, y, z);
    const local = new THREE.Vector3();
    const trigger = [53, 61, 49, 57, 65][i % 5];
    const duration = falling ? 0.29 : 0.17;
    // The fang breaks from a stump in the roof and spears into a stalagmite
    // beneath the lane, which holds it across the flight line.
    let start = falling ? -66 : -88;
    if (falling) {
      const ceiling = shellHeight(outside, x, z, 1);
      const floor = shellHeight(outside, x, z, -1);
      const stump = model(world, "crag", slots);
      stump.name = "stump-" + i;
      stump.rotation.x = Math.PI;
      stump.position.set(x, ceiling + 6, z);
      stump.scale.set(11, 17, 11);
      start = y + reach - (ceiling - 10);
      const mound = model(world, "crag", slots);
      mound.name = "stalagmite-" + i;
      mound.position.set(x, floor - 8, z);
      mound.scale.set(14, y - overshoot + 4 - mound.position.y, 20);
      world.solid({ kind: "cylinder", x, z, radius: 14, topRadius: 6,
        bottom: mound.position.y, top: mound.position.y + mound.scale.y });
    }
    let age = -1;
    moves.push((p, r, dt) => {
      const gap = p.z - z;
      if (dt === 0) age = -1;
      else if (age >= 0 || gap <= trigger) age = Math.max(0, age) + dt;
      const t = THREE.MathUtils.clamp(age / duration, 0, 1);
      const snap = falling ? t * t : 1 - (1 - t) ** 4;
      // Only the crystal strikes recoil after impact.
      const rebound = Math.max(0, age - duration);
      const recoil = 3 * Math.sin(34 * rebound) * Math.exp(-11 * rebound);
      // A loosening fang shivers in its socket just before it lets go.
      const shiver = falling && age < 0 ? 0.35 * ease(trigger + 18 - gap, 0, 18) : 0;
      const travel = lerp(start, overshoot, snap) + (falling ? 0 : recoil);
      spike.visible = falling || (age > 0 && gap > -65);
      spike.position.copy(target).addScaledVector(direction, travel - reach);
      spike.position.x += shiver * Math.sin(gap * 9);
      chips(gap, spike.position, side, spike.quaternion, falling ? age - duration : age);
      if (!spike.visible || Math.abs(gap) > 12) return;
      local.subVectors(p, spike.position);
      const along = local.dot(direction);
      if (along < -r || along > reach + r) return;
      const taper = falling ? 0.63 : 0.77;
      const width = 8 * (1 - ease(along / reach, taper, 1));
      if (local.addScaledVector(direction, -along).lengthSq() < (width + r) ** 2) {
        return falling ? "A stalactite caught you." : "You struck a mythril pillar.";
      }
    });
  });
  moves.push(cascade(world, slots, outside, "fang"), cascade(world, slots, outside, "shard"),
    cascade(world, slots, outside, "splinter"));
  return (p: THREE.Vector3, r: number, dt: number) => {
    for (const move of moves) {
      const impact = move(p, r, dt);
      if (impact) return impact;
    }
  };
}

// The outer limbs curl toward the camera while the smaller eyes watch the pilot.
// Each tendril stays outside the flight opening, even at maximum displacement.
function tendrils(world: World, mouth: THREE.Group, iris: THREE.Material) {
  const hide = new THREE.MeshStandardNodeMaterial({ color: 0x2a0b24, roughness: 0.27, metalness: 0.25 });
  const t = uv().x;
  const phase = positionLocal.y.mul(0.18).add(positionLocal.x.mul(0.12));
  const wave = time.mul(1.9).add(t.mul(7)).add(phase);
  hide.positionNode = positionLocal.add(vec3(sin(wave), sin(wave.mul(1.25)), sin(wave.mul(0.7))).mul(t.pow(2)).mul(4));
  hide.emissiveNode = color("#aa0e26").mul(normalView.z.abs().oneMinus().pow(3)).mul(0.52);
  const random = rng(848);
  const lens = new THREE.CircleGeometry(1, 36);
  const socket = new THREE.SphereGeometry(1, 16, 12);
  const eyes: THREE.Mesh[] = [];
  const lids = world.mat(0x390d25, { roughness: 0.27, emissive: 0x320615 });
  for (let j = 0; j < 11; j++) {
    const a = tau * (j + random() * 0.38) / 11;
    const reach = 23 + random() * 26;
    const path = [];
    for (let k = 0; k <= 24; k++) {
      const u = k / 24;
      const angle = a + Math.sin(u * 5 + j) * u * 0.68;
      const radius = 20 + 11 * Math.sin(u * Math.PI) + Math.sin(u * 9 + j) * 2;
      path.push(new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 3 + u * reach));
    }
    const curve = new THREE.CatmullRomCurve3(path);
    const tube = new THREE.TubeGeometry(curve, 56, 3, 10);
    const points = tube.getAttribute("position");
    const point = new THREE.Vector3();
    for (let row = 0; row <= 56; row++) {
      const u = row / 56;
      const center = curve.getPointAt(u);
      for (let k = row * 11; k < row * 11 + 11; k++) {
        point.fromBufferAttribute(points, k).sub(center).multiplyScalar((1 - u ** 1.65) * (1 + 0.09 * Math.sin(row * 2.2))).add(center);
        points.setXYZ(k, point.x, point.y, point.z);
      }
    }
    tube.computeVertexNormals();
    world.add(new THREE.Mesh(tube, hide), mouth).castShadow = false;
    const size = 1.1 + random() * 1.35;
    const bulb = world.add(new THREE.Mesh(socket, lids), mouth);
    bulb.position.copy(path[2]);
    bulb.position.z += 3.6;
    bulb.scale.set(size * 1.6, size * 1.4, size);
    const eye = world.add(new THREE.Mesh(lens, iris), mouth);
    eye.position.copy(bulb.position).z += size + 0.2;
    eye.scale.setScalar(size);
    eyes.push(eye);
  }
  return (clock: number) => {
    eyes.forEach((eye, j) => {
      eye.scale.y = eye.scale.x * (0.86 - 0.85 * Math.max(0, Math.sin(clock * 1.8 + j * 7)) ** 85);
      eye.rotation.z = 0.24 * Math.sin(clock + j);
    });
  };
}

function underworld(world: World) {
  const end = world.course.finish;
  const mouth = model(world, "maw");
  mouth.position.copy(end.position);
  mouth.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), end.tangent.clone().negate());
  const iris = new THREE.MeshBasicNodeMaterial();
  const p = uv().sub(0.5).mul(2);
  const r = length(p);
  const a = atan(p.y, p.x);
  const spiral = a.add(r.mul(3.4)).sub(time.mul(0.42));
  const noise = mx_noise_float(vec2(sin(spiral).mul(8), r.mul(14).add(time)));
  const fibers = sin(a.mul(97).add(noise.mul(5)).add(r.mul(12))).mul(0.5).add(0.5);
  const pupil = p.x.sub(sin(time.mul(0.76)).mul(0.075));
  const slit = length(vec2(pupil.mul(sin(time.mul(2.3)).mul(0.9).add(3.75)), p.y.mul(1.27)));
  const veins = mx_noise_float(vec2(a.mul(31).add(noise), r.mul(6).sub(time.mul(0.6))));
  const fire = mix(color("#210219"), color("#ff3715"), fibers.mul(0.35).add(noise.mul(0.62)).add(veins.mul(0.57)).add(0.19));
  const limbus = smoothstep(0.66, 1, r).pow(4);
  const corona = color("#ffbd63").mul(smoothstep(1.37, 0.91, slit).pow(2)).mul(2.2);
  iris.colorNode = mix(color("#04000b"), fire.add(corona).add(color("#ff1b09").mul(limbus)),
    smoothstep(0.89, 0.99, slit.add(noise.mul(0.15))));
  world.add(new THREE.Mesh(new THREE.CircleGeometry(portalRadius, 96), iris), mouth).castShadow = false;
  // After the chase camera crosses the iris the tunnel disappears into darkness.
  const voidMesh = world.add(new THREE.Mesh(new THREE.SphereGeometry(38, 32, 16),
    new THREE.MeshBasicNodeMaterial({ color: 0x070010, side: THREE.BackSide })), mouth);
  voidMesh.position.z = -38;
  voidMesh.castShadow = false;
  const flare = new THREE.MeshBasicNodeMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const distance = length(uv().sub(0.5));
  flare.colorNode = color("#ff3022").mul(sin(time.mul(2.2)).mul(0.065).add(0.18));
  flare.opacityNode = smoothstep(0.12, 0.22, distance).mul(smoothstep(0.46, 0.18, distance));
  const heat = world.add(new THREE.Mesh(new THREE.PlaneGeometry(78, 78), flare), mouth);
  heat.position.z = 15;
  heat.castShadow = false;
  const blink = tendrils(world, mouth, iris);
  const pivot = mouth.quaternion.clone();
  return (t: number) => {
    blink(t);
    mouth.quaternion.copy(pivot);
    mouth.rotateZ(0.065 * Math.sin(t * 0.7));
  };
}

// Rotate the lunar scene so west becomes the mine’s local -Z.
// Rebase the island and the ascending bridge together with the landing deck.
function lunarRim(world: World) {
  const pad = new THREE.Vector3(0, moonPad.elevation, startZ);
  const deck = pad.y + moonPad.deck;
  const island = (p: THREE.Vector3, radius: number) => {
    const base = model(world, "foundation");
    base.position.copy(p);
    base.scale.setScalar(radius / 43);
    const cliff = model(world, "escarpment");
    cliff.position.copy(p).y -= 125;
    cliff.scale.set(radius * 0.96, 125 - radius * 0.43, radius * 0.96);
    world.solid({ kind: "cylinder", x: p.x, z: p.z, radius, bottom: p.y - 125, top: p.y });
  };
  island(pad, moonPad.foundation);
  const landing = model(world, "pad");
  landing.name = "lunar-pad";
  landing.position.copy(pad);
  landing.rotation.y = -mineYaw;
  world.solid({ kind: "cylinder", x: 0, z: pad.z, radius: moonPad.radius, bottom: pad.y, top: deck });
  const hub = new THREE.Vector3(100, 3, startZ);
  island(hub, 44);
  const observatory = model(world, "observatory");
  observatory.name = "observatory";
  observatory.position.copy(hub);
  observatory.rotation.y = -mineYaw;
  const slope = Math.atan2(deck - hub.y, 100 - moonPad.radius);
  const span = Math.hypot(deck - hub.y, 100 - moonPad.radius) / 4;
  for (let i = 0; i < 4; i++) {
    const bridge = model(world, "bridge");
    bridge.position.copy(hub).addScaledVector(new THREE.Vector3(-Math.cos(slope), Math.sin(slope), 0), i * span);
    bridge.rotation.set(0, -Math.PI, slope, "YXZ");
    bridge.scale.x = span / 24;
  }
  mineMouth(world, world.course.start.position, 0);
}

// The wall, bone and connective tissue form a single irregular passage. Bend
// the Blender mesh along the course and bucket its faces by depth for contact.
async function passages(world: World) {
  const ivory = new THREE.MeshStandardNodeMaterial({ roughness: 0.53 });
  const flesh = new THREE.MeshStandardNodeMaterial({ roughness: 0.29, side: THREE.DoubleSide });
  const p = positionWorld;
  const folds = mx_noise_float(p.mul(vec3(0.34, 0.52, 0.17)));
  const fibers = mx_noise_float(p.mul(vec3(1.6, 2.3, 0.36)).add(folds.mul(2)));
  const pulse = sin(time.mul(3.2).add(p.z.mul(0.13)).add(folds)).mul(0.13).add(0.38);
  const muscle = vertexColor().rgb.mul(fibers.mul(0.32).add(folds.mul(0.44)).add(0.69));
  flesh.colorNode = muscle;
  flesh.roughnessNode = smoothstep(-0.55, 0.65, fibers).mul(0.31).add(0.17);
  const wet = normalView.z.abs().oneMinus().pow(4);
  flesh.emissiveNode = muscle.mul(pulse).add(color("#ff8999").mul(wet).mul(smoothstep(0.1, 0.66, fibers).mul(0.34).add(0.022)));
  ivory.colorNode = mix(vertexColor().rgb, color("#6c1624"), smoothstep(0.1, 0.68, folds.add(fibers.mul(0.29))));
  ivory.emissiveNode = vertexColor().rgb.mul(color("#ff8e67")).mul(fibers.mul(0.12).add(0.34));

  const walls = model(world, "carcass", { ivory, flesh });
  walls.name = "ribcage";
  const chunks: { geometry: THREE.BufferGeometry; bins: number[][] }[] = [];
  const depth = 8;
  for (const child of walls.children) {
    if (!(child instanceof THREE.Mesh)) continue;
    const geometry: THREE.BufferGeometry = child.geometry.clone();
    child.geometry = geometry;
    const points = geometry.getAttribute("position");
    for (let i = 0; i < points.count; i++) {
      const d = 2090 - points.getZ(i);
      points.setXYZ(i, points.getX(i) + axis(d), points.getY(i) + startY - d / slope - 4, startZ - d);
      if (i % 8192 === 0) await world.slice();
    }
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    const bins: number[][] = [];
    const index = geometry.index;
    const z = (i: number) => -points.getZ(index ? index.getX(i) : i);
    for (let i = 0; i < (index?.count ?? points.count); i += 3) {
      const a = z(i), b = z(i + 1), c = z(i + 2);
      const lo = Math.floor(Math.min(a, b, c) / depth);
      const hi = Math.floor(Math.max(a, b, c) / depth);
      for (let k = lo; k <= hi; k++) (bins[k] ??= []).push(i);
    }
    chunks.push({ geometry, bins });
    await world.slice();
  }
  const triangle = new THREE.Triangle();
  const closest = new THREE.Vector3();
  return (p: THREE.Vector3, radius: number) => {
    if (p.z > startZ - 2080 || p.z < startZ - 2390) return false;
    for (const { geometry, bins } of chunks) {
      const points = geometry.getAttribute("position");
      const index = geometry.index;
      for (let k = Math.floor((-p.z - radius) / depth); k <= Math.floor((-p.z + radius) / depth); k++) {
        for (const i of bins[k] ?? []) {
          triangle.a.fromBufferAttribute(points, index ? index.getX(i) : i);
          triangle.b.fromBufferAttribute(points, index ? index.getX(i + 1) : i + 1);
          triangle.c.fromBufferAttribute(points, index ? index.getX(i + 2) : i + 2);
          if (triangle.closestPointToPoint(p, closest).distanceToSquared(p) <= radius * radius) return true;
        }
      }
    }
    return false;
  };
}

async function buildMine(world: World) {
  lunarRim(world);
  const tissueHit = await passages(world);
  const slots = finishes();
  const outside = await carve(world, slots);
  galleries(world, slots);
  const drift = depositHeart(world, slots);
  const sparkle = await deposits(world, slots);
  const industrial = foundry(slots);
  const turn = shaft(world, industrial);
  const danger = obstacles(world, slots, industrial, outside);
  danger(world.course.start.position, 0, 0);
  const portal = underworld(world);
  return {
    portalRadius,
    launchLift: 10,
    encounter(p: THREE.Vector3, r: number, dt: number) {
      if (tissueHit(p, r)) return "You struck the exposed ribs.";
      if (outside(p, r)) return "You clipped the cavern wall.";
      return danger(p, r, dt);
    },
    update(t: number) {
      drift(t);
      turn(t);
      sparkle(t);
      portal(t);
    },
  };
}
