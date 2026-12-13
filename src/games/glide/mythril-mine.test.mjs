import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { registerHooks } from "node:module";
import test from "node:test";
import { Matrix4, Quaternion, Raycaster, Vector3 } from "three/webgpu";
import { buildCourse } from "./course.ts";
import { createFlightState, FLIGHT, stepFlight } from "./flight.ts";

// Node's type stripping requires explicit extensions for the game's relative imports.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith(".") && !specifier.endsWith(".ts") && context.parentURL?.includes("/games/glide/")) {
      return next(specifier + ".ts", context);
    }
    return next(specifier, context);
  },
});
const { mythrilMine } = await import("./levels/mythril-mine.ts");
const { moonPad, moonBase } = await import("./levels/moon-base.ts");
const { createWorld, disposeTree } = await import("./world.ts");
hooks.deregister();

async function buildLevel(def) {
  const course = buildCourse(def.course);
  const glb = await readFile(new URL("../../../public" + def.models, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), "");
  const world = createWorld(course, def.terrain.height, {
    slots(name) {
      const root = scene.children.find(node => node.name === name);
      assert.ok(root, "Missing Blender asset " + name);
      const slots = [];
      root.traverse(node => {
        if (node.isMesh) slots.push([node.material.name, node.geometry]);
      });
      assert.ok(slots.length > 0);
      return slots;
    },
  }, def.sky.rim);
  world.slice = async () => {};
  const runtime = await def.build(world);
  test.after(() => {
    disposeTree(world.group);
    scene.traverse(node => { if (node.isMesh) node.material.dispose(); });
  });
  return { world, course, runtime };
}

const { world, course, runtime: mine } = await buildLevel(mythrilMine);

test("Moon Base settles facing the same cave and observatory as the mine launch", async () => {
  const moon = await buildLevel(moonBase);
  const { landing, landingYaw } = moon.runtime;
  for (const [scene, origin] of [[moon.world, landing], [world, course.start.position]]) {
    scene.group.updateMatrixWorld(true);
    const mouth = scene.group.getObjectByName("mine-mouth");
    assert.ok(mouth);
    const eye = origin.clone().addScaledVector(origin.clone().sub(mouth.position).setY(0).normalize(), 13);
    eye.y += 5.5;
    const direction = mouth.position.clone().sub(eye);
    const sight = new Raycaster(eye, direction.clone().normalize(), 0, direction.length());
    assert.equal(sight.intersectObject(scene.group).length, 0);
  }
  for (const name of ["mine-mouth", "observatory"]) {
    const landmark = moon.world.group.getObjectByName(name);
    assert.ok(landmark, name);
    const offset = landmark.position.clone().sub(landing)
      .applyAxisAngle(new Vector3(0, 1, 0), -landingYaw);
    const launchOffset = world.group.getObjectByName(name).position.clone().sub(course.start.position);
    assert.ok(offset.distanceTo(launchOffset) < 0.01, name);
  }
});

test("contact follows the exposed bones and the folds in the tunnel wall", () => {
  const ribs = world.group.getObjectByName("ribcage");
  assert.equal(ribs.children.length, 2);
  const point = new Vector3();
  for (const mesh of ribs.children) {
    const positions = mesh.geometry.getAttribute("position");
    for (const fraction of [0.25, 0.5, 0.75]) {
      point.fromBufferAttribute(positions, Math.floor(positions.count * fraction));
      assert.match(mine.encounter(point, FLIGHT.radius, 0), /ribs/);
    }
  }
});

test("the showcase sweep stays clear of rock and architecture", () => {
  const { center, radius, height, sweep } = mythrilMine.showcase;
  for (let i = -20; i <= 20; i++) {
    const a = i / 20 * sweep;
    const p = new Vector3(...center).add(new Vector3(Math.sin(a) * radius, height, Math.cos(a) * radius));
    assert.ok(!world.colliders.hits(p, 2));
    assert.equal(mine.encounter(p, 2, 0), undefined);
  }
});

test("launch clears the deck and enters the cave without steering", () => {
  const pad = world.group.getObjectByName("lunar-pad");
  const start = course.start.position;
  assert.deepEqual(start, pad.position.clone().setY(moonPad.elevation + moonPad.deck + moonPad.rideHeight));
  const flight = createFlightState(start, 0);
  flight.pitch = Math.asin(course.start.tangent.y);
  flight.impulse.y = mine.launchLift;
  for (let frame = 0; frame < 240; frame++) {
    stepFlight(flight, { x: 0, y: 0 }, 1 / 60, { wind: new Vector3(), drag: 0 });
    assert.ok(!world.colliders.hits(flight.position, FLIGHT.radius));
    assert.equal(mine.encounter(flight.position, FLIGHT.radius, 1 / 60), undefined);
  }
  assert.ok(flight.position.z < world.group.getObjectByName("mine-mouth").position.z);
});

