import * as T from "three/webgpu";
import {
  Fn, If, Loop, color, exp, float, getViewPosition, interleavedGradientNoise, length,
  min, mix, screenCoordinate, screenUV, smoothstep, texture3D, time, uniform, vec2, vec3, vec4,
} from "three/tsl";
import { rng } from "../level";
import { outer, radius } from "./caldera";

export function calderaMist(camera: T.PerspectiveCamera, depth: T.Node<"float">, lit: T.Node<"vec3">, lowPower: boolean) {
  // Hardware trilinear filtering turns a small repeating random grid into smooth 3D noise.
  const size = 32;
  const random = rng(819);
  const data = Uint8Array.from({ length: size ** 3 }, () => random() * 256);
  const noise = new T.Data3DTexture(data, size, size, size);
  noise.format = T.RedFormat;
  noise.minFilter = noise.magFilter = T.LinearFilter;
  noise.wrapS = noise.wrapT = noise.wrapR = T.RepeatWrapping;
  noise.needsUpdate = true;

  const enabled = uniform(false);
  const world = uniform(camera.matrixWorld);
  const origin = uniform(camera.position);
  const inverse = uniform(camera.projectionMatrixInverse);
  const steps = lowPower ? 12 : 24;
  const result = Fn(() => {
    const rgb = lit.toVar();
    If(enabled, () => {
      // March only up to the first surface, including when looking through the rim at the sky.
      const view = getViewPosition(screenUV, depth, inverse);
      const ray = world.mul(vec4(view.normalize(), 0)).xyz;
      const stride = min(length(view), 960).div(steps);
      const jitter = interleavedGradientNoise(screenCoordinate);
      const opticalDepth = float(0).toVar();
      const emberLight = float(0).toVar();
      Loop(steps, ({ i }) => {
        const d = float(i).add(jitter).mul(stride);
        const p = origin.add(ray.mul(d));
        const r = length(p.xz.sub(vec2(radius, 300)));
        const basin = smoothstep(outer - 65, outer + 8, r).oneMinus()
          .mul(smoothstep(320, 465, p.y).oneMinus());
        const q = p.mul(vec3(1 / 88, 1 / 41, 1 / 88)).div(size);
        const drift = vec3(-0.0018, -0.0008, 0.001).mul(time);
        const bank = texture3D(noise, q.add(drift)).level(float(0)).r;
        const curl = texture3D(noise, q.mul(3.2).add(drift.mul(2.3))).level(float(0)).r;
        const density = smoothstep(0.39, 0.71, mix(bank, curl, 0.28)).mul(0.007).add(0.0004);
        const sample = density.mul(basin).mul(smoothstep(12, 65, d));
        opticalDepth.addAssign(sample);
        emberLight.addAssign(sample.mul(smoothstep(35, 185, p.y).oneMinus()));
      });
      const transmission = exp(opticalDepth.mul(stride).negate());
      const tint = mix(color("#75469a"), color("#c14a50"), emberLight.div(opticalDepth.max(0.00001)));
      rgb.assign(mix(tint, rgb, transmission));
    });
    return rgb;
  })();
  return { color: result, enabled, dispose: () => noise.dispose() };
}
