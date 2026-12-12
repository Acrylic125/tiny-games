/**
 * Resolves in a new task after the next frame has been presented, so the loading screen and input keep
 * running between chunks of load work. `scheduler.yield()` alone resumes before the browser paints.
 */
export function nextFrame() {
  return new Promise<void>((resolve) => {
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      resolve();
    };
    requestAnimationFrame(() => setTimeout(go, 0));
    // rAF stops in hidden tabs; keep loading anyway.
    setTimeout(go, 100);
  });
}

/**
 * Time-slicing for main-thread load work: call `await slice()` between small units of work and it only
 * yields once `budget` ms have passed, so cheap loops don't pay a frame per item.
 */
export function createSlicer(budget = 6) {
  let start = performance.now();
  return async function slice() {
    if (performance.now() - start < budget) return;
    await nextFrame();
    start = performance.now();
  };
}

export type Slice = ReturnType<typeof createSlicer>;
