// Several things, one after the other: beads on a string. What is chosen below falls to its end, each of them can be taken to
// another place, and when the button is pressed a light hops from one to the next.
import { h } from './kit/dom';
import { calm } from './kit/clock';
import { ICON, job } from './icons';
import { isWait, nameOf, type Os } from './data/acts';
import { tick, tock } from './voice';

export interface Ears {
  /** They are others now, or in another order. */
  changes(ids: string[]): void;
  /** The pointer rests on one of them, or on none. */
  over(id: string | null): void;
}
interface Bead {
  id: string;
  el: HTMLElement;
  chip: HTMLElement;
}
/** So long a pause can be, in ms. */
const WAITS = [100, 200, 500, 1000, 2000];
const EASE = 'cubic-bezier(.2, 1.15, .4, 1)';

export class Chain {
  readonly el = h('div.chain', { role: 'group', 'aria-label': 'One after the other' });
  private next = h('span.bead.next', null, h('span.chip'));
  private beads: Bead[] = [];
  private os: Os = 'mac';
  private held: Bead | null = null;
  /** What is new comes as a drop, so it is not there before that has landed. */
  awaits = false;
  constructor(private ears: Ears) {
    // Only a hand that moves means one of them, and not a string that has moved under it.
    this.el.addEventListener('pointermove', (e) => this.held || this.over(this.beads.find((b) => b.el.contains(e.target as Node)) ?? null));
    this.el.addEventListener('pointerleave', () => this.held || this.over(null));
  }
  private under: Bead | null = null;
  private over(b: Bead | null) {
    if (b === this.under) return;
    this.under = b;
    this.ears.over(b?.id ?? null);
  }
  get ids() {
    return this.beads.map((b) => b.id);
  }
  /** These, in this order. Those that were there before go to their places from where they were. `now`: nobody has seen it yet. */
  show(ids: readonly string[], os: Os, now = false) {
    this.os = os;
    const was = this.beads;
    let a = 0;
    while (a < was.length && a < ids.length && was[a].id === ids[a]) a++;
    let b = 0;
    while (b < was.length - a && b < ids.length - a && was[was.length - 1 - b].id === ids[ids.length - 1 - b]) b++;
    const put = () => {
      const news = ids.slice(a, ids.length - b);
      // A pause that has become longer is still the same one.
      const same = !now && news.length === 1 && was.length === ids.length && isWait(news[0]) && isWait(was[a].id);
      if (same) (was[a].id = news[0]), this.writes(was[a]);
      const mid = same ? [was[a]] : news.map((id) => this.bead(id));
      for (const x of was) x.el.classList.remove('come', 'news');
      if (!now && !same) for (const x of mid) x.el.classList.add(this.awaits ? 'wait' : 'news');
      this.beads = [...was.slice(0, a), ...mid, ...was.slice(was.length - b)];
      this.next.firstElementChild!.textContent = ids.length ? 'And then?' : 'What comes first?';
      this.el.replaceChildren(...this.beads.map((x) => x.el), this.next);
    };
    if (a === ids.length && a === was.length && this.next.isConnected && !now) return;
    if (!now) return this.flows(put);
    put(), (this.el.style.height = '');
  }
  /** Something is different, and everything goes to its place from where it was. */
  private flows(f: () => void, but?: Bead) {
    const { el: me } = this;
    const high = me.offsetHeight;
    const all = () => [...this.beads.map((b) => b.el), this.next].filter((el) => el !== but?.el);
    const was = new Map(all().map((el) => [el, el.getBoundingClientRect()]));
    f();
    // Where it needs one line more it makes room for that first.
    me.style.height = '';
    const is = me.offsetHeight;
    if (high && is !== high) (me.style.height = `${high}px`), void me.offsetHeight, (me.style.height = `${is}px`);
    if (!but) me.scrollTop = me.scrollHeight;
    if (calm()) return;
    for (const el of all()) {
      const a = was.get(el);
      if (!a?.width) continue;
      for (const x of el.getAnimations()) x.cancel();
      const b = el.getBoundingClientRect();
      if (Math.abs(a.left - b.left) + Math.abs(a.top - b.top) > 0.5) el.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: 'none' }], { duration: 300, easing: EASE });
    }
  }
  private writes(b: Bead) {
    const name = nameOf(b.id, this.os);
    b.chip.replaceChildren(h('i', { html: job(b.id, 16) }), h('span', null, isWait(b.id) ? name.slice(5) : name));
    b.chip.title = isWait(b.id) ? 'Press for a longer pause' : '';
    b.chip.setAttribute('aria-label', name);
  }
  private bead(id: string): Bead {
    const chip = h('button.chip', { type: 'button', onkeydown: (e: KeyboardEvent) => this.keys(b, e), onpointerdown: (e: PointerEvent) => this.takes(b, e) });
    const less = h('button.less', { type: 'button', 'aria-label': 'Without this one', onclick: () => this.less(b) }, h('i', { html: ICON.close }));
    const el = h('span.bead', null, chip, less);
    const b: Bead = { id, el, chip };
    this.writes(b);
    return b;
  }
  private less(b: Bead) {
    tick(0.05);
    this.ears.changes(this.beads.filter((x) => x !== b).map((x) => x.id));
  }
  private longer(b: Bead) {
    const ms = WAITS.find((w) => w > +b.id.slice(5)) ?? WAITS[0];
    tick(0.05);
    this.ears.changes(this.beads.map((x) => (x === b ? `wait|${ms}` : x.id)));
    this.ears.over(`wait|${ms}`);
  }
  private keys(b: Bead, e: KeyboardEvent) {
    const i = this.beads.indexOf(b);
    const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (e.key === 'Delete' || e.key === 'Backspace') this.less(b), (this.beads[Math.min(i, this.beads.length - 1)]?.chip ?? this.el).focus();
    else if (e.key === 'Enter' && isWait(b.id)) this.longer(b);
    else if (by && e.altKey && this.beads[i + by]) this.flows(() => this.moves(b, i + by)), this.ears.changes(this.ids), b.chip.focus();
    else if (by) this.beads[i + by]?.chip.focus();
    else return;
    e.preventDefault(), e.stopPropagation();
  }
  /** The others are put on its other side, so that the hand never loses it. */
  private moves(b: Bead, to: number) {
    const from = this.beads.indexOf(b);
    if (to > from) for (const x of this.beads.slice(from + 1, to + 1)) b.el.before(x.el);
    else this.beads.slice(to, from).reduce((last, x) => (last.after(x.el), x.el), b.el);
    this.beads.splice(from, 1), this.beads.splice(to, 0, b);
  }
  /** Where the one in the hand belongs, as long as the hand is there. */
  private place(px: number, py: number, b: Bead) {
    const base = this.el.getBoundingClientRect();
    const past = ({ el }: Bead) => {
      const [l, t] = [base.left + el.offsetLeft, base.top + el.offsetTop - this.el.scrollTop];
      return py > t + el.offsetHeight + 4 || (py > t - 4 && px > l + el.offsetWidth / 2);
    };
    const rest = this.beads.filter((x) => x !== b);
    const i = rest.findIndex((x) => !past(x));
    return i < 0 ? rest.length : i;
  }
  /** The hand takes it along the string, and the others make room. */
  private takes(b: Bead, e: PointerEvent) {
    if (e.button) return;
    const { el } = b;
    const [x, y, was] = [e.clientX - el.offsetLeft, e.clientY - el.offsetTop, this.ids.join('\n')];
    const move = (m: PointerEvent) => {
      if (!this.held && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 5) return;
      if (!this.held) (this.held = b), el.classList.add('held'), tick(0.05);
      const to = this.place(m.clientX, m.clientY, b);
      if (to !== this.beads.indexOf(b)) this.flows(() => this.moves(b, to), b), tick(0.03);
      el.style.transform = `translate(${m.clientX - x - el.offsetLeft}px, ${m.clientY - y - el.offsetTop}px)`;
    };
    const up = () => {
      removeEventListener('pointermove', move), removeEventListener('pointerup', up), removeEventListener('pointercancel', up);
      if (!this.held) return void (isWait(b.id) && this.longer(b));
      const from = el.style.transform;
      (this.held = null), (el.style.transform = ''), el.classList.remove('held');
      if (!calm()) el.animate([{ transform: from }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2, 1.3, .4, 1)' });
      tock(true, 0.08);
      if (this.ids.join('\n') !== was) this.ears.changes(this.ids);
    };
    addEventListener('pointermove', move), addEventListener('pointerup', up), addEventListener('pointercancel', up);
  }
  /** The drop for this one is there: it takes the place where the next one was to come, and that goes on. */
  lands(i: number) {
    const { el } = this.beads[i] ?? {};
    if (el?.classList.contains('wait')) this.flows(() => (el.classList.remove('wait'), el.classList.add('come')));
  }
  /** This one is being done now. */
  lights(i: number) {
    this.beads.forEach((b, n) => b.el.classList.toggle('plays', n === i));
  }
  /** Where it is, or where it will be, in px. */
  at(i: number): [number, number] {
    const b = this.beads[i];
    const r = (b && !b.el.classList.contains('wait') ? b.chip : this.next.lastElementChild!).getBoundingClientRect();
    return [r.left + 20, r.top + r.height / 2];
  }
}
