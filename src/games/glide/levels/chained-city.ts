import * as T from "three/webgpu";
import {
  positionWorld,
  vertexColor,
  sin,
  mx_noise_float,
  vec3,
  color,
  length,
  smoothstep,
  texture,
  uv,
  vec2,
} from "three/tsl";
import { instanced, model, models, rng } from "../level";
import type { World } from "../world";

const V = T.Vector3;
type Batch = Parameters<typeof instanced>[3];

// A convex lens under a hood of chitin. It shares the far sky’s iris.
export function riftEye(world: World, sky?: T.Texture) {
  const root = world.add(new T.Group());
  const lens = new T.MeshBasicNodeMaterial();
  if (sky) {
    const gaze = uv().sub(0.5).mul(vec2(0.361, 0.496)).add(0.5);
    lens.colorNode = texture(sky, gaze).rgb.mul(1.72);
  }
  const cornea = new T.CircleGeometry(1, 64, 0, Math.PI * 2);
  const vertices = cornea.getAttribute("position");
  vertices.setZ(0, 0.32);
  const mesh = new T.Mesh(cornea, lens);
  mesh.scale.y = 0.57;
  root.add(mesh);
  for (const sign of [-1, 1]) {
    const points = Array.from({ length: 25 }, (_, j) => {
      const a = (Math.PI * j) / 24;
      return new V(1.12 * Math.cos(a), sign * 0.6 * Math.sin(a), 0.11 * Math.sin(a));
    });
    root.add(
      new T.Mesh(
        new T.TubeGeometry(new T.CatmullRomCurve3(points), 28, 0.105, 7),
        world.mat(0x40152a, { roughness: 0.38 }),
      ),
    );
  }
  return root;
}

export function aura(world: World, tint: string, radius: number) {
  const m = new T.MeshBasicNodeMaterial({
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    color: tint,
  });
  m.opacityNode = smoothstep(0.5, 0, length(uv().sub(0.5))).pow(2);
  const mesh = world.add(new T.Mesh(new T.PlaneGeometry(radius * 2, radius * 2), m));
  mesh.castShadow = false;
  return mesh;
}

export function strata() {
  const m = new T.MeshStandardNodeMaterial({ roughness: 0.88, flatShading: true });
  const p = positionWorld;
  const grit = mx_noise_float(p.mul(vec3(0.36, 0.73, 0.34)));
  const stripe = sin(p.y.mul(1.6).add(grit.mul(3.5)).add(p.x.mul(0.34)));
  m.colorNode = vertexColor().rgb.mul(grit.mul(0.47).add(stripe.mul(0.11)).add(0.71));
  m.emissiveNode = color("#ff3508")
    .mul(smoothstep(0.69, 0.92, grit))
    .mul(smoothstep(-365, -121, p.z));
  return m;
}

