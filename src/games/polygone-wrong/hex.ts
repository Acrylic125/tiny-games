/**
 * Hex math for the board. Pure functions, no three.js, so node tests and the server bundle can use them.
 *
 * Cells and plots are both pointy-top axial hexes (q, r), with s = -q - r implied. World space is three's
 * x/z ground plane: +q runs along +x, +r runs down-right toward +z. One world unit is a cell's circumradius.
 *
 * Cell coordinates are GLOBAL: every cell on the board has one (q, r). A plot is the radius-3 hex of 37
 * cells around its centre cell; `cellToPlot` recovers the plot and the plot-local offset when needed.
 */

export type Axial = { q: number; r: number };
export type World = { x: number; z: number };
/** 60° steps clockwise when viewed from above (rotateRight in axial terms). */
export type Rotation = 0 | 1 | 2 | 3 | 4 | 5;

export const CELL_SIZE = 1;
export const PLOT_RADIUS = 3;
export const CELLS_PER_PLOT = 3 * PLOT_RADIUS * (PLOT_RADIUS + 1) + 1;

const SQRT3 = Math.sqrt(3);

export const DIRECTIONS: readonly Axial[] = [
  { q: 1, r: 0 },
  { q: 0, r: 1 },
  { q: -1, r: 1 },
  { q: -1, r: 0 },
  { q: 0, r: -1 },
  { q: 1, r: -1 },
];

export function key(a: Axial) {
  return `${a.q},${a.r}`;
}

export function parseKey(k: string): Axial {
  const [q, r] = k.split(",").map(Number);
  return { q, r };
}

export function add(a: Axial, b: Axial): Axial {
  return { q: a.q + b.q, r: a.r + b.r };
}

export function equals(a: Axial, b: Axial) {
  return a.q === b.q && a.r === b.r;
}

export function distance(a: Axial, b: Axial) {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

export function neighbours(a: Axial) {
  return DIRECTIONS.map((d) => add(a, d));
}

/** All hexes within `radius` of `centre`, centre first then ring by ring. */
export function spiral(centre: Axial, radius: number) {
  const out: Axial[] = [centre];
  for (let k = 1; k <= radius; k++) {
    let h = add(centre, { q: DIRECTIONS[4].q * k, r: DIRECTIONS[4].r * k });
    for (let side = 0; side < 6; side++) {
      for (let step = 0; step < k; step++) {
        out.push(h);
        h = add(h, DIRECTIONS[side]);
      }
    }
  }
  return out;
}

/** Rotates an offset around the origin by `steps` × 60° clockwise. */
export function rotate(a: Axial, steps: number): Axial {
  let q = a.q;
  let r = a.r;
  for (let i = 0; i < ((steps % 6) + 6) % 6; i++) {
    const s = -q - r;
    [q, r] = [-r, -s];
  }
  // Avoid -0, which would make keys like "-0,1" that never match "0,1".
  return { q: q + 0, r: r + 0 };
}

/** Rounds fractional axial coordinates to the containing hex. */
export function round(q: number, r: number): Axial {
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) {
    rq = -rr - rs;
  } else if (dr > ds) {
    rr = -rq - rs;
  }
  return { q: rq + 0, r: rr + 0 };
}

export function cellToWorld(c: Axial): World {
  return { x: CELL_SIZE * SQRT3 * (c.q + c.r / 2), z: CELL_SIZE * 1.5 * c.r };
}

export function worldToCell(x: number, z: number) {
  const r = z / (1.5 * CELL_SIZE);
  const q = x / (SQRT3 * CELL_SIZE) - r / 2;
  return round(q, r);
}

/** Distance between two world points measured in cells (the unit the spec's ranges use). */
export function worldDistanceInCells(a: World, b: World) {
  return Math.hypot(a.x - b.x, a.z - b.z) / (SQRT3 * CELL_SIZE);
}

/**
 * Plot centres form a "hex of hexes" lattice: plot (1,0) sits at cell (2N+1, -N) and each plot direction is
 * that offset rotated, which tiles the plane with radius-N plots exactly (no gaps, no overlaps).
 */
const PLOT_BASIS_Q: Axial = { q: 2 * PLOT_RADIUS + 1, r: -PLOT_RADIUS };
const PLOT_BASIS_R = rotate(PLOT_BASIS_Q, 1);

export function plotCentreCell(p: Axial): Axial {
  return {
    q: p.q * PLOT_BASIS_Q.q + p.r * PLOT_BASIS_R.q,
    r: p.q * PLOT_BASIS_Q.r + p.r * PLOT_BASIS_R.r,
  };
}

export function plotCentreWorld(p: Axial) {
  return cellToWorld(plotCentreCell(p));
}

/** The 37 global cells of a plot, centre first. */
export function plotCells(p: Axial) {
  return spiral(plotCentreCell(p), PLOT_RADIUS);
}

export function cellToPlot(c: Axial) {
  // Invert the lattice basis for a fractional plot coordinate, then pick whichever nearby plot contains it.
  const det = PLOT_BASIS_Q.q * PLOT_BASIS_R.r - PLOT_BASIS_R.q * PLOT_BASIS_Q.r;
  const fq = (c.q * PLOT_BASIS_R.r - c.r * PLOT_BASIS_R.q) / det;
  const fr = (c.r * PLOT_BASIS_Q.q - c.q * PLOT_BASIS_Q.r) / det;
  const guess = round(fq, fr);
  for (const plot of [guess, ...neighbours(guess)]) {
    const centre = plotCentreCell(plot);
    if (distance(c, centre) <= PLOT_RADIUS) {
      return { plot, local: { q: c.q - centre.q, r: c.r - centre.r } };
    }
  }
  throw new Error(`polygone-wrong: no plot contains cell ${key(c)}`);
}

export function worldToPlot(x: number, z: number) {
  return cellToPlot(worldToCell(x, z)).plot;
}

/**
 * Footprints from the spec, as offsets from the anchor cell at rotation 0. Rows are written top (−r) to
 * bottom (+r): "(2,1)" is two cells above one, with the anchor as the single bottom cell; "(2,3,2)" is the
 * anchor plus its six neighbours.
 */
export const FOOTPRINTS = {
  "1": [{ q: 0, r: 0 }],
  "(2,1)": [
    { q: 0, r: 0 },
    { q: 0, r: -1 },
    { q: 1, r: -1 },
  ],
  "(2,3,2)": [{ q: 0, r: 0 }, ...DIRECTIONS],
} as const satisfies Record<string, readonly Axial[]>;

export type Footprint = keyof typeof FOOTPRINTS;

export function footprintCells(footprint: Footprint, anchor: Axial, rotation: Rotation) {
  return FOOTPRINTS[footprint].map((o) => add(anchor, rotate(o, rotation)));
}

/**
 * three.js yaw (rotation.y) for a footprint rotation. Axial clockwise-from-above turns +x toward +z, which is
 * a negative rotation about +y.
 */
export function rotationYaw(rotation: Rotation) {
  return (-rotation * Math.PI) / 3;
}

/** Cell key → id of whatever occupies it. Later entries do not overwrite earlier ones. */
export function occupancy(entries: Iterable<{ id: string; cells: readonly Axial[] }>) {
  const map = new Map<string, string>();
  for (const { id, cells } of entries) {
    for (const c of cells) {
      const k = key(c);
      if (!map.has(k)) map.set(k, id);
    }
  }
  return map;
}

export function isFree(occupied: ReadonlyMap<string, string>, cells: readonly Axial[]) {
  return cells.every((c) => !occupied.has(key(c)));
}
