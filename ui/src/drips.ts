// Whatever goes from one thing to another in this window goes as a drop: of the glass it leaves, with a light in it. Out of the
// mouse comes what it has, into the mouse goes what it shall do. Its front hurries and its back comes after it.
import type { Drip, Glass } from './glass/glass';
import { calm } from './kit/clock';
import { clamp, smooth } from './kit/spring';

type At = () => readonly [number, number];
export interface Trip {
  /** How long it is on its way, and how long it waits before that, in ms. */
  ms?: number;
  wait?: number;
  size?: number;
  /** How far it goes round, in px. */
  bow?: number;
  /** The colour of its light, and how strong that is. */
  hue?: readonly [number, number, number];
  light?: number;
  /** It leaves. */
  left?: () => void;
  /** Its front is there. */
  land?: () => void;
}
interface Flight extends Required<Omit<Trip, 'left' | 'land'>> { from: At; to: At; t: number; gone: boolean; there: boolean; drip: Drip; left?: () => void; land?: () => void }
/** After it has landed its light spreads, and is gone. */
const AFTER = 0.34;
/** It holds on to where it was, comes off, and falls. */
const falls = (u: number) => u * u * (1.6 - 0.6 * u);

export class Drips {
  private all: Flight[] = [];
  constructor(private glass: Glass) {
    glass.also.push(this.step);
  }
  get busy() {
    return this.all.length > 0;
  }
  fly(from: At, to: At, o: Trip = {}) {
    if (calm()) return void (o.left?.(), o.land?.());
    const drip: Drip = { head: [0, 0, 0, 0], tail: [0, 0, 0, 0], hue: o.hue ?? [1, 1, 1] };
    this.all.push({ ms: 260, wait: 0, size: 11, bow: 0, hue: [1, 1, 1], light: 1.1, ...o, from, to, t: 0, gone: false, there: false, drip });
    this.glass.wake();
  }
  /** Those that are on their way are there at once. */
  settle() {
    for (const f of this.all.splice(0)) f.gone || f.left?.(), f.there || f.land?.();
    this.glass.drips.length = 0;
  }
  private step = (dt: number) => {
    const { all, glass } = this;
    if (!all.length) return false;
    for (const f of [...all]) {
      f.t += dt * 1000;
      const u = (f.t - f.wait) / f.ms;
      if (u < 0) continue;
      if (!f.gone) (f.gone = true), f.left?.();
      const [a, b] = [f.from(), f.to()];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const far = Math.hypot(dx, dy) || 1;
      const mid = [(a[0] + b[0]) / 2 - (dy / far) * f.bow, (a[1] + b[1]) / 2 + (dx / far) * f.bow];
      const at = (k: number): [number, number] => [(1 - k) ** 2 * a[0] + 2 * k * (1 - k) * mid[0] + k * k * b[0], (1 - k) ** 2 * a[1] + 2 * k * (1 - k) * mid[1] + k * k * b[1]];
      const [head, tail] = [at(falls(clamp(u))), at(falls(clamp((u - 0.24) / 0.88)))];
      const out = clamp((u - 1) / AFTER);
      const grow = smooth(0, 0.26, u);
      const long = Math.hypot(head[0] - tail[0], head[1] - tail[1]);
      const thin = 1 / (1 + long / 260);
      const r = f.size * grow * (0.72 + 0.28 * thin);
      // Once it is there only the light of it is left, and that spreads.
      f.drip.head = [head[0], head[1], r * (1 + 1.6 * out), 1 - out * ((r * 2.6 + 5) / 8)];
      f.drip.tail = [tail[0], tail[1], r * 0.62 * thin * (1 - out), f.light * smooth(0, 0.16, u) * (1 - out) ** 1.6];
      if (u >= 1 && !f.there) (f.there = true), f.land?.();
      if (u >= 1 + AFTER) all.splice(all.indexOf(f), 1);
    }
    glass.drips.splice(0, glass.drips.length, ...all.filter((f) => f.t >= f.wait).map((f) => f.drip));
    return true;
  };
}
