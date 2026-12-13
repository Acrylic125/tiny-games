import * as T from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { color, normalView, uniform } from "three/tsl";
import { dragonAura } from "./spell-effects";
import { createTrail } from "../glider";
import type { World } from "../world";

const V = T.Vector3;
const tau = 2 * Math.PI;
type Joint = [number, number, number, number];

// Sweep tapering sections along the spine, wing fingers, claws and horns.
function sweep(joints: Joint[]) {
  const path = new T.CatmullRomCurve3(joints.map(([x, y, z]) => new V(x, y, z)));
  const steps = (joints.length - 1) * 5;
  const tube = new T.TubeGeometry(path, steps, 1, 9);
  const p = tube.attributes.position;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const k = path.getUtoTmapping(u, 0) * (joints.length - 1);
    const a = Math.min(joints.length - 2, Math.floor(k));
    const radius = T.MathUtils.lerp(joints[a][3], joints[a + 1][3], k - a);
    const center = path.getPointAt(u);
    for (let j = 10 * i; j < 10 * i + 10; j++) {
      const v = new V().fromBufferAttribute(p, j).sub(center).multiplyScalar(radius).add(center);
      p.setXYZ(j, v.x, v.y, v.z);
    }
  }
  tube.computeVertexNormals();
  return tube;
}

export function dragon(world: World) {
  const root = new T.Group();
  const scale = world.mat(0x372643, { flat: true, metalness: 0.27 });
  const horn = world.mat(0xb49280, { flat: true });
  const fire = new T.MeshBasicNodeMaterial({ color: new T.Color(0xff5167).multiplyScalar(4) });
  const hide = world.mat(0x9d2941, { flat: true, emissive: 0x510e21 });
  hide.side = T.DoubleSide;
  const heat = uniform(1);
  const edge = normalView.z.abs().oneMinus().pow(2.4);
  scale.emissiveNode = color("#ff4b26").mul(edge.mul(2.6).add(0.055)).mul(heat);
  hide.emissiveNode = color("#ff2748").mul(edge.mul(1.9).add(0.28)).mul(heat);
  horn.emissiveNode = color("#ffb253").mul(edge.mul(2).add(0.12)).mul(heat);
  function batch(parent: T.Group, material: T.Material, parts: T.BufferGeometry[]) {
    parent.add(new T.Mesh(mergeGeometries(parts), material));
    parts.forEach((g) => g.dispose());
  }
  const body = [
    sweep([
      [0, -34, -68, 0],
      [17, -33, -54, 1],
      [21, -25, -38, 2],
      [4, -20, -24, 4],
      [0, -11, -9, 7],
      [0, 0, 0, 10],
      [0, 6, 8, 6],
      [0, 5, 16, 4],
      [0, 4, 21, 5],
      [0, 3, 28, 2.7],
    ]),
    sweep([
      [0, 1, 19, 3],
      [0, -1, 23, 2],
      [0, -1, 28, 1],
    ]),
  ];
  const ivory: T.BufferGeometry[] = [],
    eyes: T.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const y = 9 - i * 1.45,
      z = 15 - i * 3;
    body.push(
      sweep([
        [0, y, z, 2],
        [0, y + 5, z - 4, 1.2],
        [0, y + 7, z - 7, 0],
      ]),
    );
  }
  for (const s of [-1, 1]) {
    ivory.push(
      sweep([
        [s * 3, 6, 21, 2.1],
        [s * 6, 10, 17, 1.35],
        [s * 7, 14, 13, 0.8],
        [s * 10, 17, 11, 0],
      ]),
    );
    body.push(
      sweep([
        [s * 2, 6, 25, 1],
        [s * 5, 7, 21, 1.6],
        [s * 10, 7, 15, 0],
      ]),
    );
    eyes.push(
      sweep([
        [s * 2, 4.9, 25, 0.4],
        [s * 4, 5.3, 23, 1],
        [s * 5, 5.7, 21, 0.2],
      ]),
    );
    for (const rear of [false, true]) {
      const y = rear ? -10 : 0,
        z = rear ? -8 : 5;
      body.push(
        sweep([
          [s * 4, y, z, 4],
          [s * 11, y - 4, z + 2, 3],
          [s * 13, y - 8, z + 9, 1.6],
          [s * 12, y - 10, z + 13, 2.2],
        ]),
      );
      for (let j = -1; j <= 1; j++)
        ivory.push(
          sweep([
            [s * 12 + j, y - 10, z + 13, 1],
            [s * 12 + j * 1.6, y - 11, z + 16, 0.6],
            [s * 12 + j * 1.8, y - 14, z + 16, 0],
          ]),
        );
    }
    for (let i = 0; i < 4; i++)
      ivory.push(
        sweep([
          [s * (4 - i * 0.5), 2, 21 + i * 2, 0.48],
          [s * (4 - i * 0.5), 0, 22 + i * 2, 0],
        ]),
      );
  }
  batch(root, scale, body);
  batch(root, horn, ivory);
  batch(root, fire, eyes);
  const wing = new T.Group();
  const wrist = new V(31, 31, -5);
  const tips = [
    new V(78, 34, -16),
    new V(68, 8, -27),
    new V(55, -7, -33),
    new V(35, -14, -32),
    new V(7, -9, -12),
    new V(4, 4, 0),
  ];
  const bones = [
    sweep([
      [5, 3, 0, 4],
      [20, 12, -6, 2.8],
      [31, 31, -5, 2.6],
      [34, 39, 0, 0],
    ]),
  ];
  const membrane: number[] = [];
  function finger(i: number, t: number) {
    const v = wrist.clone().lerp(tips[i], t);
    v.y += (i === 0 ? 7 : -3) * Math.sin(Math.PI * t);
    return v;
  }
  for (let i = 0; i < tips.length - 1; i++) {
    bones.push(
      sweep(
        [0, 0.5, 1].map((t) => {
          const v = finger(i, t);
          return [v.x, v.y, v.z, (i === 0 ? 2.5 : 1.3) * (1 - t) + 0.1];
        }),
      ),
    );
    const web = (u: number, t: number) => {
      const v = finger(i, t).lerp(finger(i + 1, t), u);
      return v.lerp(wrist, 0.18 * t * Math.sin(Math.PI * u)).toArray();
    };
    for (let a = 0; a < 10; a++)
      for (let b = 0; b < 6; b++) {
        const u = a / 10,
          t = b / 6;
        const l = web(u, t),
          r = web(u + 0.1, t + 1 / 6);
        membrane.push(...l, ...web(u + 0.1, t), ...r, ...l, ...r, ...web(u, t + 1 / 6));
      }
  }
  batch(wing, scale, bones);
  const skin = new T.BufferGeometry();
  skin.setAttribute("position", new T.Float32BufferAttribute(membrane, 3));
  skin.computeVertexNormals();
  wing.add(new T.Mesh(skin, hide));
  const left = wing.clone();
  left.scale.x = -1;
  root.add(wing, left);
  const aura = dragonAura();
  aura.attach(root, 0, 2, -8, 67);
  aura.attach(root, 0, -9, -38, 35);
  for (const side of [wing, left]) {
    aura.attach(side, 28, 20, -14, 49);
    aura.attach(side, 59, 16, -24, 37);
  }
  world.group.add(root);
  const streaks = [wing, left].flatMap((side) => tips.slice(0, 3).map((tip, i) => {
    const trail = createTrail(i === 0 ? "#fff3a8" : "#ff4029");
    world.group.add(trail.mesh);
    return { trail, tip, side, width: i === 0 ? 1.6 : 3 };
  }));
  const point = new V(), up = new V();
  let trailing = false;
  return {
    root,
    sweepWings(power: number) {
      up.set(0, 1, 0).applyQuaternion(root.quaternion);
      for (const { trail, tip, side, width } of streaks) {
        trail.mesh.visible = power > 0;
        if (!trail.mesh.visible) continue;
        side.localToWorld(point.copy(tip));
        if (!trailing) trail.reset(point);
        trail.push(point, up, width);
        trail.strength.value = power;
      }
      trailing = power > 0;
    },
    flap(t: number, beat: number, fold = 0, glow = 0) {
      heat.value = 0.75 + 0.1 * Math.sin(t * 3) + glow;
      aura.strength.value = 1 + 0.14 * Math.sin(t * 3) + glow * 0.85;
      wing.rotation.y = fold * 0.74;
      left.rotation.y = -wing.rotation.y;
      wing.rotation.z = 0.29 * Math.sin(3.2 * t) - beat;
      left.rotation.z = -wing.rotation.z;
      wing.rotation.x = left.rotation.x = 0.16 * Math.cos(3.2 * t);
    },
  };
}

