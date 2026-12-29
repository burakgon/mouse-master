// The shapes. None of them is a copy of a product; each is what a hand remembers of one.
import { box, disc, flank, front, hoop, wheel, type Part, type Shape } from './shape';

const cut = (y: number, bend: number) => (x: number) => y + bend * x * x;
const key = (id: string, edge: Part['edge'], lift = 1.6, more: Partial<Part> = {}): Part => ({ id, edge, lift, round: 1.8, ...more });

/** Three buttons and a cable. There are more of these than of any other. */
export const office: Shape = {
  even: true,
  outline: [[0, 57], [15, 55.5], [26, 48], [30.5, 30], [30, 8], [31.5, -18], [30.5, -38], [22, -52], [0, -57.5]],
  back: [[-58, 19], [-46, 27], [-25, 35], [-5, 37.5], [18, 34.5], [40, 27], [57, 19]],
  round: 15, edge: 0.6, crown: 0.12,
  parts: [wheel('wheel', 0, 34, 9, 12.5, 6.4), key('left', front(-1, cut(-4, 0.006)), 1.2, { hinge: -4 }), key('right', front(1, cut(-4, 0.006)), 1.2, { hinge: -4 })],
};
/** Light, long, low. */
export const racer: Shape = {
  outline: [[0, 63.5], [18, 61.5], [29, 53], [31, 34], [28.5, 12], [30, -12], [32, -34], [25.5, -54], [0, -63.5], [-25.5, -54], [-32, -34], [-30, -12], [-28.5, 12], [-31, 34], [-29, 53], [-18, 61.5]],
  back: [[-64, 17], [-50, 28], [-28, 37], [-6, 39.5], [16, 36], [40, 28], [64, 19]],
  round: 15, edge: 0.58, crown: 0.14,
  parts: [
    wheel('wheel', 0, 39, 9.4, 12.5, 6.6), key('mode', box(0, 16.5, 7, 9, 2.6), 1.2),
    key('forward', flank(-1, 8.6, 27, 5.4, 1.4), 3.2), key('back', flank(-1, -12, 7, 5.4, 1.4), 3.2),
    key('left', front(-1, cut(3, 0.004)), 1.3, { hinge: 3 }), key('right', front(1, cut(3, 0.004)), 1.3, { hinge: 3 }),
  ],
};
/** Large and leaning, with a rest for the thumb. */
export const master: Shape = {
  outline: [[4, 62], [22, 58.5], [33, 47], [36, 26], [36.5, 0], [35, -26], [26, -50], [6, -62], [-16, -59.5], [-32, -49], [-44, -33], [-48, -16], [-42, 1], [-34, 16], [-30, 34], [-27, 50], [-14, 60.5]],
  back: [[-63, 19], [-48, 31], [-24, 44], [0, 50], [22, 45.5], [44, 34], [62, 23]],
  round: 17, edge: 0.52, crown: 0.16,
  // To the thumb it goes down in a long slope, and there it is hollow.
  form: (x, y, z, at) => {
    if (at.d > 0) return z * (x < -18 ? 0.55 + 0.45 * Math.max(0, Math.min(1, (y - 6) / 40)) : 1);
    const wing = Math.max(0, Math.min(1, (-x - 17) / 17)) * Math.max(0, Math.min(1, (22 - y) / 24)) * Math.max(0, Math.min(1, (y + 60) / 20));
    return z * (1 - 0.56 * wing * wing * (3 - 2 * wing));
  },
  parts: [
    wheel('wheel', 2, 37, 10, 13.5, 6.8), key('mode', box(2, 13, 8.4, 9, 2.4), 1.2),
    wheel('thumb', -31, 7.5, 5.6, 9.5, 4.4, { ribs: 0.34 }),
    key('gesture', box(-31.5, 27, 6.4, 13, 2.6, -0.08), 2), key('forward', box(-30, -8, 6.6, 12, 2.4, -0.06), 2), key('back', box(-30.6, -22.5, 6.6, 13, 2.4, 0.1), 2),
    key('pad', box(-39.6, -20, 8.2, 27, 4, 0.12), 0.5),
    key('left', front(-1, cut(2.6, 0.005), 2), 1.3, { hinge: 2.6 }), key('right', front(1, cut(2.6, 0.005), 2), 1.3, { hinge: 2.6 }),
  ],
};
/** Hardly there. Its whole back feels. */
export const touch: Shape = {
  even: true,
  outline: [[0, 56.7], [16, 55.2], [25.5, 46], [28.2, 26], [28.6, 0], [28.2, -26], [25.5, -46], [16, -55.2], [0, -56.7]],
  back: [[-57, 9.5], [-40, 17], [-14, 22.5], [10, 23], [38, 17.5], [57, 10]],
  round: 11, edge: 0.55, crown: 0.2,
  parts: [{ id: 'left', edge: (x, y, at) => Math.max(12 - y, x, at.d), hidden: true }, { id: 'right', edge: (x, y, at) => Math.max(12 - y, -x, at.d), hidden: true }, { id: 'swipe', edge: (_x, y, at) => Math.max(y - 12, -8 - y, at.d), hidden: true }, { id: 'tap', edge: (_x, y, at) => Math.max(y + 8, -34 - y, at.d), hidden: true }],
};
/** It stands up, and the hand shakes it. */
export const upright: Shape = {
  outline: [[-4, 58], [16, 55], [31, 44], [37, 22], [38, -6], [35, -32], [24, -51], [2, -59], [-18, -54], [-29, -38], [-31, -14], [-29.5, 12], [-27, 36], [-19, 53]],
  back: [[-60, 26], [-44, 44], [-20, 60], [4, 64], [28, 57], [46, 43], [58, 30]],
  round: 15, edge: 0.5, crown: 0.02,
  form: (x, _y, z, at) => (at.d > 0 ? z * (0.62 + 0.38 * Math.max(0, Math.min(1, -x / 26))) : z * (1 - 0.6 * Math.max(0, Math.min(1, (x + 14) / 54)) ** 1.35)),
  parts: [
    wheel('wheel', 11, 27, 9.2, 12, 6), key('mode', box(8.5, 5, 7, 9.6, 2.4), 1.4),
    key('forward', flank(-1, 9, 27, 7.4, 0), 2.6), key('back', flank(-1, -11, 7.4, 7.4, 0), 2.6),
    key('left', (x, y, at) => Math.max(-3 - y, x - 10.4, -11 - x, at.d + 0.2), 1.3, { hinge: -3 }), key('right', (x, y, at) => Math.max(-3 - y, 11.8 - x, at.d + 0.2), 1.3, { hinge: -3 }),
  ],
};
/** It stays where it is, and the ball goes round. */
export const ball: Shape = {
  outline: [[0, 76], [40, 74.5], [60, 66], [64.5, 40], [64, 0], [64.5, -40], [60, -66], [40, -75.5], [0, -78], [-40, -75.5], [-60, -66], [-64.5, -40], [-64, 0], [-64.5, 40], [-60, 66], [-40, 74.5]],
  back: [[-78, 12], [-50, 20], [0, 30], [50, 32], [76, 28]],
  round: 12, edge: 0.62, crown: 0.06,
  parts: [
    { id: 'ball', edge: disc(0, 4, 26), form: (x, y) => 22 + Math.sqrt(Math.max(0, 29 * 29 - x * x - (y - 4) ** 2)) },
    { id: 'ring', edge: hoop(0, 4, 31.6, 10.8), ribs: 0.12, form: (x, y, _d, at) => at.z + 6 - 0.13 * (Math.hypot(x, y - 4) - 31.4) ** 2 },
    key('middle', (x, y, at) => Math.max(8 - y, x + 1, at.d + 1, 38.4 - Math.hypot(x, y - 4)), 1.8), key('forward', (x, y, at) => Math.max(8 - y, 1 - x, at.d + 1, 38.4 - Math.hypot(x, y - 4)), 1.8),
    key('left', (x, y, at) => Math.max(y - 6, x + 1, at.d + 1, 38.4 - Math.hypot(x, y - 4)), 1.8), key('right', (x, y, at) => Math.max(y - 6, 1 - x, at.d + 1, 38.4 - Math.hypot(x, y - 4)), 1.8),
  ],
};
/** Twelve keys under one thumb. */
export const dozen: Shape = {
  outline: [[2, 59], [20, 56.5], [33, 46], [37.5, 26], [38, 0], [36, -26], [27, -48], [4, -59], [-20, -55], [-35, -42], [-40, -20], [-39, 4], [-37, 24], [-31, 44], [-18, 55.5]],
  back: [[-60, 20], [-46, 31], [-24, 41], [-2, 43.5], [20, 39.5], [42, 30], [59, 20]],
  round: 17, edge: 0.5, crown: 0.12,
  form: (x, y, z, at) => (at.d > 0 ? z : z * (1 - 0.34 * Math.max(0, Math.min(1, (-x - 17) / 18)) * Math.max(0, Math.min(1, (y + 46) / 14)))),
  parts: [
    wheel('wheel', 4, 34, 9.8, 12.5, 6.6), key('mode', box(4, 12, 7.4, 10, 2.4), 1.2),
    ...Array.from({ length: 12 }, (_, i) => key(`k${i + 1}`, box(-34.2 + (i % 3) * 6.2, 24 - Math.floor(i / 3) * 12.4, 5.4, 11.2, 1.7), 2.4, { round: 1.4 })),
    key('left', (x, y, at) => Math.max(0.6 + 0.004 * x * x - y, x - 3.3, -17.8 - x + (y > 32 ? -40 : 0), at.d + 0.2), 1.3, { hinge: 0 }), key('right', front(1, cut(0.6, 0.004), 4), 1.3, { hinge: 0 }),
  ],
};
/** A glass with only these buttons. `base`: what it looks like, if somebody has said that. */
const owns = new Map<string, Shape>();
export function own(found: readonly string[], base = found.includes('back') || found.includes('forward') ? racer : office): Shape {
  const parts = base.parts.filter((p) => found.includes(p.id));
  if (parts.length === base.parts.length) return base;
  const key = `own:${base.key}:${parts.map((p) => p.id).join()}`;
  if (!owns.has(key)) owns.set(key, { ...base, parts, key });
  return owns.get(key)!;
}
const all: Record<string, Shape> = { office, racer, master, touch, upright, ball, dozen };
for (const [k, v] of Object.entries(all)) v.key = k;
/** The one that is called so, for whoever cannot be given it. */
export const shapeOf = (key: string): Shape => (key.startsWith('own:') ? own(key.split(':')[2].split(','), all[lookOf(key)]) : all[key]);
/** Which of them it looks like. */
export const lookOf = (key: string) => (key.startsWith('own:') ? key.split(':')[1] : key);
