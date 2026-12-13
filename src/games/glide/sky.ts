import * as THREE from "three/webgpu";
import {
  Fn,
  If,
  atan,
  asin,
  texture,
  cameraPosition,
  color,
  cos,
  dot,
  exp,
  float,
  floor,
  fog,
  fract,
  hash,
  instanceIndex,
  length,
  max,
  mix,
  mx_fractal_noise_float,
  mx_worley_noise_float,
  positionWorld,
  positionWorldDirection,
  sin,
  smoothstep,
  sqrt,
  step,
  time,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";

type Node = THREE.Node<"vec3">;

/** A planet or moon painted into the sky, lit by the level's sun. */
export interface PlanetDef {
  /** Direction from the viewer; normalised. */
  direction: [number, number, number];
  /** Angular radius in degrees. */
  size: number;
  /**
   * Surface model. `terran`: [ocean, land, ice] with cloud cover; `banded`: gas-giant bands between [dark, mid,
   * light]; `rocky`: cratered mottling between [dark, mid, light].
   */
  kind: "terran" | "banded" | "rocky";
  colors: [string, string, string];
  /** Scattering glow at the lit limb; omit for airless bodies. */
  atmosphere?: string;
  /** Flat ring system. Radii in planet radii; `tilt` is the viewing elevation (deg), `roll` its on-sky angle (deg). */
  ring?: { color: string; inner: number; outer: number; tilt: number; roll: number };
  seed?: number;
}

export interface SkyDef {
  /** Distant panorama centred on the flight heading, projected in angular coordinates. */
  panorama?: { url: string; elevation: number; width: number };
  top: string;
  horizon: string;
  /** Below-horizon colour, so terrain seen from above fades into a matching haze. */
  fog: string;
  /** Distance where haze starts, and where it has almost fully swallowed the scene. */
  fogNear: number;
  fogFar: number;
  sun: { direction: [number, number, number]; color: string; intensity: number; disc: number };
  hemi: { sky: string; ground: string; intensity: number };
  /** Rim light on props, usually the brightest sky colour behind them. */
  rim: { color: string; strength: number };
  stars?: boolean;
  aurora?: boolean;
  /** Procedural cloud layer. `coverage` 0 (clear) … 1 (overcast). */
  clouds?: { lit: string; shade: string; coverage: number; scale?: number; speed?: number; opacity?: number };
  /** Low-lying mist that pools below `height` and thickens with distance. */
  mist?: { height: number; falloff: number; density: number };
  /**
   * No atmosphere: no horizon glow or sun scatter, and stars reach the horizon. Use with a near-black `top` and
   * `horizon`, and a distant `fogNear`/`fogFar` so terrain stays crisp against the sky.
   */
  space?: boolean;
  planets?: PlanetDef[];
  /**
   * The galaxy seen edge-on: a glowing band of faint stars with dark dust lanes and nebula tints, along the great
   * circle perpendicular to `normal`.
   */
  galaxy?: { normal: [number, number, number]; color: string; nebula: [string, string]; strength: number };
  /** Shooting stars: `count` independent streaks, each firing every few seconds somewhere in the sky. */
  meteors?: { count: number; color: string };
}

/**
 * Sky, fog and the sky colour used by reflections. Fog takes its colour from the sky in the same view
 * direction, so distant terrain and mountains melt into the horizon instead of a flat band.
 */
export function createAtmosphere(def: SkyDef, panorama?: THREE.Texture) {
  const sunVec = new THREE.Vector3(...def.sun.direction).normalize();
  const sunDir = vec3(...sunVec.toArray());
  const sunColor = color(def.sun.color);
  const horizon = color(def.horizon);

  /** Sky radiance without the sun disc, stars or clouds: cheap enough for every fogged fragment. */
  function skyAt(dir: Node) {
    const up = dir.y;
    let sky: Node = mix(horizon, color(def.top), smoothstep(0.0, 0.6, up).pow(0.65));
    // A brighter, thinner band right at the horizon reads as atmospheric depth.
    if (!def.space) sky = sky.add(horizon.mul(smoothstep(0.12, 0.0, up.abs()).mul(0.12)));
    sky = mix(sky, color(def.fog), smoothstep(0.015, -0.15, up));
    if (!def.space && !def.panorama) {
      const sunDot = max(dot(dir, sunDir), 0);
      sky = sky.add(sunColor.mul(sunDot.pow(5).mul(0.28)));
      sky = sky.add(sunColor.mul(sunDot.pow(40).mul(0.35)));
    }

    if (def.aurora) {
      const a = atan(dir.z, dir.x);
      const wave = sin(a.mul(5).add(time.mul(0.12)).add(sin(a.mul(13).sub(time.mul(0.25))).mul(0.9)));
      const band = wave.mul(0.5).add(0.5).pow(3);
      const mask = smoothstep(0.04, 0.2, up).mul(smoothstep(0.62, 0.3, up));
      const curtain = sin(a.mul(90).add(sin(a.mul(31)).mul(4))).mul(0.25).add(0.75);
      const tint = mix(color("#1fe0a0"), color("#7a5cff"), smoothstep(0.12, 0.5, up));
      sky = sky.add(tint.mul(band.mul(mask).mul(curtain).mul(0.9)));
    }
    return sky;
  }

  const dir = positionWorldDirection;
  const up = dir.y;
  let background: Node = skyAt(dir);
  const sunDot = max(dot(dir, sunDir), 0);

  if (def.clouds) {
    const c = def.clouds;
    // Project onto a flat cloud deck so clouds shrink and bunch up towards the horizon.
    const deck = dir.xz.div(max(up, 0.02));
    const drift = vec2(time.mul(c.speed ?? 0.004), time.mul((c.speed ?? 0.004) * 0.45));
    const p = deck.mul(c.scale ?? 0.9).add(drift);
    const n = mx_fractal_noise_float(vec3(p.x, p.y, time.mul(0.01)), 5, 2.1, 0.5).mul(0.5).add(0.5);
    // Second tap nudged towards the sun: density falling off that way means the cloud edge is lit.
    const toward = vec2(sunVec.x, sunVec.z).normalize().mul(0.12);
    const n2 = mx_fractal_noise_float(vec3(p.x.add(toward.x), p.y.add(toward.y), time.mul(0.01)), 3, 2.1, 0.5).mul(0.5).add(0.5);
    const lo = 1 - c.coverage * 0.75;
    const density = smoothstep(lo, lo + 0.28, n).mul(smoothstep(0.02, 0.22, up));
    const lit = smoothstep(-0.06, 0.1, n.sub(n2));
    let cloud: Node = mix(color(c.shade), color(c.lit), lit);
    cloud = cloud.add(sunColor.mul(sunDot.pow(8).mul(0.6).mul(lit)));
    // Thin edges glow when backlit by the sun.
    cloud = cloud.add(sunColor.mul(sunDot.pow(20).mul(density.oneMinus()).mul(1.5)));
    cloud = mix(cloud, background, smoothstep(0.3, 0.03, up).mul(0.75));
    background = mix(background, cloud, density.mul(c.opacity ?? 0.9));
  }

  background = background.add(sunColor.mul(sunDot.pow(1400).mul(def.sun.disc * 4)));
  background = background.add(sunColor.mul(sunDot.pow(300).mul(def.sun.disc * 0.4)));

  // 0 out of the galactic plane … 1 on it; it also thickens the star field there.
  let milky: THREE.Node<"float"> = float(0);
  if (def.galaxy) {
    const g = def.galaxy;
    const n = new THREE.Vector3(...g.normal).normalize();
    const off = dot(dir, vec3(...n.toArray()));
    milky = exp(off.div(0.2).pow(2).negate());
    const core = exp(off.div(0.06).pow(2).negate());
    const clumps = mx_fractal_noise_float(dir.mul(5), 5, 2.1, 0.5).mul(0.5).add(0.5);
    const lanes = smoothstep(0.05, 0.4, mx_fractal_noise_float(dir.mul(11).add(3), 4, 2.2, 0.5)).mul(core.mul(0.8).add(0.2));
    const light = milky.mul(0.35).add(core.mul(0.65)).mul(clumps.mul(0.8).add(0.4)).mul(lanes.mul(0.75).oneMinus());
    const tintA = smoothstep(0.15, 0.65, mx_fractal_noise_float(dir.mul(2.3).add(7), 4, 2, 0.55)).mul(milky);
    const tintB = smoothstep(0.2, 0.7, mx_fractal_noise_float(dir.mul(3.1).add(19), 4, 2, 0.55)).mul(milky);
    let glow: Node = color(g.color).mul(light);
    glow = glow.add(color(g.nebula[0]).mul(tintA.mul(0.55))).add(color(g.nebula[1]).mul(tintB.mul(0.4)));
    background = background.add(glow.mul(g.strength).mul(smoothstep(-0.03, 0.04, up)));
  }

  if (def.stars) {
    const cell = floor(dir.mul(320));
    const h = hash(cell.x.add(cell.y.mul(157.0)).add(cell.z.mul(311.0)));
    const twinkle = sin(time.mul(2).add(h.mul(60))).mul(0.3).add(0.7);
    // Without air, stars shine down to the horizon and don't twinkle.
    const fade = def.space ? smoothstep(-0.02, 0.02, up) : smoothstep(0.05, 0.3, up).mul(twinkle);
    // Star colour runs from warm to blue-white with brightness.
    const tint = mix(color("#ffd2a1"), color("#cfe0ff"), hash(h.mul(91.7)));
    background = background.add(tint.mul(smoothstep(0.996, 1.0, h).mul(fade).mul(hash(h.mul(13.1)).mul(1.4).add(0.5))));
    if (def.space) {
      // A dense field of faint stars, thickest along the galaxy.
      const fine = floor(dir.mul(900));
      const f = hash(fine.x.add(fine.y.mul(157.0)).add(fine.z.mul(311.0)));
      background = background.add(tint.mul(smoothstep(float(0.995).sub(milky.mul(0.03)), 1.0, f).mul(fade).mul(0.45)));
    }
  }

  if (def.meteors) background = background.add(shootingStars(def.meteors, dir).mul(smoothstep(-0.01, 0.03, up)));

  for (const p of def.planets ?? []) background = planet(p, dir, background, sunVec);

  if (def.panorama && panorama) {
    const { elevation, width } = def.panorama;
    const image = panorama.image as HTMLImageElement;
    const aspect = image.width / image.height;
    // Stretch the lower storm clouds down to the horizon without distorting the iris.
    // Rotate the sky into the eye's frame before projecting near the zenith.
    const c = Math.cos(elevation), s = Math.sin(elevation);
    const latitude = asin(up.mul(c).add(dir.z.mul(s)).clamp(-1, 1));
    const forward = up.mul(s).sub(dir.z.mul(c));
    // Compress the lower hemisphere into the cloud bank without folding it back on itself.
    const below = max(latitude.negate().sub(0.1), 0);
    const v = latitude.add(below).sub(below.div(below.mul(3.75).add(1))).mul(aspect / width);
    const spread = smoothstep(-1.22, -0.09, latitude).mul(0.62).add(0.38);
    const q = vec2(atan(dir.x, forward).mul(spread).div(width), v);
    const storm = texture(panorama, q.add(0.5)).rgb;
    // Dissolve the cloud banks into the sky along an irregular oval.
    const billows = mx_fractal_noise_float(dir.mul(9), 3, 2, 0.5).mul(0.046);
    const edge = smoothstep(0.56, 0.29, length(q).add(billows))
      .mul(smoothstep(0.5, 0.43, max(q.x.abs(), q.y.abs())));
    const flare = sin(time.mul(0.52)).mul(0.045).add(0.94);
    background = mix(background, storm.mul(flare), edge);
  }

  // Fog: smooth exponential-squared haze tinted by the sky behind each fragment, plus valley mist.
  const toFrag = positionWorld.sub(cameraPosition);
  const dist = length(toFrag);
  const viewDir = toFrag.div(max(dist, 1e-3));
  const t = max(dist.sub(def.fogNear), 0).div(def.fogFar - def.fogNear);
  let factor = float(1).sub(exp(t.mul(t).mul(-4.6)));
  if (def.mist) {
    const m = def.mist;
    const below = exp(max(positionWorld.y.sub(m.height), 0).div(-m.falloff));
    const thick = float(1).sub(exp(dist.mul(-m.density)));
    factor = float(1).sub(factor.oneMinus().mul(below.mul(thick).mul(0.85).oneMinus()));
  }
  const fogNode = fog(skyAt(viewDir), factor);

  return { background, fogNode, skyAt, sunDir, sunColor };
}

export type Atmosphere = ReturnType<typeof createAtmosphere>;

/**
 * Streaks along great circles. Each slot fires once per period from a hashed point 12–55° up, heading mostly
 * downwards, with a bright head and a fading tail.
 */
function shootingStars(def: { count: number; color: string }, dir: Node) {
  let sum: Node = vec3(0);
  const up = vec3(0, 1, 0);
  for (let i = 0; i < def.count; i++) {
    const period = 2.6 + i * 1.37;
    const duration = 0.85;
    const phase = time.div(period).add(i * 0.37);
    const cycle = floor(phase);
    const t = fract(phase).mul(period);
    const k = cycle.mul(17.31).add(i * 7.13);
    const az = hash(k).mul(Math.PI * 2);
    const el = mix(float(0.2), float(0.95), hash(k.add(3.1)));
    const start = vec3(cos(el).mul(sin(az)), sin(el), cos(el).mul(cos(az)));
    const t1 = up.cross(start).normalize();
    const t2 = start.cross(t1);
    // Downward diagonals, 25–70° below the horizontal tangent (t2 points up the sky), going left or right.
    const side = step(0.5, hash(k.add(9.3))).mul(2).sub(1);
    const ang = mix(float(0.45), float(1.2), hash(k.add(5.7)));
    const heading = t1.mul(cos(ang).mul(side)).sub(t2.mul(sin(ang)));
    const normal = start.cross(heading);
    const along = atan(dot(dir, heading), dot(dir, start));
    const across = dot(dir, normal).abs();
    const head = t.div(duration).mul(0.4);
    const behind = head.sub(along);
    const tail = smoothstep(0.16, 0, behind).mul(step(0, behind));
    const width = behind.div(0.16).oneMinus().mul(0.0016).add(0.0004);
    const line = smoothstep(width, 0, across);
    const life = step(t, duration).mul(sin(t.div(duration).mul(Math.PI)));
    sum = sum.add(color(def.color).mul(line.mul(tail).mul(tail).mul(life).mul(2.5)));
  }
  return sum;
}

/**
 * Paints one planet over `behind`. The disc is a hemisphere facing the viewer: view-plane coordinates give the
 * surface normal, which is lit by the sun, so the terminator and crescent follow the level's sun direction.
 * Surface relief comes from finite differences of a height noise, so mountains and craters catch the light.
 * All of it is skipped for sky pixels away from the planet.
 */
function planet(p: PlanetDef, dir: Node, behind: Node, sun: THREE.Vector3) {
  const d = new THREE.Vector3(...p.direction).normalize();
  const right = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0)).normalize();
  const upV = new THREE.Vector3().crossVectors(right, d).normalize();
  const R = vec3(...right.toArray());
  const U = vec3(...upV.toArray());
  const D = vec3(...d.toArray());
  const S = vec3(...sun.toArray());
  const sinR = Math.sin(THREE.MathUtils.degToRad(p.size));
  const px = dot(dir, R).div(sinR);
  const py = dot(dir, U).div(sinR);
  const facing = dot(dir, D);
  const r = length(vec2(px, py));
  const z = sqrt(max(float(1).sub(r.mul(r)), 0));
  const local = vec3(px, py, z);
  const toWorld = (n: Node) => R.mul(n.x).add(U.mul(n.y)).sub(D.mul(n.z));
  const sunDot = dot(toWorld(local), S);
  const seed = p.seed ?? 0;
  // Big discs need more noise octaves before their coastlines and clouds stop looking blurry.
  const detail = p.size > 15 ? 2 : 0;
  const [c0, c1, c2] = p.colors.map((c) => color(c));

  /** Normal of the unit sphere displaced by `height` (in radii), in the local frame. */
  const relief = (height: (q: Node) => THREE.Node<"float">, strength: number) => {
    const tx = vec3(0, 1, 0).cross(local).normalize();
    const ty = local.cross(tx);
    const e = 0.004;
    const h0 = height(local);
    const gx = height(local.add(tx.mul(e)).normalize()).sub(h0).div(e);
    const gy = height(local.add(ty.mul(e)).normalize()).sub(h0).div(e);
    return local.sub(tx.mul(gx.mul(strength))).sub(ty.mul(gy.mul(strength))).normalize();
  };

  const reach = p.ring ? p.ring.outer * 1.05 : 1.1;
  return Fn(() => {
    const out = vec3(behind).toVar();
    If(facing.greaterThan(0).and(r.lessThan(reach)), () => {
      let surface: Node;
      let bumped: Node = local;
      // Light the planet gives off itself (ocean glint), added after sunlight.
      let glow: Node = vec3(0);
      let cloudCover: THREE.Node<"float"> = float(0);
      let limb: THREE.Node<"float"> = float(1);
      let soft = 0.06;

      if (p.kind === "terran") {
        soft = 0.2;
        const c = mx_fractal_noise_float(local.mul(2.1).add(seed), 6 + detail, 2.1, 0.55);
        const land = smoothstep(0.02, 0.08, c);
        // Highlands run in belts. Smooth noise, not ridged: ridges trace thin contour lines at this scale.
        const belts = smoothstep(0.05, 0.35, mx_fractal_noise_float(local.mul(2.7).add(seed + 9), 3, 2, 0.5));
        const mountains = (q: Node) => smoothstep(0, 0.45, mx_fractal_noise_float(q.mul(7).add(seed + 3), 4, 2.2, 0.5)).mul(belts);
        const peaks = mountains(local).mul(land);
        bumped = relief((q) => mountains(q).mul(0.012), 1).mul(land).add(local.mul(land.oneMinus())).normalize();
        const lat = py.abs();
        const moist = mx_fractal_noise_float(local.mul(3.4).add(seed + 21), 4, 2, 0.5).mul(0.5).add(0.5);
        const desert = smoothstep(0.5, 0.72, moist.oneMinus()).mul(smoothstep(0.62, 0.22, lat));
        let ground: Node = mix(c1, color("#24461f"), smoothstep(0.45, 0.75, moist));
        ground = mix(ground, color("#c9a467"), desert);
        ground = mix(ground, color("#7b6d5b"), smoothstep(0.2, 0.8, peaks).mul(0.7));
        const shallow = smoothstep(-0.16, 0.03, c);
        const ocean = mix(c0.mul(0.65), mix(c0, color("#2aa6b8"), 0.55), shallow);
        surface = mix(ocean, ground, land);
        const ice = smoothstep(0.74, 0.88, lat.add(mx_fractal_noise_float(local.mul(4.2).add(seed), 3, 2, 0.5).mul(0.08)));
        surface = mix(surface, c2, ice);
        // Clouds swirl: the cloud noise is advected by a slower warp field.
        const warp = mx_fractal_noise_float(local.mul(1.6).add(seed + 40), 3, 2, 0.5);
        const cq = local.mul(vec3(3.2, 6, 3.2)).add(vec3(warp.mul(0.9), warp.mul(0.35), 0)).add(seed + 11).add(vec3(time.mul(0.004), 0, 0));
        const puffy = smoothstep(0.1, 0.48, mx_fractal_noise_float(cq, 5 + detail, 2.2, 0.5));
        const cirrus = smoothstep(0.15, 0.6, mx_fractal_noise_float(local.mul(vec3(2, 16, 2)).add(seed + 60), 3, 2, 0.5)).mul(0.35);
        cloudCover = max(puffy, cirrus).mul(0.9);
        const clear = land.oneMinus().mul(ice.oneMinus()).mul(cloudCover.oneMinus());
        const half = S.sub(dir).normalize();
        glow = color("#fff4dc").mul(max(dot(toWorld(local), half), 0).pow(90).mul(clear).mul(1.3));
      } else if (p.kind === "banded") {
        const warp = mx_fractal_noise_float(local.mul(3).add(seed), 4, 2, 0.5).mul(0.3).add(mx_fractal_noise_float(local.mul(11).add(seed + 5), 3, 2, 0.5).mul(0.06));
        const lat = py.add(warp.mul(0.25));
        const band = sin(lat.mul(19)).mul(0.5).add(0.5);
        const fine = sin(lat.mul(47).add(warp.mul(8))).mul(0.5).add(0.5);
        const swirl = mx_fractal_noise_float(vec3(local.x.mul(2), lat.mul(30), local.z.mul(2)).add(seed), 4, 2, 0.55).mul(0.5).add(0.5);
        surface = mix(mix(c0, c1, band), c2, fine.mul(0.5).add(swirl.mul(0.3)).clamp(0, 1));
        // A great storm: an oval of swirling rings.
        const sx = px.sub(0.32).div(0.2);
        const sy = py.add(0.34).div(0.11);
        const spot = length(vec2(sx, sy));
        const rings = sin(spot.mul(16).sub(atan(sy, sx).mul(2))).mul(0.5).add(0.5);
        surface = mix(surface, mix(color("#a8462a"), color("#efc49a"), rings), smoothstep(1, 0.55, spot).mul(0.85));
        limb = mix(float(0.45), float(1), z.pow(0.6));
      } else {
        const craters = (q: Node) => {
          const big = mx_worley_noise_float(q.mul(4).add(seed));
          const small = mx_worley_noise_float(q.mul(11).add(seed + 3));
          const bowl = (f: THREE.Node<"float">, rr: number) =>
            smoothstep(rr, 0, f).mul(-1).add(smoothstep(rr * 0.75, rr, f).mul(smoothstep(rr * 1.3, rr, f)).mul(0.35));
          return bowl(big, 0.42).mul(0.03).add(bowl(small, 0.38).mul(0.012));
        };
        bumped = relief(craters, 1);
        const n = mx_fractal_noise_float(local.mul(3).add(seed), 5, 2.2, 0.5).mul(0.5).add(0.5);
        surface = mix(mix(c0, c1, smoothstep(0.3, 0.55, n)), c2, smoothstep(0.62, 0.8, n));
        limb = mix(float(0.7), float(1), z.pow(0.5));
      }

      const nb = toWorld(bumped);
      const day = smoothstep(-soft * 0.4, soft, sunDot);
      const diffuse = max(dot(nb, S), 0);
      let col: Node = surface.mul(day.mul(diffuse.mul(0.9).add(0.2)).mul(limb).add(0.012));
      if (p.kind === "terran") {
        const cloudLight = day.mul(max(sunDot, 0).mul(0.6).add(0.45));
        col = mix(col, vec3(1).mul(cloudLight), cloudCover);
      }
      col = col.add(glow.mul(day));
      let coverage: THREE.Node<"float"> = smoothstep(1, 0.985, r);

      if (p.atmosphere) {
        // Scattering shell: blue haze thickening towards the limb, brightest on the lit side, warm at the terminator.
        const atm = color(p.atmosphere);
        col = mix(col, atm.mul(day.mul(0.9).add(0.05)), r.pow(4).mul(0.45));
        col = col.add(atm.mul(r.pow(6).mul(smoothstep(-0.2, 0.3, sunDot)).mul(0.9)));
        const halo = smoothstep(1.07, 1.0, r).mul(step(1, r)).mul(smoothstep(-0.3, 0.2, sunDot));
        out.assign(out.add(atm.mul(halo.mul(0.4))));
      }

      if (p.ring) {
        const g = p.ring;
        const roll = THREE.MathUtils.degToRad(g.roll);
        const rx = px.mul(Math.cos(roll)).add(py.mul(Math.sin(roll)));
        const ry = py.mul(Math.cos(roll)).sub(px.mul(Math.sin(roll)));
        const e = length(vec2(rx, ry.div(Math.sin(THREE.MathUtils.degToRad(g.tilt)))));
        const band = smoothstep(g.inner, g.inner + 0.05, e).mul(smoothstep(g.outer, g.outer - 0.05, e));
        const stripes = sin(e.mul(40)).mul(0.25).add(sin(e.mul(130)).mul(0.1)).add(0.65);
        // The near half of the ring crosses in front of the planet; the far half hides behind it.
        const visible = max(step(1, r), step(ry, 0));
        const ringAlpha = band.mul(stripes).mul(visible).mul(0.85);
        const ringCol = color(g.color).mul(float(0.9));
        col = mix(col, ringCol, ringAlpha.mul(coverage));
        out.assign(mix(out, ringCol, ringAlpha));
      }
      coverage = coverage.clamp(0, 1);
      out.assign(mix(out, col, coverage));
    });
    return out;
  })();
}

