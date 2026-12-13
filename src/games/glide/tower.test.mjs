import assert from "node:assert/strict";
import test from "node:test";
import { PerspectiveCamera, Raycaster, Vector3 } from "three/webgpu";
import { crossingDistance } from "./course.ts";
import { createFlightState, FLIGHT, headingOf, stepFlight } from "./flight.ts";
import { buildLevel, hooks } from "./level-fixture.mjs";
const { tower, sheltered } = await import("./levels/tower.ts");
hooks.deregister();
const { course, runtime, world } = await buildLevel(tower);
const { battle, cutscene } = runtime;
const dt = 1 / 60;

test("the Underworld tower and stone hands leave the ascent clear", () => {
  const temple = world.group.getObjectByName("underworld-tower");
  assert.deepEqual(temple.scale.toArray(), [1.65, 1.65, 1.65]);
  world.group.updateMatrixWorld(true);
  const stone = [...temple.children, ...world.group.children.filter((o) => o.isInstancedMesh)];
  const ray = new Raycaster();
  for (let i = 0; i < course.points.length - 1; i++) {
    const direction = course.points[i + 1].clone().sub(course.points[i]);
    ray.far = direction.length();
    ray.set(course.points[i], direction.normalize());
    assert.equal(ray.intersectObjects(stone).length, 0, "blocked leg " + i);
  }
});

test("the final blast checks the wall between the dragon and pilot, including height", () => {
  const source = new Vector3(0, 1210, 775);
  assert.ok(sheltered(source, new Vector3(0, 1180, -184)));
  assert.ok(!sheltered(source, new Vector3(0, 1180, 184)));
  assert.ok(!sheltered(source, new Vector3(184, 1180, -184)));
  assert.ok(!sheltered(source, new Vector3(0, 1350, -184)));
});

test("the final cast cannot be skipped by reaching the goal early", () => {
  battle.reset();
  const f = createFlightState(course.finish.position, 0);
  let crash;
  let paused = 0;
  let charge = 0;
  for (let i = 0; i < 2100 && !crash; i++) {
    if (cutscene.step(f, dt)) paused += dt;
    else {
      crash = battle.step(f, dt);
      if (!crash && battle.warning?.startsWith("Annihilation")) charge += dt;
    }
  }
  assert.ok(paused > 3 && paused < 3.3);
  assert.ok(Math.abs(charge - 30) < 2 * dt);
  assert.match(crash, /Annihilation/);
  assert.equal(battle.won, false);
  assert.equal(world.group.getObjectByName("annihilation").visible, false);
  battle.reset();
  assert.equal(battle.warning, null);
  assert.equal(battle.shake, 0);
});

test("the crown is the goal and has no finish gate", () => {
  assert.equal(runtime.hideFinishGate, true);
});

