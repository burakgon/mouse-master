// Which mouse is it about? Its name stands at the top, in glass. Pressed, that glass pours down, and in it are all of the mice by
// their names: a name is known of every mouse there is, also of one that nobody has ever drawn. Whoever goes through them, with
// the pointer or with the wheel, sees the large glass flow from one to the next.
import type { Drips } from './drips';
import type { Glass } from './glass/glass';
import { calm } from './kit/clock';
import { h, mini } from './kit/dom';
import { clamp, mix, smooth, Spring, type Feel } from './kit/spring';
import { ICON } from './icons';
import { named, ones, shelf, type State } from './data/store';
import type { Mouse } from './data/mice';
import { lookOf } from './glass/shapes';
import { Lens } from './ui/lens';

export interface Ears {
  /** The glass opens, and it closes without anything chosen. */
  opens(): void;
  shuts(): void;
  /** The light goes to this one, or to the sign for another one (`new`). */
  over(id: string): void;
  /** This one, whose picture is there in px. */
  pick(id: string, at: [number, number]): void;
  adds(): void;
  settings(): void;
}
/** In px: a line, a word above some of them, the edge around all of them, how wide they are, and how high the bar is. */
const [ROW, CAP, PAD, WIDE, HIGH] = [42, 28, 8, 316, 36];
const POURS: Feel = [17, 0.76];
const SPREADS: Feel = [23, 0.82];
const GATHERS: Feel = [24, 1];
const DOWN = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.2 6.3 8 10.1l3.8-3.8"/></svg>';
/** How long it still goes on; or, where that is not known, how it is connected, if it is. */
const charge = (m: Mouse, s: State) =>
  s.near.includes(m.id) ? h('span.charge.far', null, 'Not connected') : m.battery === null ? (m.id !== 'mine' ? h('span.charge', null, m.link) : null) : h('span.charge', null, `${m.battery}%`, h('i', { class: m.battery <= 15 ? 'low' : '', style: { '--full': String(m.battery / 100) } }, h('u')));

