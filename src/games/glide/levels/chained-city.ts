import * as T from "three/webgpu";
import {
  positionWorld,
  vertexColor,
  normalWorldGeometry,
  normalViewGeometry,
  mix,
  time,
  sin,
  mx_noise_float,
  vec3,
  color,
  length,
  smoothstep,
  uv,
  attribute,
  positionLocal,
  step,
  hash,
} from "three/tsl";
import { instanced, model, models, rng } from "../level";
import { bump } from "../terrain";
import type { World } from "../world";

const V = T.Vector3;
type Batch = Parameters<typeof instanced>[3];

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

// Preserve the baked occlusion in the stonework and light the broken edges
// from the storm. Noise is in metres so it runs continuously across arch stones.
function weatheredStone() {
  const stone = new T.MeshStandardNodeMaterial({ roughness: 0.79 });
  const p = positionWorld;
  const grit = mx_noise_float(p.mul(0.43));
  const cleft = mx_noise_float(p.mul(vec3(0.115, 0.057, 0.103)).add(grit.mul(0.14)));
  const wear = smoothstep(-0.3, 0.43, cleft);
  const patina = mix(color("#a292aa"), color("#fdded1"), wear);
  const albedo = vertexColor().rgb.mul(patina).mul(grit.mul(0.41).add(1.19));
  stone.colorNode = albedo;
  stone.normalNode = bump(cleft.mul(0.79).add(grit.mul(0.27)));
  const rim = normalViewGeometry.z.abs().oneMinus().pow(3);
  const side = normalWorldGeometry.x.mul(0.5).add(0.5);
  const backlight = mix(color("#ef8a85"), color("#988ce6"), side);
  stone.emissiveNode = backlight.mul(rim).mul(wear.mul(0.074).add(0.045)).add(albedo.mul(0.19));
  return stone;
}

