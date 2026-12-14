import type * as THREE from "three/webgpu";
import { normalViewGeometry, positionView } from "three/tsl";

/**
 * Perturbs the view-space geometry normal by a height field (metres) using screen-space derivatives
 * (Mikkelsen, "Bump Mapping Unparametrized Surfaces on the GPU"). Unlike three's `bumpMap`, it takes any scalar
 * node and keeps world units, so a 1 m bump looks 1 m deep at every distance.
 */
export function bump(height: THREE.Node<"float">) {
  const n = normalViewGeometry;
  const dpx = positionView.dFdx();
  const dpy = positionView.dFdy();
  const r1 = dpy.cross(n);
  const r2 = n.cross(dpx);
  const det = dpx.dot(r1);
  const grad = det.sign().mul(height.dFdx().mul(r1).add(height.dFdy().mul(r2)));
  return det.abs().mul(n).sub(grad).normalize();
}
