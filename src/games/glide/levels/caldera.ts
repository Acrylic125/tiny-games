import * as T from "three/webgpu";
import { color, mix, mx_noise_float, normalView, positionWorld, smoothstep, time, vec3 } from "three/tsl";
import { models, rng } from "../level";
import type { World } from "../world";
import { bump } from "../terrain";
import { fireglass, furnace, lavaSurface, slag, torrent } from "./magma";

const V = T.Vector3;
const tau = Math.PI * 2;
export const radius = 240, outer = 450, core = 94, summit = 548;
export const lap = tau * radius, leg = lap / 12;
export const distanceFromCore = (x: number, z: number) => Math.hypot(radius - x, 300 - z);
export function orbit(s: number, r: number, y: number) {
  return new V(radius - r * Math.cos(s / radius), y, 300 - r * Math.sin(s / radius));
}

// Resolve the seam against the previous frame. Flight and camera may query
// several positions per frame, so only encounter() advances the reference.
export function arc(x: number, z: number, previous: number) {
  const s = Math.atan2(300 - z, radius - x) * radius;
  return s + lap * Math.round((previous - s) / lap);
}

export const lanes = [14, -33, 34, -24, 39, -36, 25, -37, 32, -29, 38, -33, 29];
export const climb = (s: number) => 68 + (summit - 68) * (s / lap);
export function escapeNodes() {
  let previous = orbit(0, radius + lanes[0], 68);
  const nodes = lanes.slice(1).map((lane, i) => {
    const s = (i + 1) * leg;
    const p = orbit(s, radius + lane, climb(s));
    const rise = p.y - previous.y + Math.hypot(p.x - previous.x, p.z - previous.z) / 10;
    previous = p;
    return { x: p.x, z: p.z, rise, ring: true };
  });
  for (let i = 1; i <= 5; i++) nodes.push({ x: 0, z: 300 - 100 * i, rise: 0, ring: i < 5 });
  return nodes;
}

