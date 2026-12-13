import * as THREE from "three/webgpu";

/** Warm afternoon defaults; the day/night system lerps away from these and back. */
export const DAYLIGHT = {
  sky: "#a9dde6",
  water: "#7cc3d1",
  sun: "#fff0d6",
  sunIntensity: 2.4,
  hemiSky: "#fff6e6",
  hemiGround: "#7d8c5a",
  hemiIntensity: 1.4,
};

/** Shadow box half-size around the camera centre. Covers the visible board at default zoom. */
const SHADOW_EXTENT = 22;
const SUN_DIRECTION = new THREE.Vector3(-0.55, 1, 0.35).normalize();

export function createLights(scene: THREE.Scene, touch: boolean) {
  const background = new THREE.Color(DAYLIGHT.sky);
  scene.background = background;

  const hemi = new THREE.HemisphereLight(DAYLIGHT.hemiSky, DAYLIGHT.hemiGround, DAYLIGHT.hemiIntensity);
  const sun = new THREE.DirectionalLight(DAYLIGHT.sun, DAYLIGHT.sunIntensity);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(touch ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -SHADOW_EXTENT, right: SHADOW_EXTENT, top: SHADOW_EXTENT, bottom: -SHADOW_EXTENT, near: 1, far: 120 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  // Wide soft penumbra for the toy-diorama look.
  sun.shadow.radius = 4;
  scene.add(hemi, sun, sun.target);
  // Toward the sun; the day/night system turns it.
  const direction = SUN_DIRECTION.clone();

  // Plots float on a shallow sea, so the edge of the explored world reads as coastline rather than void.
  const waterGeometry = new THREE.PlaneGeometry(400, 400);
  const waterMaterial = new THREE.MeshStandardNodeMaterial({ color: DAYLIGHT.water, roughness: 0.35 });
  const water = new THREE.Mesh(waterGeometry, waterMaterial);
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.7;
  water.receiveShadow = true;
  scene.add(water);

  return {
    sun,
    hemi,
    background,
    water,
    direction,
    /** Keeps the shadow camera and water centred on what the camera looks at. */
    follow(centre: THREE.Vector3) {
      sun.target.position.set(centre.x, 0, centre.z);
      sun.position.copy(sun.target.position).addScaledVector(direction, 50);
      water.position.x = centre.x;
      water.position.z = centre.z;
    },
    dispose() {
      waterGeometry.dispose();
      waterMaterial.dispose();
      sun.shadow.map?.dispose();
    },
  };
}

export type Lights = ReturnType<typeof createLights>;
