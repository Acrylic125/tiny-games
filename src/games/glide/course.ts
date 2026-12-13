import { CatmullRomCurve3, Vector3 } from "three/webgpu";

export type SpecialKind = "boost" | "lift" | "redirect";

export interface CourseNode {
  x: number;
  z: number;
  ring?: boolean;
  special?: SpecialKind;
  /** Metres gained arriving at this node, e.g. after a lift ring or updraft. */
  rise?: number;
}

export interface CourseDef {
  startY: number;
  /** Authored glide slope (horizontal metres per metre of drop). Must be steeper than the glider's best glide (~11). */
  slope: number;
  nodes: CourseNode[];
}

const SAMPLES_PER_SEGMENT = 40;
export const RING_RADIUS = 7;
export const SPECIAL_RADIUS = 6;

/**
 * The course is a Catmull-Rom path through the authored nodes. Heights are derived from the glide
 * slope so every ring is reachable; scenery is placed around the resulting path.
 */
export function buildCourse(def: CourseDef) {
  const points: Vector3[] = [];
  let y = def.startY;
  def.nodes.forEach((n, i) => {
    if (i > 0) {
      const prev = def.nodes[i - 1];
      y -= Math.hypot(n.x - prev.x, n.z - prev.z) / def.slope;
    }
    y += n.rise ?? 0;
    points.push(new Vector3(n.x, y, n.z));
  });

  const curve = new CatmullRomCurve3(points, false, "centripetal");
  const segments = points.length - 1;
  const sampleCount = segments * SAMPLES_PER_SEGMENT + 1;
  const samples: Vector3[] = [];
  const distances: number[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const p = curve.getPoint(i / (sampleCount - 1));
    distances.push(i === 0 ? 0 : distances[i - 1] + p.distanceTo(samples[i - 1]));
    samples.push(p);
  }

  const nodeFrame = (index: number) => {
    const u = index / segments;
    const position = curve.getPoint(u);
    const tangent = curve.getTangent(u).normalize();
    const right = new Vector3().crossVectors(tangent, new Vector3(0, 1, 0)).normalize();
    const up = new Vector3().crossVectors(right, tangent).normalize();
    return { position, tangent, right, up };
  };

  const rings = def.nodes.flatMap((n, i) => {
    if (!n.ring) return [];
    const f = nodeFrame(i);
    return [{ position: f.position, normal: f.tangent, sample: i * SAMPLES_PER_SEGMENT, radius: RING_RADIUS }];
  });

  const specials = def.nodes.flatMap((n, i) => {
    if (!n.special) return [];
    const f = nodeFrame(i);
    return [{ kind: n.special, position: f.position, normal: f.tangent, sample: i * SAMPLES_PER_SEGMENT, radius: SPECIAL_RADIUS }];
  });

  const start = nodeFrame(0);
  const finish = nodeFrame(segments);

  /** Nearest sample, searched locally around `hint` so stacked spiral loops don't alias. */
  function nearest(p: Vector3, hint: number) {
    const from = Math.max(0, hint - 120);
    const to = Math.min(sampleCount - 1, hint + 240);
    let best = hint;
    let bestD = Infinity;
    for (let i = from; i <= to; i++) {
      const d = samples[i].distanceToSquared(p);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return { index: best, distance: Math.sqrt(bestD) };
  }

  return {
    points,
    curve,
    samples,
    distances,
    length: distances[sampleCount - 1],
    samplesPerSegment: SAMPLES_PER_SEGMENT,
    rings,
    specials,
    start,
    finish,
    nodeFrame,
    nearest,
  };
}

const crossingPoint = new Vector3();

/** Distance from the centre when a flight segment crosses a gate forwards. */
export function crossingDistance(prev: Vector3, cur: Vector3, center: Vector3, normal: Vector3) {
  const before = crossingPoint.subVectors(prev, center).dot(normal);
  const after = crossingPoint.subVectors(cur, center).dot(normal);
  if (!(before < 0 && after >= 0)) return null;
  return crossingPoint.lerpVectors(prev, cur, before / (before - after)).distanceTo(center);
}

export type Course = ReturnType<typeof buildCourse>;
