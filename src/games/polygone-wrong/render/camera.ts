import * as THREE from "three/webgpu";

/** Isometric-style view: looking down 38° from the south-east, so plots read as toy dioramas. */
const YAW = Math.PI / 4;
const PITCH = (38 * Math.PI) / 180;
const DISTANCE = 60;
/** World units visible from the top to the bottom of the screen at zoom 1. */
const VIEW_HEIGHT = 15;
/** Higher follows tighter; per second, frame-rate independent. */
const FOLLOW = 8;

export function createCameraRig(width: number, height: number) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const offset = new THREE.Vector3(Math.sin(YAW) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(YAW) * Math.cos(PITCH)).multiplyScalar(
    DISTANCE,
  );
  const focus = new THREE.Vector3();
  const current = new THREE.Vector3();
  /** Added on top of the smoothed centre each frame (screen shake, juice.ts); never eased or accumulated. */
  const shake = new THREE.Vector3();
  const look = new THREE.Vector3();
  let aspect = width / height;
  let zoom = 1;

  function project() {
    const h = (VIEW_HEIGHT / zoom) / 2;
    camera.left = -h * aspect;
    camera.right = h * aspect;
    camera.top = h;
    camera.bottom = -h;
    camera.updateProjectionMatrix();
  }

  function place() {
    look.copy(current).add(shake);
    camera.position.copy(look).add(offset);
    camera.lookAt(look);
  }

  project();
  place();

  return {
    camera,
    /** What the camera tracks. Systems write to it (the player system sets it to the player each frame). */
    focus,
    /** The smoothed point the camera is actually centred on this frame (shadows follow this). */
    centre: current,
    shake,
    get zoom() {
      return zoom;
    },
    set zoom(value: number) {
      zoom = Math.min(Math.max(value, 0.4), 2.5);
      project();
    },
    /** Jumps without easing, e.g. after a scene change or checkpoint restore. */
    snap() {
      current.copy(focus);
      place();
    },
    /**
     * Converts a screen-space direction (x right, y up) into a ground-plane direction, so WASD and the
     * joystick move along the screen axes rather than world axes.
     */
    screenToGround(x: number, y: number) {
      const c = Math.cos(YAW);
      const s = Math.sin(YAW);
      return { x: x * c - y * s, z: -x * s - y * c };
    },
    resize(w: number, h: number) {
      aspect = w / h;
      project();
    },
    update(dt: number) {
      current.lerp(focus, 1 - Math.exp(-FOLLOW * dt));
      place();
    },
  };
}

export type CameraRig = ReturnType<typeof createCameraRig>;