function flyTower(hz, replay) {
  battle.reset();
  const { position, tangent } = course.start;
  const f = createFlightState(position, Math.atan2(-tangent.x, -tangent.z));
  f.pitch = Math.asin(tangent.y);
  const seen = new Set();
  const attacks = [];
  let lastWarning;
  let returnStart;
  let shelteredTime = 0;
  const seconds = new Set();
  const air = { wind: new Vector3(), drag: 0 };
  let reference;
  let castTime = 0;
  let travel = 0;
  let launchStart;
  const controls = [];
  const camera = new PerspectiveCamera(69, replay ? 9 / 16 : 16 / 9, 0.5, 4000);
  const blast = world.group.getObjectByName("annihilation");
  const dragon = world.group.getObjectByName("tower-dragon");
  let paused = 0;
  let saved;
  let elapsed = 0,
    next = 0,
    progress = 0;
  for (let i = 0; elapsed < 120 && !battle.won; i++) {
    const dt = 1 / (hz || [25, 60, 120, 20, 45, 30, 55][i % 7]);
    const prev = f.position.clone();
    if (cutscene.step(f, dt)) {
      if (!saved) {
        camera.position.copy(prev).add(new Vector3(4, 5, -10));
        camera.lookAt(prev);
        saved = { camera: camera.clone(), velocity: f.velocity.clone(), position: prev };
        assert.ok(battle.shielded && f.velocity.length() > 0.1);
        assert.ok(sheltered(dragon.position, prev));
        const high = prev.clone().setY(1300);
        assert.ok(!sheltered(dragon.position, high), "holding altitude should leave the pilot exposed");
        seen.add("cover at impact");
      }
      paused += dt;
      cutscene.frame(camera);
      camera.updateMatrixWorld();
      assert.deepEqual(f.position, saved.position);
      assert.deepEqual(f.velocity, saved.velocity);
      if (paused < 3) {
        assert.ok(blast.visible);
        for (const point of [dragon.position, blast.position, prev]) {
          const screen = point.clone().project(camera);
          assert.ok(Math.abs(screen.x) < 1 && Math.abs(screen.y) < 1 && screen.z > 0 && screen.z < 1);
        }
      }
      elapsed += dt;
      continue;
    }
    if (saved) {
      assert.ok(paused > 3 && paused < 3.3);
      assert.deepEqual(camera.position, saved.camera.position);
      assert.ok(camera.quaternion.equals(saved.camera.quaternion));
      assert.equal(camera.fov, saved.camera.fov);
      assert.equal(blast.visible, false);
      saved = undefined;
    }
    const input = replay ? replay[controls.length] : battle.steer(f);
    assert.ok(input && Math.hypot(input.x, input.y) <= 1.00001);
    controls.push({ ...input });
    const descending = battle.warning?.startsWith("Annihilation");
    if (descending) {
      reference ??= { ...f, position: prev.clone(), velocity: f.velocity.clone(), impulse: f.impulse.clone() };
      stepFlight(reference, input, dt, air);
    }
    battle.fly(f, input, dt);
    if (descending) {
      assert.ok(f.position.distanceTo(reference.position) < 1e-7);
      assert.ok(f.velocity.distanceTo(reference.velocity) < 1e-7);
      travel += f.position.distanceTo(prev);
    }

    if (battle.detour === null && f.speed > 0) assert.ok(Math.hypot(f.position.x - prev.x, f.position.z - prev.z) > 33.9 * dt, "flight slowed");
    const near = course.nearest(f.position, progress);
    progress = near.index;
    const ring = course.rings[next];
    if (ring) {
      const distance = crossingDistance(prev, f.position, ring.position, ring.normal);
      if (distance !== null) {
        assert.ok(distance <= ring.radius, `ring ${next + 1} missed at ${distance}m`);
        battle.launch(f, next++);
      } else {
        assert.ok(progress <= ring.sample + course.samplesPerSegment * 0.45, `skipped ring ${next + 1}`);
      }
    }
    const hit = battle.step(f, dt);

    assert.equal(hit, undefined, `${hit} at ${elapsed}s`);
    assert.equal(world.colliders.hits(f.position, FLIGHT.radius), false);
    assert.ok(f.position.y > world.ground(f.position.x, f.position.z) + FLIGHT.radius);
    assert.ok(near.distance < 170);
    assert.equal(f.impulse.length(), 0, "Gust reached the glider");

    const warning = battle.warning?.split(" · ")[0];
    if (warning) seen.add(warning);
    if (warning !== lastWarning && ["Dragon Breath", "Gust", "Charge"].includes(warning)) attacks.push(warning);
    lastWarning = warning;
    if (battle.detour === 13) {
      returnStart ??= f.position.clone();
      if (warning === "Annihilation") {
        castTime += dt;
        seconds.add(parseInt(battle.warning.split(" · ")[1], 10));
      }
      if (battle.shielded) shelteredTime += dt;
      assert.ok(next === 15);
    }
    if (battle.detour === 14 && !launchStart) {
      launchStart = f.position.clone();
      assert.ok(returnStart.distanceTo(launchStart) > 90);
    }
    if (launchStart && battle.detour === null && !seen.has("relaunch")) {
      assert.ok(f.position.distanceTo(returnStart) < 5);
      assert.ok(f.velocity.y > 30);
      seen.add("relaunch");
    }
    elapsed += dt;
  }
  for (const event of ["Dragon Breath", "Gust", "Charge", "Annihilation", "cover at impact", "Blast survived"])
    assert.ok(seen.has(event), event);

  assert.deepEqual(attacks, Array(3).fill(["Dragon Breath", "Gust", "Charge"]).flat());
  assert.ok(Math.abs(castTime - 30) < 0.06);
  assert.deepEqual([...seconds], Array.from({ length: 30 }, (_, i) => 30 - i));
  assert.ok(travel > 800);
  assert.ok(returnStart.y - launchStart.y > 75);
  assert.ok(shelteredTime > 15 && seen.has("relaunch"));
  assert.equal(next, course.rings.length);
  assert.ok(battle.won);
  return controls;
}

