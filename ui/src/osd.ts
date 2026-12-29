// What the computer shows for a moment when a button changes something about the mouse: how fast the pointer is now, whether the
// wheel runs free, how much is left in the battery.
import type { Glass } from './glass/glass';
import { after, calm } from './kit/clock';
import { h } from './kit/dom';
import { clamp, Spring } from './kit/spring';

export class Osd {
  readonly el = h('div.osd', { role: 'status' });
  private on = new Spring(0, [20, 1]);
  private w = new Spring(0, [26, 0.8]);
  private full = new Spring(0, [22, 0.9]);
  private mid = 0;
  private y = 0;
  private bar: HTMLElement | null = null;
  private gone: () => void = () => {};
  constructor(private glass: Glass) {
    glass.also.push(this.step);
  }
  place(mid: number, y: number) {
    (this.mid = mid), (this.y = y);
  }
  /** `full`: how much of what there is, from 0 to 1, or nothing of that kind. */
  show(sign: string, text: string, full: number | null = null) {
    this.bar = full === null ? null : h('u.full', null, h('u'));
    this.el.replaceChildren(...[h('i', { html: sign }), h('b', null, text), this.bar].filter((x) => !!x));
    const w = this.el.scrollWidth;
    this.on.x < 0.05 || calm() ? this.w.jump(w) : this.w.go(w);
    if (full !== null) this.on.x < 0.05 && this.full.jump(0), this.full.go(full);
    this.on.go(1);
    this.gone();
    this.gone = after(1700, () => (this.on.go(0), this.glass.wake()));
    this.glass.wake();
  }
  private step = (dt: number) => {
    let busy = false;
    for (const s of [this.on, this.w, this.full]) if ((s.step(dt), !s.still(0.004))) busy = true;
    const [on, w] = [this.on.x, this.w.x];
    const pane = this.glass.panes[8];
    pane.on = on;
    if (on < 0.004) return (this.el.style.visibility = 'hidden'), busy;
    const [x, y] = [this.mid - w / 2, this.y + (1 - on) * -10];
    Object.assign(pane, { x, y, w, h: 44, r: 22, is: 3, light: 0 });
    this.el.style.cssText = `visibility:visible;opacity:${clamp(on * 1.3 - 0.3).toFixed(3)};transform:translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0)`;
    this.bar?.style.setProperty('--full', this.full.x.toFixed(3));
    return busy;
  };
}