export function city(world: World) {
  const random = rng(687);
  const { y, z } = world.course.finish.position;
  const foundation = new V(0, y - 142, z - 510);
  const masonry = weatheredStone();
  const ember = new T.MeshBasicNodeMaterial();
  const fire = mx_noise_float(positionWorld.mul(vec3(0.23, 0.08, 0.23)).sub(vec3(0, time.mul(0.6), 0)));
  ember.colorNode = vertexColor().rgb.mul(fire.mul(2.3).add(3.8));
  const temple = model(world, "sanctum", { matte: masonry, glow: ember });
  temple.position.copy(foundation);
  temple.name = "underworld-tower";
  temple.scale.setScalar(1.65);
  temple.rotation.y = -0.14;
  const orb = world.add(
    new T.Mesh(
      new T.IcosahedronGeometry(47, 3),
      new T.MeshBasicNodeMaterial({ color: new T.Color(0xff879e).multiplyScalar(5) }),
    ),
  );
  orb.position.copy(foundation);
  orb.position.y += 858 * temple.scale.y;
  const halo = aura(world, "#ff429f", 180);
  halo.position.copy(orb.position);
  halo.position.add(new V(0, -58, 24));
  halo.rotation.x = 1.19;
  const corona = world.add(
    new T.Mesh(
      new T.IcosahedronGeometry(84, 1),
      new T.MeshBasicNodeMaterial({
        color: 0xff7acf, transparent: true, opacity: 0.24, depthWrite: false, blending: T.AdditiveBlending,
      }),
    ),
  );
  corona.position.copy(orb.position);

  // Forked discharges strike from the heart of the storm. Each side re-strikes on its
  // own clock: a leader races down from the orb, the channel flashes and flickers out,
  // and the next strike takes a fresh path. Branches carry their side's clock and the
  // point on the trunk they fork from, so they stay attached and ignite as the leader passes.
  const bolt = attribute("bolt", "vec2");
  const clock = time.div(bolt.x.mul(1.4).add(1.5)).add(bolt.x.mul(17));
  const strike = clock.floor();
  const phase = clock.fract();
  const p = positionLocal;
  const anchor = smoothstep(0, 140, length(p.sub(vec3(orb.position))));
  const path = p.mul(0.0105).add(vec3(strike.mul(7.31), time.mul(0.35), strike.mul(3.17)));
  const jag = p.mul(0.047).add(vec3(strike.mul(5.9), time.mul(2.1), 0));
  const swing = vec3(mx_noise_float(path), mx_noise_float(path.add(31.7)), mx_noise_float(path.add(63.1)).mul(0.4))
    .mul(46)
    .add(vec3(mx_noise_float(jag), mx_noise_float(jag.add(11.3)), 0).mul(7));
  const leader = phase.div(0.085).sub(bolt.y).sub(uv().x.mul(0.62));
  const reached = step(0, leader);
  const tip = smoothstep(0.12, 0, leader).mul(reached).mul(step(phase, 0.12));
  const live = hash(strike.add(bolt.x.mul(101))).greaterThan(0.22).select(1, 0.18);
  const flicker = hash(time.mul(24).floor().add(bolt.x.mul(57))).mul(0.6).add(0.4);
  const flash = phase.sub(0.085).max(0).mul(-7).exp().mul(flicker).mul(live);
  const lightning = new T.MeshBasicNodeMaterial({
    transparent: true, blending: T.AdditiveBlending, depthWrite: false,
  });
  lightning.positionNode = p.add(swing.mul(anchor));
  lightning.colorNode = mix(color(0xe58bff), color(0xffffff), flash.mul(0.55)).mul(flash.mul(4.5).add(tip.mul(2.5)).add(0.6));
  lightning.opacityNode = reached.mul(flash.add(tip).add(0.04).min(1));
  function arc(start: T.Vector3, end: T.Vector3, radius: number, seed: number, delay: number) {
    const knots = [start, end];
    for (let step = 0; step < 5; step++) {
      const jitter = start.distanceTo(end) * 0.38 / 1.8 ** step;
      for (let i = knots.length - 1; i > 0; i--) {
        const point = knots[i].clone().lerp(knots[i - 1], 0.5);
        point.x += jitter * (random() - 0.5);
        point.y += jitter * (random() - 0.5);
        knots.splice(i, 0, point);
      }
    }
    const tube = new T.TubeGeometry(new T.CatmullRomCurve3(knots), 96, radius, 5);
    tube.setAttribute("bolt", new T.Float32BufferAttribute(new Array(tube.getAttribute("position").count).fill([seed, delay]).flat(), 2));
    world.add(new T.Mesh(tube, lightning)).castShadow = false;
    return knots;
  }
  for (const [side, seed] of [[-1, 0.13], [1, 0.71]]) {
    const fork = arc(orb.position, orb.position.clone().add(new V(side * (510 + random() * 183), -840 - random() * 146, -116)), 2.1, seed, 0);
    for (const i of [6, 13, 22]) {
      arc(fork[i], fork[i].clone().add(new V(side * (92 + random() * 105), -random() * 270, -35)), 1.05, seed, (i / (fork.length - 1)) * 0.62);
    }
  }

  // A low bank of windblown ash obscures the foot of the tower and the broken bridges.
  const ash = new T.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, color: 0x937597, fog: false,
  });
  const cloud = mx_noise_float(positionWorld.mul(vec3(0.015, 0.027, 0.012)).add(vec3(time.mul(0.045), 0, 0)));
  const curl = mx_noise_float(positionWorld.mul(0.055));
  const bank = uv().y.sub(0.46).add(cloud.mul(0.18)).add(curl.mul(0.04));
  const fade = smoothstep(0.5, 0.32, uv().x.sub(0.5).abs()).mul(smoothstep(0.5, 0.34, uv().y.sub(0.5).abs()));
  ash.opacityNode = smoothstep(0.36, 0.02, bank.abs()).mul(0.32).mul(fade);
  for (const [depth, altitude] of [[-490, 945], [-310, 474], [-120, 234], [122, 103], [269, 75]]) {
    const veil = world.add(new T.Mesh(new T.PlaneGeometry(3300, depth < 0 ? 990 : 360), ash));
    veil.position.copy(foundation).add(new V(0, altitude, depth));
    veil.castShadow = false;
  }
  // Warm light leaking from the two closest galleries, attenuated by the ash.
  for (const side of [-1, 1]) {
    const fill = world.add(new T.PointLight(0xff603e, 6200, 155, 2));
    fill.position.copy(foundation).add(new V(side * 83, side < 0 ? 313 : 187, 171));
  }
  const bridges: Batch = [], basalt: Batch = [];
  for (const side of [-1, 1]) {
    const hands: Batch = [];
    // Smaller arms grip the upper tiers, larger ones rise from the ravine.
    for (const [x, h, depth, size, tilt] of [
      [125, 4, 172, 2.54, 0.46], [97, 151, 153, 2.15, 0.61],
      [172, 329, 63, 1.99, -0.64], [85, 416, 137, 2.12, 0.57],
      [74, 643, 113, 1.77, 0.49], [78, 741, 13, 1.78, -0.88],
      [51, 913, 81, 1.23, 0.39], [39, 1086, 67, 1.08, 0.58],
      [202, -28, 142, 2.3, -0.38], [248, 57, 15, 1.79, -0.32],
    ]) {
      hands.push({
        position: foundation.clone().add(new V(side * x, h + random() * 42, depth)),
        rotation: new T.Euler(-0.1, side * 0.14, (tilt + random() * 0.16) * side, "ZXY"),
        scale: new V().setScalar(size),
      });
    }
    models(world, side < 0 ? "grasp" : "grasp_right", hands, { matte: masonry });
    for (const [elevation, depth, count] of [[365, -195, 6], [218, -14, 5], [107, 162, 4]]) {
      for (let i = 0; i < count; i++) {
        if (i === count - 1 && random() < 0.5) break;
        bridges.push({
          position: foundation.clone().add(new V(side * (168 + i * 89), elevation + 29 * side, depth + i * 26)),
          rotation: new T.Euler(0, -side * 0.284, 0),
          scale: new V(0.94, 1.82, 1),
        });
      }
    }
    for (let i = 0; i < 66; i++) {
      const depth = random() * 460 - 161;
      const x = 176 + random() * 384;
      basalt.push({
        position: foundation.clone().add(new V(side * x, -174, depth)),
        scale: new V(36 + random() * 62, 188 + random() * 104 + x * 0.15, 74),
        rotation: new T.Euler(0, random() * 6, 0),
      });
    }
  }
  models(world, "escarpment", basalt, { basalt: strata() });
  models(world, "viaduct", bridges, { matte: masonry });
  return {
    foundation,
    update(t: number) {
      corona.rotation.set(0.23 * t, 0.37 * t, 0);
      halo.scale.setScalar(1 + 0.12 * Math.sin(t * 2));
    },
  };
}