/** Its glass, seen from far away: dark, and with light in it. Those that a hand has found look like the plain ones. */
const small = (m: Mouse, lit: boolean) => {
  const key = lookOf(m.shape.key!);
  return h(lit ? 'img.lit' : 'img', { src: mini(lit ? `${key}-lit` : key), alt: '', width: 48, height: 48, draggable: false });
};
export class Picker {
  private name = h('b');
  private now = h('button.now', { type: 'button', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' }, this.name);
  private list = h('div.list', { role: 'listbox', 'aria-label': 'Your mice' });
  private frame = h('div.picker', null, this.now, this.list);
  private gear = h('button.tune', { type: 'button', onclick: () => this.ears.settings() }, h('i', { html: ICON.settings }), 'Settings');
  readonly el = h('nav.tops', { 'data-ui': '' }, h('span'), this.frame, this.gear);
  private lens: Lens;
  private on = [new Spring(0, [11, 1]), new Spring(0, [11, 1])];
  private w = new Spring(0, SPREADS);
  private h_ = new Spring(HIGH, POURS);
  /** The lines, and the one whose name goes up and down between the bar and the list. */
  private rows: HTMLElement[] = [];
  /** Where each of them begins, in px; the word above those that are only here to be tried; and where all of it ends. */
  private tops: number[] = [];
  private cap: [HTMLElement, number] | null = null;
  private end = 0;
  private cur: HTMLElement | null = null;
  private way: [number, number] = [0, 0];
  private bar = { mid: 0, y: 0, w: 0 };
  private was = '';
  open = false;
  /** The one the light is on. */
  private lit: string | null = null;
  private rolled = 0;
  private closed = -1e9;
  constructor(
    private glass: Glass,
    private drips: Drips,
    private ears: Ears,
  ) {
    const { panes } = glass;
    (panes[3].is = panes[5].is = 3), (this.lens = new Lens(panes[4], 12, 0.05));
    glass.also.push(this.step);
    let down: [number, number, number] | null = null;
    this.now.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      down = [e.clientX, e.clientY, performance.now()];
      this.go(!this.open);
    });
    // The keyboard presses it without a pointer.
    this.now.addEventListener('click', (e) => !e.detail && this.go(!this.open));
    // Only a pointer that moves means something: what opens under one that rests does not.
    this.list.addEventListener('pointermove', (e) => {
      const id = (e.target as Element).closest<HTMLElement>('.one')?.dataset.id;
      if (id && (e.movementX || e.movementY)) this.light(id);
    });
    // Down, along, and up again is one way of choosing too.
    addEventListener('pointerup', (e) => {
      const at = down;
      down = null;
      if (!at || !this.open || performance.now() - at[2] < 260 || Math.hypot(e.clientX - at[0], e.clientY - at[1]) < 12) return;
      const id = (document.elementFromPoint(e.clientX, e.clientY) as Element | null)?.closest<HTMLElement>('.one')?.dataset.id;
      if (id) this.pick(id);
    });
    addEventListener('pointerdown', (e) => this.open && !this.frame.contains(e.target as Node) && (this.go(false), (this.closed = performance.now())), true);
    addEventListener('blur', () => this.go(false));
    addEventListener('keydown', (e) => this.key(e), true);
  }
  /** A press that has only closed the list means nothing else. */
  get busy() {
    return this.open || performance.now() - this.closed < 400;
  }
  /** Where one of them is, in px; as long as the list is not open, where the name is. */
  at(id: string): [number, number] {
    const r = this.open ? this.list.querySelector(`[data-id='${id}'] .pic`)?.getBoundingClientRect() : null;
    return r ? [r.left + r.width / 2, r.top + r.height / 2] : [this.bar.mid, this.bar.y + HIGH / 2];
  }
  /** The lower end of all of it when it is open, in px. */
  get low() {
    return this.bar.y + this.tall;
  }
  /** Its lower end when it is shut. */
  get foot() {
    return this.bar.y + HIGH;
  }
  private get tall() {
    return Math.min(this.end, innerHeight - this.bar.y - 12);
  }
  show(s: State, there: boolean) {
    const all = shelf(s);
    const list = all.map((m) => m.id + m.shape.key + m.battery + ones(m.id, s) + s.near.includes(m.id)).join();
    if (list !== this.was) {
      this.was = list;
      const line = (id: string, ...what: (Node | null)[]) => h('button.one', { type: 'button', role: 'option', tabindex: -1, 'data-id': id, onclick: () => this.pick(id) }, what);
      this.rows = [...all.map((m) => line(m.id, h('span.pic', null, small(m, false), small(m, true)), h('b'), charge(m, s))), line('new', h('span.pic', null, h('i', { html: ICON.plus })), h('b', null, 'Add a mouse'))];
      // Whoever sees their own mice there knows which ones are only here to be tried.
      const other = all.some((m) => ones(m.id, s)) ? all.findIndex((m) => !ones(m.id, s)) : -1;
      this.cap = other < 0 ? null : [h('p', null, 'Only to try'), PAD + other * ROW];
      this.tops = this.rows.map((_, i) => PAD + i * ROW + (this.cap && i >= other ? CAP : 0));
      this.end = this.tops[this.tops.length - 1] + ROW + PAD;
      this.list.replaceChildren(...this.rows);
      if (this.cap) this.rows[other].before(this.cap[0]);
    }
    all.forEach((m, i) => {
      const b = this.rows[i].querySelector('b')!;
      if (b.textContent !== named(m, s)) b.textContent = named(m, s);
    });
    const m = all.find((x) => x.id === s.mouse);
    this.name.textContent = m ? named(m, s) : 'Another mouse';
    this.now.replaceChildren(...[this.name, m && (m.battery !== null || s.near.includes(m.id)) ? charge(m, s) : null, h('i', { html: DOWN })].filter((x) => !!x));
    this.now.setAttribute('aria-label', `${this.name.textContent}. Choose another mouse`);
    this.head(m?.id ?? 'new');
    if (!this.open) this.mark(s.mouse);
    this.gear.classList.toggle('on', s.at === 'settings');
    this.el.classList.toggle('there', there), (this.el.inert = !there);
    for (const o of this.on) calm() ? o.jump(there ? 1 : 0) : o.go(there ? 1 : 0);
    this.measure();
    this.glass.wake();
  }
  /** This is the line whose name is at the top. */
  private head(id: string) {
    this.cur?.classList.remove('cur');
    this.cur = this.rows.find((r) => r.dataset.id === id) ?? null;
    this.cur?.classList.add('cur');
  }
  /** Where the bar is, and how far the name has to go from there. */
  measure() {
    const [a, l] = [this.now.getBoundingClientRect(), this.list.getBoundingClientRect()];
    this.bar = { mid: a.left + a.width / 2, y: a.top, w: a.width };
    const [n, b] = [this.name.getBoundingClientRect(), this.cur?.querySelector('b')];
    if (b) this.way = [n.left - l.left - b.offsetLeft, n.top - l.top - b.offsetTop];
    if (this.w.x < 1 || (calm() && !this.open)) this.w.jump(a.width);
    else this.w.go(this.open ? WIDE : a.width);
    if (this.open) this.h_.go(this.tall), (this.list.style.maxHeight = `${this.tall}px`);
  }
  go(open: boolean, quiet = false) {
    if (open === this.open) return;
    this.open = open;
    this.now.setAttribute('aria-expanded', String(open));
    (this.rolled = 0), this.frame.classList.toggle('open', open), this.frame.classList.add('moves');
    this.measure();
    this.h_.go(open ? this.tall : HIGH, open ? POURS : GATHERS), this.w.go(open ? WIDE : this.bar.w, open ? SPREADS : GATHERS);
    if (calm()) this.h_.jump(this.h_.to), this.w.jump(this.w.to);
    if (open) {
      this.mark(this.cur?.dataset.id ?? null);
      // A drop runs ahead, and the glass comes after it.
      const { mid, y } = this.bar;
      this.drips.fly(() => [mid, y + HIGH / 2], () => [mid, y + this.h_.to - 9], { ms: 210, size: 15, light: 0.9 });
      this.ears.opens();
    } else if (!quiet) this.ears.shuts();
    this.glass.wake();
  }
  private mark(id: string | null) {
    this.lit = id;
    for (const r of this.rows) r.classList.toggle('on', r.dataset.id === id), r.setAttribute('aria-selected', String(r.dataset.id === id));
    this.lens.to(this.open ? (this.rows.find((r) => r.dataset.id === id) ?? null) : null);
    this.glass.wake();
  }
  private light(id: string) {
    if (id === this.lit || !this.open) return;
    this.mark(id);
    this.ears.over(id);
  }
  /** The wheel goes through them, one with every notch. */
  roll(n: number) {
    this.rolled += n;
    const by = Math.trunc(this.rolled);
    if (!by) return;
    this.rolled -= by;
    this.next(by);
  }
  private next(by: number) {
    const i = this.rows.findIndex((r) => r.dataset.id === this.lit);
    this.light(this.rows[clamp(i + by, 0, this.rows.length - 1)].dataset.id!);
  }
  private key(e: KeyboardEvent) {
    if (!this.open) return;
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (by) this.next(by);
    else if (e.key === 'Enter' || e.key === ' ') this.lit && this.pick(this.lit);
    else if (e.key === 'Escape' || e.key === 'Tab') this.go(false);
    else return;
    e.preventDefault(), e.stopPropagation();
  }
  pick(id: string) {
    if (id === 'new') return this.go(false, true), this.ears.adds();
    const at = this.at(id);
    this.go(false, true);
    this.ears.pick(id, at);
  }

