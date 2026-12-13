import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three/webgpu";
import { reachesLanding } from "./landing.ts";

const landing = new Vector3(0, -23.9, -360);
const touchdown = (previous, current) => reachesLanding(previous, current, landing, 22, 1.1);

test("a low approach onto the front of the pad counts before hitting its collider", () => {
  assert.equal(touchdown(new Vector3(0, -23.7, -340.5), new Vector3(0, -23.95, -341)), true);
});

test("a fast descent checks the contact point rather than the end of the frame", () => {
  assert.equal(touchdown(new Vector3(0, -20, -360), new Vector3(0, -28, -385)), true);
  assert.equal(touchdown(new Vector3(0, -20, -320), new Vector3(0, -28, -360)), false);
});

test("flying over, missing the rim, hitting the side, and rising from below are not landings", () => {
  assert.equal(touchdown(new Vector3(0, -15, -340), new Vector3(0, -16, -341)), false);
  assert.equal(touchdown(new Vector3(21, -23.7, -360), new Vector3(21, -24, -360)), false);
  assert.equal(touchdown(new Vector3(0, -30, -340), new Vector3(0, -30, -341)), false);
  assert.equal(touchdown(new Vector3(0, -25, -360), new Vector3(0, -23, -360)), false);
});
