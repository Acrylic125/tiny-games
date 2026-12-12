// Safari before 16.4 (and iPadOS) only exposes the prefixed API. iPhone Safari has neither for
// non-video elements, so those browsers get a CSS "fill the viewport" fallback instead.
type PrefixedElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
type PrefixedDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

const FALLBACK_ATTR = "data-pseudo-fullscreen";
const FALLBACK_STYLE: Partial<CSSStyleDeclaration> = {
  position: "fixed",
  inset: "0",
  zIndex: "50",
  width: "100vw",
  height: "100dvh",
};

function nativeElement() {
  const doc = document as PrefixedDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function applyFallback(el: HTMLElement) {
  el.setAttribute(FALLBACK_ATTR, "");
  Object.assign(el.style, FALLBACK_STYLE);
}

function clearFallback(el: HTMLElement) {
  if (!el.hasAttribute(FALLBACK_ATTR)) return;
  el.removeAttribute(FALLBACK_ATTR);
  for (const key of Object.keys(FALLBACK_STYLE)) el.style.removeProperty(key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));
}

/**
 * Must run inside a user gesture (click, tap, keydown). Falls back to covering the viewport when the
 * element fullscreen API is missing or refused (iPhone Safari, iframes without `allow="fullscreen"`).
 * Resolves true once real (browser) fullscreen is active.
 */
export async function enterFullscreen(el: HTMLElement) {
  if (nativeElement() === el) return true;
  if (el.hasAttribute(FALLBACK_ATTR)) return false;
  const prefixed = el as PrefixedElement;
  const request = el.requestFullscreen?.bind(el) ?? prefixed.webkitRequestFullscreen?.bind(el);
  if (!request) {
    applyFallback(el);
    return false;
  }
  try {
    await request({ navigationUI: "hide" });
    return true;
  } catch {
    applyFallback(el);
    return false;
  }
}

export function exitFullscreen(el: HTMLElement) {
  clearFallback(el);
  if (nativeElement() !== el) return;
  const doc = document as PrefixedDocument;
  const exit = doc.exitFullscreen?.bind(doc) ?? doc.webkitExitFullscreen?.bind(doc);
  try {
    Promise.resolve(exit?.()).catch(() => {});
  } catch {
    // Already leaving fullscreen.
  }
}

export function isFullscreen(el: HTMLElement) {
  return nativeElement() === el || el.hasAttribute(FALLBACK_ATTR);
}

/** Fires when native fullscreen is left by any means (Esc, browser UI, `exitFullscreen`). */
export function onFullscreenChange(listener: () => void) {
  document.addEventListener("fullscreenchange", listener);
  document.addEventListener("webkitfullscreenchange", listener);
  return () => {
    document.removeEventListener("fullscreenchange", listener);
    document.removeEventListener("webkitfullscreenchange", listener);
  };
}
