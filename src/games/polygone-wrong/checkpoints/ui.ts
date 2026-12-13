import { layoutTree, pathToRoot, type CheckpointTree } from "./tree";

const COLUMN = 104;
const ROW = 68;
const NODE_W = 84;
const NODE_H = 38;
const PAD = 16;
const CONFIRM_MS = 3000;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const BUTTON =
  "min-h-11 rounded-2xl px-4 py-2 text-sm font-bold transition active:translate-y-0.5 disabled:opacity-40 disabled:active:translate-y-0";
const PRIMARY = `${BUTTON} bg-[#6fb64f] text-white shadow-[0_4px_0_#4b8a33] active:shadow-[0_2px_0_#4b8a33]`;
const SECONDARY = `${BUTTON} bg-[#f1e2c4] text-[#5a4030] shadow-[0_4px_0_#d4bd93] active:shadow-[0_2px_0_#d4bd93]`;
const DANGER = `${BUTTON} bg-[#e9775f] text-white shadow-[0_4px_0_#b9503c] active:shadow-[0_2px_0_#b9503c]`;

/**
 * Checkpoint button (top-right), the checkpoint tree viewer, the "Run lost" modal and the dawn toast, all DOM
 * inside `ctx.overlay`. Owns no game state: the system passes the tree in and gets choices back.
 */
