// Dev-only menu preview capture. `pnpm previews:glide <id>` (capture-previews.mjs) opens
// `/games/glide?capture=<id>` in headless Chrome and saves what `window.__glidePreview` resolves to.

declare global {
  interface Window {
    /** WebP data URL of the level's showcase still, set while `?capture=<id>` is active. */
    __glidePreview?: Promise<string>;
  }
}

const WIDTH = 1920;
const HEIGHT = 1080;

export function previewCaptureId() {
  if (process.env.NODE_ENV !== "development") return null;
  return new URLSearchParams(window.location.search).get("capture");
}

/**
 * Centre-crops the canvas to 16:9 and encodes it as WebP. Call it in the same task as the render that drew
 * the frame: a WebGPU canvas's contents are only readable until the frame is presented.
 */
export function grabPreview(source: HTMLCanvasElement) {
  const out = document.createElement("canvas");
  out.width = WIDTH;
  out.height = HEIGHT;
  let sw = source.width;
  let sh = source.height;
  if (sw / sh > WIDTH / HEIGHT) sw = sh * (WIDTH / HEIGHT);
  else sh = sw / (WIDTH / HEIGHT);
  const ctx = out.getContext("2d");
  if (!ctx) return Promise.reject(new Error("2D canvas unavailable"));
  ctx.drawImage(source, (source.width - sw) / 2, (source.height - sh) / 2, sw, sh, 0, 0, WIDTH, HEIGHT);

  return new Promise<string>((resolve, reject) => {
    out.toBlob(
      (blob) => {
        if (!blob || blob.type !== "image/webp") {
          reject(new Error("This browser can't encode WebP; capture in Chrome."));
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === "string") resolve(reader.result);
          else reject(new Error("Could not read the encoded preview"));
        };
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      },
      "image/webp",
      0.85,
    );
  });
}