export interface ParticleDef {
  color: string;
  count: number;
  size: number;
  /** World-space drift in m/s; negative y falls. */
  drift: [number, number, number];
  wobble: number;
}

const BOX = 140;

/**
 * Ambient particles (snow, motes, sparkles) that wrap in a box around the camera, so a fixed
 * instance count fills the whole level and gives a strong sense of speed.
 */
export function createParticles(def: ParticleDef) {
  const center = uniform(new THREE.Vector3());
  const i = instanceIndex.toFloat();
  const rand = vec3(hash(i), hash(i.add(17.31)), hash(i.add(41.73)));
  const wob = sin(time.mul(0.9).add(rand.x.mul(40))).mul(def.wobble);
  const drift = vec3(...def.drift).mul(time).add(vec3(wob, 0, wob.mul(0.7)));
  const p = rand.mul(BOX).add(drift);
  const rel = fract(p.sub(center).div(BOX).add(0.5)).sub(0.5).mul(BOX);

  const material = new THREE.SpriteNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  material.positionNode = center.add(rel);
  material.scaleNode = float(def.size).mul(rand.y.mul(0.8).add(0.4));
  const soft = smoothstep(0.5, 0.1, length(uv().sub(0.5)));
  const edgeFade = smoothstep(BOX * 0.5, BOX * 0.3, length(rel));
  const nearFade = smoothstep(1.5, 5, length(rel));
  material.colorNode = vec4(color(def.color), soft.mul(edgeFade).mul(nearFade));

  const sprite = new THREE.Sprite(material);
  sprite.count = def.count;
  sprite.frustumCulled = false;
  return { object: sprite, center };
}
