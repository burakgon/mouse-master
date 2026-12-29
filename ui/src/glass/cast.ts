// The body of a mouse, worked out from its few numbers: a net of places, ring by ring from its middle to its rim and round
// below it, the same for every mouse, so that glass can flow from any of them into any other. It takes a while, so it is
// done beside the window.
import { clamp } from '../kit/spring';
import { CELL, closed, COLS, curve, outlined, ROWS, type P2, type Shape } from './shape';

/** Places around, rings above the rim, rings below it. */
export const [AROUND, UP, LOW] = [360, 64, 26] as const;
export const RINGS = UP + LOW + 1;
export interface Cast {
  /** Where each place is; and which way it looks, with how far it is to the edge of a button at the side. */
  pos: Float32Array;
  nor: Float32Array;
  /** Seen from above: how far it is to the edge of a small button, and of a large one (less than 0: on it); which one it is. */
  marks: Float32Array;
  rim: Float32Array;
  high: number;
  middle: [id: string, x: number, y: number][];
}
export interface Body {
  rim: Float32Array;
  high: number;
  middle: Map<string, { x: number; y: number }>;
  /** How high it is there. */
  at(x: number, y: number): number;
  /** Is it over that place at all? */
  inside(x: number, y: number): boolean;
  /** Which part somebody touches there, if any. */
  touched(x: number, y: number, z: number): string | null;
}
const line = (shape: Shape): P2[] => closed(shape.even ? [...shape.outline, ...shape.outline.slice(1, -1).reverse().map(([x, y]) => [-x, y] as const)] : [...shape.outline], 12);
/** The body without its buttons, known everywhere and not only on a grid. */
function bare(shape: Shape, line: P2[]): (x: number, y: number, rim?: boolean) => number {
  const top = curve(shape.back);
  const [round, edge, crown, n] = [shape.round, shape.edge ?? 0.62, shape.crown ?? 0.1, line.length];
  const [ax, ay, ex, ey, il] = [0, 1, 2, 3, 4].map(() => new Float64Array(n));
  for (let k = 0; k < n; k++) {
    const [a, b] = [line[k], line[(k + 1) % n]];
    (ax[k] = a[0]), (ay[k] = a[1]), (ex[k] = b[0] - a[0]), (ey[k] = b[1] - a[1]);
    il[k] = 1 / (ex[k] * ex[k] + ey[k] * ey[k] || 1);
  }
  return (x, y, rim = false) => {
    let [best, l, r] = [1e9, 1e9, -1e9];
    for (let k = 0; k < n; k++) {
      const wx = x - ax[k];
      const wy = y - ay[k];
      let t = (wx * ex[k] + wy * ey[k]) * il[k];
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const [dx, dy] = [wx - ex[k] * t, wy - ey[k] * t];
      const d = dx * dx + dy * dy;
      if (d < best) best = d;
      if (wy < 0 !== wy - ey[k] < 0) {
        const c = (ex[k] * wy) / ey[k] + ax[k];
        if (c < l) l = c;
        if (c > r) r = c;
      }
    }
    const d = rim ? 0 : -Math.sqrt(best);
    const mid = r < l ? 0 : (l + r) / 2;
    const half = r < l ? 14 : Math.max(14, (r - l) / 2);
    const u = clamp((x - mid) / half, -1.2, 1.2);
    const t = clamp(-d / round);
    const z = top(y) * (edge + (1 - edge) * (1 - (1 - t) ** 2.3) ** (1 / 1.9)) * (1 - crown * u * u);
    return shape.form ? shape.form(x, y, z, { d: Math.min(d, -0.01), u, z }) : z;
  };
}
/** How far the keys of the side go down, and those in front down the nose. */
const [DEEP, LIP] = [10.5, 8.5];
const sides = (shape: Shape) => shape.parts.map((p, i) => ({ p, i })).filter(({ p }) => !p.hidden && (p.hinge !== undefined || ['forward', 'back', 'gesture'].includes(p.id)));
/** From above, everywhere. The small ones lie on the large ones, so each kind is told for itself. */
function marked(shape: Shape, d: Float32Array, middle: Cast['middle']): Float32Array {
  const out = new Float32Array(COLS * ROWS * 4);
  const sums = shape.parts.map(() => [0, 0, 0]);
  for (let j = 0; j < ROWS; j++)
    for (let i = 0; i < COLS; i++) {
      const k = j * COLS + i;
      let [id, a, b] = [1, 9, 9];
      if (d[k] < 6) {
        const [x, y] = [(i + 0.5 - COLS / 2) * CELL, (j + 0.5 - ROWS / 2) * CELL];
        for (let p = 0; p < shape.parts.length; p++) {
          const q = shape.parts[p];
          const e = q.edge(x, y, { d: q.hinge === undefined ? d[k] : Math.min(d[k], -3), u: 0, z: 0 });
          if (e < 0 && id === 1) {
            id = p + 2;
            if (d[k] < 0) (sums[p][0] += x), (sums[p][1] += y), sums[p][2]++;
          }
          if (q.hidden) continue;
          if (q.hinge === undefined) a = Math.min(a, e);
          else b = Math.min(b, e);
        }
        b = Math.max(b, -a - 0.5);
      }
      (out[k * 4] = clamp(a, -9, 9)), (out[k * 4 + 1] = clamp(b, -9, 9)), (out[k * 4 + 2] = id);
    }
  shape.parts.forEach((p, i) => middle.push([p.id, sums[i][0] / (sums[i][2] || 1), sums[i][1] / (sums[i][2] || 1)]));
  return out;
}
export function cast(shape: Shape): Cast {
  const l = line(shape);
  const z_ = bare(shape, l);
  // The same way from one point of the outline to the next.
  const far = [0];
  for (let i = 1; i <= l.length; i++) far.push(far[i - 1] + Math.hypot(l[i % l.length][0] - l[i - 1][0], l[i % l.length][1] - l[i - 1][1]));
  const rim = new Float32Array(AROUND * 2);
  for (let i = 0, k = 0; i < AROUND; i++) {
    const at = (i / AROUND) * far[l.length];
    while (far[k + 1] < at) k++;
    const t = (at - far[k]) / (far[k + 1] - far[k]);
    const [a, b] = [l[k], l[(k + 1) % l.length]];
    (rim[i * 2] = a[0] + (b[0] - a[0]) * t), (rim[i * 2 + 1] = a[1] + (b[1] - a[1]) * t);
  }
  // A line through points has corners, however many there are.
  for (let k = 0, n = AROUND * 2; k < 14; k++) {
    const was = rim.slice();
    for (let i = 0; i < n; i++) rim[i] = was[i] * 0.5 + (was[(i + 2) % n] + was[(i + n - 2) % n]) * 0.25;
  }
  const [pos, nor] = [new Float32Array(AROUND * RINGS * 4), new Float32Array(AROUND * RINGS * 4)];
  const keys = sides(shape);
  let high = 0;
  for (let i = 0; i < AROUND; i++) {
    const [px, py] = [rim[i * 2], rim[i * 2 + 1]];
    const edge = z_(px, py, true);
    for (let j = 0; j <= UP; j++) {
      // Closer together where it bends.
      const s = 1 - (1 - j / UP) ** 1.75;
      const z = j === UP ? edge : z_(px * s, py * s);
      if (z > high) high = z;
      const k = (j * AROUND + i) * 4;
      (pos[k] = px * s), (pos[k + 1] = py * s), (pos[k + 2] = z), (nor[k + 3] = 9);
    }
    for (let j = 1; j <= LOW; j++) {
      // Round, down to its middle.
      const inn = Math.cos(((j / LOW) * Math.PI) / 2) ** 0.62;
      const z = edge * (1 - Math.sqrt(1 - inn ** 3.4));
      let e = 9;
      for (const { p } of keys) e = Math.min(e, Math.max(p.edge(px, py, { d: -2, u: 0, z: edge }), edge - z - (p.hinge === undefined ? Math.min(9, edge * 0.62) : Math.min(7, edge * 0.5))));
      const k = ((UP + j) * AROUND + i) * 4;
      (pos[k] = px * inn), (pos[k + 1] = py * inn), (pos[k + 2] = Math.max(0, z)), (pos[k + 3] = 1), (nor[k + 3] = e);
    }
  }
  // Which way each place looks follows from those around it, and nothing there may tremble.
  const at = (i: number, j: number) => (j * AROUND + ((i + AROUND) % AROUND)) * 4;
  for (let j = 0; j < RINGS; j++)
    for (let i = 0; i < AROUND; i++) {
      const [a, c, e, f] = [at(i - 1, j), at(i + 1, j), at(i, Math.max(j ? 1 : 0, j - 1)), at(i, Math.min(RINGS - 1, j + 1))];
      const [ux, uy, uz] = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
      const [vx, vy, vz] = [pos[f] - pos[e], pos[f + 1] - pos[e + 1], pos[f + 2] - pos[e + 2]];
      const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      const k = at(i, j);
      if (len < 1e-7 || j === RINGS - 1) (nor[k] = 0), (nor[k + 1] = 0), (nor[k + 2] = j < UP ? 1 : -1);
      else (nor[k] = nx / len), (nor[k + 1] = ny / len), (nor[k + 2] = nz / len);
    }
  for (let pass = 0; pass < 14; pass++) {
    const was = nor.slice();
    for (let j = pass % 2 ? 6 : 14; j < RINGS; j++)
      for (let i = 0; i < AROUND; i++) {
        const [k, a, b, c, d] = [at(i, j), at(i - 1, j), at(i + 1, j), at(i, j - 1), at(i, Math.min(RINGS - 1, j + 1))];
        const x = was[k] * 0.36 + (was[a] + was[b]) * 0.22 + (was[c] + was[d]) * 0.1;
        const y = was[k + 1] * 0.36 + (was[a + 1] + was[b + 1]) * 0.22 + (was[c + 1] + was[d + 1]) * 0.1;
        const z = was[k + 2] * 0.36 + (was[a + 2] + was[b + 2]) * 0.22 + (was[c + 2] + was[d + 2]) * 0.1;
        const len = Math.sqrt(x * x + y * y + z * z) || 1;
        (nor[k] = x / len), (nor[k + 1] = y / len), (nor[k + 2] = z / len);
      }
  }
  const middle: Cast['middle'] = [];
  const marks = marked(shape, outlined(l), middle);
  return { pos, nor, marks, rim, high, middle };
}
/** What can be asked of it afterwards. */
export function bodyOf(shape: Shape, c: Cast): Body {
  const l = line(shape);
  const at = bare(shape, l);
  const keys = sides(shape);
  const inside = (x: number, y: number) => {
    let is = false;
    for (let k = 0, o = l.length - 1; k < l.length; o = k++) {
      const [[ax, ay], [bx, by]] = [l[o], l[k]];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) is = !is;
    }
    return is;
  };
  const which = (x: number, y: number) => c.marks[(clamp(Math.floor(y / CELL + ROWS / 2), 0, ROWS - 1) * COLS + clamp(Math.floor(x / CELL + COLS / 2), 0, COLS - 1)) * 4 + 2];
  const touched = (x: number, y: number, z: number): string | null => {
    if (!inside(x, y)) return null;
    const top = at(x, y);
    if (z > top) return null;
    // Through the wall, or through the back?
    const deep = top - z;
    const id = which(x, y);
    if (deep < 1.6) return id > 1 ? shape.parts[id - 2].id : 'body';
    for (const { p } of keys) if (p.edge(x, y, { d: -2, u: 0, z: top }) < 0 && deep < (p.hinge === undefined ? DEEP : LIP) + 2) return p.id;
    return 'body';
  };
  return { rim: c.rim, high: c.high, middle: new Map(c.middle.map(([id, x, y]) => [id, { x, y }])), at, inside, touched };
}
