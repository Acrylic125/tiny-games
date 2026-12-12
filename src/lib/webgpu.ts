/** Resolves to why WebGPU can't be used, or `undefined` when an adapter is available. Client-only. */
export async function getWebGPUUnsupportedReason() {
  if (!navigator.gpu) {
    return "This browser does not expose WebGPU (navigator.gpu is missing).";
  }
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      return "WebGPU is present but no GPU adapter is available.";
    }
  } catch (err) {
    return `Requesting a WebGPU adapter failed: ${String(err)}`;
  }
}
