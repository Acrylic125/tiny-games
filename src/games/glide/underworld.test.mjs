import assert from "node:assert/strict";
import test from "node:test";
import { Box3, Matrix4, PerspectiveCamera, Vector3 } from "three/webgpu";
import { createFlightState, FLIGHT, stepFlight } from "./flight.ts";
import { buildLevel, hooks } from "./level-fixture.mjs";
const { underworld } = await import("./levels/underworld.ts");
const { orbit, arc, lap, leg, climb, distanceFromCore } = await import("./levels/caldera.ts");
hooks.deregister();

const { course, runtime, world } = await buildLevel(underworld);
const { cutscene } = runtime;
const dt = 1 / 30;

test("the approach clears the vents at every pressure", () => {
  for (const offset of [0, 1, 2, 3]) {
    cutscene.reset();
    course.samples.slice(0, 6 * course.samplesPerSegment).forEach((p, i) => {
      runtime.update(offset + i / 12, dt);
      assert.equal(runtime.encounter(p, FLIGHT.radius, dt), undefined, "sample " + i);
    });
  }
  assert.equal(runtime.landing, undefined);
});

test("a horizontal jet reaches the opposite wall and retracts", () => {
  const far = course.start.position.clone().set(32, 120 - 9.5 + 12, 905);
  const sample = (phase) => {
    runtime.update((phase + 16 * Math.PI * 2 - 95) / 2.4, dt);
    return runtime.encounter(far, FLIGHT.radius, dt);
  };
  assert.match(sample(Math.PI / 2), /magma/);
  assert.equal(sample(-Math.PI / 2), undefined);
});

function enter() {
  cutscene.reset();
  const f = createFlightState(course.points[5], 0);
  assert.equal(cutscene.step(f, dt), false);
  f.position.z = course.points[6].z + 44;
  return f;
}

test("one worm breaches before the geyser lifts the glider and releases control", () => {
  const actors = world.group.children.filter((obj) => obj.name === "lava-worm");
  assert.equal(actors.length, 1);
  const f = enter();
  assert.equal(actors[0].visible, false);
  for (let i = 0; i < 90; i++) assert.ok(cutscene.step(f, dt));
  assert.ok(actors[0].visible);
  const low = f.position.y;
  for (let i = 0; i < 100; i++) cutscene.step(f, dt);
  assert.ok(f.position.y - low > 22);
  assert.deepEqual(f.position, course.points[6]);
  assert.equal(cutscene.step(f, dt), false);
  assert.ok(f.velocity.z < 0);
  cutscene.reset();
  assert.equal(actors[0].visible, false);
});

test("the worm catches stalls and straight flight but leaves a route to the left", () => {
  for (const [speed, steer] of [[30, true], [30, false], [0, false]]) {
    const f = enter();
    for (let i = 0; i < 180; i++) cutscene.step(f, dt);
    let impact;
    for (let i = 0; i < 106 && !impact; i++) {
      if (steer) f.position.x = Math.max(-14, f.position.x - 5 * dt);
      f.position.z -= speed * dt;
      f.position.y -= (speed * dt) / 10;
      impact = runtime.encounter(f.position, FLIGHT.radius, dt);
    }
    if (steer) assert.equal(impact, undefined);
    else assert.match(impact, /worm/);
  }
});

test("an armoured segment can catch a glider well behind the jaw", () => {
  const f = enter();
  for (let i = 0; i < 180; i++) cutscene.step(f, dt);
  const jaw = world.group.getObjectByName("lava-worm").children[0];
  for (let i = 0; i < 80; i++) {
    f.position.z -= 1;
    f.position.y -= 0.1;
    f.position.x = Math.max(-14, f.position.x - 0.2);
    assert.equal(runtime.encounter(f.position, FLIGHT.radius, dt), undefined);
  }
  f.position.x = 17;
  assert.match(runtime.encounter(f.position, FLIGHT.radius, 0), /worm/);
  assert.ok(jaw.position.distanceTo(f.position) > 15);
});

function launch() {
  const f = enter();
  for (let i = 0; i < 180; i++) cutscene.step(f, dt);
  return f;
}

test("a charge commits to the current lane and punishes holding it", () => {
  const marker = world.group.getObjectByName("worm-warning");
  for (const lane of [202, 249, 288]) {
    launch();
    const start = leg - 23;
    runtime.encounter(orbit(start, lane, climb(start)), FLIGHT.radius, dt);
    assert.ok(marker.visible);
    assert.ok(Math.abs(distanceFromCore(marker.position.x, marker.position.z) - lane) < 0.1);
    const target = marker.position.clone();
    let impact;
    for (let s = start + 1; s <= 1.5 * leg && !impact; s++) {
      impact = runtime.encounter(orbit(s, lane, climb(s)), FLIGHT.radius, dt);
      assert.deepEqual(marker.position, target);
    }
    assert.match(impact, /worm/);
    launch();
    for (let s = start; s <= 1.5 * leg; s++) {
      const bank = Math.min(36, (s - start) * 0.55);
      assert.equal(runtime.encounter(orbit(s, lane + bank, climb(s)), FLIGHT.radius, dt), undefined);
    }
  }
});

