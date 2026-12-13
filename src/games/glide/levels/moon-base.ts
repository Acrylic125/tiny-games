import * as THREE from "three/webgpu";
import {
  color,
  float,
  fract,
  materialOpacity,
  mix,
  mx_noise_float,
  normalView,
  positionGeometry,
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

/** Light across the rift from the west, leaving the eastern faces in cool shadow. */
const SUN: [number, number, number] = [-0.88, 0.58, 0.92];
const BASE = { x: 0, z: -500, radius: 465 };
export const moonPad = { elevation: -34, deck: 9, radius: 22, foundation: 32, rideHeight: 1.1 };

// West of the deck, clear of both the final approach and the observatory bridge.
export const mineYaw = Math.PI / 2;
export const mouthDistance = 80;
export const mineSlope = 9;

export function mineMouth(world: World, touchdown: THREE.Vector3, yaw: number) {
  const random = rng(49);
  const cliffs = Array.from({ length: 26 }, (_, j) => {
    const a = j * Math.PI * 2 / 26;
    return {
      position: new THREE.Vector3(41 * Math.cos(a), 34 * Math.sin(a), 0),
      rotation: new THREE.Euler(0, 0, a - Math.PI / 2),
      scale: new THREE.Vector3(9 + random() * 5, 48 + random() * 55, 17 + random() * 6),
    };
  });
  const mouth = world.add(new THREE.Group());
  mouth.name = "mine-mouth";
  mouth.rotation.y = yaw;
  mouth.position.copy(touchdown);
  mouth.translateZ(-mouthDistance);
  mouth.position.y -= mouthDistance / mineSlope;
  for (const [slot, geometry] of world.assets.slots("escarpment")) {
    mouth.add(instanced(world, geometry, world.slot(slot), cliffs));
  }
  return mouth;
}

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
  { x: BASE.x, z: BASE.z, r: BASE.radius, depth: 215, rim: 28, flat: 0.29 },
  { x: 0, z: 1390, r: 335, depth: 96, rim: 23, flat: 0.3, rays: true },
  { x: -390, z: 1110, r: 104, depth: 34, rim: 12 },
  { x: 370, z: 830, r: 250, depth: 62, rim: 18 },
  { x: -330, z: 540, r: 176, depth: 44, rim: 15, flat: 0.36 },
  { x: -80, z: 200, r: 135, depth: 38, rim: 12, rays: true },
  { x: -800, z: 350, r: 330, depth: 60, rim: 23 },
  { x: 780, z: -400, r: 214, depth: 55, rim: 18, rays: true },
  { x: -600, z: -1030, r: 195, depth: 40, rim: 16 },
  { x: 220, z: -1240, r: 240, depth: 56, rim: 19 },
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

/** A scatter of small craters, one candidate per 150 m cell, kept outside the rift. */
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
  const behindShip = THREE.MathUtils.smoothstep(z, 1500, 1700) * fadeOut(Math.abs(x), 260, 520);
  const amplitude = THREE.MathUtils.lerp(170, 30, Math.max(far, behindShip));
  const crest = ridged(x * 0.0021 + 4.1, z * 0.0021 - 1.7, 4);
  return t * amplitude * (0.3 + 0.9 * crest * crest);
}

function moonHeight(x: number, z: number) {
  const distance = Math.hypot(x, z - BASE.z);
  const roughness = THREE.MathUtils.smoothstep(distance, 320, 460);
  // A broken horseshoe rim, with a low saddle on the southern approach.
  const ridge = ridged(x * 0.003, z * 0.003, 3);
  const saddle = fadeOut(Math.abs(x - 65), 145, 360) * THREE.MathUtils.smoothstep(z, -400, -180);
  const wall = Math.exp(-(((distance - 510) / 134) ** 2));
  let h = wall * (12 + 48 * ridge) * (1 - saddle);
  h += 112 * THREE.MathUtils.smoothstep(z, 0, 910);
  h += fbm(x * 0.002, z * 0.002) * 25 + fbm(x * 0.01, z * 0.01, 3) * 6;
  // Two oblique ridges frame the lift and the meteor valley.
  for (const crest of [730 + x * 0.22, 315 - x * 0.23]) {
    h += Math.exp(-(((z - crest) / 105) ** 2)) * (76 + 120 * ridge ** 2);
  }
  const fractures = ridged(x * 0.009, z * 0.006, 4);
  h = h * roughness + (1 - roughness) * (fractures * 70 - 30);
  for (const c of CRATERS) {
    const d = Math.hypot(x - c.x, z - c.z);
    if (d < c.r * 2.6) h += craterProfile(d, c);
  }
  h += smallCraters(x, z) * roughness;
  return h + edgeRange(x, z);
}

