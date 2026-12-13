import type { Vector3 } from "three/webgpu";

/** Swept touchdown test: the harness crosses the deck from above, with the glider inside its rim. */
export function reachesLanding(previous: Vector3, current: Vector3, landing: Vector3, radius: number, gliderRadius: number) {
  // Catch contact just before the scenery collider includes the glider's collision sphere.
  const height = landing.y + 0.1;
  if (previous.y < height || current.y > height || radius <= gliderRadius) return false;
  const drop = previous.y - current.y;
  const t = drop > 0 ? (previous.y - height) / drop : 0;
  const x = previous.x + (current.x - previous.x) * t;
  const z = previous.z + (current.z - previous.z) * t;
  return Math.hypot(x - landing.x, z - landing.z) <= radius - gliderRadius;
}
