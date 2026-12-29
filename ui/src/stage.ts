// Where everything on the desk is, for each thing the window can show; what the glass writes; and where the lamp is when
// the hand is somewhere else.
import { Glass, RUNS } from './glass/glass';
import { plan, SHEET } from './glass/light';
import type { Form, V3 } from './glass/form';
import { after, calm } from './kit/clock';
import { clamp, type Feel, type Spring } from './kit/spring';
import { gulp } from './voice';

/** The part of the window that nothing stands in front of, in px. `behind`: how far the desk goes on behind the slab. */
export interface Room { x: number; y: number; w: number; h: number; behind: number }
export interface Pose {
  /** Which part it is about, if any. */
  part?: string | null;
  kind: 'whole' | 'part' | 'far' | 'alone';
  /** Something is written below it, so high (px). */
  foot?: number;
}
const FOLLOW: Feel = [60, 1];
const GLIDE: Feel = [8.5, 0.86];
export class Stage {
  room: Room = { x: 0, y: 0, w: 1, h: 1, behind: 0 };
  pose: Pose = { kind: 'whole' };
  /** What is written now. */
  get word() {
    return this.is;
  }
  set word(text) {
    this.is = text;
    if (text) this.wrote(text);
  }
  private is = '';
  /** It is told to those who can't see it, too. */
  wrote: (text: string) => void = () => {};
  private wordY = 0;
  private follows = false;
  constructor(readonly glass: Glass) {}

