import * as THREE from "three/webgpu";
import {
  color,
  float,
  fract,
  materialOpacity,
  mix,
  mx_noise_float,
  normalView,
  positionLocal,
  positionWorld,
  smoothstep,
  time,
  uv,
  vec3,
  vec4,
  vertexColor,
} from "three/tsl";
import { at, clearOfCourse, fbm, instanced, model, models, ridged, rng, type LevelDef } from "../level";
import type { World } from "../world";

/** Towards the sun: low in the east and a little behind the base view, so shadows run long to the west. */
const SUN: [number, number, number] = [0.75, 0.24, 0.5];

/** The base sits on the flat floor of this crater. */
const BASE = { x: 20, z: -860, radius: 310, floor: -34 };
const PAD_DECK = 9;
/** The mothership is modelled at 1/2.4 scale (`blender/moon_base.py`). */
const SHIP_SCALE = 2.4;

/** A point of the ship model in Blender axes (x starboard, y nose, z up) to game axes (x, z, -y). */
function shipLocal(x: number, y: number, z: number) {
  return new THREE.Vector3(x, z, -y).multiplyScalar(SHIP_SCALE);
}

/** Lip of the launch bay deck (`blender/moon_base.py` LIP). */
const LIP = shipLocal(0, -63.5, -3);

/** 1 − smoothstep: 1 at or below `from`, easing to 0 at `to`. (MathUtils.smoothstep needs min < max.) */
function fadeOut(x: number, from: number, to: number) {
  return 1 - THREE.MathUtils.smoothstep(x, from, to);
}

type Crater = { x: number; z: number; r: number; depth: number; rim: number; flat?: number; rays?: boolean };

const CRATERS: Crater[] = [
  { x: BASE.x, z: BASE.z, r: BASE.radius, depth: -BASE.floor, rim: 16, flat: 0.62 },
  // A deep crater right under the ship, so the run starts high above the ground.
  { x: -150, z: 1540, r: 210, depth: 70, rim: 14, flat: 0.3 },
  { x: -80, z: 1250, r: 120, depth: 30, rim: 10 },
  { x: 160, z: 1080, r: 80, depth: 20, rim: 8 },
  { x: 60, z: 650, r: 200, depth: 18, rim: 8, flat: 0.4 },
  { x: -130, z: 330, r: 170, depth: 45, rim: 14, rays: true },
  { x: 180, z: -80, r: 90, depth: 22, rim: 9 },
  { x: -40, z: -300, r: 70, depth: 18, rim: 6 },
  { x: -620, z: 900, r: 260, depth: 50, rim: 18 },
  { x: 650, z: 400, r: 300, depth: 55, rim: 20, flat: 0.45 },
  { x: -700, z: -300, r: 220, depth: 45, rim: 16 },
  { x: 620, z: -700, r: 200, depth: 40, rim: 15, rays: true },
  { x: 520, z: 1420, r: 200, depth: 38, rim: 14 },
  { x: -420, z: -1150, r: 170, depth: 30, rim: 12 },
];

const HILLS = [
  { x: 460, z: 1080, r: 170, h: 95 },
  { x: -480, z: 600, r: 210, h: 110 },
  { x: 430, z: -300, r: 160, h: 70 },
  { x: -380, z: -820, r: 190, h: 65 },
  { x: 380, z: 820, r: 140, h: 60 },
];

/** Bowl with a raised rim and an ejecta apron. `flat` keeps the inner fraction of the floor level. */
function craterProfile(d: number, c: Crater) {
  const t = d / c.r;
  if (t < 1) {
    const u = Math.max(0, (t - (c.flat ?? 0)) / (1 - (c.flat ?? 0)));
    return -c.depth + (c.depth + c.rim) * u * u * (3 - 2 * u);
  }
  const k = (t - 1) / 0.55;
  return c.rim * Math.exp(-k * k);
}