export function city(world: World) {
  const random = rng(687);
  const landing = world.course.finish.position.clone();
  const { y, z } = landing;
  const basalt: Batch = [],
    wards: Batch = [],
    bridges: Batch = [],
    chains: Batch = [];
  const temple = model(world, "sanctum");
  temple.position.set(0, y - 190, z - 238);
  temple.rotation.y = 0.18;
  const orb = world.add(
    new T.Mesh(
      new T.SphereGeometry(10, 36, 24),
      new T.MeshBasicNodeMaterial({ color: new T.Color(0x76ffff).multiplyScalar(5) }),
    ),
  );
  orb.position.set(0, y + 43, z - 238);
  const halo = aura(world, "#34eaff", 47);
  halo.position.copy(orb.position);
  halo.position.z += 11;
  const orbits = [16, 20, 25].map((r, i) => {
    const m = world.add(
      new T.Mesh(
        new T.TorusGeometry(r, 0.23, 5, 80),
        new T.MeshBasicNodeMaterial({ color: i === 1 ? 0xffba75 : 0xb9ffff }),
      ),
    );
    m.position.copy(orb.position);
    return m;
  });
  // Rows of flat roof dwellings occupy concentric ledges on the inside of the caldera.
  for (let j = 0; j < 6; j++) {
    const radius = 133 + j * 61;
    const n = Math.ceil((2 * Math.PI * radius) / 53);
    for (let k = 0; k < n; k++) {
      const a = ((k + j * 0.46) * 2 * Math.PI) / n;
      const x = radius * Math.sin(a),
        depth = 238 - radius * Math.cos(a);
      if (depth < 222 && Math.abs(x) < 93) continue;
      const top = -108 + 14 * j + 18 * Math.sin(a * 5 + j * 0.8) + random() * 13;
      if (random() < 0.18) {
        basalt.push({
          position: new V(x, y - 198, z - depth),
          scale: new V(46, 225 + top, 50),
          rotation: new T.Euler(0, a, 0),
        });
        continue;
      }
      wards.push({
        position: new V(x, y + top, z - depth),
        rotation: new T.Euler(0, a + Math.PI, 0),
        scale: new V(1.04, 1 + random() * 0.67, 1.98),
      });
    }
  }
  function cross(a: T.Vector3, b: T.Vector3) {
    const delta = b.clone().sub(a);
    const yaw = Math.atan2(-delta.z, delta.x);
    bridges.push({
      position: a.clone().lerp(b, 0.5),
      rotation: new T.Euler(0, yaw, 0),
      scale: new V(delta.length() / 100, 1, 1),
    });
    for (let k = 0; k < 6; k++) {
      const sample = (u: number) =>
        a
          .clone()
          .lerp(b, u)
          .add(new V(0, 48 - 91 * u * (1 - u), 0));
      const from = sample(k / 6),
        to = sample((k + 1) / 6).sub(from);
      chains.push({
        position: from,
        rotation: new T.Euler(0, yaw, Math.asin(to.y / to.length()), "YXZ"),
        scale: new V(to.length() / 46, 0.67, 0.67),
      });
    }
  }
  for (const s of [-1, 1]) {
    for (const a of [0.46, 1.24, 2.45]) {
      const at = (r: number) => new V(s * r * Math.sin(a), y - 71, z - 238 + r * Math.cos(a));
      cross(at(26), at(284));
    }
    // Walls of the valley frame a narrow view of the citadel from the exit.
    for (let i = 0; i < 60; i++) {
      const d = random() * 910 - 267;
      basalt.push({
        position: new V(s * (160 + random() * 241 + Math.max(0, d) * 0.42), y - 256, z - d),
        scale: new V(71 + random() * 88, 167 + random() * 177, 96),
        rotation: new T.Euler(0, random() * 6, 0),
      });
    }
  }
  for (let i = 0; i < 28; i++) {
    const a = i * 2.4;
    const r = 32 + random() * 65;
    basalt.push({
      position: new V(Math.cos(a) * r, y - 196, z + Math.sin(a) * r),
      scale: new V(18 + random() * 28, 198 - r * 0.63 - random() * 29, 34),
      rotation: new T.Euler(0, a, 0),
    });
  }
  // Fragments suspended between the crater and the storm turn slowly in the updraft.
  const shards: Batch = [];
  for (let i = 0; i < 210; i++) {
    const sign = i % 2 === 0 ? 1 : -1;
    const r = 1 + random() ** 5 * 8;
    shards.push({
      position: new V(sign * (72 + random() * 358), y + random() * 163 - 37, z - random() * 421 - 96),
      scale: new V(r, r * (1 + random()), r),
      rotation: new T.Euler(random() * 3, random() * 3, random() * 3),
    });
  }
  const debris = instanced(world, new T.DodecahedronGeometry(1), world.mat(0x18162a, { flat: true }), shards);
  const summit = new T.CylinderGeometry(23, 110, 189, 48, 16);
  const ridge = summit.getAttribute("position");
  const shades = [];
  for (let i = 0; i < ridge.count; i++) {
    const depth = (94.5 - ridge.getY(i)) / 189;
    const angle = Math.atan2(ridge.getZ(i), ridge.getX(i));
    const relief =
      1 + Math.min(1, depth * 13) * (0.14 * Math.sin(14 * angle + depth) + 0.1 * Math.cos(9 * angle) + 0.1 * random());
    ridge.setX(i, ridge.getX(i) * relief);
    ridge.setZ(i, ridge.getZ(i) * relief);
    shades.push(
      ...new T.Color(0x52405b).multiplyScalar(0.36 + 0.43 * random() + 0.19 * Math.cos(angle * 14)).toArray(),
    );
  }
  summit.setAttribute("color", new T.Float32BufferAttribute(shades, 3));
  summit.computeVertexNormals();
  const peak = world.add(new T.Mesh(summit, strata()));
  peak.position.set(0, y - 95.5, z);
  world.solid({ kind: "cylinder", x: 0, z, radius: 110, topRadius: 23, bottom: y - 190, top: y - 1 });
  const dial: Batch = [];
  for (let i = 0; i < 64; i++) {
    const a = (i * Math.PI) / 32;
    dial.push({
      position: new V(18 * Math.sin(a), y - 0.78, z + 18 * Math.cos(a)),
      rotation: new T.Euler(0, a, 0),
      scale: new V(0.47, 0.3, i % 4 === 0 ? 5 : 1.35),
    });
  }
  const light = new T.MeshBasicNodeMaterial({ color: new T.Color(0x64eaff).multiplyScalar(1.65) });
  instanced(world, new T.BoxGeometry(), light, dial);
  for (const radius of [14, 20]) {
    const lip = world.add(new T.Mesh(new T.TorusGeometry(radius, 0.16, 6, 80), light));
    lip.rotation.x = Math.PI / 2;
    lip.position.set(0, y - 0.74, z);
  }
  models(world, "escarpment", basalt, { basalt: strata() });
  models(world, "terrace", wards);
  models(world, "viaduct", bridges);
  models(world, "chain", chains);
  return {
    landing,
    update(t: number) {
      debris.position.y = 3 * Math.sin(t * 0.34);
      halo.scale.setScalar(1 + 0.09 * Math.sin(t * 2));

      orbits.forEach((ring, i) => ring.rotation.set(0.5 + i * 0.54, t * 0.45 + i, i * 0.82));
    },
  };
}
