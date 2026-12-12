import * as THREE from "three/webgpu";
import { color, mix, normalView, positionLocal, sin, time, vec3 } from "three/tsl";
import type { GameModule } from "../types";

const sandbox: GameModule = {
  mount({ renderer, canvas, width, height }) {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#0b0d12");

    const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 100);
    camera.position.set(0, 0, 4);

    // TSL material: proves the node pipeline compiles to WGSL.
    const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.35, metalness: 0.1 });
    const pulse = sin(time.mul(2).add(positionLocal.y.mul(4))).mul(0.5).add(0.5);
    material.colorNode = mix(color("#ff5a36"), color("#3a7bff"), pulse);
    material.emissiveNode = vec3(normalView.z.oneMinus().pow(3).mul(0.6));

    const mesh = new THREE.Mesh(new THREE.TorusKnotGeometry(0.8, 0.28, 200, 32), material);
    scene.add(mesh);

    scene.add(new THREE.HemisphereLight("#ffffff", "#20232a", 1.5));
    const key = new THREE.DirectionalLight("#ffffff", 2);
    key.position.set(3, 4, 5);
    scene.add(key);

    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const spin = { x: 0.004, y: 0.008 };
    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      spin.y = (e.clientX - lastX) * 0.01;
      spin.x = (e.clientY - lastY) * 0.01;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onUp = () => {
      dragging = false;
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);

    renderer.setAnimationLoop(() => {
      mesh.rotation.x += spin.x;
      mesh.rotation.y += spin.y;
      if (!dragging) {
        spin.x += (0.004 - spin.x) * 0.02;
        spin.y += (0.008 - spin.y) * 0.02;
      }
      renderer.render(scene, camera);
    });

    return {
      resize(w, h) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      },
      dispose() {
        renderer.setAnimationLoop(null);
        canvas.removeEventListener("pointerdown", onDown);
        canvas.removeEventListener("pointermove", onMove);
        canvas.removeEventListener("pointerup", onUp);
        canvas.removeEventListener("pointercancel", onUp);
        mesh.geometry.dispose();
        material.dispose();
      },
    };
  },
};

export default sandbox;