function cellHash(ix: number, iz: number, salt: number) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(salt, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const SMALL_CELL = 150;

/** A scatter of small craters, one candidate per 150 m cell, kept off the base floor. */
function smallCraters(x: number, z: number) {
  let h = 0;
  const cx = Math.floor(x / SMALL_CELL);
  const cz = Math.floor(z / SMALL_CELL);
  for (let i = cx - 1; i <= cx + 1; i++) {
    for (let j = cz - 1; j <= cz + 1; j++) {
      if (cellHash(i, j, 1) > 0.62) continue;
      const px = (i + 0.15 + cellHash(i, j, 2) * 0.7) * SMALL_CELL;
      const pz = (j + 0.15 + cellHash(i, j, 3) * 0.7) * SMALL_CELL;
      if (Math.hypot(px - BASE.x, pz - BASE.z) < BASE.radius * 1.15) continue;
      const r = 10 + cellHash(i, j, 4) ** 2 * 48;
      const d = Math.hypot(x - px, z - pz);
      if (d > r * 2.5) continue;
      h += craterProfile(d, { x: px, z: pz, r, depth: r * 0.24, rim: r * 0.08 });
    }
  }
  return h;
}

/** Ridged highland rising towards the world edge; low on the far (-z) side so Earth clears the horizon. */
function edgeRange(x: number, z: number) {
  const edge = 2000 - Math.max(Math.abs(x), Math.abs(z));
  const t = fadeOut(edge, 60, 520);
  if (t <= 0) return 0;
  const far = fadeOut(z, -1500, -1300) * fadeOut(Math.abs(x), 1100, 1700);
  // Also low behind the start, where the mothership's hull reaches back ~290 m.
  const behindShip = THREE.MathUtils.smoothstep(z, 1500, 1700) * fadeOut(Math.abs(x + 160), 260, 520);
  const amplitude = THREE.MathUtils.lerp(170, 30, Math.max(far, behindShip));
  const crest = ridged(x * 0.0021 + 4.1, z * 0.0021 - 1.7, 4);
  return t * amplitude * (0.3 + 0.9 * crest * crest);
}

function moonHeight(x: number, z: number) {
  // Plateau under the ship stepping down to the base basin, so the course keeps the ground close.
  let h = 115 * THREE.MathUtils.clamp((z + 480) / 1800, 0, 1);
  const dBase = Math.hypot(x - BASE.x, z - BASE.z);
  const calm = THREE.MathUtils.smoothstep(dBase, BASE.radius * 0.55, BASE.radius * 0.9);
  h += (fbm(x * 0.0016, z * 0.0016) * 14 + fbm(x * 0.006 + 3, z * 0.006 - 2, 4) * 3) * calm;
  // The Spine: a long ridge the course crosses through a pass.
  const spineZ = 880 + 60 * Math.sin(x * 0.0035);
  const sk = (z - spineZ) / 140;
  h += 100 * Math.exp(-sk * sk) * (0.55 + 0.6 * ridged(x * 0.004, z * 0.004, 4)) * fadeOut(Math.abs(x), 900, 1500);
  for (const hill of HILLS) {
    const k = Math.hypot(x - hill.x, z - hill.z) / hill.r;
    h += hill.h * Math.exp(-k * k * 1.6) * (0.8 + 0.3 * ridged(x * 0.006, z * 0.006, 3));
  }
  for (const c of CRATERS) {
    const d = Math.hypot(x - c.x, z - c.z);
    if (d < c.r * 2.6) h += craterProfile(d, c);
  }
  h += smallCraters(x, z) * calm;
  return h + edgeRange(x, z);
}

/** Graded roads between the base's buildings (x, z polylines), painted darker into the regolith. */
const ROADS: [number, number][][] = [
  [[-35, -880], [-60, -940], [-70, -980]],
  [[-35, -880], [-90, -820], [-140, -770]],
  [[10, -905], [55, -930], [94, -952], [140, -955]],
  [[140, -860], [170, -890], [190, -935]],
  [[94, -952], [70, -995], [10, -1040]],
  [[-70, -980], [-130, -935], [-150, -925]],
];

function distToRoads(x: number, z: number) {
  let best = Infinity;
  for (const road of ROADS) {
    for (let i = 0; i < road.length - 1; i++) {
      const [ax, az] = road[i];
      const [bx, bz] = road[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
  }
  return best;
}

const ROAD = new THREE.Color("#4a4845");
const REGOLITH = new THREE.Color("#8d8c8a");
const MARE = new THREE.Color("#4f4e4c");
const SCARP = new THREE.Color("#67655f");
const EJECTA = new THREE.Color("#cfcdc8");
const FLOOR = new THREE.Color("#7b7a77");
const tmp = new THREE.Color();

function moonPaint(_h: number, steep: number, x: number, z: number, out: THREE.Color) {
  // Dark maria in broad patches with ragged edges, against brighter highland.
  const mare = fbm(x * 0.0009 + 9, z * 0.0009 - 4, 5) + fbm(x * 0.006, z * 0.006, 3) * 0.12;
  out.copy(REGOLITH).lerp(MARE, THREE.MathUtils.smoothstep(mare, 0.1, 0.4) * 0.85);
  for (const c of CRATERS) {
    if (!c.rays) continue;
    const dx = x - c.x;
    const dz = z - c.z;
    const d = Math.hypot(dx, dz) / c.r;
    if (d > 5) continue;
    // Bright ejecta: a halo at the rim plus thin radial rays.
    const a = Math.atan2(dz, dx);
    const ray = Math.abs(Math.sin(a * 11 + fbm(a * 3, c.r * 0.01, 2) * 2)) ** 14;
    const k = THREE.MathUtils.smoothstep(d, 0.85, 1.1) * (Math.exp(-(d - 1) * 2.2) * 0.6 + ray * fadeOut(d, 1.4, 5) * 0.7);
    out.lerp(EJECTA, Math.min(k, 0.85));
  }
  const dBase = Math.hypot(x - BASE.x, z - BASE.z) / BASE.radius;
  out.lerp(tmp.copy(FLOOR), fadeOut(dBase, 0.5, 0.62) * 0.7);
  out.lerp(SCARP, THREE.MathUtils.smoothstep(steep, 0.18, 0.5) * 0.6);
  if (dBase < 1.2) out.lerp(ROAD, fadeOut(distToRoads(x, z), 4, 9) * 0.75);
}

/** Anti-gravity lift beam: a tube of light with bands climbing it, brightest at its silhouette, fading at the top. */
function beamMaterial(tint: string) {
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const climb = fract(positionWorld.y.div(9).sub(time.mul(1.4)));
  const bands = smoothstep(0.8, 0.96, climb).mul(smoothstep(1, 0.96, climb));
  const edge = float(1).sub(normalView.z.abs()).pow(2);
  const shimmer = mx_noise_float(vec3(positionLocal.x.mul(3), positionWorld.y.mul(0.08).sub(time.mul(0.9)), positionLocal.z.mul(3))).mul(0.5).add(0.5);
  const fade = smoothstep(0, 0.04, uv().y).mul(smoothstep(1, 0.55, uv().y));
  const alpha = edge.mul(0.5).add(0.05).add(bands.mul(0.45)).mul(shimmer.mul(0.5).add(0.6)).mul(fade);
  material.colorNode = vec4(color(tint).mul(1.4), alpha);
  return material;
}

/** Additive glow that fades towards its silhouette; `opacity` is animated per mesh. */
function glowMaterial(tint: string, power: number) {
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  material.colorNode = color(tint);
  material.opacityNode = normalView.z.abs().pow(power).mul(materialOpacity);
  return material;
}

/** Fireballs fall at 140 m/s from 650 m out; each meteor repeats on its own period with a fresh target. */
const FALL_SPEED = 140;
const FALL_DROP = 650;
const FALL_TIME = FALL_DROP / FALL_SPEED;

type Meteor = {
  index: number;
  period: number;
  offset: number;
  size: number;
  /** Targets the course between rings 8 and 11 rather than the wider field. */
  onCourse: boolean;
  rock: THREE.Object3D;
  fire: THREE.Object3D;
  flash: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  dust: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  hazard: { position: THREE.Vector3 };
  cycle: number;
  impact: THREE.Vector3;
  heading: THREE.Vector3;
};

async function buildMoonBase(world: World) {
  const rand = rng(77);
  const glass = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.1, transparent: true, depthWrite: false });
  // Glass is nearly clear face-on and silvers towards grazing angles.
  const facing = normalView.z.abs();
  glass.opacityNode = mix(float(0.75), float(0.12), facing.pow(0.6));
  glass.emissiveNode = vertexColor().rgb.mul(facing.oneMinus().pow(3).mul(0.25));
  const hull = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.25 });
  hull.emissiveNode = color("#9fb4d8").mul(float(1).sub(normalView.z.abs()).pow(3).mul(0.35));
  const solar = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.18, metalness: 0.4 });
  // Meteors are painted with orange cracks; only those glow.
  const meteor = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9 });
  const ember = vertexColor().rgb;
  meteor.emissiveNode = ember.mul(smoothstep(0.12, 0.45, ember.r.sub(ember.b)).mul(5));
  // The launch bay is seen from inside, where every surface is edge-on; the prop rim light would wash it out.
  const bay = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 });
  const slots = { glass, hull, solar, meteor, bay };

  const place = (name: string, x: number, z: number, yaw = 0, scale = 1, lift = 0) => {
    const obj = model(world, name, slots);
    obj.position.set(x, world.ground(x, z) + lift, z);
    obj.rotation.y = yaw;
    obj.scale.setScalar(scale);
    return obj;
  };

  // ---------- the ship ----------
  // The run starts on the deck of the mothership's tail bay, 2 m short of the lip, facing out over the drop. The
  // chase camera starts inside the bay, so the hangar frames the first view.
  const start = world.course.start;
  const out = start.tangent.clone().setY(0).normalize();
  const shipYaw = Math.atan2(out.x, out.z);
  const up = new THREE.Vector3(0, 1, 0);
  const ship = model(world, "ship", slots);
  ship.rotation.y = shipYaw;
  ship.scale.setScalar(SHIP_SCALE);
  // The pod hangs ~1.1 m under the glider's origin; 1.8 m keeps it clear of the deck through the countdown bob.
  const lipAt = start.position.clone().addScaledVector(out, 2).add(new THREE.Vector3(0, -1.8, 0));
  const shipHome = lipAt.clone().sub(LIP.clone().applyAxisAngle(up, shipYaw));
  ship.position.copy(shipHome);
  const shipSolid = (center: THREE.Vector3, half: THREE.Vector3) =>
    world.solid({ kind: "box", center: center.applyAxisAngle(up, shipYaw).add(shipHome), half: half.set(Math.abs(half.x), Math.abs(half.y), Math.abs(half.z)), yaw: shipYaw });
  // Hull ahead of the bay, the hull either side of and above it, and the engine nacelles; the bay stays open.
  shipSolid(shipLocal(0, 10, 1), shipLocal(16, 50, 5.8));
  for (const side of [-1, 1]) {
    shipSolid(shipLocal(side * 10.25, -51, 0.5), shipLocal(5.75, 11, 4.8));
    shipSolid(shipLocal(side * 11, -50, -2.2), shipLocal(3.8, 14, 3.8));
  }
  shipSolid(shipLocal(0, -51, 4.3), shipLocal(4.5, 11, 1.6));
  // The bay is in the hull's shadow; its own lights fill it.
  const bayLight = new THREE.PointLight("#ffd9a8", 900, 90, 2);
  bayLight.position.copy(shipLocal(0, -57, 2)).applyAxisAngle(up, shipYaw).add(shipHome);
  world.group.add(bayLight);

  // ---------- the base ----------
  const floor = BASE.floor;
  const dome = new THREE.Vector3(-35, floor, -880);
  place("dome", dome.x, dome.z);
  world.solid({ kind: "cylinder", x: dome.x, z: dome.z, radius: 28, bottom: floor - 5, top: floor + 6.5 });
  world.solid({ kind: "sphere", center: new THREE.Vector3(dome.x, floor + 6.5, dome.z), radius: 22.5 });
  world.solid({ kind: "cylinder", x: dome.x, z: dome.z, radius: 1.5, bottom: floor, top: floor + 36.5 });
  // Habitat modules radiate from the dome's four doors.
  for (const [k, length] of [[0, 1], [1, 0.8], [2, 1], [3, 0.7]] as const) {
    const a = (k * Math.PI) / 2 + 0.35;
    const obj = model(world, "module", slots);
    const dir = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
    obj.position.copy(dome).addScaledVector(dir, 23);
    obj.rotation.y = a;
    obj.scale.set(length, 1, 1);
    const mid = obj.position.clone().addScaledVector(dir, 17 * length + 1.5).setY(floor + 7);
    world.solid({ kind: "box", center: mid, half: new THREE.Vector3(17 * length + 3, 6, 6), yaw: a });
  }

  const greenhouse = new THREE.Vector3(62, floor, -800);
  place("greenhouse", greenhouse.x, greenhouse.z, 2.4);
  world.solid({ kind: "sphere", center: greenhouse.clone().setY(floor + 2), radius: 17.5 });

  const reactor = new THREE.Vector3(140, floor, -860);
  place("reactor", reactor.x, reactor.z, 0.3);
  world.solid({ kind: "cylinder", x: reactor.x, z: reactor.z, radius: 9, bottom: floor - 2, top: floor + 19 });
  world.solid({ kind: "box", center: reactor.clone().setY(floor + 10), half: new THREE.Vector3(19, 7, 1), yaw: 0.3 });
  place("tanks", 165, -820, 1.2);
  place("tanks", 172, -900, 0.9);

  // Landing pad: the finish sits just above its deck, chevrons along the approach.
  const fin = world.course.finish;
  const approach = Math.atan2(-fin.tangent.x, -fin.tangent.z);
  const padCenter = fin.position.clone().addScaledVector(fin.tangent.clone().setY(0).normalize(), 8).setY(floor);
  place("pad", padCenter.x, padCenter.z, approach);
  const deck = floor + PAD_DECK;
  world.solid({ kind: "cylinder", x: padCenter.x, z: padCenter.z, radius: 22, bottom: floor - 4, top: deck });

  const rocketPos = new THREE.Vector3(150, floor, -1010);
  place("rocket", rocketPos.x, rocketPos.z, 2.2);
  world.solid({ kind: "cylinder", x: rocketPos.x, z: rocketPos.z, radius: 4, bottom: floor, top: floor + 36, topRadius: 1 });

  // Raised walkway from the dome's east door towards the pad.
  const walkFrom = new THREE.Vector3(10, floor, -905);
  const walkTo = padCenter.clone().addScaledVector(walkFrom.clone().sub(padCenter).setY(0).normalize(), 24);
  const walkDir = walkTo.clone().sub(walkFrom).setY(0);
  const walkLen = walkDir.length();
  walkDir.normalize();
  const walkYaw = Math.atan2(-walkDir.z, walkDir.x);
  const segments = Math.max(1, Math.round(walkLen / 20));
  const walkItems = [];
  for (let i = 0; i < segments; i++) {
    const p = walkFrom.clone().addScaledVector(walkDir, (i * walkLen) / segments);
    walkItems.push({ position: p.setY(floor), rotation: new THREE.Euler(0, walkYaw, 0), scale: new THREE.Vector3(walkLen / segments / 20, 1, 1) });
  }
  models(world, "walkway", walkItems, slots);
  world.solid({
    kind: "box",
    center: walkFrom.clone().addScaledVector(walkDir, walkLen / 2).setY(floor + 8),
    half: new THREE.Vector3(walkLen / 2, 1.5, 2),
    yaw: walkYaw,
  });

  // ---------- base expansion ----------
  // Footprints already taken, so added structures neither overlap the core base nor crowd the flight path.
  const taken = [
    { x: dome.x, z: dome.z, r: 64 },
    { x: greenhouse.x, z: greenhouse.z, r: 20 },
    { x: reactor.x, z: reactor.z, r: 22 },
    { x: 165, z: -820, r: 10 },
    { x: 172, z: -900, r: 10 },
    { x: padCenter.x, z: padCenter.z, r: 26 },
    { x: rocketPos.x, z: rocketPos.z, r: 12 },
  ];
  for (let i = 0; i <= 8; i++) {
    const p = walkFrom.clone().lerp(walkTo, i / 8);
    taken.push({ x: p.x, z: p.z, r: 5 });
  }
  /** Claims a circle of radius `r` for a prop `height` tall, if it is free and clear of the course. */
  const claim = (x: number, z: number, r: number, height: number) => {
    if (taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + r)) return false;
    if (!clearOfCourse(world, x, z, r + 22, height)) return false;
    taken.push({ x, z, r });
    return true;
  };

  // Hangar facing the dome, a radio telescope, and a mining rig at the crater's south side.
  const hangarAt = new THREE.Vector3(-75, floor, -1005);
  const hangarYaw = Math.atan2(-(dome.x - hangarAt.x), -(dome.z - hangarAt.z));
  if (claim(hangarAt.x, hangarAt.z, 30, 16)) {
    place("hangar", hangarAt.x, hangarAt.z, hangarYaw);
    world.solid({ kind: "box", center: hangarAt.clone().setY(floor + 7.5), half: new THREE.Vector3(15.5, 7.5, 26.5), yaw: hangarYaw });
  }
  if (claim(-150, -925, 14, 30)) {
    place("dish", -150, -925, 2.2);
    world.solid({ kind: "cylinder", x: -150, z: -925, radius: 13, bottom: floor, top: floor + 30 });
  }
  if (claim(5, -1050, 20, 36)) {
    place("drill", 5, -1050, 0.5);
    world.solid({ kind: "cylinder", x: 5, z: -1050, radius: 8, bottom: floor, top: floor + 36, topRadius: 2 });
  }

  // Habitat towers ringing the dome.
  for (const [x, z] of [[-110, -862], [-78, -955], [28, -945], [-20, -812]]) {
    if (!claim(x, z, 9, 38)) continue;
    place("tower", x, z, rand() * 6);
    world.solid({ kind: "cylinder", x, z, radius: 8, bottom: floor, top: floor + 30 });
  }

  // Landers parked near the pad.
  for (const [x, z, yaw] of [[140, -955, 0.4], [55, -1000, 1.9], [150, -1060, 3.1]]) {
    if (!claim(x, z, 7, 12)) continue;
    place("lander", x, z, yaw);
    world.solid({ kind: "cylinder", x, z, radius: 4, bottom: world.ground(x, z), top: world.ground(x, z) + 10 });
  }

  // Container yard east of the reactor: stacks of tinted cargo containers.
  const tints = ["#d9622b", "#e8e9ec", "#2f6fb3", "#c9a23a", "#8a9099", "#b8432f"];
  const crates = [];
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      const x = 168 + col * 15;
      const z = -925 - row * 7;
      if (!claim(x, z, 6, 9)) continue;
      const stack = 1 + Math.floor(rand() * 3);
      for (let k = 0; k < stack; k++) {
        crates.push({ position: new THREE.Vector3(x, world.ground(x, z) + k * 2.62, z), rotation: new THREE.Euler(0, 0.12, 0), color: tints[Math.floor(rand() * tints.length)] });
      }
      world.solid({ kind: "box", center: new THREE.Vector3(x, world.ground(x, z) + stack * 1.31, z), half: new THREE.Vector3(6.2, stack * 1.31, 1.4), yaw: 0.12 });
    }
  }
  models(world, "container", crates, slots, ["paint"]);

  // Solar field: vertical towers turned to the low sun, filling the north-west floor.
  const sunYaw = Math.atan2(SUN[0], SUN[2]);
  const towers = [];
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 9; col++) {
      const x = -215 + col * 19 + (row % 2) * 9;
      const z = -660 - row * 24;
      if (Math.hypot(x - BASE.x, z - BASE.z) > BASE.radius * 0.66 || !claim(x, z, 8.5, 27)) continue;
      const g = world.ground(x, z);
      towers.push({ position: new THREE.Vector3(x, g, z), rotation: new THREE.Euler(0, sunYaw, 0) });
      world.solid({ kind: "box", center: new THREE.Vector3(x, g + 16, z), half: new THREE.Vector3(8, 10.5, 0.6), yaw: sunYaw });
    }
  }
  models(world, "solar", towers, slots);
  await world.slice();

  // Lamps along the roads, each throwing a warm pool of light on the ground.
  const lamps = [];
  for (const road of ROADS) {
    for (let i = 0; i < road.length - 1; i++) {
      const [ax, az] = road[i];
      const [bx, bz] = road[i + 1];
      const length = Math.hypot(bx - ax, bz - az);
      for (let d = 10; d < length; d += 28) {
        const t = d / length;
        const nx = -(bz - az) / length;
        const nz = (bx - ax) / length;
        const x = ax + (bx - ax) * t + nx * 7;
        const z = az + (bz - az) * t + nz * 7;
        if (!claim(x, z, 1.5, 9)) continue;
        lamps.push({ position: new THREE.Vector3(x, world.ground(x, z), z), rotation: new THREE.Euler(0, Math.atan2(nx, nz) - Math.PI / 2, 0) });
        world.solid({ kind: "cylinder", x, z, radius: 0.6, bottom: world.ground(x, z), top: world.ground(x, z) + 9.5 });
      }
    }
  }
  models(world, "lamp", lamps, slots);
  const pool = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const fromCenter = uv().sub(0.5).length().mul(2);
  pool.colorNode = vec4(color("#ffcf8a").mul(0.5), smoothstep(1, 0, fromCenter).pow(2));
  const poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  instanced(
    world,
    poolGeo,
    pool,
    lamps.map((l) => {
      const head = new THREE.Vector3(0.5, 0, 0).applyEuler(l.rotation);
      const x = l.position.x + head.x;
      const z = l.position.z + head.z;
      return { position: new THREE.Vector3(x, world.ground(x, z) + 0.25, z), scale: new THREE.Vector3(16, 1, 16) };
    }),
  );

  const rovers = [
    [70, -910, 0.4],
    [-10, -830, 2.1],
    [100, -1000, -0.8],
    [-90, -930, 1.3],
  ].map(([x, z, yaw]) => ({ position: new THREE.Vector3(x, world.ground(x, z), z), rotation: new THREE.Euler(0, yaw, 0) }));
  models(world, "rover", rovers, slots);
  const crew = [
    [padCenter.x - 26, padCenter.z + 6],
    [padCenter.x - 28, padCenter.z + 9],
    [24, -900],
    [-70, -840],
    [55, -780],
    [118, -880],
  ].map(([x, z]) => ({ position: new THREE.Vector3(x, world.ground(x, z), z), rotation: new THREE.Euler(0, rand() * Math.PI * 2, 0) }));
  models(world, "astronaut", crew, slots);

  for (const [x, z] of [[-160, -610], [230, -760]]) {
    place("mast", x, z, rand() * 6);
    world.solid({ kind: "cylinder", x, z, radius: 3.5, bottom: world.ground(x, z) - 1, top: world.ground(x, z) + 37 });
  }
  await world.slice();

  // ---------- anti-gravity lift ----------
  // A lift beam sits on the course between rings 6 and 7; riding it is how the course climbs.
  const main = at(world, 6.5);
  const liftX = main.position.x;
  const liftZ = main.position.z;
  const liftGround = world.ground(liftX, liftZ);
  const liftHeight = main.position.y - liftGround + 45;
  place("lift", liftX, liftZ, 0.4);
  const beam = beamMaterial("#5ff2d6");
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 48, 1, true).translate(0, 0.5, 0);
  for (const radius of [18, 7]) {
    const mesh = new THREE.Mesh(beamGeo, beam);
    mesh.position.set(liftX, liftGround + 1.5, liftZ);
    mesh.scale.set(radius, liftHeight, radius);
    mesh.renderOrder = 2;
    world.group.add(mesh);
  }
  world.hazards.push({
    kind: "wind",
    volume: { kind: "cylinder", x: liftX, z: liftZ, radius: 22, bottom: liftGround, top: liftGround + liftHeight },
    accel: new THREE.Vector3(0, 30, 0),
  });

  // ---------- levitating dust over a small crater: thick drag ----------
  const dustAt = at(world, 13.6, 26, -4);
  const dustGeo = new THREE.SphereGeometry(1, 32, 16);
  const dust = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const swirl = mx_noise_float(positionLocal.mul(2.2).add(time.mul(0.12))).mul(0.5).add(0.5);
  dust.colorNode = vec4(color("#b9b2a6").mul(0.9), swirl.mul(normalView.z.abs().pow(2)).mul(0.35));
  const dustMesh = new THREE.Mesh(dustGeo, dust);
  dustMesh.position.copy(dustAt.position);
  dustMesh.scale.set(34, 18, 34);
  dustMesh.renderOrder = 2;
  world.group.add(dustMesh);
  world.hazards.push({ kind: "slow", volume: { kind: "sphere", center: dustAt.position.clone(), radius: 26 }, drag: 0.35 });

  // ---------- meteor shower ----------
  // Fireballs rain steeply out of the sky: most across the course between rings 8 and 11, a few further afield.
  // Each falls for ~4.6 s, hits with a flash and a dust burst, then falls again somewhere new.
  const trail = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const heat = uv().y;
  const flicker = mx_noise_float(vec3(positionLocal.x.mul(4), heat.mul(12).sub(time.mul(9)), positionLocal.z.mul(4))).mul(0.35).add(0.75);
  trail.colorNode = vec4(
    mix(color("#fff3d6"), mix(color("#ff9a3a"), color("#ff4a1f"), smoothstep(0.3, 1, heat)), smoothstep(0, 0.2, heat)).mul(2),
    heat.oneMinus().pow(1.6).mul(normalView.z.abs().pow(1.2)).mul(flicker),
  );
  // Head at y=0 (radius 1), tail at y=1.
  const trailGeo = new THREE.CylinderGeometry(0.05, 1, 1, 20, 1, true).translate(0, 0.5, 0);
  const sphereGeo = new THREE.SphereGeometry(1, 24, 16);
  const halo = glowMaterial("#ffb45e", 2.5);
  const meteors: Meteor[] = [];
  for (let i = 0; i < 16; i++) {
    const size = 2.5 + rand() * 3;
    const rock = model(world, "meteor", slots);
    rock.scale.setScalar(size);
    const fire = new THREE.Group();
    const tail = new THREE.Mesh(trailGeo, trail);
    tail.scale.set(size * 1.4, 90, size * 1.4);
    const ball = new THREE.Mesh(sphereGeo, halo);
    ball.scale.setScalar(size * 2.4);
    fire.add(tail, ball);
    const flash = new THREE.Mesh(sphereGeo, glowMaterial("#ffd7a0", 1.5));
    const dustMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    dustMat.colorNode = color("#8d8880");
    dustMat.opacityNode = normalView.z.abs().pow(2).mul(materialOpacity);
    const dust = new THREE.Mesh(sphereGeo, dustMat);
    for (const o of [fire, flash, dust]) {
      o.renderOrder = 2;
      world.group.add(o);
    }
    const hazard = { kind: "knock" as const, position: new THREE.Vector3(0, -1e4, 0), radius: size * 1.1 };
    world.hazards.push(hazard);
    meteors.push({
      index: i,
      period: FALL_TIME + 3.4 + (i % 5) * 0.9,
      offset: i * 1.37,
      size,
      onCourse: i < 11,
      rock,
      fire,
      flash,
      dust,
      hazard,
      cycle: -1,
      impact: new THREE.Vector3(),
      heading: new THREE.Vector3(),
    });
  }

  /** Picks where and from which direction a meteor's `cycle`-th fall comes, deterministically. */
  const aim = (m: Meteor, cycle: number) => {
    const h = (salt: number) => cellHash(m.index, cycle, salt);
    if (m.onCourse) {
      const f = at(world, 8.3 + h(1) * 3.2, (h(2) - 0.5) * 160);
      m.impact.set(f.position.x, 0, f.position.z);
    } else {
      const side = h(2) < 0.5 ? -1 : 1;
      m.impact.set(-60 + side * (320 + h(1) * 600), 0, -250 + h(4) * 1500);
    }
    m.impact.y = world.ground(m.impact.x, m.impact.z);
    const az = h(3) * Math.PI * 2;
    const el = THREE.MathUtils.degToRad(55 + h(5) * 20);
    m.heading.set(Math.cos(el) * Math.cos(az), -Math.sin(el), Math.cos(el) * Math.sin(az));
    m.cycle = cycle;
  };

  // ---------- boulders and scattered rocks, kept off the course ----------
  const boulders = [];
  for (let i = 0; i < 260; i++) {
    const x = (rand() - 0.5) * 3400;
    const z = (rand() - 0.5) * 3400;
    const s = 1.2 + rand() ** 3 * 9;
    if (!clearOfCourse(world, x, z, 40, s * 2)) continue;
    boulders.push({
      position: new THREE.Vector3(x, world.ground(x, z) + s * 0.2, z),
      scale: new THREE.Vector3(s * (0.8 + rand() * 0.5), s * (0.6 + rand() * 0.4), s * (0.8 + rand() * 0.5)),
      rotation: new THREE.Euler(0, rand() * 6.28, 0),
    });
    if (s > 4) world.solid({ kind: "sphere", center: new THREE.Vector3(x, world.ground(x, z) + s * 0.2, z), radius: s * 0.8 });
    if (i % 40 === 0) await world.slice();
  }
  models(world, "boulder", boulders, slots);

  const yAxis = new THREE.Vector3(0, 1, 0);
  const back = new THREE.Vector3();
  return {
    // Glider origin is the harness hook; the pod hangs ~1 m below it.
    landing: padCenter.clone().setY(deck + 1.1),
    update(t: number) {
      // A slow, shallow bob: the deck must stay under the glider during the countdown.
      ship.position.copy(shipHome).y += Math.sin(t * 0.6) * 0.15;
      for (const m of meteors) {
        const clock = t + m.offset;
        const cycle = Math.floor(clock / m.period);
        if (cycle !== m.cycle) aim(m, cycle);
        const local = clock - cycle * m.period;
        const falling = local < FALL_TIME;
        m.rock.visible = falling;
        m.fire.visible = falling;
        m.flash.visible = !falling;
        m.dust.visible = !falling;
        if (falling) {
          m.rock.position.copy(m.impact).addScaledVector(m.heading, -FALL_SPEED * (FALL_TIME - local));
          m.rock.rotation.set(t * 1.3 + m.index, t * 0.9, t * 0.7);
          m.fire.position.copy(m.rock.position);
          m.fire.quaternion.setFromUnitVectors(yAxis, back.copy(m.heading).negate());
          m.hazard.position.copy(m.rock.position);
        } else {
          const k = local - FALL_TIME;
          m.hazard.position.set(0, -1e4, 0);
          m.flash.position.copy(m.impact);
          m.flash.scale.setScalar(m.size * 2 + k * 60);
          m.flash.material.opacity = Math.max(0, 1 - k / 0.5);
          m.dust.position.copy(m.impact);
          m.dust.scale.set(m.size * 3 + k * 16, m.size * 2 + k * 7, m.size * 3 + k * 16);
          m.dust.material.opacity = 0.7 * THREE.MathUtils.smoothstep(k, 0, 0.15) * Math.max(0, 1 - k / 3.2);
        }
      }
    },
  };
}

