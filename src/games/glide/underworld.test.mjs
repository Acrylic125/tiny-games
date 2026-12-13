import assert from "node:assert/strict";
import test from "node:test";
import { Box3, PerspectiveCamera, Vector3 } from "three/webgpu";
import { createFlightState, FLIGHT, stepFlight } from "./flight.ts";
import { buildLevel, hooks } from "./level-fixture.mjs";
const { underworld } = await import("./levels/underworld.ts");
hooks.deregister();

const { course, runtime, world } = await buildLevel(underworld);
const { cutscene } = runtime;
const dt = 1 / 30;

test("the guide clears the vents, worm and volcanic pipe", () => {
  for (const offset of [0, 1, 2, 3]) {
    course.samples.forEach((p, i) => {
      runtime.update(offset + i / 12, dt);
      assert.equal(runtime.encounter(p, FLIGHT.radius, dt), undefined, "sample " + i);
    });
  }
  assert.equal(runtime.landing, undefined);
  for (let i = 8; i <= 9; i++) {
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

test("the updraft needs steering through successive bends and tapers off outside", () => {
  for (const hz of [0, 30, 60, 120]) {
    const steer = hz !== 0;
    const step = 1 / (hz || 30);
    const start = steer ? 7 : 10;
    const f = createFlightState(course.points[start], 0);
    const env = { wind: f.impulse.clone(), drag: 0 };
    let impact, progress = start * course.samplesPerSegment;
    let rings = 0;
    for (let frame = 0; frame * step < 60 && f.position.z > course.finish.position.z; frame++) {
      const p = f.position;
      progress = course.nearest(p, progress).index;
      const target = course.samples[Math.min(progress + 10, course.samples.length - 1)];
      const desired = Math.atan2(p.x - target.x, Math.max(5, p.z - target.z));
      const x = steer ? Math.max(-1, Math.min(1, (f.yaw - desired) * 4)) : 0;
      const prev = p.clone();
      stepFlight(f, { x, y: 0 }, step, env, runtime.updraft);
      impact = runtime.encounter(p, FLIGHT.radius, step);
      if (impact) break;
      for (const ring of course.rings) {
        if (prev.clone().sub(ring.position).dot(ring.normal) < 0 &&
            p.clone().sub(ring.position).dot(ring.normal) >= 0 &&
            p.distanceTo(ring.position) < ring.radius) rings++;
      }
    }
    if (steer) {
      assert.equal(impact, undefined, "at z=" + f.position.z);
      assert.ok(f.position.distanceTo(course.finish.position) < 12);
      assert.ok(rings >= underworld.quota - 5, "rings " + rings);
    } else assert.match(impact, /wall/);
  }
  assert.equal(runtime.updraft(-800), runtime.updraft(-900));
});

test("the worm keeps moving across each ring and burrows into the far wall", () => {
  const worm = world.group.getObjectByName("lava-worm");
  const jaw = worm.children[0];
  for (const i of [8, 9]) {
    const side = i === 8 ? 1 : -1;
    const p = course.points[i].clone();
    let last = Infinity;
    for (let offset = -10; offset <= 42; offset += 2) {
      p.z = course.points[i].z - offset;
      runtime.encounter(p, FLIGHT.radius, dt);
      const x = jaw.position.x * side;
      assert.ok(x < last);
      last = x;
    }
    assert.ok(last < -45);
  }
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