const REGOLITH = new THREE.Color("#8a86a6");
const MARE = new THREE.Color("#414265");
const SCARP = new THREE.Color("#3b3554");
const EJECTA = new THREE.Color("#cfcdc8");
function moonPaint(h: number, steep: number, x: number, z: number, out: THREE.Color) {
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
  out.lerp(SCARP, THREE.MathUtils.smoothstep(steep, 0.18, 0.5) * 0.6);
  out.multiplyScalar(0.16 + 0.84 * THREE.MathUtils.smoothstep(h, -175, 30));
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
  const basalt = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.94, flatShading: true });
  basalt.emissiveNode = vertexColor().rgb.mul(color("#5964a8")).mul(0.36);
  const leaf = new THREE.MeshStandardNodeMaterial({ vertexColors: true, flatShading: true });
  leaf.emissiveNode = vertexColor().rgb.mul(0.52);
  const frost = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.12, flatShading: true });
  frost.emissiveNode = vertexColor().rgb.mul(positionGeometry.y.pow(2).mul(2.4).add(0.12));
  const slots = { frost, glass, hull, solar, meteor, bay, basalt, leaf };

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

  // Fly through the station's central bore. Approximate the wheel with overlapping
  // spheres so the centre stays open and the collision matches the circular rim.
  const station = model(world, "station", slots);
  station.position.copy(world.course.points[3]);
  for (let i = 0; i < 48; i++) {
    const a = (i * Math.PI) / 24;
    const center = station.position.clone().add(new THREE.Vector3(38 * Math.cos(a), 38 * Math.sin(a), 0));
    world.solid({ kind: "sphere", center, radius: i % 6 === 0 ? 8 : 6 });
  }
  for (const side of [-1, 1]) {
    const center = station.position.clone().add(new THREE.Vector3(88 * side, 0, 0));
    world.solid({ kind: "box", center, half: new THREE.Vector3(42, 38, 1), yaw: 0 });
  }

  // The colony is suspended above a fissure. Coordinates are absolute deck
  // elevations, independent of the rough terrain far below the bridges.
  type Instances = Parameters<typeof models>[2];
  const cliffs: Instances = [];
  const platforms: Instances = [];
  const spans: Instances = [];
  const rockRand = rng(505);
  const outcrop = (x: number, z: number, r: number, top: number) => {
    const bottom = Math.min(world.ground(x, z) - 65, top - 80);
    cliffs.push({
      position: new THREE.Vector3(x, bottom, z),
      scale: new THREE.Vector3(r, top - bottom, r),
      rotation: new THREE.Euler(0, rockRand() * Math.PI * 2, 0),
    });
    world.solid({ kind: "cylinder", x, z, bottom, top, radius: r * 1.15, topRadius: r * 0.7 });
  };
  const island = (x: number, y: number, z: number, radius: number) => {
    const position = new THREE.Vector3(x, y, z);
    platforms.push({ position, scale: new THREE.Vector3().setScalar(radius / 43) });
    outcrop(x, z, radius * 0.96, y - radius * 0.43);
    world.solid({ kind: "cylinder", x, z, bottom: y - radius * 0.7, top: y, radius: radius * 0.6, topRadius: radius });
    return position;
  };
  const building = (asset: string, p: THREE.Vector3, scale: number, radius: number, height: number, yaw = 0) => {
    const obj = model(world, asset, slots);
    obj.name = asset;
    obj.position.copy(p);
    obj.rotation.y = yaw;
    obj.scale.setScalar(scale);
    world.solid({ kind: "cylinder", x: p.x, z: p.z, radius, bottom: p.y, top: p.y + height });
  };
  const hub = island(0, 3, -460, 44);
  building("observatory", hub, 1, 26, 88);
  world.solid({ kind: "cylinder", x: hub.x, z: hub.z, radius: 11, bottom: 91, top: 144, topRadius: 2 });
  const garden = island(-155, -4, -422, 55);
  building("conservatory", garden, 1.46, 49, 83);
  const annex = island(-220, -39, -483, 32);
  building("conservatory", annex, 0.8, 26, 46);
  const habitat = island(146, -19, -452, 46);
  const loft = island(174, 21, -485, 27);
  const port = island(310, 28, -635, 42);
  building("rocket", port, 3.5, 13, 126);
  building("quarters", habitat, 1.17, 37, 36);
  // The cliffside district steps down towards the landing deck.
  const spires = [];
  for (const [base, count, height] of [[loft, 5, 1.05], [island(-103, -27, -694, 33), 6, 1.26],
    [island(-241, -67, -349, 25), 4, 0.77], [island(74, -73, -445, 26), 4, 0.65]] as const) {
    for (let i = 0; i < count; i++) {
      const a = i * 2 * Math.PI / (count - 1);
      const r = i === 0 ? 0 : 18;
      const position = base.clone().add(new THREE.Vector3(r * Math.sin(a), 0, r * Math.cos(a)));
      const scale = i === 0 ? height : height * (0.38 + 0.34 * rockRand());
      spires.push({ position, rotation: new THREE.Euler(0, a, 0), scale: new THREE.Vector3().setScalar(scale) });
      world.solid({ kind: "cylinder", x: position.x, z: position.z, bottom: position.y, top: position.y + 80 * scale, radius: 9 * scale });
    }
  }
  models(world, "highrise", spires, slots);

  const relay = island(94, -54, -335, 22);
  building("dish", relay, 1.25, 17, 38, 0.65);
  const farRelay = island(-206, 16, -663, 33);
  building("dish", farRelay, 2.1, 28, 63, -0.65);

  const padCenter = world.course.finish.position.clone().addScaledVector(world.course.finish.tangent.clone().setY(0).normalize(), 8).setY(moonPad.elevation);
  const deck = padCenter.y + moonPad.deck;
  island(padCenter.x, padCenter.y, padCenter.z, moonPad.foundation);
  building("pad", padCenter, 1, moonPad.radius, moonPad.deck);

  const landing = padCenter.clone().setY(deck + moonPad.rideHeight);
  const mouth = mineMouth(world, landing, mineYaw);
  // Hide the far side of the rift until the mine loads its playable interior.
  const recess = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardNodeMaterial({ color: 0x243454, emissive: 0x090b21, side: THREE.BackSide }),
  );
  recess.rotation.x = -Math.PI / 2;
  recess.scale.set(48, 47, 40);
  mouth.add(recess);

  // A continuous amber rail crosses the void. Split sloped collisions at each span.
  function connect(a: THREE.Vector3, b: THREE.Vector3) {
    const delta = b.clone().sub(a);
    const length = delta.length();
    const count = Math.ceil(length / 25);
    const yaw = Math.atan2(-delta.z, delta.x);
    const pitch = Math.asin(delta.y / length);
    for (let i = 0; i < count; i++) {
      spans.push({
        position: a.clone().lerp(b, i / count),
        rotation: new THREE.Euler(0, yaw, pitch, "YXZ"),
        scale: new THREE.Vector3(length / (count * 24), 1, 1),
      });
      const center = a.clone().lerp(b, (i + 0.5) / count);
      center.y -= 2;
      world.solid({ kind: "box", center, half: new THREE.Vector3(length / count / 2, 4 + Math.abs(delta.y) / count / 2, 4.5), yaw });
    }
  }
  connect(hub, garden);
  connect(garden, annex);
  connect(hub, habitat);
  connect(habitat, relay);
  connect(loft, port);
  connect(annex, farRelay);
  connect(hub, padCenter.clone().setY(deck).add(new THREE.Vector3(0, 0, -22)));

  // A giant accelerator rises out of the fissure. The pilot enters its west
  // opening, banks behind the crown, then passes outside the eastern support.
  const wheel = model(world, "wheel", slots);
  wheel.position.set(0, 65, -557);
  for (let i = 0; i < 96; i++) {
    const a = i * Math.PI / 48;
    const center = wheel.position.clone().add(new THREE.Vector3(122 * Math.cos(a), 122 * Math.sin(a), 0));
    world.solid({ kind: "sphere", center, radius: 10 });
  }
  for (const side of [-1, 1]) outcrop(side * 88, -557, 34, -12);

  const farm = island(-104, -46, -310, 47);
  building("dish", farm, 0.95, 11, 29, -0.7);
  connect(farm, garden);
  const panels = [];
  for (let i = 0; i < 10; i++) {
    const a = 2 * Math.PI * i / 10;
    const position = farm.clone().add(new THREE.Vector3(38 * Math.sin(a), 0, 38 * Math.cos(a)));
    panels.push({ position, rotation: new THREE.Euler(-0.6, a, 0, "YXZ"), scale: new THREE.Vector3(1.05, 1.24, 1) });
    world.solid({ kind: "box", center: position.clone().lerp(farm, 0.3).setY(farm.y + 17), half: new THREE.Vector3(8, 11, 7), yaw: a });
  }
  models(world, "solar", panels, slots);
  models(world, "bridge", spans, slots);
  models(world, "foundation", platforms, slots);
  await world.slice();

  // Fractured cliffs surround the pilot on both sides of the lift valley.
  // Keep the camera orbit clear and the north skyline low enough to see Earth.
  for (let i = 0; i < 128; i++) {
    const a = rockRand() * Math.PI * 2;
    const d = 595 + rockRand() * 310;
    const x = Math.sin(a) * d;
    const z = BASE.z + Math.cos(a) * d;
    const r = 22 + rockRand() ** 2 * 75;
    const h = 34 + rockRand() * 145 * (0.25 + 0.75 * Math.abs(Math.sin(a)));
    if (clearOfCourse(world, x, z, r * 1.5 + 45, h + 25)) outcrop(x, z, r, world.ground(x, z) + h);
  }
  for (let i = 0; i < 42; i++) {
    const p = at(world, 4 + rockRand() * 8, (i % 2 ? 1 : -1) * (92 + rockRand() * 120)).position;
    const r = 24 + rockRand() * 43;
    const y = p.y + rockRand() * 90 - 68;
    if (Math.hypot(p.x, p.z + 464) < 450 + r * 1.6) continue;
    const ground = world.ground(p.x, p.z);
    if (y > ground + 24 && clearOfCourse(world, p.x, p.z, r * 1.5 + 34, y - ground + 12)) outcrop(p.x, p.z, r, y);
  }
  const crystals = [];
  // The inner rim falls away in narrow steps below the menu camera.
  for (let i = 0; i < 80; i++) {
    const angle = i * Math.PI / 40;
    const d = 295 + rockRand() * 100;
    const x = d * Math.sin(angle);
    const z = BASE.z + d * Math.cos(angle);
    const r = 15 + rockRand() * 26;
    const top = Math.min(49, world.ground(x, z) + 25 + rockRand() * 85);
    if (!clearOfCourse(world, x, z, r * 1.6 + 32, top + 24 - world.ground(x, z))) continue;
    if (platforms.some((p) => Math.hypot(x - p.position.x, z - p.position.z) < r + 45)) continue;
    outcrop(x, z, r, top);
    if (i % 3 === 0) {
      const height = 14 + rockRand() * 24;
      crystals.push({ position: new THREE.Vector3(x, top - 10, z), scale: new THREE.Vector3().setScalar(height) });
    }
  }
  models(world, "ice", crystals, slots);
  models(world, "escarpment", cliffs, slots);
  await world.slice();

  // ---------- anti-gravity lift ----------
  // A lift beam sits on the course between nodes 6 and 7; riding it is how the course climbs.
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
  const dustAt = at(world, 10.4, 29, -4);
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
      const f = at(world, 7.8 + h(1) * 3.1, (h(2) - 0.5) * 160);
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
    if (Math.hypot(x, z - BASE.z) < 315 || !clearOfCourse(world, x, z, 40, s * 2)) continue;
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
    landing,
    landingYaw: mineYaw,
    landingRadius: moonPad.radius,
    update(t: number) {
      // The wheel is rotationally symmetric for collision purposes.
      wheel.rotation.z = t * 0.042;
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
  tagline: "Dive through the orbital station and race the giant wheel above the lunar rift",
  accent: "#9cc9ff",
  card: "linear-gradient(160deg, #05070d 0%, #1b2233 55%, #6d6a66 100%)",
  preview: "/games/glide/previews/moon-base.webp",
  quota: 14,
  par: 120,
  course: {
    startY: 318,
    slope: 8.5,
    nodes: [
      { x: 0, z: 1500 },
      { x: 0, z: 1380, special: "boost" },
      { x: 0, z: 1210, ring: true },
      { x: 0, z: 1060, ring: true },
      { x: -42, z: 910, ring: true },
      { x: -160, z: 785, ring: true },
      { x: -290, z: 675, ring: true },
      { x: -356, z: 524, ring: true, rise: 42 },
      { x: -305, z: 370, ring: true },
      { x: -166, z: 265, ring: true },
      { x: -86, z: 120, ring: true },
      { x: -122, z: -40, special: "lift" },
      { x: -235, z: -176, ring: true, rise: 20 },
      { x: -287, z: -318, ring: true },
      { x: -180, z: -445, ring: true },
      { x: -65, z: -557, ring: true },
      { x: 37, z: -639, ring: true },
      { x: 155, z: -612, ring: true },
      { x: 235, z: -545, ring: true },
      { x: 248, z: -422, ring: true },
      { x: 206, z: -302, ring: true },
      { x: 132, z: -221, ring: true },
      { x: 42, z: -215, ring: true },
      { x: 0, z: -277, ring: true },
      { x: 0, z: -352 },
    ],
  },
  sky: {
    top: "#010112",
    horizon: "#151736",
    fog: "#263372",
    mist: { height: -114, falloff: 49, density: 0.006 },
    fogNear: 380,
    fogFar: 2450,
    sun: { direction: SUN, color: "#ffdbb5", intensity: 4.3, disc: 2.5 },
    hemi: { sky: "#8097ea", ground: "#513777", intensity: 1.15 },
    rim: { color: "#9fb4d8", strength: 0.3 },
    stars: true,
    space: true,
    galaxy: { normal: [0.36, -1, -0.05], color: "#8276bd", nebula: ["#8a4dff", "#2fd0ff"], strength: 0.33 },
    meteors: { count: 4, color: "#fff1d6" },
    planets: [
      // Earth rises west of the station, clear of the wheel.
      {
        direction: [-0.54, 0.145, -1],
        size: 16,
        kind: "terran",
        colors: ["#1d4c9a", "#7d8a4c", "#f2f6ff"],
        atmosphere: "#79b6ff",
        seed: 3,
      },
    ],
  },
  particles: { color: "#c9c4bb", count: 160, size: 0.16, drift: [0, 0.05, 0], wobble: 0.3 },
  terrain: {
    size: 4000,
    cell: 8,
    height: moonHeight,
    clearance: 14,
    paint: moonPaint,
    microRelief: { craters: 0.62, grain: 1 },
    shadow: { direction: SUN, darkness: 0.8, reach: 700 },
  },
  showcase: { center: [0, 45, -464], radius: 407, height: 85 },
  build: buildMoonBase,
};
