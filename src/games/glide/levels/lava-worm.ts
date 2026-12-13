import * as T from "three/webgpu";
import { torrent } from "./magma";
import { climb, core, distanceFromCore, lap, leg, orbit, outer, radius } from "./caldera";
import { aura, strata } from "./chained-city";
import { attribute, normalView, sin, vertexColor, color, mix, smoothstep, mx_noise_float, positionWorld, time, uv, vec3 } from "three/tsl";
import { rng, model, type Cutscene } from "../level";
import type { World } from "../world";

const { smoothstep: ease, lerp } = T.MathUtils;
const V = T.Vector3;
const forward = new V(0, 0, 1);
export const lift = 18;

// A chain of overlapping armoured segments with a hot membrane between plates.
function worm(world: World) {
  // A strike locks onto the pilot's radius and altitude before the lunge.
  // Keep each target until the tail has passed through that part of the path.
  // Vary the ambush point within each turn while meeting the next segment
  // at the same wall, with the same tangent.
  const timing = [0, -6, 9, -4, 10, 3, -7, 8, 5, -5, 9, 1];
  const locks = Array.from({ length: 12 }, () => ({ r: radius, y: 0, set: false }));
  function route(s: number) {
    const i = T.MathUtils.clamp(Math.floor(s / leg), 0, locks.length - 1);
    const strike = locks[i];
    const offset = s - (i + 0.5) * leg;
    const delta = offset - timing[i] * (1 - ease(Math.abs(offset), 11, leg / 2));
    const side = i % 2 ? -1 : 1;
    const wall = delta * side < 0 ? core - 39 : outer + 42;
    const reach = ease(Math.abs(delta), 14, leg / 2);
    const r = lerp(strike.r, wall, reach);
    const wave = Math.sin(Math.PI * delta / leg);
    const y = climb(s) + strike.y * (1 - reach) + side * wave * (59 + 12 * Math.sin(s * 0.023));
    return orbit(s, r, y - 200 * ease(s, lap - 38, lap + 20));
  }
  const start = -180;
  const path = Array.from({ length: Math.ceil(lap) + 320 }, (_, i) => route(i + start));
  const distances = new Float64Array(path.length);
  function measure(from: number) {
    for (let i = from; i < path.length; i++) {
      distances[i] = distances[i - 1] + path[i].distanceTo(path[i - 1]);
    }
  }
  measure(1);
  const warning = new T.MeshBasicNodeMaterial({ color: new T.Color("#ff0730").multiplyScalar(2) });
  const marker = world.add(new T.Group());
  marker.name = "worm-warning";
  const arc = new T.TorusGeometry(12, 0.31, 6, 28, 1.15);
  for (let i = 0; i < 4; i++) {
    const tooth = new T.Mesh(arc, warning);
    tooth.rotation.z = i * Math.PI / 2;
    marker.add(tooth);
  }
  const slash = new T.BoxGeometry(12, 0.94, 0.5);
  const cross = new T.Group();
  for (const sign of [-1, 1]) {
    const bar = new T.Mesh(slash, warning);
    bar.rotation.z = sign * Math.PI / 4;
    cross.add(bar);
  }
  marker.add(cross);
  function lock(p: T.Vector3, s: number) {
    const i = Math.floor((s + 24) / leg);
    const strike = locks[i];
    marker.visible = false;
    if (!strike) return;
    const at = (i + 0.5) * leg + timing[i];
    if (!strike.set) {
      strike.set = true;
      strike.r = T.MathUtils.clamp(distanceFromCore(p.x, p.z), core + 22, outer - 22);
      strike.y = T.MathUtils.clamp(p.y - climb(Math.max(0, s)), -65, 65);
      const from = Math.floor(i * leg) - start;
      for (let k = from; k <= Math.ceil((i + 1) * leg) - start; k++) path[k] = route(k + start);
      measure(from);
      marker.position.copy(route(at));
      marker.rotation.y = -at / radius;
    }
    marker.visible = s < at - 4;
    marker.rotation.z = s * 0.038;
    cross.rotation.z = -marker.rotation.z;
    marker.scale.setScalar(1 + 0.65 * ease(at - s, 6, 85));
  }
  function reset() {
    marker.visible = false;
    for (const strike of locks) strike.set = false;
  }

  const obsidian = new T.MeshStandardNodeMaterial({ roughness: 0.31, metalness: 0.47 });
  const local = attribute("position", "vec3");
  const scales = mx_noise_float(local.mul(6));
  const heat = sin(local.z.mul(7).sub(time.mul(4))).mul(0.24).add(0.76);
  obsidian.colorNode = vertexColor().rgb.mul(scales.mul(0.47).add(0.86));
  obsidian.emissiveNode = color("#ff4211").mul(smoothstep(0.045, 0.002, scales.abs())).mul(heat)
    .add(color("#ff713c").mul(normalView.z.abs().oneMinus().pow(4)).mul(0.42));
  const fire = new T.MeshBasicNodeMaterial();
  fire.colorNode = vertexColor().rgb.mul(heat.mul(6));
  const skin: Record<string, T.Material> = { glow: fire, gloss: obsidian };
  const root = world.add(new T.Group());
  const head = model(world, "maw", skin);
  root.add(head);
  const count = 46;
  const spine = Array.from({ length: count + 1 }, () => new V());
  const radii = new Float32Array(count + 1);
  const armor = Array.from(world.assets.slots("plate"), ([slot, geo]) => {
    const mesh = new T.InstancedMesh(geo, skin[slot] ?? world.slot(slot), count);
    mesh.frustumCulled = false;
    root.add(mesh);
    return mesh;
  });
  const segment = new T.Object3D();
  const point = new V();
  const gaze = new T.Quaternion();
  function pose(base: T.Vector3, bend: T.Vector3, mouth: T.Vector3, target: T.Vector3, size: number, depth = -100, pressure = 0) {
    const blend = ease(depth, -4, 12);
    const length = base.distanceTo(bend) + bend.distanceTo(mouth);
    const n = Math.round(lerp(T.MathUtils.clamp(Math.ceil(length / (size * 0.72)), 4, count), count, blend));
    const tip = Math.max(1, depth - start + 20 + 3 * Math.sin(depth * 0.043));
    let k = Math.floor(tip);
    const distance = lerp(distances[k], distances[k + 1], tip - k);
    for (let i = n; i >= 0; i--) {
      const u = i / n;
      spine[i].copy(base).lerp(bend, u).lerp(point.copy(bend).lerp(mouth, u), u);
      if (blend > 0) {
        const at = Math.max(0, distance - (n - i) * 6.4);
        while (k > 0 && distances[k] > at) k--;
        point.lerpVectors(path[k], path[k + 1], (at - distances[k]) / (distances[k + 1] - distances[k]));
        spine[i].lerp(point, blend);
      }
      if (pressure > 0) {
        spine[i].lerp(target, ease(pressure, 4, 32) * u ** 3);
      }
      radii[i] = size * (0.48 + 0.46 * u + 0.055 * Math.sin(i * 2));
    }
    head.position.copy(spine[n]);
    point.subVectors(spine[n], spine[n - 1]).normalize().multiplyScalar(15).add(spine[n]);
    // Swing the mandibles around to face the pilot while crossing their lane.
    const phase = ((depth + 20) / leg) % 1;
    const snap = 1 - ease(Math.abs(phase - 0.5), 0.08, 0.32);
    head.lookAt(target);
    gaze.copy(head.quaternion);
    head.lookAt(point);
    head.quaternion.rotateTowards(gaze, lerp(Math.PI, 1.36 * snap, blend));
    head.rotateZ(0.21 * Math.sin(depth * 0.062));
    head.scale.setScalar(size);
    radii[n] = size * 1.12;
    for (let i = 0; i < n; i++) {
      segment.position.copy(spine[i]);
      point.subVectors(spine[i + 1], spine[i]);
      const spacing = point.length();
      segment.quaternion.setFromUnitVectors(forward, point.normalize());
      const r = radii[i];
      segment.scale.set(r, r, Math.max(r * 0.64, spacing * 0.88));
      segment.updateMatrix();
      for (const layer of armor) layer.setMatrixAt(i, segment.matrix);
    }
    for (const layer of armor) {
      layer.count = n;
      layer.instanceMatrix.needsUpdate = true;
    }
  }
  function hits(p: T.Vector3, radius: number) {
    for (let i = 0; i <= armor[0].count; i++) {
      if (spine[i].distanceToSquared(p) < (radii[i] + radius) ** 2) return true;
    }
    return false;
  }
  return { root, head, pose, hits, lock, reset };
}

