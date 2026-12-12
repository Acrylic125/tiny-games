"use client";

import { useEffect, useRef, useState } from "react";
import type { GameSlug } from "@/games/catalog";
import { loaders } from "@/games/loaders";
import type { GameInstance } from "@/games/types";
import { getWebGPUUnsupportedReason } from "@/lib/webgpu";

type Status =
  | { kind: "loading" }
  | { kind: "running" }
  | { kind: "unsupported"; reason: string }
  | { kind: "error"; message: string };

/**
 * Owns the canvas and the WebGPURenderer for one game.
 * Enforces real WebGPU: three's silent WebGL2 fallback is treated as unsupported.
 */
export function GameHost({ slug }: { slug: GameSlug }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<Status>({ kind: "loading" });

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let cancelled = false;
    let game: GameInstance | undefined;
    let renderer: import("three/webgpu").WebGPURenderer | undefined;
    let observer: ResizeObserver | undefined;

    (async () => {
      const unsupportedReason = await getWebGPUUnsupportedReason();
      if (cancelled) return;
      if (unsupportedReason) {
        setStatus({ kind: "unsupported", reason: unsupportedReason });
        return;
      }

      const [{ WebGPURenderer }, { default: mod }] = await Promise.all([
        import("three/webgpu"),
        loaders[slug](),
      ]);
      if (cancelled) return;

      renderer = new WebGPURenderer({ canvas, antialias: true });
      await renderer.init();
      if (cancelled) return;
      if (!("isWebGPUBackend" in renderer.backend)) {
        setStatus({ kind: "unsupported", reason: "three.js fell back to WebGL2; WebGPU is required." });
        return;
      }

      const size = () => ({ width: container.clientWidth || 1, height: container.clientHeight || 1 });
      const { width, height } = size();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(width, height, false);

      game = await mod.mount({ renderer, canvas, width, height });
      if (cancelled) {
        game.dispose();
        return;
      }

      observer = new ResizeObserver(() => {
        const s = size();
        renderer?.setSize(s.width, s.height, false);
        game?.resize?.(s.width, s.height);
      });
      observer.observe(container);
      setStatus({ kind: "running" });
    })().catch((err) => {
      if (!cancelled) setStatus({ kind: "error", message: err instanceof Error ? err.message : String(err) });
    });

    return () => {
      cancelled = true;
      observer?.disconnect();
      game?.dispose();
      renderer?.setAnimationLoop(null);
      renderer?.dispose();
    };
  }, [slug]);

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-black">
      <canvas ref={canvasRef} className="block h-full w-full touch-none" />
      {status.kind !== "running" && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center">
          {status.kind === "loading" && <p className="text-sm text-neutral-400">Starting WebGPU…</p>}
          {status.kind === "unsupported" && (
            <div className="max-w-md space-y-2">
              <p className="font-medium text-neutral-100">WebGPU required</p>
              <p className="text-sm text-neutral-400">{status.reason}</p>
              <p className="text-sm text-neutral-400">
                Try a recent Chrome, Edge, or Safari 26+, with hardware acceleration enabled.
              </p>
            </div>
          )}
          {status.kind === "error" && (
            <div className="max-w-md space-y-2">
              <p className="font-medium text-red-300">The game failed to start</p>
              <p className="font-mono text-xs text-neutral-400">{status.message}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
