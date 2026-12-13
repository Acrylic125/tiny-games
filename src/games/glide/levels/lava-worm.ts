import * as T from "three/webgpu";
import { aura, strata } from "./chained-city";
import { color, mix, smoothstep, mx_noise_float, positionWorld, time, uv, vec3 } from "three/tsl";
import { models, rng, model, type Cutscene } from "../level";
import type { World } from "../world";

const { smoothstep: ease, lerp } = T.MathUtils;
const V = T.Vector3;
const forward = new V(0, 0, 1);
export const lift = 18;

// A chain of overlapping armoured segments with a hot membrane between plates.
function worm(world: World) {
  const root = world.add(new T.Group());
  const head = model(world, "maw");
  root.add(head);
  const count = 15;
  const armor = Array.from(world.assets.slots("plate"), ([slot, geo]) => {
    const mesh = new T.InstancedMesh(geo, world.slot(slot), count);
    mesh.frustumCulled = false;
    root.add(mesh);
    return mesh;
  });
  const segment = new T.Object3D();
  const point = new V();
  function pose(base: T.Vector3, bend: T.Vector3, mouth: T.Vector3, target: T.Vector3, size: number) {
    head.position.copy(mouth);
    head.lookAt(target);
    head.scale.setScalar(size);
    for (let i = 0; i < count; i++) {
      const u = i / count;
      segment.position
        .copy(base)
        .lerp(bend, u)
        .multiplyScalar(1 - u)
        .addScaledVector(point.copy(bend).lerp(mouth, u), u);
      point
        .copy(bend)
        .sub(base)
        .multiplyScalar(1 - u)
        .addScaledVector(mouth, u)
        .addScaledVector(bend, -u)
        .normalize();
      segment.quaternion.setFromUnitVectors(forward, point);
      const r = size * (0.72 + 0.18 * u + 0.06 * Math.sin(i * 2));
      segment.scale.set(r, r, Math.max(r * 0.64, base.distanceTo(mouth) / 18));
      segment.updateMatrix();
      for (const layer of armor) layer.setMatrixAt(i, segment.matrix);
    }
    for (const layer of armor) layer.instanceMatrix.needsUpdate = true;
  }
  return { root, pose };
}