// Throw hot chips back into the tunnel on both entry and exit. Each burst
// stays at the breach while the jaw carries on through the rock.
function tunnelling(world: World) {
  const random = rng(805);
  const chips = Array.from({ length: 96 }, (_, i) => ({
    velocity: new V(9 + random() * 19, random() * 32 - 10, random() * 32 - 16),
    size: 0.08 + random() ** 3 * 0.88,
    life: 0.38 + random() * 0.48,
    hot: i % 3 === 0,
  }));
  const debris = world.add(new T.InstancedMesh(new T.DodecahedronGeometry(),
    new T.MeshBasicNodeMaterial(), chips.length));
  chips.forEach((c, i) => debris.setColorAt(i, new T.Color(c.hot ? 0xff811c : 0x372039).multiplyScalar(c.hot ? 3 : 1)));
  debris.name = "burrow-debris";
  debris.castShadow = debris.frustumCulled = debris.visible = false;
  const flash = aura(world, "#ff5713", 24);
  flash.visible = false;
  const chip = new T.Object3D();
  const inward = new V();
  let age = 1, previous = 0;
  return (mouth: T.Vector3, wall: number, dt: number) => {
    age += dt;
    if (previous * wall < 0) {
      age = 0;
      inward.set(radius - mouth.x, 0, 300 - mouth.z);
      inward.setLength(inward.length() > radius ? 1 : -1);
      flash.position.copy(mouth).addScaledVector(inward, 7);
      flash.lookAt(chip.position.copy(flash.position).add(inward));
    }
    previous = wall;
    flash.visible = age < 0.42;
    flash.scale.setScalar(1 - ease(age, 0, 0.42));
    debris.visible = age < 0.86;
    if (!debris.visible) return;
    chips.forEach((c, i) => {
      chip.position.copy(flash.position).addScaledVector(c.velocity, age);
      chip.position.x = flash.position.x + (inward.x * c.velocity.x - inward.z * c.velocity.z) * age;
      chip.position.z = flash.position.z + (inward.z * c.velocity.x + inward.x * c.velocity.z) * age;
      chip.position.y -= age * age * 19;
      chip.rotation.set(i + age * 9, i * 3, age * 5);
      chip.scale.setScalar(c.size * (1 - ease(age, c.life * 0.55, c.life)));
      chip.updateMatrix();
      debris.setMatrixAt(i, chip.matrix);
    });
    debris.instanceMatrix.needsUpdate = true;
  };
}

