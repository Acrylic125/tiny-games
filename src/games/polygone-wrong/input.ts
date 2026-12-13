const MOVE_KEYS: Record<string, [number, number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

/**
 * Movement and interact intent from the keyboard and, on touch, the virtual joystick (which writes `stick`
 * and `button`). Screen-space: x right, y up, length ≤ 1.
 */
export function createInput() {
  const held = new Set<string>();
  const stick = { x: 0, y: 0 };
  const touch = { button: false };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code in MOVE_KEYS || e.code === "KeyE") {
      held.add(e.code);
      e.preventDefault();
    }
  };
  const onKeyUp = (e: KeyboardEvent) => held.delete(e.code);
  const onBlur = () => {
    held.clear();
    touch.button = false;
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  return {
    stick,
    touch,
    move() {
      let x = stick.x;
      let y = stick.y;
      for (const code of held) {
        if (code === "KeyE") continue;
        x += MOVE_KEYS[code][0];
        y += MOVE_KEYS[code][1];
      }
      const length = Math.hypot(x, y);
      if (length > 1) return { x: x / length, y: y / length };
      return { x, y };
    },
    interactHeld() {
      return held.has("KeyE") || touch.button;
    },
    dispose() {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    },
  };
}

export type Input = ReturnType<typeof createInput>;