  private step = (dt: number) => {
    let busy = false;
    for (const s of [...this.on, this.w]) if ((s.step(dt), !s.still(0.02))) busy = true;
    this.h_.step(dt);
    const rests = this.h_.still(0.05);
    if (!rests) busy = true;
    const { panes } = this.glass;
    const { mid, y } = this.bar;
    const [w, high, all] = [this.w.x, this.h_.x, this.tall];
    // How far it is open
    const q = clamp((high - HIGH) / Math.max(1, all - HIGH));
    const r = mix(HIGH / 2, 20, clamp(q * 4));
    Object.assign(panes[3], { x: mid - w / 2, y, w, h: high, r, on: this.on[0].x, is: 3 * (1 - clamp(q * 5)), light: 0 });
    const g = this.gear.getBoundingClientRect();
    Object.assign(panes[5], { x: g.left, y: g.top, w: g.width, h: g.height, r: g.height / 2, on: this.on[1].x });
    const moves = this.open || q > 0.004;
    const at = this.rows.findIndex((el) => el.dataset.id === this.lit);
    const lies = (i: number) => this.tops[i] ?? PAD;
    if (moves) {
      const side = (WIDE - w) / 2;
      this.list.style.clipPath = `inset(0 ${side.toFixed(2)}px ${(all - high).toFixed(2)}px ${side.toFixed(2)}px round ${r.toFixed(2)}px)`;
      // A line is there once the glass has come so far; those that the name of the bar has to pass only once it is past them.
      const cur = this.cur ? this.rows.indexOf(this.cur) : -1;
      const name = lies(cur) + this.way[1] * (1 - q);
      this.rows.forEach((el, i) => el.style.setProperty('--p', (smooth(0, 1, (high - lies(i) - 6) / (ROW * 1.1)) * (i < cur ? smooth(0.42, 0.95, (name - lies(i)) / ROW) : 1)).toFixed(3)));
      this.cap?.[0].style.setProperty('--p', smooth(0, 1, (high - this.cap[1] - 6) / (ROW * 1.1)).toFixed(3));
      this.cur?.style.setProperty('--x', `${(this.way[0] * (1 - q)).toFixed(2)}px`), this.cur?.style.setProperty('--y', `${(this.way[1] * (1 - q)).toFixed(2)}px`);
    } else if (this.frame.classList.contains('moves')) this.frame.classList.remove('moves');
    if (this.lens.step(dt)) busy = true;
    // The lens never looks out of the glass it lies in.
    const lens = panes[4];
    const [x0, x1] = [Math.max(lens.x, mid - w / 2 + PAD), Math.min(lens.x + lens.w, mid + w / 2 - PAD)];
    (lens.x = x0), (lens.w = Math.max(0, x1 - x0)), (lens.on *= this.on[0].x * smooth(0.5, 1, (high - lies(at)) / ROW));
    return busy;
  };
}