  private bounds(form: Form, yaw: number, high: number) {
    const { rim } = form.body;
    const [c, s, k, l] = [Math.cos(yaw), Math.sin(yaw), Math.sin(high), Math.cos(high)];
    let [a, b, t, u] = [1e9, -1e9, 1e9, -1e9];
    for (let i = 0; i < rim.length; i += 8) {
      const [x, y] = [rim[i] * c - rim[i + 1] * s, rim[i] * s + rim[i + 1] * c];
      const z = form.body.at(rim[i] * 0.86, rim[i + 1] * 0.86);
      a = Math.min(a, x), b = Math.max(b, x), t = Math.min(t, y * k - 8 * l), u = Math.max(u, y * k + (z - 8) * l);
    }
    return { a, b, t, u, w: b - a, h: u - t };
  }
  /** How it stands, so that the part can be seen. */
  private turned(form: Form, id: string | null | undefined): number {
    const p = id ? form.spot.get(id) : undefined;
    if (!p || form.shape.parts.some((q) => q.id === 'ball')) return -0.4;
    if (p[0] < -21) return 0.98;
    if (p[0] > 21) return -0.98;
    return id === 'left' ? -0.5 : id === 'right' ? -0.2 : -0.36;
  }
  /** Everything goes to where it belongs. */
  look(pose: Pose, room: Room, at = false) {
    const { glass: g } = this;
    (this.pose = pose), (this.room = room);
    const form = g.coming;
    const go = (s: Spring, n: number) => void (at || calm() ? s.jump(n) : s.go(n));
    const { kind } = pose;
    const near = kind === 'part';
    const yaw = near ? this.turned(form, pose.part) : -0.4;
    const high = 0.92;
    const r = this.bounds(form, yaw, high);
    const tall = this.tall();
    // Where nothing is written it has all of the room.
    const alone = kind === 'alone';
    if (!alone) this.wordY = room.y + clamp(room.h * 0.125, 58, 104) + tall * 0.42;
    const top = alone ? room.y + room.h * 0.05 : this.wordY + tall * 0.36;
    const low = room.y + room.h - (near ? -room.behind : clamp(room.h * 0.09, 34, 84) + (pose.foot ?? 0));
    let scale = Math.min((low - top) / r.h, (room.w * (near ? 0.94 : 0.74)) / r.w, 6.4);
    if (kind === 'far') scale *= 0.8;
    const spot = near && pose.part ? form.spot.get(pose.part) : null;
    const under = room.y + room.h - 58;
    // The part is never behind the slab, and the word never behind the mouse.
    if (spot) scale = Math.min(scale, Math.max(scale * 0.6, (under - top) / Math.max(1, r.u - this.flat(spot, yaw, high)[1])));
    let [cx, cy] = [room.x + room.w / 2 - ((r.a + r.b) / 2) * scale, top + r.u * scale + Math.max(0, low - top - r.h * scale) * (near ? 0.34 : 0.5)];
    if (spot) {
      // It is a little closer to the middle too.
      const [px, py] = this.flat(spot, yaw, high);
      const y = cy - py * scale;
      if (y > under) cy -= y - under;
      cx += (room.x + room.w / 2 - (cx + px * scale)) * 0.3;
    }
    go(g.x, cx), go(g.y, cy), go(g.scale, scale), go(g.high, high), go(g.yaw, yaw);
    this.place();
    g.wake();
  }
  /** How high a word is, in px. */
  private tall = () => clamp(this.room.h * 0.18, 82, 132);
  /** Where a place of the mouse lies, turned, seen from the eye, in mm. */
  private flat([x, y, z]: V3, yaw: number, high: number): [number, number] {
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    return [x * c - y * s, (x * s + y * c) * Math.sin(high) + (z - 8) * Math.cos(high)];
  }
  /** Where the word lies, in mm of the desk, and half of its height, so that it has the size it should have. */
  private lies(text: string): [number, number, number, number] {
    const { glass: g, room } = this;
    const mid = room.x + room.w / 2;
    const [a, b] = [g.ground(mid - 50, this.wordY, 0, true), g.ground(mid + 50, this.wordY, 0, true)];
    const px = 100 / Math.hypot(b[0] - a[0], b[1] - a[1]);
    const p = plan(text);
    const tall = this.tall() * (text.includes('\n') ? 1.7 : 1);
    const wide = Math.min(Math.min(room.w * 0.86, 820), tall * p.wide);
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, wide / (2 * p.wide * px), 1 / Math.sin(g.high.to)];
  }
  private place() {
    if (!this.word) return;
    this.glass.light.place(...this.lies(this.word));
  }
  /** Where a word is in the window, in px: its middle, how wide it is, and how large its letters are. */
  box(text = this.word) {
    const { room } = this;
    const p = plan(text);
    const wide = Math.min(room.w * 0.86, 820, this.tall() * p.wide);
    return { x: room.x + room.w / 2, y: this.wordY, wide, em: wide / p.wide / SHEET };
  }
  /** The same once more: the light has only just come. */
  again() {
    if (this.word) this.glass.write(this.word, ...(this.lies(this.word).slice(0, 3) as [number, number, number]));
  }
  /** Somebody is writing it just now, and the glass writes along. */
  types(text: string) {
    if (text === this.word) return;
    this.word = text;
    this.glass.write(text, ...(this.lies(text).slice(0, 3) as [number, number, number]), null, 1, true);
  }
  /** The glass writes this. `from`: a part of the mouse, or a place on the desk, a wave comes from there. */
  say(text: string, from: string | readonly [number, number] | null = null, a = 1) {
    if (text === this.word) return void (from && this.wave(from, a));
    this.word = text;
    const [x, y, half] = this.lies(text);
    this.glass.write(text, x, y, half, from ? this.at(from) : null, a);
  }
  /** The same, but it comes out of the glass: all light goes into that part, and there it bursts out again as this word. */
  tell(text: string, part: string | null, a = 1.2, o: { first?: number; last?: number; back?: boolean } = {}) {
    if (calm()) return this.say(text, part, a);
    const { glass: g } = this;
    const { first = 0.1, last = 0.15, back = false } = o;
    const p = (part && g.coming.spot.get(part)) || null;
    const [x, y] = this.at(part ?? [g.px.x, g.py.x]);
    this.word = text;
    const [wx, wy, half] = this.lies(text);
    g.seek(p ? p[0] : 0, p ? p[1] : 0, RUNS);
    g.write(text, wx, wy, half);
    g.light.through(x, y, first, last, back);
    gulp(first, a / 1.4);
    this.runs?.();
    const free = after((first + last) * 1000 + 160, () => (this.runs = null));
    const out = after(first * 1000 - 30, () => (g.flare(2.2 + a), g.surge(x, y, a * 0.6)));
    this.runs = () => (free(), out());
  }
  /** It is on its way through the glass, so nothing else moves it. */
  private runs: (() => void) | null = null;
  /** Only a wave, nothing else is said. */
  wave(from: string | readonly [number, number], a = 1) {
    const [x, y] = this.at(from);
    this.glass.surge(x, y, a);
  }
  private at(from: string | readonly [number, number]): [number, number] {
    if (typeof from !== 'string') return [from[0], from[1]];
    const { glass: g } = this;
    const p = g.coming.spot.get(from) ?? [0, 0, 0];
    const [c, s] = [Math.cos(g.yaw.x), Math.sin(g.yaw.x)];
    return [g.px.x + p[0] * c - p[1] * s, g.py.x + p[0] * s + p[1] * c];
  }
  /** The hand holds the lamp there. */
  hold(px: number, py: number) {
    const { glass: g } = this;
    if (!this.follows) (this.follows = true), (g.lampX.feel = g.lampY.feel = [18, 1]), after(260, () => this.follows && (g.lampX.feel = g.lampY.feel = FOLLOW));
    g.hold(px, py);
    // What is in the glass follows it too, as far as it can; but where something is being set it stays.
    if (this.runs) return;
    const [x, y] = g.inwards(px, py);
    const p = this.pose.part ? g.coming.spot.get(this.pose.part) : null;
    if (p) g.seek(p[0] + clamp(x - p[0], -40, 40) * 0.2, p[1] + clamp(y - p[1], -40, 40) * 0.2);
    else g.seek(x, y);
  }
  /** The hand is somewhere else, so the lamp goes to what it is about. */
  rest(part?: string | null) {
    const { glass: g } = this;
    this.follows = false;
    g.lampX.feel = g.lampY.feel = GLIDE;
    const [x, y] = part ? this.at(part) : [-34, 40];
    const [dx, dy] = part ? [-20, 24] : [0, 0];
    g.lampX.go(x + dx), g.lampY.go(y + dy);
    if (this.runs) return;
    const p = part ? g.coming.spot.get(part) : null;
    g.seek(p ? p[0] : -4, p ? p[1] : -8);
    g.light.stir(2);
    g.wake();
  }
}
