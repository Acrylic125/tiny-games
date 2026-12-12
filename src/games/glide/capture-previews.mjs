// Captures menu preview stills: `pnpm previews:glide <level-id> [...]` with `pnpm dev` running.
// Drives headless Chrome over the DevTools protocol (no extra dependencies), loads `/games/glide?capture=<id>`
// (see capture.ts) and writes public/games/glide/previews/<id>.webp.
// Env: GLIDE_URL (default http://localhost:3000), CHROME (browser binary). `--headed` shows the browser window.

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const headed = args.includes("--headed");
const ids = args.filter((a) => !a.startsWith("--"));
if (ids.length === 0) {
  console.error("usage: pnpm previews:glide <level-id> [...more ids] [--headed]");
  process.exit(1);
}

const base = process.env.GLIDE_URL ?? "http://localhost:3000";
const chrome =
  process.env.CHROME ??
  (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
const outDir = join(dirname(fileURLToPath(import.meta.url)), "../../../public/games/glide/previews");

try {
  await fetch(base);
} catch {
  console.error(`Nothing is serving ${base}. Start the app with \`pnpm dev\` (or set GLIDE_URL).`);
  process.exit(1);
}

const profile = mkdtempSync(join(tmpdir(), "glide-previews-"));
const browser = spawn(
  chrome,
  [
    ...(headed ? [] : ["--headless=new"]),
    "--enable-unsafe-webgpu",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--hide-scrollbars",
    "about:blank",
  ],
  { stdio: ["ignore", "ignore", "pipe"] },
);

let failed = false;
try {
  const wsUrl = await new Promise((resolve, reject) => {
    let log = "";
    browser.on("error", (err) => reject(new Error(`Could not start Chrome at ${chrome} (set CHROME): ${err.message}`)));
    browser.stderr.on("data", (chunk) => {
      log += chunk;
      const match = log.match(/ws:\/\/\S+/);
      if (match) resolve(match[0]);
    });
  });

  const socket = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve);
    socket.addEventListener("error", reject);
  });
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener("message", (e) => {
    const msg = JSON.parse(e.data);
    pending.get(msg.id)?.(msg);
    pending.delete(msg.id);
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result)));
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });

  for (const id of ids) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    // 1280×780 leaves a ~16:9 game canvas under the page header; 1.5× renders sharper than the 960×540 output.
    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 780, deviceScaleFactor: 1.5, mobile: false }, sessionId);
    await send("Page.navigate", { url: `${base}/games/glide?capture=${encodeURIComponent(id)}` }, sessionId);

    // The first visit can wait on a dev compile, so poll until the game has started the capture.
    const deadline = Date.now() + 120_000;
    let started = false;
    while (!started && Date.now() < deadline) {
      const { result } = await send("Runtime.evaluate", { expression: "typeof window.__glidePreview" }, sessionId);
      started = result.value === "object";
      if (!started) await new Promise((r) => setTimeout(r, 500));
    }
    if (!started) throw new Error(`${id}: the game never started a capture (is this a development server?)`);

    const { result, exceptionDetails } = await send(
      "Runtime.evaluate",
      { expression: "window.__glidePreview", awaitPromise: true, returnByValue: true },
      sessionId,
    );
    if (exceptionDetails) {
      console.error(`✗ ${id}: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
      failed = true;
    } else {
      mkdirSync(outDir, { recursive: true });
      const file = join(outDir, `${id}.webp`);
      const bytes = Buffer.from(result.value.split(",")[1], "base64");
      writeFileSync(file, bytes);
      console.log(`✓ ${relative(process.cwd(), file)} (${Math.round(bytes.length / 1024)} KB)`);
      console.log(`  LevelDef: preview: "/games/glide/previews/${id}.webp",`);
    }
    await send("Target.closeTarget", { targetId });
  }
  socket.close();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  failed = true;
} finally {
  // Chrome keeps writing to its profile until it exits, so wait before deleting it.
  const exited = new Promise((resolve) => browser.once("exit", resolve));
  browser.kill();
  if (browser.exitCode === null && browser.signalCode === null) await exited;
  rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
process.exit(failed ? 1 : 0);