export function buildChase(world: World, center: T.Vector3) {
  const { y, z } = center;
  const floor = y - lift - 17;
  const random = rng(478);
  const stone = strata();
  const cliffs = [];
  const cataract = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide });
  const streak = mx_noise_float(
    vec3(positionWorld.x.mul(1.48), positionWorld.y.mul(0.09).add(time.mul(1.45)), positionWorld.z.mul(0.8)),
  );
  cataract.colorNode = mix(color("#ad0a12"), color("#ffb62b").mul(2), smoothstep(-0.31, 0.64, streak));
  cataract.opacityNode = smoothstep(0.49, 0.25, uv().x.sub(0.5).abs().add(streak.mul(0.12))).mul(
    smoothstep(0.92, 0.52, uv().y),
  );
  for (const sign of [-1, 1]) {
    for (let j = 0; j < 26; j++) {
      const x = sign * (31 + random() * 61),
        d = random() * 58 + 16;
      const h = 17 + random() * 43;
      cliffs.push({
        position: new V(x, floor - 10, z - d),
        scale: new V(11, h, 12),
        rotation: new T.Euler(0, random() * 6, 0),
      });
    }
    for (const [x, h, w] of [
      [19, 47, 4],
      [47, 72, 9],
      [53, 53, 3],
      [64, 65, 6],
    ]) {
      cliffs.push({
        position: new V(sign * x, floor + h * 0.77, z - (x > 30 ? 36 : 71)),
        scale: new V(w * 1.75, 21, w * 1.38),
        rotation: new T.Euler(Math.PI, 0, 0),
      });
      const fall = world.add(new T.Mesh(new T.PlaneGeometry(w, h), cataract));
      fall.position.set(sign * x, floor + h / 2 - 0.2, z - (x > 30 ? 36 : 71));
      fall.castShadow = false;
      const haze = aura(world, "#ff4714", w * 2.5);
      haze.position.set(fall.position.x, floor + 3, fall.position.z + 1);
    }
  }
  models(world, "escarpment", cliffs, { basalt: stone });
  const steam = new T.MeshBasicNodeMaterial({
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const vapor = mx_noise_float(positionWorld.mul(0.37).sub(vec3(0, time.mul(2.9), 0)));
  const spray = mx_noise_float(positionWorld.mul(vec3(1.87, 0.15, 0.58)).sub(vec3(0, time.mul(1.3), 0)));
  const density = smoothstep(0.5, 0.08, uv().x.sub(0.5).abs().add(vapor.mul(0.24)));
  steam.colorNode = mix(color("#78dfff"), color("#e1ffff"), spray.add(0.35));
  steam.opacityNode = density.mul(vapor.add(0.55)).mul(uv().y.oneMinus()).mul(1.34);
  const vent = model(world, "caldera", { basalt: stone });
  vent.position.set(0, floor, z);
  vent.scale.set(10, 8, 10);
  const haze = aura(world, "#79eaff", 16);
  haze.position.set(0, floor + 3, z + 1);
  const plume = world.add(new T.Group());
  plume.position.set(0, floor, z);
  const sheet = new T.PlaneGeometry(17, 1);
  for (let i = 0; i < 3; i++) {
    const wisp = new T.Mesh(sheet, steam);
    wisp.rotation.y = (i * Math.PI) / 3;
    wisp.position.y = 0.5;
    plume.add(wisp);
  }

  // The first impact throws a fan of glowing droplets in ballistic arcs.
  const drops = Array.from({ length: 104 }, () => ({
    angle: random() * Math.PI * 2,
    speed: 4 + random() * 14,
    lift: 14 + random() * 21,
    start: 0.83 + random() * 0.52,
    size: 0.09 + random() * 0.32,
  }));
  const sprayMesh = world.add(
    new T.InstancedMesh(
      new T.IcosahedronGeometry(1, 0),
      new T.MeshBasicNodeMaterial({ color: new T.Color(0xff720c).multiplyScalar(3) }),
      drops.length,
    ),
  );
  sprayMesh.frustumCulled = false;
  const drop = new T.Object3D();
  function splash(clock: number) {
    sprayMesh.visible = clock > 0.83 && clock < 3.9;
    if (!sprayMesh.visible) return;
    let count = 0;
    for (const d of drops) {
      const t = clock - d.start;
      const h = t * (d.lift - 14 * t);
      if (t <= 0 || h < 0) continue;
      const r = 5 + d.speed * t;
      drop.position.set(15 + Math.cos(d.angle) * r, floor + h, z - 30 + Math.sin(d.angle) * r);
      drop.scale.set(d.size, d.size * (1 + Math.abs(d.lift - 28 * t) * 0.06), d.size);
      drop.updateMatrix();
      sprayMesh.setMatrixAt(count++, drop.matrix);
    }
    sprayMesh.count = count;
    sprayMesh.instanceMatrix.needsUpdate = true;
  }

  // Use the same head and chain of plates from the breach to the final retreat.
  const hunter = worm(world);
  hunter.root.name = "lava-worm";
  const base = new V(),
    bend = new V(),
    jaw = new V(),
    aim = new V();
  const entry = new V(),
    target = new V(),
    view = new V(),
    focus = new V();
  const breach = 3.1,
    duration = 5.8;
  let elapsed = 0,
    pursuit = 0,
    started = false;
  const cutscene: Cutscene = {
    reset() {
      elapsed = pursuit = 0;
      started = false;
      splash(0);
      hunter.root.visible = false;
      plume.scale.y = 3;
      haze.scale.setScalar(0.25);
    },
    step(f, dt) {
      if (elapsed >= duration || f.position.z > z + 44) return false;
      if (!started) {
        started = true;
        entry.copy(f.position);
        f.impulse.setScalar(0);
        f.lock = 0;
        f.stalled = false;
      }
      elapsed = Math.min(duration, elapsed + dt);
      const t = elapsed;
      splash(t);
      const rise = ease(t, breach, 5.38);
      const approach = ease(t, 0, breach);
      const erupt = ease(t, 0.4, 2.18);
      const dive = ease(t, 2.6, 5.15);
      // Glide low over the lake. The worm crests before the geyser erupts.
      const p = f.position;
      target.set(0, floor + 10, z);
      p.lerpVectors(entry, target, approach);
      p.y += (y - floor - 10) * rise;
      f.roll = lerp(f.roll, 0, 1 - Math.exp(-5 * dt));
      f.yaw *= Math.exp(-4 * dt);
      f.pitch = 0.29 * Math.sin(rise * Math.PI) - 0.04;
      f.speed = 30;
      f.velocity.set(0, 0, 0);
      plume.scale.y = 3 + 43 * ease(t, breach - 0.18, 4.55);
      haze.scale.setScalar(0.25 + rise);
      hunter.root.visible = erupt > 0;
      base.set(23, floor - 14, z - 43);
      bend.set(20 + 10 * dive, floor - 11 + erupt * 49, z - 34 + 50 * dive);
      jaw.set(12 + 5 * erupt - 3 * dive, floor - 15 + erupt * 45 - 7 * dive, z - 31 + 52 * dive);
      aim.copy(p);
      hunter.pose(base, bend, jaw, aim, 7.4);
      if (t >= duration) {
        f.position.copy(center);
        f.velocity.set(0, -3, -30);
        return false;
      }
      return true;
    },
    frame(camera) {
      const pull = ease(elapsed, 0, 1.85);
      const back = ease(elapsed, 4.05, duration);
      const wide = T.MathUtils.clamp(1.15 / camera.aspect, 1, 1.65);
      view.copy(entry).add(new V(0, 6, 14));
      view.lerp(target.set(-28 * wide, floor + 21, z + 26 * wide), pull);
      view.lerp(target.set(0, y + 5.5, z + 13), back);
      focus.copy(entry).add(new V(0, 1, -23));
      focus.lerp(target.set(7, floor + 19, z - 10), pull);
      focus.lerp(target.set(0, y + 2, z - 22), back);
      camera.position.copy(view);
      camera.lookAt(focus);
      camera.fov = 68 + (camera.aspect < 0.85 ? 8 : -13) * pull * (1 - back);
      camera.updateProjectionMatrix();
    },
  };
  cutscene.reset();
  function pursue(p: T.Vector3, dt: number) {
    if (elapsed < duration) return;
    pursuit += dt;
    const distance = z - p.z;
    // Flight speed matters. A pilot who stalls over the lake can be overtaken.
    const gap = 21 + distance - 24 * pursuit;
    const turn = ease(distance, 90, 144);
    const flank = ease(distance, 0, 82);
    jaw.set(14 + Math.sin(pursuit * 2) * 3 + flank * 5, p.y - 12 + 11 * flank, p.z + gap - 67 * flank);
    const catchUp = 1 - ease(gap, 9, 21);
    jaw.lerp(target.set(p.x, p.y, p.z + gap), catchUp);
    jaw.lerp(target.set(51, y - 20, z - 194), turn);
    base.set(24, y - 24, jaw.z + 59);
    bend.set(26 + turn * 15, y - 7, jaw.z + 32);
    aim.copy(p).lerp(target.set(82, y - 21, z - 208), turn);
    hunter.root.visible = true;
    hunter.pose(base, bend, jaw, aim, 7.4);
    plume.scale.y = 46 - 43 * ease(distance, 10, 69);
    if (jaw.distanceTo(p) < 9 && turn < 0.5) return "The lava worm caught you over the lake.";
  }
  return { hunter, cutscene, pursue };
}
