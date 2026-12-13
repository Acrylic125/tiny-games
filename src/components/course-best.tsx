"use client";

import { useSyncExternalStore } from "react";
import { bestKey, parseBest } from "@/games/bests";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/** The player's best on a course, read from the same storage the game writes. Renders nothing until they've flown it. */
export function CourseBest({ slug, courseId }: { slug: string; courseId: string }) {
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem(bestKey(slug, courseId));
      } catch {
        // Storage can be blocked (private mode, site data off); bests are a nicety.
        return null;
      }
    },
    () => null,
  );
  const best = parseBest(raw);
  if (best.score <= 0) return null;

  return (
    <p className="flex items-center gap-2 text-sm tabular-nums text-foreground/80">
      <span className="tracking-widest text-(--accent)" aria-label={`${best.stars} of 3 stars`}>
        {"★".repeat(best.stars)}
        <span className="opacity-30">{"★".repeat(Math.max(0, 3 - best.stars))}</span>
      </span>
      Your best {best.score.toLocaleString()}
    </p>
  );
}
