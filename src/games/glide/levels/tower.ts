import * as T from "three/webgpu";
import { underworld } from "./underworld";
import { towerCourse } from "../courses";
import type { LevelDef, LevelRuntime } from "../level";
import type { World } from "../world";
import { crossingDistance } from "../course";
import { FLIGHT, stepFlight, type FlightState } from "../flight";
import { aura, city, towerScale } from "./chained-city";
import { breathRadius, fireStream, gale, plasma, slipstream, span } from "./spell-effects";
import { annihilation } from "./annihilation";
import { dragon, sigil } from "./dragon";

const V = T.Vector3;
const tau = 2 * Math.PI;
const summit = 810 * towerScale;
const speed = 34;
const gravity = 14;
const trimSpeed = 23;
const orbit = (angle: number, y: number, r: number) => new V(r * Math.sin(angle), y, r * Math.cos(angle));
const { smoothstep, clamp } = T.MathUtils;

// The octagonal nave narrows at the setbacks in the Underworld sanctum mesh.
const tiers = [
  [712, 29],
  [668, 33],
  [621, 37],
  [570, 41],
  [512, 52],
  [450, 58],
  [384, 62],
  [311, 66],
  [242, 79],
];
function wall(y: number) {
  y /= towerScale;
  if (y >= 756) return 0;
  for (const [base, width] of tiers) if (y >= base) return width * towerScale;
  return 103 * towerScale;
}

export function sheltered(source: T.Vector3, p: T.Vector3) {
  const x = p.x - source.x,
    z = p.z - source.z;
  const u = -(source.x * x + source.z * z) / (x * x + z * z);
  if (!(u > 0 && u < 1)) return false;
  const y = T.MathUtils.lerp(source.y, p.y, u);
  return Math.hypot(source.x + x * u, source.z + z * u) < wall(y) * Math.cos(Math.PI / 8);
}

// Bearing, distance from the axis and altitude. Swing out over the city,
// drop into the lee of the nave, then slingshot over the crown.
const route = [
  [0, 190, 710],
  [18, 196, 688],
  [46, 289, 785],
  [73, 285, 885],
  [99, 201, 845],
  [124, 229, 910],
  [141, 345, 995],
  [151, 467, 955],
  [164, 550, 1020],
  [178, 558, 1080],
  [192, 528, 1030],
  [205, 452, 1110],
  [210, 321, 1175],
  [215, 195, 1105],
  [240, 150, 1050],
  [282, 165, 1140],
  [316, 153, 1220],
  [340, 117, 1290],
  [350, 46, summit + 30],
].map(([degrees, r, y]) => orbit(degrees * Math.PI / 180, y, r));

const horizontal = (a: T.Vector3, b: T.Vector3) => Math.hypot(a.x - b.x, a.z - b.z);
// Route indices include the starting point. The gate array starts at route[1].
const turnaround = 15;
const launchGate = turnaround - 1;
const shelterGate = launchGate - 1;
const cover = route[turnaround - 1];
const castDuration = 30;
const stillAir = { wind: new V(), drag: 0 };

// Show the apex between gates on the guide ribbon instead of drawing a
// straight ramp that would encourage the pilot to fight the launch.
const path = route.flatMap((point, i) => {
  if (!i) return [point];
  const prev = route[i - 1];
  const midpoint = prev.clone().lerp(point, 0.5);
  midpoint.y += gravity * (horizontal(prev, point) / speed) ** 2 / 8;
  return [midpoint, point];
});

export const tower: LevelDef = {
  ...towerCourse,
  models: underworld.models,
  quota: 0,
  par: 102,
  course: {
    startY: route[0].y,
    slope: 10,
    nodes: path.map(({ x, y, z }, i) => ({
      x, z,
      ring: i > 0 && i % 2 === 0 && i < path.length - 1,
      rise: i ? y - path[i - 1].y + horizontal(path[i - 1], path[i]) / 10 : 0,
    })),
  },
  sky: underworld.sky,
  terrain: underworld.terrain,
  particles: underworld.particles,
  showcase: { center: [96, 980, 0], radius: 400, height: -386, sweep: 0.065, fov: 76 },
  build,
};