export function buildChase(world: World, center: T.Vector3) {
  const { y, z } = center;
  const floor = y - lift - 17;
  const random = rng(478);
  const stone = strata();
  const steam = new T.MeshBasicNodeMaterial({
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const vapor = mx_noise_float(positionWorld.mul(0.37).sub(vec3(0, time.mul(2.9), 0)));
  const spray = mx_noise_float(positionWorld.mul(vec3(1.87, 0.15, 0.58)).sub(vec3(0, time.mul(1.3), 0)));
  const density = smoothstep(0.5, 0.08, uv().x.sub(0.5).abs().add(vapor.mul(0.24)));
  steam.colorNode = mix(color("#ff5616"), color("#fff4b4"), spray.add(0.35));
  steam.opacityNode = density.mul(vapor.add(0.55)).mul(uv().y.oneMinus()).mul(1.34);
  const vent = model(world, "caldera", { basalt: stone });
  vent.position.set(0, floor, z);
  vent.scale.set(10, 8, 10);
  const haze = aura(world, "#ff9c32", 16);
  haze.position.set(0, floor + 3, z + 1);
  const plume = world.add(new T.Group());
  plume.position.set(0, floor, z);
  // Split the eruption around the updraft, leaving the glider visible in the centre.
  const jets = new T.Group();
  plume.add(jets);
  const jet = new T.CylinderGeometry(0.15, 1, 1, 14, 42);
  const melt = torrent();
  for (let i = 0; i < 7; i++) {
    const a = (i * Math.PI * 2) / 7;
    const stream = new T.Mesh(jet, melt);
    const h = 0.42 + 0.22 * Math.sin(i * 4);
    stream.scale.set(1.4, h, 1.4);
    stream.position.set(Math.sin(a) * 4.8, h / 2, Math.cos(a) * 4.8);
    jets.add(stream);
  }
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
  const dig = tunnelling(world);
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
    pressure = 0,
    lastArc = 0,
    started = false;
  const cutscene: Cutscene = {
    reset() {
      elapsed = pursuit = pressure = lastArc = 0;
      started = false;
      splash(0);
      hunter.reset();
      dig(jaw, 0, 1);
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
      jets.rotation.y = t * 0.39;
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
  function pursue(p: T.Vector3, playerRadius: number, dt: number, progress: number) {
    if (elapsed < duration || progress >= lap + 87) {
      hunter.root.visible = false;
      return;
    }
    pursuit += dt;
    const distance = progress < 0 ? z - p.z : 100 + progress;
    const gap = 21 + distance - 24 * pursuit;
    const flank = ease(distance, 0, 82);
    jaw.set(14 + Math.sin(pursuit * 2) * 3 + flank * 5, p.y - 12 + 11 * flank, p.z + gap - 67 * flank);
    jaw.lerp(target.set(p.x, p.y, p.z + gap), 1 - ease(gap, 9, 21));
    jaw.lerp(target.set(2, y - 10, z - 100), ease(distance, 55, 97));
    base.set(24, y - 24, jaw.z + 85);
    bend.set(26, y - 7, jaw.z + 32);
    aim.copy(p);
    // A pilot who stalls or doubles back gives the worm time to turn and
    // close the gap. A normal bank through the gates bleeds off the pressure.
    if (progress > 0 && progress < lap) {
      pressure = Math.max(0, pressure + 14 * dt - (progress - lastArc));
    }
    lastArc = Math.max(0, progress);
    hunter.root.visible = true;
    hunter.lock(p, progress);
    hunter.pose(base, bend, jaw, aim, lerp(7.4, 11.6, ease(progress, 0, 62)), progress, pressure);
    const mouth = hunter.head.position;
    const r = distanceFromCore(mouth.x, mouth.z);
    dig(mouth, progress > 0 ? Math.max(core - r, r - outer) : 0, dt);
    plume.scale.y = 46 - 43 * ease(distance, 10, 69);
    if (hunter.hits(p, playerRadius)) return "The lava worm caught you.";
  }
  return { cutscene, pursue };
}
