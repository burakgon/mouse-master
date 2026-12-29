// A lens that lies on the slab, over whatever is meant. On its way its front hurries and its back comes after it.
import type { Pane } from '../glass/glass';
import { calm } from '../kit/clock';
import { Spring, type Feel } from '../kit/spring';

const LEAD: Feel = [46, 0.86];
const TRAIL: Feel = [30, 0.96];
export class Lens {
  private l = new Spring(0, LEAD);
  private r = new Spring(0, LEAD);
  private t = new Spring(0, LEAD);
  private b = new Spring(0, LEAD);
  private on = new Spring(0, [26, 1]);
  private glow = new Spring(0, [20, 1]);
  private el: HTMLElement | null = null;
  constructor(
    readonly pane: Pane,
    private round: number,
    private light: number,
    /** Nothing of it is seen outside of this. */
    private within: () => HTMLElement | null = () => null,
  ) {
    pane.is = 1;
  }
  get over() {
    return this.el;
  }
  /** It goes there, or it goes out. */
  to(el: HTMLElement | null, now = false) {
    if (el === this.el) return;
    const fresh = this.on.x < 0.05 || now || calm();
    this.el = el;
    this.on.go(el ? 1 : 0);
    if (el && fresh) this.aim(true);
  }
  /** Light goes through it once. */
  flash(by = 0.22) {
    this.glow.jump(by).go(0);
  }
  private aim(at = false) {
    const { el } = this;
    if (!el?.isConnected) return;
    const [r, base] = [el.getBoundingClientRect(), this.base];
    const [x, y] = [r.left - base[0], r.top - base[1]];
    for (const [s, v] of [[this.l, x], [this.r, x + r.width], [this.t, y], [this.b, y + r.height]] as const) {
      if (at || calm()) s.jump(v);
      else if (Math.abs(v - s.to) > 0.01) s.to = v;
    }
    const [right, down] = [this.r.to > this.r.x, this.b.to > this.b.x];
    (this.l.feel = right ? TRAIL : LEAD), (this.r.feel = right ? LEAD : TRAIL), (this.t.feel = down ? TRAIL : LEAD), (this.b.feel = down ? LEAD : TRAIL);
  }
  /** Where the slab is: it takes its lenses with it. */
  base: [number, number] = [0, 0];
  step(dt: number): boolean {
    if (this.el && !this.el.isConnected) this.to(null);
    this.aim();
    let busy = false;
    for (const s of [this.l, this.r, this.t, this.b, this.on, this.glow]) {
      s.step(dt);
      if (!s.still(0.01)) busy = true;
    }
    const [x, y] = this.base;
    let [t, b] = [this.t.x + y, this.b.x + y];
    const w = this.within()?.getBoundingClientRect();
    let [l, r] = [this.l.x + x, this.r.x + x];
    if (w) (t = Math.max(t, w.top + 1)), (b = Math.min(b, w.bottom - 1)), (l = Math.max(l, w.left)), (r = Math.max(l, Math.min(r, w.right)));
    Object.assign(this.pane, { x: l, y: t, w: r - l, h: Math.max(0, b - t), r: this.round, on: b - t < 3 ? 0 : this.on.x, light: this.light + this.glow.x });
    return busy;
  }
}