const patrolRadius = 335;
const castArrival = 5;
const opening = new V(390, 910, 96);

function build(world: World): LevelRuntime {
  const skyline = city(world, new V());
  const beast = dragon(world);
  const root = beast.root;
  root.name = "tower-dragon";
  root.scale.setScalar(1.55);
  const circle = sigil(world);
  const light = aura(world, "#ff5648", 1);
  const bomb = plasma(true);
  const { group: beam, strength: flame } = fireStream();
  const wind = gale();
  const vapour = slipstream();
  beam.name = "dragon-breath";
  wind.group.name = "dragon-gale";
  vapour.mesh.name = "dragon-slipstream";
  world.group.add(wind.group, vapour.mesh);
  const muzzle = plasma(false);
  world.group.add(bomb, beam, muzzle);
  const direction = new V();
  const lastBody = new V();
  const sweep = new T.Raycaster();
  const previousPilot = new V();
  const relative = new V();
  const previousRotation = new T.Quaternion();
  let exposed = false;
  const flank = new V();
  let flankSign = 0;
  const beforeTurn = new V();
  const order = ["breath", "gust", "charge"] as const;
  type Attack = (typeof order)[number] | "approach" | "final" | "clear";
  let attack: Attack = "breath",
    index = 0,
    age = -2,
    angle = 0,
    clock = 0;
  const blast = annihilation(world, bomb, (t, glow) => beast.flap(clock + t, 0, 0, glow));
  // A vertical gate accepts both the falling approach and the upward exit.
  const gates = world.course.rings;
  for (const gate of gates) {
    gate.normal.setY(0).normalize();
    gate.radius = 16;
  }
  let nextGate = 0;
  let vertical = 0;
  let trim = 0;
  // Extrapolate the current turn and ballistic arc in short steps. A launch
  // or a change of input after commitment can invalidate the entire forecast.
  function predict(f: FlightState, seconds: number) {
    const steps = Math.ceil(seconds * 10);
    const dt = seconds / steps;
    const turn = (f.roll / 0.75) * FLIGHT.turnRate;
    target.copy(f.position);
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) * dt;
      const yaw = f.yaw + turn * t;
      target.x -= Math.sin(yaw) * f.speed * dt;
      target.z -= Math.cos(yaw) * f.speed * dt;
      target.y += (Math.max(-55, vertical - gravity * t) + trim) * dt;
    }
  }
  let bearing = 0,
    elevation = 0,
    castStart = 0,
    castHeight = 0,
    finalBearing = 0;
  let released = false,
    knocked = false;
  const mouth = new V(),
    origin = new V(),
    target = new V(),
    home = new V();
  const ray = new T.Line3();
  const closest = new V();
  const closestWind = new V();
  function hits(a: T.Vector3, b: T.Vector3, p: T.Vector3, r: number) {
    ray.set(a, b).closestPointToPoint(p, true, closest);
    return closest.distanceTo(p) < r + FLIGHT.radius;
  }
  function hide() {
    circle.visible = light.visible = muzzle.visible = beam.visible = bomb.visible = false;
    wind.group.visible = vapour.mesh.visible = false;
  }
  function cast(center: T.Vector3, p: T.Vector3, size: number) {
    circle.visible = light.visible = true;
    circle.position.copy(center);
    circle.lookAt(p);
    circle.rotateZ(clock * 0.52);
    circle.scale.setScalar(size);
    light.position.copy(center);
    light.lookAt(p);
    light.scale.setScalar(size * 1.6);
  }
  function begin(next: Attack, delay = 0) {
    attack = next;
    age = -delay;
    knocked = released = false;
    flankSign = 0;
  }
  const battle: NonNullable<LevelRuntime["battle"]> = {
    detour: null,
    won: false,
    shake: 0,
    shielded: false,
    warning: null,
    reset() {
      blast.cutscene.reset();
      exposed = false;
      this.detour = null;
      angle = clock = index = nextGate = vertical = trim = 0;
      bearing = Math.atan2(opening.x, opening.z);
      elevation = opening.y;
      this.won = false;
      this.warning = null;
      this.shake = 0;
      this.shielded = false;
      begin("breath", 2);
      hide();
      beast.sweepWings(0);
      root.position.copy(opening);
      root.lookAt(world.course.start.position);
    },
    fly(f, input, dt) {
      if (exposed) return;
      if (this.detour === shelterGate) {
        // The same unpowered flight as the other Glide maps. No wind, position
        // correction or change of controls when entering or leaving cover.
        beforeTurn.copy(f.position);
        stepFlight(f, input, dt, stillAir);
        if (attack === "clear") {
          const gate = gates[shelterGate];
          const crossing = crossingDistance(beforeTurn, f.position, gate.position, gate.normal);
          if (crossing !== null && crossing <= gate.radius) {
            this.detour = launchGate;
            this.launch(f, shelterGate);
            f.stalled = false;
            f.speed = speed;
          }
        }
        return;
      }
      beforeTurn.copy(f.position);
      f.yaw -= input.x * FLIGHT.turnRate * dt;
      f.roll += (-input.x * 0.75 - f.roll) * (1 - Math.exp(-4 * dt));
      f.speed = speed;
      trim += (input.y * trimSpeed - trim) * (1 - Math.exp(-5 * dt));
      const before = vertical;
      vertical = Math.max(-55, vertical - gravity * dt);
      f.impulse.multiplyScalar(Math.exp(-FLIGHT.impulseDecay * dt));
      f.velocity.set(-speed * Math.sin(f.yaw), (before + vertical) / 2 + trim, -speed * Math.cos(f.yaw));
      f.velocity.add(f.impulse);
      f.position.addScaledVector(f.velocity, dt);
      f.pitch = Math.atan2(f.velocity.y, speed);
      if (this.detour === launchGate) {
        const gate = gates[launchGate];
        const crossing = crossingDistance(beforeTurn, f.position, gate.position, gate.normal);
        if (crossing !== null && crossing <= gate.radius) {
          this.detour = null;
          this.launch(f, launchGate);
        }
      }
    },
    launch(f, i) {
      nextGate = i + 1;
      if (i === launchGate && attack === "approach") return false;
      const destination = route[i + 2];
      const duration = horizontal(gates[i].position, destination) / speed;
      // Set takeoff velocity once. Steering, gravity and gusts own the rest of the arc.
      vertical = Math.max(5, (destination.y - f.position.y) / duration + gravity * duration / 2);
      f.velocity.y = vertical + trim + f.impulse.y;
      return true;
    },
    steer({ position: p, yaw }) {
      const goal = gates[this.detour ?? nextGate]?.position ?? world.course.finish.position;
      if (this.detour === shelterGate && attack === "final") {
        // Bank through the shadow as a pilot would. Only the autopilot chooses
        // a heading here, and it uses the same stick and sink as manual flight.
        const dx = p.x - cover.x, dz = p.z - cover.z;
        const desired = Math.atan2(dx, dz) - Math.PI / 2 + Math.atan((Math.hypot(dx, dz) - 32) / 20);
        const delta = desired - yaw;
        return { x: clamp(-4 * Math.atan2(Math.sin(delta), Math.cos(delta)), -1, 1), y: 0 };
      }
      const error = Math.atan2(p.x - goal.x, p.z - goal.z) - yaw;
      const turn = clamp(-5 * Math.atan2(Math.sin(error), Math.cos(error)), -1, 1);
      if (this.detour === shelterGate) return { x: turn, y: 0 };
      const t = horizontal(p, goal) / speed;
      const landing = p.y + vertical * t - gravity * t * t / 2;
      const limit = Math.sqrt(1 - turn * turn);
      let pitch = (goal.y - landing) / (trimSpeed * Math.max(t, 0.35));
      if (attack === "breath" && age > 0 && age < 0.72) pitch = 1;
      if (attack === "breath" && age >= 0.72 && age < 1.45) pitch = -1;
      if (attack === "gust" && age > 0.75 && age < 1.38) pitch = -1;
      if (attack === "gust" && age >= 1.38 && age < 2.1) pitch = 1;
      if (attack === "charge" && age > 0.1 && age < 0.75) pitch = -1;
      if (attack === "charge" && age >= 0.75 && age < 1.55) pitch = 1;
      return { x: turn, y: clamp(pitch, -limit, limit) };
    },
    step(f, dt) {
      if (exposed) return "Annihilation! Keep the tower between you and the dragon at impact.";
      const p = f.position,
        r = Math.hypot(p.x, p.z);
      const raw = Math.atan2(p.x, p.z);
      angle = raw + tau * Math.round((angle - raw) / tau);
      clock += dt;
      age += dt;
      this.shake = 0;
      this.shielded = false;
      this.warning = null;
      hide();
      if (r < wall(p.y) + FLIGHT.radius + 2 && p.y < 756 * towerScale) return "You struck the tower.";
      if (p.y >= 756 * towerScale && p.y < 804 * towerScale && r < 34) return "You clipped the crown.";
      // Approach on a wide arc. Bank toward the chase view at a limited rate
      // so a sudden turn never drags the dragon across the sky with the pilot.
      const bank = Math.atan2(Math.sin(f.yaw - angle + Math.PI / 2), Math.cos(f.yaw - angle + Math.PI / 2));
      const approach = angle + 1.38 + clamp(bank, -0.6, 0.6) + 0.21 * Math.sin(clock * 0.72);
      bearing += clamp((approach - bearing) * 2.4, -0.48, 0.48) * dt;
      elevation += clamp((p.y + 120 + 21 * Math.sin(clock * 0.9) - elevation) * 2, -105, 105) * dt;
      const distance = T.MathUtils.lerp(Math.hypot(opening.x, opening.z), patrolRadius, smoothstep(clock, 0, 2));
      home.copy(orbit(bearing, elevation, distance));

      // Follow the long outer reach of the course instead of staying at the
      // tower while the glider flies out over the city.
      if (r > 255) {
        direction.set(p.x - 290 * Math.sin(f.yaw), elevation, p.z - 290 * Math.cos(f.yaw));
        home.lerp(direction, smoothstep(r, 255, 425));
      }

      // Swing out to the radial flank before the wingbeat. Lock the launch
      // position with the prediction, then ease back onto the patrol path.
      if (attack === "gust") {
        if (!released) {
          predict(f, 2.35 - age);
          // Stay on the outer side even when the pilot is flying radially.
          direction.copy(target).setY(0).normalize();
          flank.set(-Math.cos(f.yaw), 0, Math.sin(f.yaw));
          // Commit to one side so a sharp bank cannot teleport the dragon.
          if (!flankSign) flankSign = flank.dot(direction) < 0 ? -1 : 1;
          flank.multiplyScalar(flankSign);
          flank.addScaledVector(direction, 0.48).normalize().multiplyScalar(205).add(target);
          flank.y += 24;
        }
        home.lerp(flank, smoothstep(age, -1.55, 1.25) * (1 - smoothstep(age, 1.5, 3.15)));
      }
      const diving = attack === "charge" && age >= 0.7;
      const atTurn = attack === "approach" && nextGate >= turnaround;
      const earlySummit = attack !== "final" && attack !== "clear" && !diving && p.y >= summit;
      if (atTurn || earlySummit) {
        this.detour = shelterGate;
        vertical = trim = 0;
        f.pitch = 0;
        f.velocity.y = 0;
        begin("final");
        const opposite = Math.atan2(-cover.x, -cover.z);
        finalBearing = opposite + tau * Math.round((bearing - opposite) / tau);
        origin.copy(orbit(finalBearing, 1400, patrolRadius));
        castStart = bearing;
        castHeight = elevation;
      }
      if (attack === "final") {
        // Show the sigil ahead first, then circle the outside of the climb and
        // settle at a fixed casting point so the pilot can reach the tower's shadow.
        const u = smoothstep(age, 2, castArrival);
        home.copy(
          orbit(
            T.MathUtils.lerp(castStart, finalBearing, u),
            T.MathUtils.lerp(castHeight, origin.y, u),
            patrolRadius,
          ),
        );
      }
      if (attack === "clear") home.copy(origin);
      previousRotation.copy(root.quaternion);
      lastBody.copy(root.position);
      root.position.copy(home);
      root.lookAt(p);
      root.localToWorld(mouth.set(0, 0.7, 28));
      const rush = attack === "charge" ? smoothstep(age, 0.3, 1.85) * (1 - smoothstep(age, 3.3, 4.8)) : 0;
      const beat = attack === "gust"
        ? -0.42 * smoothstep(age, 0, 1) + 1.18 * smoothstep(age, 1, 1.54) - 0.76 * smoothstep(age, 1.54, 2.35)
        : 0;
      beast.flap(clock, beat, rush, rush + Math.abs(beat));
      if (!diving) beast.sweepWings(0);
      if (age < 0) return;
      switch (attack) {
        case "breath": {
          const charge = 2;
          const fade = 1 - smoothstep(age, 2.45, 3.1);
          if (age >= 3.1) {
            begin(order[++index % order.length], 1.55);
            break;
          }
          const buildup = smoothstep(age, 0, 1.65);
          cast(mouth, p, 42 * buildup * fade);
          muzzle.visible = true;
          muzzle.position.copy(mouth);
          muzzle.scale.setScalar(0.01 + 12 * buildup * fade);
          if (!released) {
            predict(f, charge - age);
            released = age >= 0.7;
          }
          this.warning = age < 2.45 ? "Dragon Breath" : null;
          if (age < 1.45) break;
          const reach = smoothstep(age, 1.45, charge);
          const end = mouth.clone().lerp(target, reach * (1 + 0.45 * smoothstep(age, charge, 2.33)));
          flame.value = smoothstep(age, 1.45, 1.8) * fade;
          span(beam, mouth, end);
          beam.scale.x = beam.scale.z = 0.05 + 0.95 * flame.value;
          if (age >= charge && fade > 0.5 && !sheltered(mouth, p) && hits(mouth, end, p, breathRadius * fade))
            return "Dragon Breath caught you.";
          break;
        }
        case "gust": {
          this.warning = "Gust · brace for crosswind";
          if (!released && age >= 1.35) {
            released = true;
            origin.copy(mouth);
          }
          const t = Math.max(0, age - 1.35);
          const swell = smoothstep(age, 0, 1.35);
          const vortex = wind.group;
          vortex.visible = true;
          vortex.position.lerpVectors(released ? origin : mouth, target, t);
          direction.subVectors(released ? origin : mouth, target).add(vortex.position);
          vortex.lookAt(direction);
          vortex.rotateZ(age * 3.5);
          vortex.scale.setScalar(0.1 + 16 * swell + 11 * t);
          wind.strength.value = swell * (1 - smoothstep(t, 1.08, 1.8));
          if (released && !knocked && hits(closestWind.lerpVectors(origin, target, t - dt), vortex.position, p, 20)
            && !sheltered(origin, p)) {
            f.impulse.addScaledVector(direction.set(-p.x, 0, -p.z).normalize(), 42);
            knocked = true;
          }
          this.shake = (knocked ? 1.35 : 0.3) * Math.exp(-(((t - 1.03) * 6) ** 2));
          if (age > 3.15) begin(order[++index % order.length], 1.65);
          break;
        }
        case "charge": {
          this.warning = age < 3.45 ? "Charge" : null;
          if (!released) predict(f, 3.15 - age);
          if (age < 0.7) break;
          released = true;
          if (age < 1.6) {
            previousPilot.copy(p);
            origin.copy(home);
            break;
          }
          const u = (age - 1.6) / 1.55;
          const dive = (v: number) =>
            origin
              .clone()
              .lerp(target, v)
              .add(orbit(Math.atan2(target.x, target.z), 26 * Math.sin(Math.PI * v), 32 * Math.sin(Math.PI * v)));
          if (u < 1.26) {
            root.position.lerpVectors(home, dive(u), smoothstep(u, 0, 0.38));
            root.lookAt(dive(u + 0.01));
            root.rotateZ(0.38 * Math.sin(u * Math.PI));
            root.quaternion.slerp(previousRotation, Math.exp(-10 * dt));
            beast.sweepWings(rush);
            vapour.mesh.visible = true;
            vapour.mesh.position.copy(root.position);
            vapour.mesh.quaternion.copy(root.quaternion);
            vapour.strength.value = smoothstep(u, 0.25, 0.87) * (1 - smoothstep(u, 1, 1.26));
            this.shake = 0.85 * (1 - smoothstep(root.position.distanceTo(p), 25, 130));
            const head = root.localToWorld(mouth.set(0, 0, 26));
            // Sweep the glider through the moving dragon's frame. Even a thin wing
            // can pass completely across the player between two rendered frames.
            root.updateMatrixWorld(true);
            relative.subVectors(root.position, lastBody).add(previousPilot);
            previousPilot.copy(p);
            direction.subVectors(p, relative);
            sweep.far = direction.length();
            sweep.set(relative, direction.normalize());
            if (hits(lastBody, head, p, 10) || sweep.intersectObject(root).length) return "The dragon rammed you.";
          } else {
            const blend = smoothstep(u, 1.26, 2.8);
            root.position.lerpVectors(dive(u), home, blend);
            // Pull out wide of the tower after passing the glider.
            const pullout = Math.sin(Math.PI * clamp((u - 1.26) / 1.54, 0, 1));
            root.position.addScaledVector(orbit(angle, 165, 245), pullout * pullout);
            root.lookAt(p);
            root.quaternion.slerp(previousRotation, Math.exp(-4 * dt));
            beast.sweepWings(rush);
          }
          if (u >= 2.8) {
            index++;
            if (index === 3 * order.length) begin("approach");
            else begin("breath", 2);
          }
          break;
        }
        case "final": {
          const countdown = Math.max(0, castDuration - age);
          this.shielded = age >= castArrival && sheltered(origin, p);
          const cue = this.shielded ? "In cover" : "Turn behind the tower";
          this.warning = "Annihilation · " + Math.max(1, Math.ceil(countdown)) + "s · " + cue;
          const back = root.localToWorld(new V(0, 0, -42));
          cast(back, p, 182 * smoothstep(age, 0, 2) * smoothstep(countdown, 0, 0.4));
          bomb.visible = true;
          bomb.position.copy(mouth);
          bomb.scale.setScalar(0.01 + 65 * smoothstep(age, 0, castDuration - 1));
          if (countdown <= 0) {
            // Resolve cover before the camera takes over. Both outcomes see the blast.
            exposed = !this.shielded;
            blast.start(p);
            begin("clear");
          }
          break;
        }
        case "clear":
          root.position.y += age * 48;
          this.warning = this.detour !== null ? "Blast survived · turn back to launch"
            : p.y >= summit ? "Turn over the crown" : null;
          this.won = this.detour === null && p.y >= summit && r <= 68;
      }
    },
  };
  battle.reset();
  return {
    battle,
    cutscene: blast.cutscene,
    hideFinishGate: true,
    cameraYaw(f, aspect) {
      if (battle.detour === shelterGate) return 0;
      // Keep the wall in frame, sharing more of the view with the incoming attack
      // on narrow screens. Release the bias before the dragon flies overhead.
      const { x, z } = f.position;
      const wallOffset =
        0.39 * Math.min(1, aspect) * Math.sin(angle - f.yaw) * smoothstep(Math.hypot(x, z), 70, 160);
      const approach = Math.atan2(x - root.position.x, z - root.position.z) - f.yaw - wallOffset;
      const turn = Math.atan2(Math.sin(approach), Math.cos(approach));
      const weight = 0.75 * (1 - smoothstep(aspect, 0.55, 1.35));
      const incoming =
        attack === "charge"
          ? 1 - smoothstep(age, 2.4, 3)
          : attack === "final"
            ? 1 - smoothstep(age, 2, 3)
            : attack === "clear"
              ? 0
              : 1;
      return wallOffset + clamp(turn, -0.48, 0.48) * weight * incoming * smoothstep(clock, 1, 2);
    },
    showcase() {
      blast.cutscene.reset();
      hide();
      beast.sweepWings(0);
      root.position.copy(opening);
      root.lookAt(world.course.start.position);
    },
    update(t) {
      skyline.update(t + 0.8);
      if (clock === 0) beast.flap(t, 0);
    },
  };
}