test("the worm turns back on a pilot who stops climbing", () => {
  launch();
  const p = orbit(2 * leg, 275, climb(2 * leg));
  let impact;
  for (let frame = 0; frame < 90 && !impact; frame++) {
    impact = runtime.encounter(p, FLIGHT.radius, dt);
    if (frame < 12) assert.equal(impact, undefined);
  }
  assert.match(impact, /worm/);
});

test("the helix climbs a full lap without a lift jump at the seam", () => {
  launch();
  let lift = 0;
  for (let s = 0; s < lap + 5; s++) {
    const p = orbit(s, 240, climb(s));
    const value = runtime.updraft(p.x, p.z);
    assert.ok(value - lift >= -1e-6 && value - lift < 0.5);
    lift = value;
    runtime.encounter(p, FLIGHT.radius, dt);
  }
  assert.ok(lift > 620);
  cutscene.reset();
  assert.equal(runtime.updraft(0, 400), 0);
  assert.match(runtime.encounter(new Vector3(0, 160, -150), FLIGHT.radius, dt), /wall/);
});

for (const hz of [30, 60, 120]) {
  test("steering through all twelve dodges clears the rim at " + hz + " Hz", () => {
    const f = launch();
    const env = { wind: new Vector3(), drag: 0 };
    const step = 1 / hz;
    let progress = 6 * course.samplesPerSegment, rings = 0, s = 0;
    for (let frame = 0; frame < hz * 95 && progress < course.samples.length - 2; frame++) {
      const p = f.position;
      progress = course.nearest(p, progress).index;
      const target = course.samples[Math.min(progress + 9, course.samples.length - 1)];
      const turn = f.yaw - Math.atan2(p.x - target.x, p.z - target.z);
      const x = Math.max(-1, Math.min(1, Math.atan2(Math.sin(turn), Math.cos(turn)) * 4));
      const y = Math.max(-0.15, Math.min(0.15, (course.samples[progress].y - p.y) * 0.032));
      const prev = p.clone();
      stepFlight(f, { x, y }, step, env, runtime.updraft);
      s = arc(p.x, p.z, s);
      assert.equal(runtime.encounter(p, FLIGHT.radius, step), undefined, "arc " + s);
      for (const ring of course.rings) {
        if (prev.clone().sub(ring.position).dot(ring.normal) < 0 &&
            p.clone().sub(ring.position).dot(ring.normal) >= 0 &&
            p.distanceTo(ring.position) < ring.radius) rings++;
      }
    }
    assert.ok(s > lap);
    assert.ok(f.position.distanceTo(course.finish.position) < 12);
    assert.equal(rings, course.rings.length - 5);
  });
}

test("the armour stays connected from the central spire to the outer wall", () => {
  launch();
  const worm = world.group.getObjectByName("lava-worm");
  const debris = world.group.getObjectByName("burrow-debris");
  const [jaw, armour] = worm.children;
  const previousPlate = new Vector3(), previous = new Vector3(), plate = new Vector3(), matrix = new Matrix4();
  let side = 0, crossings = 0, bursts = 0, spraying = false;
  for (let s = 0; s < lap; s++) {
    runtime.encounter(orbit(s, 240, climb(s)), FLIGHT.radius, dt);
    if (s < 12) continue;
    assert.ok(worm.visible);
    if (s > 12) assert.ok(previous.distanceTo(jaw.position) < 14, "jump at " + s);
    previous.copy(jaw.position);
    const x = distanceFromCore(jaw.position.x, jaw.position.z) - 240;
    if (Math.abs(x) > 138 && Math.sign(x) !== side) {
      side = Math.sign(x);
      crossings++;
    }
    if (debris.visible && !spraying) bursts++;
    spraying = debris.visible;
    for (let i = 0; i < armour.count; i++) {
      armour.getMatrixAt(i, matrix);
      plate.setFromMatrixPosition(matrix);
      if (i) assert.ok(plate.distanceTo(previousPlate) <= 6.41, "segment " + i + " at " + s);
      previousPlate.copy(plate);
    }
    assert.ok(plate.distanceTo(jaw.position) <= 6.41);
  }
  assert.ok(crossings >= 11);
  assert.ok(bursts >= 9);
  runtime.encounter(course.finish.position, FLIGHT.radius, dt);
  assert.equal(worm.visible, false);
  cutscene.reset();
  assert.equal(debris.visible, false);
});

test("the tower rises over a kilometre above the vent and the exit sweep frames its crown", () => {
  const tower = world.group.getObjectByName("underworld-tower");
  const bounds = new Box3().setFromObject(tower, true);
  const exit = course.finish.position;
  assert.ok(bounds.max.y - exit.y > 1100);
  const crown = bounds.getCenter(new Vector3()).setY(bounds.max.y);
  const foot = crown.clone().setY(exit.y);
  for (const aspect of [16 / 9, 9 / 16]) {
    const camera = new PerspectiveCamera(68, aspect, 0.5, 4000);
    camera.position.copy(exit).add(new Vector3(0, 5, -90));
    runtime.finishView.frame(camera, 1);
    camera.updateMatrixWorld();
    const top = crown.clone().project(camera);
    const bottom = foot.clone().project(camera);
    assert.ok(top.y > 0.45 && top.y < 0.9);
    assert.ok(bottom.y < -0.8 && bottom.y > -1);
  }
});
