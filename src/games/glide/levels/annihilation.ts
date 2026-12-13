import * as T from "three/webgpu";
import { color, mix, mx_noise_float, normalView, positionGeometry, smoothstep, uniform, vec3 } from "three/tsl";
import { rng, type Cutscene } from "../level";
import type { World } from "../world";

const { smoothstep: ease, lerp } = T.MathUtils;
const duration = 3.15;
const ignition = 0.56;

function additive() {
  return new T.MeshBasicNodeMaterial({
    blending: T.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    fog: false,
  });
}

// A broken, incandescent shell. The hot rim travels over the stone while
// the transparent centre leaves the dragon and the silhouette readable.
function blastShell() {
  const age = uniform(0);
  const energy = uniform(0);
  const mat = additive();
  const p = positionGeometry;
  const billow = mx_noise_float(p.mul(4).add(age.mul(0.65)));
  const ash = mx_noise_float(p.mul(17).add(billow.mul(1.6)).sub(age.mul(1.3)));
  const turbulence = billow.mul(0.68).add(ash.mul(0.32));
  mat.positionNode = p.mul(turbulence.mul(0.13).add(1));
  const rim = normalView.z.abs().oneMinus().pow(3);
  const cracks = smoothstep(0.05, 0, turbulence.abs());
  const hot = smoothstep(-0.24, 0.44, turbulence).add(cracks.mul(0.4));
  mat.colorNode = mix(color("#6522ff").mul(2.3), color("#ff509e").mul(3), hot)
    .add(vec3(2.8, 1.9, 1.1).mul(cracks.mul(rim)));
  mat.opacityNode = rim.mul(0.78).add(cracks.mul(0.13)).add(0.035).mul(energy);
  const mesh = new T.Mesh(new T.IcosahedronGeometry(1, 38), mat);
  return { mesh, age, energy };
}