export function createCheckpointUI(
  overlay: HTMLDivElement,
  actions: { open(): void; close(): void; restore(id: string): void; newGame(): void },
) {
  const button = el("button", `pointer-events-auto absolute right-3 top-3 z-10 flex h-11 items-center gap-1.5 rounded-2xl bg-[#fff8ea]/95 px-3 text-sm font-bold text-[#5a4030] shadow-[0_4px_0_#d4bd93] active:translate-y-0.5 active:shadow-[0_2px_0_#d4bd93]`);
  button.dataset.hud = "checkpoints";
  button.title = "Checkpoints";
  button.setAttribute("aria-label", "Checkpoints");
  button.innerHTML =
    '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="5" cy="3.5" r="2"/><circle cx="5" cy="14.5" r="2"/><circle cx="13" cy="9" r="2"/><path d="M5 5.5v7M5 9c0-2 2-2 6 0"/></svg>';
  button.append(el("span", "hidden sm:inline", "Checkpoints"));
  button.addEventListener("click", () => actions.open());
  overlay.append(button);

  const toast = el(
    "div",
    "pointer-events-none absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-full bg-[#fff8ea]/95 px-4 py-2 text-sm font-bold text-[#4b8a33] opacity-0 shadow-[0_4px_0_#d4bd93] transition-opacity duration-500",
  );
  overlay.append(toast);
  let toastTimer = 0;

  let modal: HTMLDivElement | null = null;
  let confirmTimer = 0;

  function closeModal() {
    modal?.remove();
    modal = null;
    window.clearTimeout(confirmTimer);
  }

  function onKey(e: KeyboardEvent) {
    if (e.code === "Escape" && modal?.dataset.mode === "browse") actions.close();
  }
  window.addEventListener("keydown", onKey);

  /** `lost` is the loss reason, or null to browse. Re-renders in place when the selection changes. */
  function show(tree: CheckpointTree, lost: string | null, selected = tree.activeId) {
    closeModal();
    const active = tree.nodes[tree.activeId];
    const onPath = new Set(pathToRoot(tree, tree.activeId));
    const { positions, columns, rows } = layoutTree(tree);

    modal = el("div", "pointer-events-auto absolute inset-0 z-20 flex items-center justify-center bg-[#3b2a1a]/45 p-3 backdrop-blur-[2px]");
    modal.dataset.mode = lost === null ? "browse" : "lost";
    modal.addEventListener("click", (e) => {
      if (e.target === modal && lost === null) actions.close();
    });
    const panel = el(
      "div",
      "flex max-h-full w-full max-w-[calc(var(--spacing)*195)] flex-col overflow-hidden rounded-[28px] bg-[#fff8ea] text-[#4a3424] shadow-[0_8px_0_#d9c4a0,0_24px_48px_rgba(0,0,0,0.3)]",
    );
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    modal.append(panel);

    const header = el("div", "flex items-start gap-3 border-b-2 border-[#efe0c2] px-5 py-3");
    const titles = el("div", "flex-1");
    if (lost === null) {
      titles.append(el("h2", "text-lg font-black", "Checkpoints"));
      titles.append(el("p", "text-xs text-[#8a6d55]", "A checkpoint is saved every dawn. Pick one to play on from there; your next dawn starts a new branch."));
    } else {
      titles.append(el("h2", "text-xl font-black text-[#c2513b]", "Run lost"));
      titles.append(el("p", "text-sm font-semibold", lost));
    }
    header.append(titles);
    if (lost === null) {
      const close = el("button", `${SECONDARY} !min-h-9 !px-3`, "✕");
      close.setAttribute("aria-label", "Close");
      close.addEventListener("click", () => actions.close());
      header.append(close);
    }
    panel.append(header);

    const body = el("div", "flex min-h-0 flex-1 flex-col sm:flex-row");
    panel.append(body);

    const scroller = el("div", "min-h-[140px] flex-1 overflow-auto overscroll-contain bg-[#fbf0da] [touch-action:pan-x_pan-y]");
    body.append(scroller);
    const width = columns * COLUMN + PAD * 2;
    const height = rows * ROW + PAD * 2;
    const canvas = el("div", "relative mx-auto");
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    scroller.append(canvas);

    const centre = (id: string) => ({
      x: PAD + positions[id].column * COLUMN + COLUMN / 2,
      y: PAD + positions[id].row * ROW + ROW / 2,
    });

    const svgNs = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNs, "svg");
    svg.setAttribute("width", `${width}`);
    svg.setAttribute("height", `${height}`);
    svg.setAttribute("class", "absolute inset-0");
    for (const node of Object.values(tree.nodes)) {
      if (node.parentId === null) continue;
      const from = centre(node.parentId);
      const to = centre(node.id);
      const midY = (from.y + to.y) / 2;
      const path = document.createElementNS(svgNs, "path");
      path.setAttribute("d", `M ${from.x} ${from.y} C ${from.x} ${midY}, ${to.x} ${midY}, ${to.x} ${to.y}`);
      path.setAttribute("fill", "none");
      path.setAttribute("stroke-linecap", "round");
      if (onPath.has(node.id)) {
        path.setAttribute("stroke", "#6fb64f");
        path.setAttribute("stroke-width", "5");
      } else {
        path.setAttribute("stroke", "#d6c29c");
        path.setAttribute("stroke-width", "3");
      }
      svg.append(path);
    }
    canvas.append(svg);

    let selectedButton: HTMLButtonElement | null = null;
    for (const node of Object.values(tree.nodes)) {
      const { x, y } = centre(node.id);
      let style = "border-[#d6c29c] bg-white text-[#6d5440]";
      if (node.id === tree.activeId) {
        style = "border-[#4b8a33] bg-[#6fb64f] text-white shadow-[0_3px_0_#4b8a33]";
      } else if (onPath.has(node.id)) {
        style = "border-[#6fb64f] bg-[#eef8e6] text-[#3f7a2b]";
      }
      let ring = "";
      if (node.id === selected) ring = "ring-4 ring-[#f2b84b]";
      const nodeButton = el("button", `absolute flex flex-col items-center justify-center rounded-2xl border-2 text-sm font-black leading-tight ${style} ${ring}`, node.label);
      nodeButton.style.left = `${x - NODE_W / 2}px`;
      nodeButton.style.top = `${y - NODE_H / 2}px`;
      nodeButton.style.width = `${NODE_W}px`;
      nodeButton.style.height = `${NODE_H}px`;
      nodeButton.setAttribute("aria-pressed", `${node.id === selected}`);
      nodeButton.addEventListener("click", () => show(tree, lost, node.id));
      canvas.append(nodeButton);
      if (node.id === selected) selectedButton = nodeButton;
    }

    const side = el("div", "flex shrink-0 flex-col gap-2 border-t-2 border-[#efe0c2] p-4 sm:w-60 sm:border-l-2 sm:border-t-0");
    body.append(side);
    const pick = tree.nodes[selected];
    const branch = positions[selected].column + 1;
    side.append(el("div", "text-lg font-black", pick.label));
    const facts = [`Saved ${new Date(pick.createdAt).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}`];
    if (columns > 1) facts.push(`Branch ${branch}`);
    if (pick.id === tree.activeId) facts.push("Current checkpoint");
    else if (onPath.has(pick.id)) facts.push("Earlier on this branch");
    side.append(el("div", "mb-1 text-xs text-[#8a6d55]", facts.join(" · ")));

    if (lost !== null) {
      const revert = el("button", PRIMARY, `Revert to last checkpoint (${active.label})`);
      revert.addEventListener("click", () => actions.restore(active.id));
      side.append(revert);
      if (pick.id !== active.id) {
        const other = el("button", SECONDARY, `Load ${pick.label} instead`);
        other.addEventListener("click", () => actions.restore(pick.id));
        side.append(other);
      }
    } else {
      let label = `Load ${pick.label}`;
      if (pick.id === active.id) label = `Restart from ${pick.label}`;
      const load = el("button", PRIMARY, label);
      load.addEventListener("click", () => actions.restore(pick.id));
      side.append(load);
    }

    side.append(el("div", "flex-1"));
    // Two taps, so a stray touch can't wipe the run and its whole tree.
    const fresh = el("button", DANGER, "New game");
    fresh.addEventListener("click", () => {
      if (fresh.dataset.armed === "true") {
        actions.newGame();
        return;
      }
      fresh.dataset.armed = "true";
      fresh.textContent = "Tap again: erase all checkpoints";
      confirmTimer = window.setTimeout(() => {
        fresh.dataset.armed = "false";
        fresh.textContent = "New game";
      }, CONFIRM_MS);
    });
    side.append(fresh);

    overlay.append(modal);
    selectedButton?.scrollIntoView({ block: "nearest", inline: "center" });
  }

  return {
    show,
    close: closeModal,
    get open() {
      return modal !== null;
    },
    toast(text: string) {
      toast.textContent = text;
      toast.classList.replace("opacity-0", "opacity-100");
      window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => toast.classList.replace("opacity-100", "opacity-0"), 2500);
    },
    dispose() {
      closeModal();
      window.clearTimeout(toastTimer);
      window.removeEventListener("keydown", onKey);
      button.remove();
      toast.remove();
    },
  };
}
