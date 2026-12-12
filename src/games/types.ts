import type { WebGPURenderer } from "three/webgpu";

/** What the host hands a game when it mounts. The host owns the renderer. */
export interface GameContext {
  /** Already initialised and verified to be running on the WebGPU backend. */
  renderer: WebGPURenderer;
  canvas: HTMLCanvasElement;
  /** Current drawing size in CSS pixels. */
  width: number;
  height: number;
}

/** A running game. Returned from `mount`. */
export interface GameInstance {
  /** Called whenever the canvas is resized (CSS pixels). Update camera aspect etc. here. */
  resize?(width: number, height: number): void;
  /** Stop loops, remove listeners, dispose GPU resources. The host disposes the renderer afterwards. */
  dispose(): void;
}

export interface GameModule {
  mount(ctx: GameContext): GameInstance | Promise<GameInstance>;
}