function embers(rebound = false) {
  const random = rng(rebound ? 892 : 591);
  const mat = additive();
  const mesh = new T.InstancedMesh(new T.OctahedronGeometry(1), mat, rebound ? 130 : 320);
  mesh.frustumCulled = false;
  const parts = Array.from({ length: mesh.count }, (_, i) => {
    const v = new T.Vector3().setFromSphericalCoords(180 + random() * 490,
      Math.acos(2 * random() - 1), random() * Math.PI * 2);
    if (rebound) {
      v.z = Math.abs(v.z) * 0.42;
      v.y *= 0.65;
    }
    mesh.setColorAt(i, new T.Color(i % 3 ? "#ffba54" : "#deb2ff").multiplyScalar(4));
    return { v, delay: random() * 0.25, width: 0.5 + random() * 1.6, life: 0.7 + random() * 1.5 };
  });
  const transform = new T.Object3D();
  const tangent = new T.Vector3();
  const forward = new T.Vector3(0, 0, 1);
  function update(age: number) {
    parts.forEach(({ v, delay, width, life }, i) => {
      const t = Math.max(0, age - delay);
      const drag = Math.exp(-1.6 * t);
      transform.position.copy(v).multiplyScalar((1 - drag) / 1.6);
      transform.position.y -= 42 * t * t;
      tangent.copy(v).multiplyScalar(drag);
      tangent.y -= 84 * t;
      transform.quaternion.setFromUnitVectors(forward, tangent.normalize());
      const size = width * ease(t, 0, 0.04) * (1 - ease(t, life * 0.32, life));
      transform.scale.set(size, size, size * (2 + 15 * drag));
      transform.updateMatrix();
      mesh.setMatrixAt(i, transform.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { mesh, update };
}

export function annihilation(world: World, bomb: T.Group, animateDragon: (time: number, glow: number) => void) {
  const group = new T.Group();
  group.name = "annihilation";
  const shell = blastShell();
  const sparks = embers();
  const ricochet = embers(true);
  const light = new T.PointLight(0xffb4eb, 0, 1050, 2);
  const rings = [0, 1, 2].map((i) => {
    const mat = additive();
    mat.color.set(i === 0 ? "#ffeab9" : "#bb7aff").multiplyScalar(3);
    const ring = new T.Mesh(new T.TorusGeometry(1, 0.009, 8, 160), mat);
    ring.rotation.x = Math.PI / 2 + (i - 1) * 0.18;
    group.add(ring);
    return ring;
  });
  group.add(shell.mesh, sparks.mesh, ricochet.mesh);
  // Keep the lighting pipeline stable while the effect is hidden.
  world.group.add(group, light);

  const saved = new T.PerspectiveCamera();
  const center = new T.Vector3();
  const side = new T.Vector3();
  const radial = new T.Vector3();
  let elapsed = -1;
  let initialRadius = 0;
  let captured = false;
  let contact = 0;
  const wall = new T.Vector3();
  function reset() {
    elapsed = -1;
    captured = false;
    group.visible = bomb.visible = false;
    light.intensity = 0;
  }
  reset();

  function start(pilot: T.Vector3) {
    elapsed = 0;
    initialRadius = bomb.scale.x;
    group.position.copy(bomb.position);
    center.lerpVectors(bomb.position, pilot, 0.46);
    radial.copy(bomb.position).setY(0).normalize();
    side.set(radial.z, 0, -radial.x);
    // Match the spark shower to the instant the expanding shell hits the nave.
    wall.copy(radial).multiplyScalar(55).setY(1210);
    ricochet.mesh.position.subVectors(wall, group.position);
    ricochet.mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), radial);
    contact = -Math.log(1 - ricochet.mesh.position.length() / 580) / 1.65;
  }

  const cutscene: Cutscene = {
    reset,
    step(_f, dt) {
      if (elapsed < 0) return false;
      if (elapsed >= duration) {
        reset();
        return false;
      }
      elapsed = Math.min(duration, elapsed + dt);
      const t = Math.max(0, elapsed - ignition);
      const compress = ease(elapsed, 0, ignition);
      const flash = ease(t, 0, 0.085) * (1 - ease(t, 0.085, 0.65));
      const fade = 1 - ease(t, 0.38, 2.1);
      animateDragon(elapsed, compress * fade);
      bomb.scale.setScalar(lerp(initialRadius, 11, compress) * (1 - ease(t, 0.25, 0.65)) + 101 * flash + 0.01);
      bomb.visible = t < 0.65;
      group.visible = true;
      const strike = Math.max(0, t - contact);
      light.position.lerpVectors(group.position, wall, ease(t, 0.15, contact));
      light.intensity = 1550000 * flash + 32000 * fade + 145000 * ease(strike, 0, 0.045) * (1 - ease(strike, 0.05, 0.5));
      ricochet.mesh.visible = strike > 0;
      if (strike > 0) ricochet.update(strike);
      shell.mesh.visible = t > 0 && fade > 0;
      shell.age.value = t;
      shell.energy.value = fade;
      shell.mesh.scale.setScalar(1 + 580 * (1 - Math.exp(-1.65 * t)));
      for (const [i, ring] of rings.entries()) {
        const u = Math.max(0, t - 0.14 * i);
        ring.scale.setScalar(1 + 655 * (1 - Math.exp(-1.8 * u)));
        ring.material.opacity = ease(u, 0, 0.12) * (1 - ease(u, 0.25, 1.55));
      }
      sparks.update(t);
      return true;
    },
    frame(camera) {
      if (!captured) {
        saved.copy(camera);
        captured = true;
      }
      // Cut broadside to keep both sides of the tower in frame. Pull back
      // with the shock front, then cut back to the exact chase pose.
      if (elapsed >= duration) {
        camera.position.copy(saved.position);
        camera.quaternion.copy(saved.quaternion);
        camera.fov = saved.fov;
      } else {
        const t = Math.max(0, elapsed - ignition);
        const kick = Math.exp(-5 * t) * ease(t, 0, 0.04);
        const widen = ease(t, 0, 1.35);
        const distance = (655 + 145 * widen) / Math.min(1, camera.aspect);
        const arc = -0.21 + 0.44 * ease(elapsed, 0, duration);
        camera.position.copy(center)
          .addScaledVector(side, distance * Math.cos(arc))
          .addScaledVector(radial, distance * Math.sin(arc));
        camera.position.y += 95 + 90 * widen;
        camera.lookAt(center);
        camera.rotateZ(-0.045 + 0.055 * widen + 0.022 * kick * Math.sin(83 * t));
        camera.rotateX(0.014 * kick * Math.sin(59 * t));
        camera.fov = 56 - 5 * ease(elapsed, 0, ignition) + 12 * ease(t, 0, 0.23) + 4 * kick;
      }
      camera.updateProjectionMatrix();
    },
  };
  return { start, cutscene };
}
