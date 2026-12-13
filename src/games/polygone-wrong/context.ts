import type * as THREE from "three/webgpu";
import type { Assets } from "./assets";
import type { Events } from "./events";
import type { CameraRig } from "./render/camera";
import type { Lights } from "./render/scene";
import type { WorldView } from "./render/view";
import type { GameState } from "./state";

/**
 * Shared by every system. Built once in `index.ts`; only `state` is ever reassigned (checkpoint restore),
 * so read `ctx.state` each frame instead of keeping references into it.
 */
export type GameCtx = {
  renderer: THREE.WebGPURenderer;
  canvas: HTMLCanvasElement;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  /** Camera follow target and screen↔ground helpers. Set `rig.focus` to whatever the camera should track. */
  rig: CameraRig;
  /** Sun, hemisphere and sky colour; the day/night system tints these. */
  lights: Lights;
  state: GameState;
  assets: Assets;
  events: Events;
  /** Renders `state` each frame. Use `view.objectFor(id)` to attach effects (hp bars, highlights) to an entity. */
  view: WorldView;
  /** Absolutely positioned over the canvas, `pointer-events: none`. HUD elements opt back in with `pointer-events: auto`. */
  overlay: HTMLDivElement;
  /** True on touch-first devices; use it to pick touch controls and cheaper rendering. */
  touch: boolean;
  /**
   * While true the loop skips every system's `update` (the view still syncs and renders). Set by checkpoints
   * while the run-lost modal or the checkpoint tree is open.
   */
  paused: boolean;
};

/** What every `createX(ctx)` returns. `update` runs once per frame, before the view syncs and the frame renders. */
export type System = {
  update(dt: number): void;
  dispose(): void;
};

export type SystemFactory = (ctx: GameCtx) => System;