export function greatCaldera(world: World, floor: number) {
  const random = rng(338);
  const sea = world.add(new T.Mesh(new T.PlaneGeometry(outer * 2, outer * 2, 196, 196), lavaSurface(true)));
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(radius, floor, 300);
  sea.castShadow = false;
  slag(world, new V(0, floor, 400));

  const basalt = new T.MeshStandardNodeMaterial({ roughness: 0.76, side: T.DoubleSide });
  const p = positionWorld;
  const grain = mx_noise_float(p.mul(vec3(0.12, 0.29, 0.12)));
  const strata = mx_noise_float(p.mul(vec3(0.025, 0.064, 0.025)).add(grain.mul(0.19)));
  const seam = mx_noise_float(p.mul(vec3(0.037, 0.009, 0.037)).add(strata.mul(0.26))).abs();
  const glow = smoothstep(0.065, 0.001, seam).mul(smoothstep(-0.17, 0.47, strata));
  basalt.colorNode = mix(color("#130f24"), color("#584363"), strata.mul(0.45).add(grain.mul(0.16)).add(0.4));
  basalt.normalNode = bump(grain.mul(0.92).add(strata.mul(1.8)));
  basalt.emissiveNode = color("#ff4612").mul(glow.pow(2).mul(1.6).add(smoothstep(190, floor, p.y).mul(0.31)))
    .add(color("#8364ca").mul(normalView.z.abs().oneMinus().pow(4)).mul(0.14));
  const cliffs: Parameters<typeof models>[2] = [];
  const ruins: Parameters<typeof models>[2] = [];
  const beds: Parameters<typeof fireglass>[1] = [];
  const curtain = torrent(true);
  const fall = new T.CylinderGeometry(0.81, 1, 1, 18, 72);
  // A jagged basalt amphitheatre with an opening for the low entrance tunnel.
  for (const inner of [false, true]) {
    const r = inner ? core : outer;
    const segments = inner ? 96 : 192;
    const rows = 40;
    const shell = new T.PlaneGeometry(1, 1, segments, rows);
    const vertices = shell.getAttribute("position");
    const indices: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const a = tau * i / segments;
      const crag = 13 * Math.sin(7 * a) + 8 * Math.sin(17 * a) + 5 * Math.cos(39 * a);
      const top = inner ? 378 + crag : 417 + crag * 1.8;
      for (let j = 0; j <= rows; j++) {
        const u = j / rows;
        const ridge = crag * 0.41 + 6 * Math.sin(14 * a + 8 * u) + 3 * Math.cos(27 * u + 5 * a);
        const v = orbit(a * radius, r + ridge + (inner ? -22 : 16) * u, T.MathUtils.lerp(floor - 20, top, u));
        const k = j * (segments + 1) + i;
        vertices.setXYZ(k, v.x, v.y, v.z);
        if (!j || !i || (!inner && v.z > 550 && Math.abs(v.x) < 92 && v.y < 170)) continue;
        indices.push(k, k - 1, k - segments - 1, k - 1, k - segments - 2, k - segments - 1);
      }
    }
    shell.setIndex(indices);
    shell.computeVertexNormals();
    world.add(new T.Mesh(shell, basalt)).castShadow = false;
    for (let i = 0; i < (inner ? 29 : 89); i++) {
      const s = i * lap / (inner ? 29 : 89);
      const pos = orbit(s, r, floor - 19);
      if (!inner && pos.z > 545 && Math.abs(pos.x) < 100) continue;
      const h = (inner ? 195 : 240) + random() * 177;
      const w = inner ? 15 + random() * 19 : 29 + random() * 45;
      cliffs.push({ position: pos, rotation: new T.Euler(0, s / radius, 0), scale: new V(w, h, w) });
      if (i % 3 === 0) {
        beds.push({ position: orbit(s, r, floor + h - 64), normal: new V(0, 1, 0), size: 4.6 + random() * 3 });
      }
      if (i % 4 !== 0) continue;
      const edge = r + (inner ? 1 : -1) * w * 0.92;
      cliffs.push({
        position: orbit(s, edge + (inner ? -14 : 14), floor + h - 100),
        scale: new V(24, 54, 24),
      });
      for (const offset of [0, 12, -9]) {
        const sheet = world.add(new T.Mesh(fall, curtain));
        const width = offset ? 2 + random() * 3 : 7 + random() * 6;
        sheet.position.copy(orbit(s + offset * radius / r, edge, floor + (h - 51) / 2));
        sheet.scale.set(width, h - 51, width * 0.6);
        sheet.rotation.set(Math.PI, -s / radius + (inner ? -Math.PI / 2 : Math.PI / 2), 0, "YXZ");
        sheet.castShadow = false;
      }
    }
  }
  models(world, "escarpment", cliffs, { basalt });
  fireglass(world, beds);
  // Broken galleries give the walls a human scale, below the flight corridor.
  for (let i = 0; i < 22; i++) {
    if ([3, 8, 9, 16, 17, 18].includes(i)) continue;
    const a = i * tau / 22;
    ruins.push({
      position: orbit(radius * a, 339, floor + 103 + 31 * Math.sin(a * 3)),
      rotation: new T.Euler(0, -a - Math.PI / 2, 0),
      scale: new V(0.98, 0.9, 1.2),
    });
  }
  models(world, "viaduct", ruins);
  const vent = world.add(new T.Mesh(new T.CircleGeometry(84, 80), lavaSurface()));
  vent.rotation.x = -Math.PI / 2;
  vent.position.set(radius, 357, 300);
  const heart = furnace(world, new V(radius, 483, 300));
  const mist = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending });
  const cloud = mx_noise_float(p.mul(0.016).add(vec3(time.mul(0.08), 0, 0)));
  mist.colorNode = mix(color("#ff4113"), color("#9a63d7"), smoothstep(70, 330, p.y));
  mist.opacityNode = smoothstep(0.62, -0.38, cloud).mul(0.13);
  const layer = new T.CircleGeometry(outer, 96);
  for (const h of [57, 84, 162, 281, 375]) {
    const bank = world.add(new T.Mesh(layer, mist));
    bank.rotation.x = -Math.PI / 2;
    bank.position.set(radius, h, 300);
    bank.castShadow = false;
  }
  return heart;
}
