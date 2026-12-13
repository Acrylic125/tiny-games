import assert from "node:assert/strict";
import test from "node:test";
import { createFlightState, FLIGHT } from "./flight.ts";
import { buildLevel, hooks } from "./level-fixture.mjs";
const { underworld } = await import("./levels/underworld.ts");
hooks.deregister();

const { course, runtime, world } = await buildLevel(underworld);
const { cutscene } = runtime;
const dt = 1 / 30;

test("the guide clears vents and lunges, ending on the mountain", () => {
  for (const offset of [0, 1, 2, 3]) {
    course.samples.forEach((p, i) => {
      runtime.update(offset + i / 12, dt);
      assert.equal(runtime.encounter(p, FLIGHT.radius, dt), undefined, "sample " + i);
    });
  }
  assert.deepEqual(runtime.landing, course.finish.position);
  assert.ok(runtime.requireLanding);
  for (let i = 8; i <= 13; i++) {
    const p = course.points[i].clone();
    p.x = -p.x;
    assert.match(runtime.encounter(p, FLIGHT.radius, dt), /worm/);
  }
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

test("the chase punishes stalling but normal flight clears the lake", () => {
  for (const speed of [30, 0]) {
    const f = enter();
    for (let i = 0; i < 180; i++) cutscene.step(f, dt);
    let impact;
    for (let i = 0; i < 150 && !impact; i++) {
      f.position.z -= speed * dt;
      f.position.y -= (speed * dt) / 10;
      impact = runtime.encounter(f.position, FLIGHT.radius, dt);
    }
    if (speed) assert.equal(impact, undefined);
    else assert.match(impact, /worm/);
  }
});
