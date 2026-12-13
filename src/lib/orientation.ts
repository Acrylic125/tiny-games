const ATTR = "data-portrait-lock";

/**
 * Keeps `el` upright relative to a phone held in portrait. iPhone has no `screen.orientation.lock`, so
 * when the OS rotates the viewport to landscape a stylesheet rule (`globals.css`) makes `el` fill the
 * screen and turns it back a quarter against the rotation. Android should also call
 * `screen.orientation.lock("portrait")` once fullscreen; then the rule never matches. Returns a release.
 */
export function holdPortrait(el: HTMLElement) {
  // angle 90: the device was turned a quarter counter-clockwise, so content turns -90° to stay with it.
  const sync = () => el.style.setProperty("--portrait-turn", screen.orientation.angle === 270 ? "90deg" : "-90deg");
  sync();
  el.setAttribute(ATTR, "");
  screen.orientation.addEventListener("change", sync);
  return () => {
    screen.orientation.removeEventListener("change", sync);
    el.removeAttribute(ATTR);
    el.style.removeProperty("--portrait-turn");
  };
}