for (const hz of [20, 30, 60, 120, 0])
  test(`Tower autopilot collects every ring and survives at ${hz || "variable"} Hz using replayable stick inputs`, () => {
    const controls = flyTower(hz);
    // Fresh run with steering disabled. Only the recorded player inputs are supplied.
    assert.equal(flyTower(hz, controls).length, controls.length);
  });


test("gravity bends level flight down and a launch reverses the fall", () => {
  battle.reset();
  const f = createFlightState(course.start.position, -Math.PI / 2);
  const neutral = { x: 0, y: 0 };
  for (let i = 0; i < 60; i++) battle.fly(f, neutral, dt);
  assert.ok(Math.abs(f.position.y - course.start.position.y + 7) < 0.01);
  assert.ok(f.velocity.y < -13);
  f.position.copy(course.rings[0].position);
  battle.launch(f, 0);
  const takeoff = f.velocity.y;
  assert.ok(takeoff > 40);
  for (let i = 0; i < 60; i++) battle.fly(f, neutral, dt);
  assert.ok(f.velocity.y < takeoff && f.position.y > course.rings[0].position.y + 30);
});

for (const hz of [20, 60, 120]) {
  test(`straight flight meets the predicted strikes at ${hz} Hz`, () => {
    battle.reset();
    const f = createFlightState(course.start.position, -Math.PI / 2);
    const hits = new Set();
    for (let i = 0; i < 16 * hz; i++) {
      battle.fly(f, { x: 0, y: 0 }, 1 / hz);
      const hit = battle.step(f, 1 / hz);
      if (hit) hits.add(hit);
      if (f.impulse.length() > 10 && !hits.has("Gust")) {
        const radial = f.position.clone().setY(0).normalize();
        assert.ok(f.impulse.dot(radial) < -35);
        assert.equal(f.impulse.y, 0);
        hits.add("Gust");
      }
    }
    assert.deepEqual([...hits], ["Dragon Breath caught you.", "Gust", "The dragon rammed you."]);
  });
}

test("a bank after the breath lock leaves the predicted impact point behind", () => {
  battle.reset();
  assert.equal(world.group.getObjectByName("dragon-target"), undefined);
  const f = createFlightState(course.start.position, -Math.PI / 2);
  for (let i = 0; i < 5 * 60; i++) {
    battle.fly(f, { x: i >= 165 ? 1 : 0, y: 0 }, dt);
    assert.equal(battle.step(f, dt), undefined);
  }
});

