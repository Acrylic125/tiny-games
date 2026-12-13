"use client";

import { useEffect, useState } from "react";
import { getWebGPUUnsupportedReason } from "@/lib/webgpu";

/** Tells players up front whether their browser can run the games, so they don't find out after clicking in. */
export function WebGPUStatus() {
  const [result, setResult] = useState<{ reason?: string }>();

  // Adapter discovery is an async browser API with no subscription to hook into.
  useEffect(() => {
    let cancelled = false;
    getWebGPUUnsupportedReason().then((reason) => {
      if (!cancelled) setResult({ reason });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!result) {
    return <p className="text-sm text-muted">Checking your browser for WebGPU…</p>;
  }

  if (result.reason) {
    return (
      <p role="status" className="max-w-prose text-sm text-warn">
        These games need WebGPU, and this browser can&apos;t provide it. Try a recent Chrome, Edge or Safari.
        <span className="mt-1 block text-muted">{result.reason}</span>
      </p>
    );
  }

  return (
    <p role="status" className="flex items-center gap-2 text-sm text-muted">
      <span aria-hidden className="size-2 rounded-full bg-ok" />
      Your browser supports WebGPU
    </p>
  );
}
