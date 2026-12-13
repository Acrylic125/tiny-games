import { MathUtils, Vector3 } from "three/webgpu";

/**
 * Energy-based glide model (elytra-like): diving trades height for speed, climbing trades speed
 * for height, and the glider always sinks. Height can only be regained from rings and updrafts,
 * which feed the decaying `impulse` vector.
 */
export const FLIGHT = {
  gravity: 9.8,
  cruise: 28,
  stall: 13,
  minSpeed: 7,
  maxSpeed: 95,
  baseSink: 2.4,
  drag: 0.006,
  recover: 0.35,
  turnRate: 1.25,
  pitchUp: 0.6,
  pitchDown: 1.05,
  pitchResponse: 3,
  impulseDecay: 1.3,
  radius: 1.1,
};

export function createFlightState(position: Vector3, yaw: number) {
  return {
    position: position.clone(),
    velocity: new Vector3(),
    impulse: new Vector3(),
    yaw,
    pitch: 0,
    roll: 0,
    speed: FLIGHT.cruise,
    stalled: false,
    /** Seconds remaining where a redirect ring holds the heading. */
    lock: 0,
    lockYaw: 0,
    lockPitch: 0,
  };
}

export type FlightState = ReturnType<typeof createFlightState>;

export function headingOf(yaw: number, pitch: number, out: Vector3) {
  const c = Math.cos(pitch);
  return out.set(-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c);
}

const dir = new Vector3();

/** `input` is the virtual stick in [-1, 1]²: +x steers right, +y pulls the nose up. */
export function stepFlight(
  s: FlightState,
  input: { x: number; y: number },
  dt: number,
  env: { wind: Vector3; drag: number },
  updraft?: (x: number, z: number) => number,
) {
  const blend = 1 - Math.exp(-FLIGHT.pitchResponse * dt);

  if (s.lock > 0) {
    s.lock -= dt;
    s.yaw = s.lockYaw;
    s.pitch = s.lockPitch;
  } else {
    s.yaw -= input.x * FLIGHT.turnRate * dt;
    let targetPitch = input.y >= 0 ? input.y * FLIGHT.pitchUp : input.y * FLIGHT.pitchDown;
    if (s.stalled) targetPitch = Math.min(targetPitch, -0.55);
    s.pitch += (targetPitch - s.pitch) * blend;
  }

  headingOf(s.yaw, s.pitch, dir);

  let accel = -FLIGHT.gravity * dir.y;
  if (s.speed > FLIGHT.cruise) {
    accel -= FLIGHT.drag * (s.speed - FLIGHT.cruise) * s.speed;
  } else if (s.pitch <= 0.05) {
    // Level or descending flight converts sink back into airspeed up to cruise.
    accel += FLIGHT.recover * (FLIGHT.cruise - s.speed);
  }
  accel -= env.drag * s.speed;
  s.speed = MathUtils.clamp(s.speed + accel * dt, FLIGHT.minSpeed, FLIGHT.maxSpeed);

  if (s.stalled && s.speed > FLIGHT.stall + 5) s.stalled = false;
  else if (!s.stalled && s.speed < FLIGHT.stall) s.stalled = true;

  const lowSpeed = MathUtils.clamp((FLIGHT.cruise / s.speed) ** 2, 0.7, 5);
  const sink = FLIGHT.baseSink * lowSpeed * (1 + 0.3 * Math.abs(input.x));

  s.impulse.addScaledVector(env.wind, dt);
  s.impulse.multiplyScalar(Math.exp(-FLIGHT.impulseDecay * dt));

  s.velocity.copy(dir).multiplyScalar(s.speed).add(s.impulse);
  s.velocity.y -= sink;
  if (updraft && dt > 0) {
    const { x, z } = s.position;
    s.velocity.y += (updraft(x + s.velocity.x * dt, z + s.velocity.z * dt) - updraft(x, z)) / dt;
  }
  s.position.addScaledVector(s.velocity, dt);

  const targetRoll = s.lock > 0 ? 0 : -input.x * 0.75;
  s.roll += (targetRoll - s.roll) * (1 - Math.exp(-4 * dt));
}