for (const aspect of [16 / 9, 9 / 16])
  test(`dragon windups are visible in the chase camera at aspect ${aspect.toFixed(2)}`, () => {
    battle.reset();
    const dragon = world.group.getObjectByName("tower-dragon");
    const { position, tangent } = course.start;
    const f = createFlightState(position, Math.atan2(-tangent.x, -tangent.z));
    f.pitch = Math.asin(tangent.y);
    const cam = new PerspectiveCamera(68, aspect, 0.5, 4000);
    cam.position.copy(position);
    const warnings = new Set();
    let next = 0;
    for (let i = 0; i < 17 * 60; i++) {
      const p = f.position;
      const prev = p.clone();
      battle.fly(f, battle.steer(f), dt);
      const ring = course.rings[next];
      if (crossingDistance(prev, p, ring.position, ring.normal) !== null) battle.launch(f, next++);
      assert.equal(battle.step(f, dt), undefined);
      const forward = headingOf(f.yaw + runtime.cameraYaw(f, aspect), f.pitch * 0.5, new Vector3());
      const desired = p.clone().addScaledVector(forward, -13);
      desired.y += 5.5;
      cam.position.lerp(desired, 1 - Math.exp(-9 * dt));
      const look = p.clone().addScaledVector(forward, 22);
      look.y += 2.5;
      cam.lookAt(look);
      cam.rotateZ(f.roll * 0.3);
      cam.updateMatrixWorld();

      if (!battle.warning) continue;
      const projected = dragon.position.clone().project(cam);
      if (projected.z > 0 && projected.z < 1 && Math.abs(projected.x) < 0.95 && Math.abs(projected.y) < 0.95)
        warnings.add(battle.warning.split(" · ")[0]);
    }
    assert.deepEqual([...warnings], ["Dragon Breath", "Gust", "Charge"]);
  });

test("the route ends before a full lap and the dragon closes in before firing", () => {
  let angle = 0;
  for (const point of course.points) {
    const bearing = Math.atan2(point.x, point.z);
    const change = Math.atan2(Math.sin(bearing - angle), Math.cos(bearing - angle));
    assert.ok(change >= -1e-6);
    angle += change;
  }
  assert.ok(angle < Math.PI * 2);

  battle.reset();
  const dragon = world.group.getObjectByName("tower-dragon");
  const flame = world.group.getObjectByName("dragon-breath");
  const wind = world.group.getObjectByName("dragon-gale");
  const wake = world.group.getObjectByName("dragon-slipstream");
  const f = createFlightState(course.start.position, -Math.PI / 2);
  assert.ok(dragon.scale.x >= 1.5);
  const lengths = [];
  let sawWind = false, sawWake = false;
  for (let i = 0; i < 16 * 60; i++) {
    battle.step(f, dt);
    if (flame.visible) {
      assert.ok(dragon.position.distanceTo(f.position) < 480);
      lengths.push(flame.scale.y);
    }
    if (wind.visible) sawWind = true;
    if (wake.visible) sawWake = true;
  }
  assert.ok(lengths.length > 60);
  assert.ok(lengths[0] < 2 && lengths[30] > 100);
  assert.ok(sawWind && sawWake);
  battle.reset();
  assert.ok(!flame.visible && !wind.visible && !wake.visible);
});

test("the gust leaves the outside flank across the flight path", () => {
  battle.reset();
  const f = createFlightState(course.start.position, -Math.PI / 2);
  const dragon = world.group.getObjectByName("tower-dragon");
  let gust = 0;
  for (let i = 0; i < 600; i++) {
    battle.step(f, dt);
    if (!battle.warning?.startsWith("Gust")) continue;
    gust += dt;
    if (gust < 1.38) continue;
    const offset = dragon.position.clone().sub(f.position);
    assert.ok(offset.z > 180 && Math.abs(offset.x) < 65);
    return;
  }
  assert.fail("No gust");
});

test("a hands-off glide passes straight through the old hover zone and loses altitude", () => {
  battle.reset();
  const f = createFlightState(course.finish.position, 0);
  battle.step(f, dt);
  const shelter = course.rings[13].position;
  f.position.copy(shelter).add(new Vector3(0, 40, 50));
  const start = f.position.clone();
  for (let i = 0; i < 240; i++) {
    battle.fly(f, { x: 0, y: 0 }, dt);
    assert.equal(battle.step(f, dt), undefined);
    assert.ok(f.velocity.z < -27 && f.velocity.y < -2);
  }
  assert.ok(f.position.z < shelter.z - 50);
  assert.ok(start.y - f.position.y > 9);
});
