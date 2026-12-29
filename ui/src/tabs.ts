// What there is to say about this mouse, in words, at the foot of the window. They stay where they are whatever happens above
// them, and there are only those that this mouse has something to say about.
import type { Drips } from './drips';
import type { Glass } from './glass/glass';
import { calm } from './kit/clock';
import { h } from './kit/dom';
import { clamp, mix, smooth, Spring, type Feel } from './kit/spring';
import { pages, under, type Page, type State } from './data/store';
import { Lens } from './ui/lens';

const SAYS: Record<Page, string> = { home: 'Buttons', pointer: 'Pointer', scrolling: 'Scrolling', computers: 'Computers', haptics: 'Haptics', about: 'About' };
/** How high it is, and how far it stands from what is around it, in px. */
export const [HIGH, GAP, EDGE] = [44, 8, 14];
const MOVES: Feel = [20, 0.86];
export class Tabs {
  readonly el = h('nav.tabs', { 'data-ui': '', role: 'tablist', 'aria-label': 'This mouse' });
  private lens: Lens;
  private x = new Spring(0, MOVES);
  private y = new Spring(0, MOVES);
  private w = new Spring(0, MOVES);
  private on = new Spring(0, [13, 1]);
  /** It is made of a drop: 0 is that drop, 1 all of it. */
  private grown = new Spring(1, [13, 0.8]);
  private all: HTMLElement[] = [];
  private was = '';
  private there = false;
  constructor(
    private glass: Glass,
    private drips: Drips,
    private goes: (to: Page) => void,
  ) {
    this.lens = new Lens(glass.panes[7], 18, 0.03);
    glass.also.push(this.step);
    this.el.addEventListener('keydown', (e) => {
      const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      const i = this.all.indexOf(document.activeElement as HTMLElement);
      if (!by || i < 0) return;
      e.preventDefault(), e.stopPropagation();
      const to = this.all[(i + by + this.all.length) % this.all.length];
      to.focus({ preventScroll: true }), to.click();
    });
  }
  show(s: State, there: boolean) {
    const all = pages(s);
    if (all.join() !== this.was) {
      this.was = all.join();
      this.all = all.map((p) => h('button.tab', { type: 'button', role: 'tab', 'data-id': p, onclick: () => this.goes(p) }, SAYS[p]));
      this.el.replaceChildren(...this.all);
    }
    const at = under(s);
    for (const b of this.all) b.classList.toggle('on', b.dataset.id === at), b.setAttribute('aria-selected', String(b.dataset.id === at)), (b.tabIndex = b.dataset.id === (at ?? 'home') ? 0 : -1);
    this.lens.to(this.all.find((b) => b.dataset.id === at) ?? null);
    if (there !== this.there) {
      this.there = there;
      this.el.inert = !there;
      calm() ? this.on.jump(there ? 1 : 0) : this.on.go(there ? 1 : 0);
      if (there) this.grown.jump(1);
    }
    this.measure();
  }
  private measure() {
    const wide = this.all.reduce((n, b) => n + b.offsetWidth, 0) + 8;
    const to = Math.min(wide, innerWidth - EDGE * 2);
    this.on.x < 0.02 || calm() ? this.w.jump(to) : this.w.go(to);
    this.glass.wake();
  }
  /** Its middle and its lower edge, in px. */
  place(mid: number, low: number, now = false) {
    this.measure();
    for (const [s, v] of [[this.x, mid], [this.y, low - HIGH]] as const) now || calm() || this.on.x < 0.02 ? s.jump(v) : s.go(v);
    this.glass.wake();
  }
  /** It comes as the last drop out of the mouse. */
  born(from: () => readonly [number, number], s: State, wait = 0) {
    if (calm()) return this.show(s, true);
    this.drips.fly(from, () => [this.x.to, this.y.to + HIGH / 2], {
      wait, ms: 300, size: 13, light: 1.2,
      land: () => {
        this.show(s, true);
        this.on.jump(1), this.grown.jump(0).go(1);
      },
    });
  }
  /** To one of them, as if it had been pressed. */
  go = (to: Page) => this.goes(to);
  /** The one that was pressed takes a little light. */
  flash = () => this.lens.flash(0.14);
  private step = (dt: number) => {
    let busy = false;
    for (const s of [this.x, this.y, this.w, this.on, this.grown]) if ((s.step(dt), !s.still(0.02))) busy = true;
    const k = clamp(this.grown.x, 0, 1.2);
    const [on, w] = [this.on.x, mix(26, this.w.x, k)];
    const y = this.y.x + (1 - on) * 18;
    const [x, high] = [this.x.x - w / 2, mix(26, HIGH, clamp(k * 2.4))];
    Object.assign(this.glass.panes[6], { x, y: y + (HIGH - high) / 2, w, h: high, r: high / 2, on, is: 3, light: 0 });
    const left = this.x.x - this.w.x / 2;
    this.el.style.transform = `translate3d(${left.toFixed(2)}px,${y.toFixed(2)}px,0)`;
    this.el.style.width = `${this.w.x.toFixed(2)}px`;
    this.el.style.opacity = String(clamp(on * 1.4 - 0.4));
    if (k < 1 || this.grown.v) for (const b of this.all) b.style.opacity = smooth(0, 26, w / 2 - Math.abs(b.offsetLeft + b.offsetWidth / 2 - this.w.x / 2)).toFixed(3);
    else if (this.all[0]?.style.opacity) for (const b of this.all) b.style.opacity = '';
    this.lens.base = [left, y];
    if (this.lens.step(dt)) busy = true;
    const lens = this.glass.panes[7];
    (lens.on *= on * smooth(0.6, 1, k)), (lens.x = Math.max(lens.x, left + 4)), (lens.w = Math.min(lens.w, left + this.w.x - 4 - lens.x));
    return busy;
  };
}