test("strikes snap on a clock, block the center, and reset on retry", () => {
  for (const i of [2, 3, 4, 9, 10, 11, 12, 13, 14, 15, 16, 18, 19]) {
    const safe = course.points[i];
    const strike = world.group.getObjectByName("strike-" + i);
    const falling = [2, 3, 4, 14, 15, 16].includes(i);
    const approach = safe.clone();
    approach.z += 36;
    for (let lap = 0; lap < 2; lap++) {
      mine.encounter(course.start.position, FLIGHT.radius, 0);
      assert.equal(strike.visible, falling);
      const resting = strike.position.clone();
      const distant = safe.clone();
      distant.z += 100;
      mine.encounter(distant, FLIGHT.radius, 1 / 30);
      assert.deepEqual(strike.position, resting);
      for (let frame = 0; frame < (falling ? 9 : 6); frame++) {
        mine.encounter(approach, FLIGHT.radius, 1 / 30);
      }
      assert.ok(strike.position.distanceTo(resting) > 80);
      const direction = new Vector3(0, 1, 0).applyQuaternion(strike.quaternion);
      const danger = strike.position.clone().addScaledVector(direction, falling ? 24 : 63);
      assert.match(mine.encounter(danger, FLIGHT.radius, 1 / 60), falling ? /stalactite/ : /pillar/);
      assert.equal(mine.encounter(safe, FLIGHT.radius, 1 / 60), undefined);
    }
  }
});

test("stalactites break from a roof stump and come to rest on a stalagmite", () => {
  for (const i of [2, 3, 4, 14, 15, 16]) {
    const strike = world.group.getObjectByName("strike-" + i);
    const stump = world.group.getObjectByName("stump-" + i);
    const mound = world.group.getObjectByName("stalagmite-" + i);
    const reach = strike.scale.y;
    mine.encounter(course.start.position, FLIGHT.radius, 0);
    assert.ok(Math.abs(strike.position.y - (stump.position.y - stump.scale.y)) < 2, "node " + i + " hangs free");
    const approach = course.points[i].clone();
    approach.z += 36;
    for (let frame = 0; frame < 30; frame++) mine.encounter(approach, FLIGHT.radius, 1 / 30);
    const tip = strike.position.y - reach;
    const top = mound.position.y + mound.scale.y;
    assert.ok(tip < top && tip > top - 8, "node " + i + " tip " + tip + " vs mound " + top);
    const passed = course.points[i].clone();
    passed.z -= 30;
    const landed = strike.position.clone();
    for (let frame = 0; frame < 30; frame++) mine.encounter(passed, FLIGHT.radius, 1 / 30);
    assert.deepEqual(strike.position, landed);
  }
});

test("ore carts block the track center and leave the ring clear", () => {
  mine.encounter(course.start.position, FLIGHT.radius, 0);
  for (const i of [6, 7, 8]) {
    const safe = course.points[i];
    const danger = safe.clone();
    danger.x -= i === 7 ? 14 : -14;
    assert.match(mine.encounter(danger, FLIGHT.radius, 1 / 60), /cart/);
    assert.equal(mine.encounter(safe, FLIGHT.radius, 1 / 60), undefined);
  }
});

test("suspended carts traverse the gantry and lift in one direction", () => {
  for (const node of [6.5, 7, 7.5]) {
    const cart = world.group.getObjectByName("cart-" + node);
    const target = course.nodeFrame(node).position;
    const samples = [];
    mine.encounter(course.start.position, FLIGHT.radius, 0);
    for (let gap = 75; gap >= -75; gap -= 5) {
      mine.encounter(target.clone().setZ(target.z + gap), FLIGHT.radius, 1 / 60);
      const previous = samples.at(-1);
      if (previous) assert.ok((cart.position.y - previous.y) * (node === 7 ? 1 : -1) >= 0);
      samples.push(cart.position.clone());
    }
    for (const [axis, minimum] of [["x", 14], ["y", 24]]) {
      const values = samples.map(p => p[axis]);
      assert.ok(Math.max(...values) - Math.min(...values) > minimum);
    }
    assert.match(mine.encounter(samples[15], FLIGHT.radius, 1 / 60), /cart/);
  }
});

test("rockfall hangs from the roof, then settles in the floor once", () => {
  const rocks = world.group.getObjectByName("rockfall");
  const matrix = new Matrix4();
  const base = new Vector3(), rotation = new Quaternion(), scale = new Vector3();
  const tips = () => Array.from({ length: rocks.count }, (_, k) => {
    rocks.getMatrixAt(k, matrix);
    matrix.decompose(base, rotation, scale);
    return { top: base.y, tip: base.clone().addScaledVector(new Vector3(0, 1, 0).applyQuaternion(rotation), scale.y).y };
  });
  for (const index of [2, 3, 4, 14, 15, 16]) {
    const line = course.points[index].y;
    mine.encounter(course.start.position, FLIGHT.radius, 0);
    const p = course.points[index].clone();
    p.z += 150;
    mine.encounter(p, FLIGHT.radius, 1 / 30);
    const hanging = tips();
    assert.ok(hanging.length > 0);
    for (const { top } of hanging) assert.ok(top > line + 80, "node " + index + " rock hangs at " + top);
    for (let gap = 150; gap > 0; gap -= 2) {
      p.z = course.points[index].z + gap;
      mine.encounter(p, FLIGHT.radius, 1 / 30);
    }
    for (let frame = 0; frame < 60; frame++) mine.encounter(p, FLIGHT.radius, 1 / 30);
    const settled = tips();
    mine.encounter(p, FLIGHT.radius, 1 / 30);
    assert.deepEqual(tips(), settled);
    const grounded = settled.filter(({ tip }) => tip < line - 100);
    assert.ok(grounded.length >= 8, "node " + index + " grounded " + grounded.length);
  }
});

