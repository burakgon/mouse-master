// A mouse in a few numbers: its outline, how high it is along its back, and where its parts are. From these comes a
// body, so that every mouse there is can be drawn, and one that nobody has heard of too. Millimetres, nose up.
import { clamp } from '../kit/spring';

/** What is seen from above is known on a grid: `COLS` by `ROWS` places, `CELL` mm apart, its middle in the middle. */
export const [COLS, ROWS, CELL] = [400, 440, 0.5] as const;
const [WIDE, LONG] = [COLS * CELL, ROWS * CELL];

export type P2 = readonly [x: number, y: number];
/** How far it is to the edge of something. Less than 0: inside. */
export type Edge = (x: number, y: number, at: Place) => number;
/** What is known of a place on the body. */
export interface Place {
  /** To the outline. */
  d: number;
  /** From side to side, -1 to 1. */
  u: number;
  /** How high the body is here. */
  z: number;
}
export interface Part {
  id: string;
  edge: Edge;
  /** How much higher than the body, in mm. */
  lift?: number;
  /** Its own height, if it has a form of its own. */
  form?: (x: number, y: number, d: number, at: Place) => number;
  /** How far its edge is rounded. */
  round?: number;
  /** It goes round: so many ribs to the mm. */
  ribs?: number;
  /** It gives way like a key that is held at its back end, at this y. */
  hinge?: number;
  /** No joint can be seen around it. */
  hidden?: boolean;
}
export interface Shape {
  /** From the nose clockwise; only the right half if it is the same on both sides. */
  outline: readonly P2[];
  even?: boolean;
  /** How high it is along its back: [y, height]. */
  back: readonly P2[];
  /** How far the edge is rounded, how high it is there, and how much lower the sides are than the middle. */
  round: number;
  edge?: number;
  crown?: number;
  /** Its edges are not softened: something has to be level with them. */
  sharp?: boolean;
  /** Anything else about its form. */
  form?: (x: number, y: number, z: number, at: Place) => number;
  parts: readonly Part[];
  /** What it is called where it is made. */
  key?: string;
}
// Edges ------------------------------------------------------------------------------------------------------------------
export const box = (cx: number, cy: number, w: number, h: number, r: number, turn = 0): Edge => {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return (x, y) => {
    const [px, py] = [x - cx, y - cy];
    const [qx, qy] = [Math.abs(px * c + py * s) - w / 2 + r, Math.abs(-px * s + py * c) - h / 2 + r];
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  };
};
export const disc = (cx: number, cy: number, r: number): Edge => (x, y) => Math.hypot(x - cx, y - cy) - r;
export const hoop = (cx: number, cy: number, r: number, w: number): Edge => (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - r) - w / 2;
/** One of the two large ones in front: from the joint `cut` to the nose, on one side of the `split`. */
export const front = (side: -1 | 1, cut: (x: number) => number, split = 0, gap = 0.7): Edge => (x, y, at) => Math.max(cut(x) - y, side * (split - x) + gap, at.d + 0.2);
/** A strip along the side, from `a` to `b`. */
export const flank = (side: -1 | 1, a: number, b: number, inner: number, outer = 0, r = 1.6): Edge => (x, y, at) => {
  if (side * x < 0) return 50;
  const [qx, qy] = [Math.abs(at.d + (inner - outer) / 2) - (inner + outer) / 2 + r, Math.abs(y - (a + b) / 2) - Math.abs(b - a) / 2 + r];
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
/** A wheel that looks out of the body: `r` its radius, `out` how far it stands out. */
export const wheel = (id: string, x: number, y: number, w: number, r: number, out: number, more: Partial<Part> = {}): Part => {
  const half = Math.sqrt(Math.max(1, r * r - (r - out - 2.4) ** 2));
  return { id, edge: box(x, y, w, half * 2, 2.2), ribs: 0.24, form: (px, py, _d, at) => at.z + out - r + Math.sqrt(Math.max(0, r * r - (py - y) ** 2)) - 1.6 * ((px - x) / (w / 2)) ** 4, ...more };
};

// Curves -----------------------------------------------------------------------------------------------------------------
/** A soft line through all of the points, closed. */
export function closed(p: readonly P2[], each = 9): P2[] {
  const n = p.length;
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [p[(i + n - 1) % n], p[i], p[(i + 1) % n], p[(i + 2) % n]];
    // Chords of different lengths are weighed, so that it never swings out.
    const [ta, tb, tc] = [Math.hypot(b[0] - a[0], b[1] - a[1]) ** 0.5, Math.hypot(c[0] - b[0], c[1] - b[1]) ** 0.5, Math.hypot(d[0] - c[0], d[1] - c[1]) ** 0.5];
    const m = (k: 0 | 1) => {
      const m1 = (c[k] - b[k] + tb * ((b[k] - a[k]) / ta - (c[k] - a[k]) / (ta + tb))) || 0;
      const m2 = (c[k] - b[k] + tb * ((d[k] - c[k]) / tc - (d[k] - b[k]) / (tb + tc))) || 0;
      return [m1, m2];
    };
    const [mx, my] = [m(0), m(1)];
    for (let j = 0; j < each; j++) {
      const t = j / each;
      const f = (k: 0 | 1, s: number[]) => (2 * t ** 3 - 3 * t * t + 1) * b[k] + (t ** 3 - 2 * t * t + t) * s[0] + (3 * t * t - 2 * t ** 3) * c[k] + (t ** 3 - t * t) * s[1];
      out.push([f(0, mx), f(1, my)]);
    }
  }
  return out;
}
/** A soft line over y, that never goes higher than its points. */
export function curve(points: readonly P2[]): (y: number) => number {
  const p = [...points].sort((a, b) => a[0] - b[0]);
  const n = p.length;
  const s = p.slice(1).map((q, i) => (q[1] - p[i][1]) / (q[0] - p[i][0]));
  const m = p.map((_, i) => (i === 0 ? s[0] : i === n - 1 ? s[n - 2] : s[i - 1] * s[i] <= 0 ? 0 : (2 * s[i - 1] * s[i]) / (s[i - 1] + s[i])));
  return (y) => {
    if (y <= p[0][0]) return p[0][1];
    if (y >= p[n - 1][0]) return p[n - 1][1];
    let i = 0;
    while (y > p[i + 1][0]) i++;
    const h = p[i + 1][0] - p[i][0];
    const t = (y - p[i][0]) / h;
    return (2 * t ** 3 - 3 * t * t + 1) * p[i][1] + (t ** 3 - 2 * t * t + t) * h * m[i] + (3 * t * t - 2 * t ** 3) * p[i + 1][1] + (t ** 3 - t * t) * h * m[i + 1];
  };
}
/** How far every place of the grid is from the outline. Known exactly on a wide grid, and softly between. */
export function outlined(line: P2[]): Float32Array {
  const step = 8;
  const [w, h] = [COLS / step + 4, ROWS / step + 4];
  const wide = new Float32Array(w * h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = (i - 1) * step * CELL + CELL / 2 - WIDE / 2;
      const y = (j - 1) * step * CELL + CELL / 2 - LONG / 2;
      let best = 1e9;
      let inside = false;
      for (let k = 0, l = line.length - 1; k < line.length; l = k++) {
        const [ax, ay] = line[l];
        const [bx, by] = line[k];
        const [ex, ey, wx, wy] = [bx - ax, by - ay, x - ax, y - ay];
        const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey));
        best = Math.min(best, (wx - ex * t) ** 2 + (wy - ey * t) ** 2);
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      }
      wide[j * w + i] = Math.sqrt(best) * (inside ? -1 : 1);
    }
  const out = new Float32Array(COLS * ROWS);
  const weight = (t: number) => [((2 - t) * t - 1) * t * 0.5, ((3 * t - 5) * t * t + 2) * 0.5, (((4 - 3 * t) * t + 1) * t) * 0.5, ((t - 1) * t * t) * 0.5];
  const all = Array.from({ length: step }, (_, i) => weight(i / step));
  for (let y = 0; y < ROWS; y++) {
    const [j, wy] = [Math.floor(y / step), all[y % step]];
    for (let x = 0; x < COLS; x++) {
      const [i, wx] = [Math.floor(x / step), all[x % step]];
      let v = 0;
      for (let b = 0; b < 4; b++) {
        const at = (j + b) * w + i;
        v += wy[b] * (wx[0] * wide[at] + wx[1] * wide[at + 1] + wx[2] * wide[at + 2] + wx[3] * wide[at + 3]);
      }
      out[y * COLS + x] = v;
    }
  }
  return out;
}