export const moonBase: LevelDef = {
  id: "moon-base",
  models: "/games/glide/moon-base.glb",
  name: "Moon Base",
  tagline: "Jump from the mothership, dodge the meteor shower, land at the crater base",
  accent: "#9cc9ff",
  card: "linear-gradient(160deg, #05070d 0%, #1b2233 55%, #6d6a66 100%)",
  preview: "/games/glide/previews/moon-base.webp",
  quota: 11,
  par: 100,
  course: {
    startY: 236,
    slope: 9,
    nodes: [
      { x: -160, z: 1560 },
      { x: -150, z: 1450, special: "boost" },
      { x: -110, z: 1300, ring: true },
      { x: 10, z: 1170, ring: true },
      { x: 130, z: 1040, ring: true },
      { x: 170, z: 900, ring: true },
      { x: 110, z: 770, ring: true },
      { x: 10, z: 660, ring: true, rise: 42 },
      { x: -90, z: 540, ring: true },
      { x: -150, z: 400, ring: true },
      { x: -110, z: 260, ring: true },
      { x: -20, z: 140, special: "lift" },
      { x: 70, z: 0, ring: true, rise: 20 },
      { x: 60, z: -150, ring: true },
      { x: 0, z: -300, ring: true },
      { x: -50, z: -450, ring: true },
      { x: -75, z: -590, ring: true },
      { x: -55, z: -715, ring: true },
      { x: 12, z: -838, ring: true },
      { x: 88, z: -945 },
    ],
  },
  sky: {
    top: "#000000",
    horizon: "#04050a",
    fog: "#76726d",
    fogNear: 1800,
    fogFar: 6500,
    sun: { direction: SUN, color: "#fff6ea", intensity: 3.4, disc: 2.5 },
    hemi: { sky: "#3d4c6a", ground: "#55514c", intensity: 0.45 },
    rim: { color: "#9fb4d8", strength: 0.3 },
    stars: true,
    space: true,
    galaxy: { normal: [0.295, -0.23, -0.74], color: "#c9d6ff", nebula: ["#8a4dff", "#2fd0ff"], strength: 0.35 },
    meteors: { count: 4, color: "#fff1d6" },
    planets: [
      // Earth fills a third of the sky ahead of the whole run, rising out of the far horizon.
      {
        direction: [0.22, 0.29, -1],
        size: 34,
        kind: "terran",
        colors: ["#1d4c9a", "#7d8a4c", "#f2f6ff"],
        atmosphere: "#79b6ff",
        seed: 3,
      },
      {
        // Far off to the left, well clear of Earth; it swings into view on the course's left turns.
        direction: [-0.853, 0.5, -0.15],
        size: 12,
        kind: "banded",
        colors: ["#8a5a3a", "#d6ad78", "#f3e2c2"],
        ring: { color: "#d8c8a8", inner: 1.35, outer: 1.8, tilt: 16, roll: -22 },
        seed: 8,
      },
      { direction: [0.75, 0.6, -0.3], size: 3.5, kind: "rocky", colors: ["#5d5853", "#9a938a", "#d0c9be"], seed: 5 },
    ],
  },
  particles: { color: "#c9c4bb", count: 160, size: 0.16, drift: [0, 0.05, 0], wobble: 0.3 },
  terrain: {
    size: 4000,
    cell: 8,
    height: moonHeight,
    clearance: 14,
    paint: moonPaint,
    microRelief: { craters: 1, grain: 1 },
    shadow: { direction: SUN, darkness: 0.8, reach: 700 },
  },
  showcase: { center: [40, -22, -885], radius: 300, height: 56 },
  build: buildMoonBase,
};