test("each shard stays on the floor after the pilot passes", () => {
  const shards = world.group.getObjectByName("shard-rain");
  const p = course.points[11].clone();
  mine.encounter(course.start.position, FLIGHT.radius, 0);
  const positions = () => Array.from({ length: shards.count }, (_, i) => {
    const matrix = new Matrix4();
    shards.getMatrixAt(i, matrix);
    return new Vector3().setFromMatrixPosition(matrix);
  }).filter(v => Math.abs(v.z - course.points[11].z) < 55);
  p.z -= 100;
  for (let frame = 0; frame < 90; frame++) mine.encounter(p, FLIGHT.radius, 1 / 60);
  const landed = positions();
  assert.equal(landed.length, 10);
  assert.ok(landed.every(v => v.y < p.y));
  for (let frame = 0; frame < 90; frame++) mine.encounter(p, FLIGHT.radius, 1 / 60);
  assert.deepEqual(positions(), landed);
});

test("crystal cascades overlap in waves and reset between flights", () => {
  for (const [index, name, minimum] of [[11, "shard-rain", 10], [11, "crystal-wave", 4]]) {
    const mesh = world.group.getObjectByName(name);
    mine.encounter(course.start.position, FLIGHT.radius, 0);
    assert.equal(mesh.count, 0);
    const p = course.points[index].clone();
    for (let gap = 145; gap > 10; gap--) {
      p.z = course.points[index].z + gap;
      mine.encounter(p, FLIGHT.radius, 1 / 30);
    }
    assert.ok(mesh.count >= minimum, name + " had only " + mesh.count);
  }
});

function fly(fps) {
  const carts = world.group.children.filter(obj => obj.name.startsWith("cart-"));
  const margin = carts.map(() => Infinity);
  const flight = createFlightState(course.start.position, 0);
  mine.encounter(course.start.position, FLIGHT.radius, 0);
  flight.impulse.y = mine.launchLift;
  flight.pitch = Math.asin(course.start.tangent.y);
  const env = { wind: new Vector3(), drag: 0 };
  const clamp = (v) => Math.max(-1, Math.min(1, v));
  let hint = 0;
  let rings = 0;
  const previous = new Vector3();
  for (let frame = 0; frame < fps * mythrilMine.par; frame++) {
    const p = flight.position;
    hint = course.nearest(p, hint).index;
    const target = course.samples[Math.min(hint + 9, course.samples.length - 1)];
    const ahead = Math.max(3, p.z - target.z);
    const yaw = Math.atan2(p.x - target.x, ahead);
    const pitch = Math.atan2(target.y - p.y, ahead) + FLIGHT.baseSink / flight.speed;
    previous.copy(p);
    stepFlight(flight, { x: clamp((flight.yaw - yaw) * 4), y: clamp(pitch / (pitch < 0 ? FLIGHT.pitchDown : FLIGHT.pitchUp)) }, 1 / fps, env);
    assert.equal(mine.encounter(p, FLIGHT.radius, 1 / fps), undefined);
    carts.forEach((cart, i) => {
      const dx = Math.max(0, Math.abs(p.x - cart.position.x) - 6.5);
      const dy = Math.max(0, Math.abs(p.y - cart.position.y) - 5.1);
      const dz = Math.max(0, Math.abs(p.z - cart.position.z) - 3.5);
      margin[i] = Math.min(margin[i], Math.hypot(dx, dy, dz) - FLIGHT.radius);
    });
    assert.ok(!world.colliders.hits(p, FLIGHT.radius), 'scenery at ' + p.toArray());
    assert.ok(p.y > world.ground(p.x, p.z) + FLIGHT.radius);
    const gate = course.rings[rings] ?? course.finish;
    const normal = gate.normal ?? gate.tangent;
    if (previous.sub(gate.position).dot(normal) < 0 && p.clone().sub(gate.position).dot(normal) >= 0) {
      assert.ok(p.distanceTo(gate.position) < (gate.radius ?? mine.portalRadius));
      if (gate === course.finish) return margin;
      rings++;
    }
  }
  assert.fail('Did not cross all rings and the portal before par');
}

for (const fps of [30, 60, 120]) {
  test("a " + fps + " Hz flight clears every ring and narrowly passes five carts", () => {
    const margins = fly(fps);
    assert.equal(margins.length, 5);
    assert.ok(margins.every(distance => distance > 0.5 && distance < 3.5), margins.join(", "));
  });
}