// Luminous ink drawn as triangle strips so the runes retain their weight at a distance.
export function sigil(world: World) {
  const vertices: number[] = [];
  function stroke(a: number, b: number, x: number, y: number, w = 0.005) {
    const k = w / Math.hypot(x - a, y - b),
      dx = (y - b) * k,
      dy = (a - x) * k;
    vertices.push(
      a + dx,
      b + dy,
      0,
      a - dx,
      b - dy,
      0,
      x + dx,
      y + dy,
      0,
      x + dx,
      y + dy,
      0,
      a - dx,
      b - dy,
      0,
      x - dx,
      y - dy,
      0,
    );
  }
  for (const r of [1, 0.97, 0.8, 0.76, 0.34, 0.29])
    for (let i = 0; i < 160; i++) {
      const a = (tau * i) / 160,
        b = (tau * (i + 1)) / 160;
      stroke(r * Math.cos(a), r * Math.sin(a), r * Math.cos(b), r * Math.sin(b));
    }
  for (let i = 0; i < 36; i++) {
    const a = (tau * i) / 36,
      c = Math.cos(a),
      s = Math.sin(a);
    const line = (x: number, y: number, u: number, v: number) =>
      stroke(c * x - s * y, s * x + c * y, c * u - s * v, s * u + c * v, 0.008);
    line(0.83, 0, 0.94, 0);
    line(0.86, 0, 0.91, i % 2 ? 0.042 : -0.042);
    line(0.94, 0, i % 3 ? 0.9 : 0.94, i % 2 ? -0.038 : 0.038);
    line(0.34, 0, i % 2 ? 0.43 : 0.5, 0.04);
  }
  for (let i = 0; i < 6; i++) {
    const a = (tau * i) / 6,
      b = a + tau / 3;
    stroke(0.79 * Math.cos(a), 0.79 * Math.sin(a), 0.79 * Math.cos(b), 0.79 * Math.sin(b), i % 2 ? 0.004 : 0.011);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  const mesh = new T.Mesh(
    geo,
    new T.MeshBasicNodeMaterial({
      color: new T.Color(0xff974c).multiplyScalar(3),
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  );
  world.group.add(mesh);
  return mesh;
}
