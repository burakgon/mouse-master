// The slab of glass that everything about the mouse stands on: its buttons and what they do, one of them and all that it could do,
// or one of the other things there are to set. It stands beside the desk, or below it where the window is narrow.
import type { Glass } from './glass/glass';
import { after, calm, run, time } from './kit/clock';
import { h } from './kit/dom';
import { clamp, mix, Spring, type Feel } from './kit/spring';
import { Seg } from './kit/seg';
import { job, ICON, WAY } from './icons';
import { Chain } from './chain';
import { ACT, doings, inRow, jobs, keysOf, nameOf, nextTo, READY, SETS, stepsOf, works, type Act, type Ready, type Set_ } from './data/acts';
import { keysId, openId } from './data/action';
import { fetches, iconOf, installed, kindOf } from './data/apps';
import { keysOf as pressed } from './data/keys';
import { records } from './data/live';
import { fits, mainWay, MOVES, type Control, type Way } from './data/mice';
import { addApp, app, apps, bound, common, control, feels, get, hostsOf, mouse, moveOf, moving, off, owns, pages, pointOf, removeApp, SAME, sameAll, set, setOf, skill, special, speed, turnApp, under, type At, type State } from './data/store';
import { say } from './host';
import { Lens } from './ui/lens';
import { menu, type Item } from './ui/menu';
import { lives, listens, setting, writes, type Row } from './ui/rows';
import type { Drips } from './drips';
import { arrives } from './voice';

export type Over = 'part' | 'act' | 'way' | 'set' | 'chip';
export interface Ears {
  /** The pointer rests on one of them, or on nothing. */
  over(what: Over | null, id: string): void;
  /** The button does this now, or the same as everywhere. */
  take(id: string): void;
  /** What it does when it is held and moved: all of it at once, or nothing. */
  takes(x: Set_ | null, from: HTMLElement): void;
  /** It does these, one after the other. `from`: they come out of that line, one by one. */
  chains(ids: string[], from?: HTMLElement): void;
  /** Somebody wants to see that. */
  plays(): void;
  /** For which app all of it counts. */
  shows(id: string): void;
  born(): void;
  /** The lines of a page; those that stand above the buttons as long as something is in the way; and what is there without any mouse. */
  rows(at: At): Row[];
  first(): Row[];
  empty(): Row[];
  /** How it feels to hold a button and move; how something turns; how fast the pointer is in an app. */
  feels(k: Control): Row[];
  turns(k: Control): Row[];
  speed(): Row[];
}
type Place = () => readonly [number, number];
const GROW: Feel = [17, 0.8];
/** What the hand does, in a word. */
export const SAYS: Record<Way, string> = { press: 'Press', up: 'Up', down: 'Down', left: 'Left', right: 'Right', roll: 'Turn' };
const isMove = (w: string) => MOVES.includes(w as Way);
const depth = (s: State) => (s.at !== 'part' ? 0 : s.many ? 3 : isMove(s.way) ? 2 : 1);
/** The line that leads to where one is. */
const leads = (s: State) => (s.many ? 'several' : isMove(s.way) ? s.way : (s.open ?? ''));
const none = (id: string | undefined) => (id ?? 'nothing') === 'nothing';
/** What it does when it is held and moved, in a word. */
const moved = (k: Control, s: State) => (moving(k, s) ? (setOf(k.id, s)?.name ?? 'Your own') : '');
/** What it does, and what else. */
export function does(k: Control, s = get()): { id: string | undefined; name: string; own: boolean; also: string } {
  const b = bound(k.id, mainWay(k), s);
  return { id: b.id, name: none(b.id) ? 'Nothing' : nameOf(b.id, s.os), own: special(k, s), also: moved(k, s) };
}
/** What has to be done first takes the place of the list, or stands above it. */
export const inTheWay = (s: State) => [s.hears, s.presses, s.rivals.length, !mouse(s).id].join();
/** It looks like the other one from now on. A line that is still on its way as a drop stays empty until that has landed. */
function dress(el: HTMLElement, to: HTMLElement) {
  const keeps = ['wait', 'come'].filter((c) => el.classList.contains(c));
  el.className = to.className;
  el.classList.add(...keeps);
}
const TICK = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path pathLength="1" d="m3.4 8.4 3.1 3.1 6.1-7"/></svg>';

export class Column {
  readonly el: HTMLElement;
  private bar = h('div.bar');
  private body = h('div.body');
  private apps: HTMLElement | null = null;
  private title: HTMLElement | null = null;
  private layer: HTMLElement | null = null;
  private x = new Spring(0, GROW);
  private y = new Spring(0, GROW);
  private w = new Spring(0, GROW);
  private h_ = new Spring(0, GROW);
  private on = new Spring(0, [12, 1]);
  /** It is made of the first drop that lands there: 0 is that drop, 1 the whole slab. */
  private grown = new Spring(1, [12, 0.86]);
  private seed: readonly [number, number] = [0, 0];
  /** The lens of the app is there: not before its row is. */
  private apps_ = new Spring(1, [14, 1]);
  /** The lens under the pointer, and the one of the app. */
  readonly row: Lens;
  private app_: Lens;
  readonly chain = new Chain({ changes: (ids) => this.ears.chains(ids), over: (id) => this.ears.over(id ? 'act' : null, id ?? '') });
  tall = false;
  private seg: Seg | null = null;
  private input: HTMLInputElement | null = null;
  private was: State = get();
  private find = '';
  private at: HTMLElement | null = null;
  private waits: () => void = () => {};
  private faded = false;
  /** So much is kept free below it, for the words that say what else there is. */
  foot = 0;
  constructor(
    private glass: Glass,
    private drips: Drips,
    private ears: Ears,
  ) {
    this.el = h('aside.col', { 'data-ui': '' }, this.bar, this.body);
    const { panes } = glass;
    panes[0].is = 0;
    this.app_ = new Lens(panes[1], 12, 0.028, () => (this.apps && this.apps.scrollWidth > this.apps.clientWidth + 1 ? this.apps : null));
    this.row = new Lens(panes[2], 11, 0.012, () => (this.at && this.body.contains(this.at) ? this.body : null));
    glass.also.push(this.step);
    this.body.addEventListener('pointermove', (e) => this.over((e.target as Element).closest<HTMLElement>('[data-over]')));
    this.body.addEventListener('pointerleave', () => this.over(null));
    this.body.addEventListener('scroll', () => this.ends(), { passive: true });
    this.el.addEventListener('focusin', (e) => (e.target as Element).matches(':focus-visible') && this.over((e.target as Element).closest<HTMLElement>('[data-over]')));
    this.el.addEventListener('pointerdown', (e) => {
      const { x, y } = e;
      Object.assign(glass.knock, { x, y, r: 0, a: 1 });
      glass.wake();
    });
  }
  /** The letters of the slab are drawn once where nobody sees them. */
  warm() {
    this.bar.replaceChildren(h('b', null, 'Warm'));
    this.el.style.cssText += ';opacity:.004;height:120px;width:400px';
  }
  /** How wide it is where it stands beside the desk. */
  private get wide() {
    return clamp(innerWidth * 0.32, 360, 420);
  }
  /** Where it stands: beside the desk, or below it. */
  private plan(): { x: number; y: number; w: number; h: number } {
    const [W, H] = [innerWidth, innerHeight];
    const gap = 14;
    const s = get();
    const w = this.tall ? W - gap * 2 : this.wide;
    const own = this.bar.offsetHeight + (this.layer?.scrollHeight ?? 0);
    const foot = this.tall ? this.foot : 0;
    const most = this.tall ? H * (s.at === 'learn' ? 0.3 : s.at === 'home' ? 0.44 : 0.47) : H - gap * 2;
    // As long as something is looked for it stays as large as it is.
    const high = Math.round(this.input ? most : Math.min(own, most));
    return { x: W - gap - w, y: this.tall ? H - gap - foot - high : this.input ? gap : Math.round((H - high) / 2), w, h: high };
  }
  /** It is not there yet, but it will be in a moment. */
  awaits = false;
  /** What is left of the window. */
  get room() {
    return this.leaves(this.exists || this.awaits);
  }
  leaves(there: boolean) {
    const [W, H] = [innerWidth, innerHeight];
    const p = this.plan();
    const foot = this.foot ? this.foot + 14 : 0;
    return this.tall ? { x: 0, y: 0, w: W, h: there ? p.y : H - foot, behind: there ? Math.min(150, p.h * 0.36) : 0 } : { x: 0, y: 0, w: there ? p.x : W, h: H - foot, behind: 0 };
  }
  fit(now = false) {
    this.tall = innerHeight > innerWidth * 0.98 || innerWidth < 900;
    this.el.classList.toggle('tall', this.tall);
    this.el.style.width = `${this.tall ? innerWidth - 28 : this.wide}px`;
    const p = this.plan();
    // As long as nobody sees it, it is where it will be. On its way out it is let go.
    if (!this.exists && this.on.x > 0.02 && !now) return;
    now ||= !this.exists;
    for (const [s, v] of [[this.x, p.x], [this.y, p.y], [this.w, p.w], [this.h_, p.h]] as const) now || calm() ? s.jump(v) : s.go(v);
    if (now) this.stands();
    this.glass.wake();
  }
  private stands() {
    this.el.style.transform = `translate3d(${this.x.x.toFixed(2)}px,${this.y.x.toFixed(2)}px,0)`;
    this.el.style.height = `${this.h_.x.toFixed(2)}px`;
  }
  /** Where the list goes on it fades, instead of being cut. */
  private ends() {
    const { body: b } = this;
    const [above, below] = [b.scrollTop, b.scrollHeight - b.clientHeight - b.scrollTop];
    b.style.setProperty('--above', `${clamp(above, 0, 26)}px`), b.style.setProperty('--below', `${clamp(below, 0, 38)}px`);
    b.classList.toggle('ends', above > 1 || below > 1);
  }
  /** There is no slab yet. It grows out of what falls down here, in px. */
  private born(at: readonly [number, number]) {
    this.fit(true);
    this.seed = at;
    calm() ? (this.on.jump(0).go(1), this.grown.jump(1)) : (this.on.jump(1), this.grown.jump(0).go(1));
    this.el.inert = false;
    this.el.classList.add('there');
    this.ears.born();
  }
  get exists() {
    return this.on.to > 0;
  }
  /** What stands in this row comes as a drop from there. Until that has landed the row is empty. */
  comes(id: string, from: Place, wait = 0, high = 0.4, left?: () => void) {
    const el = this.layer?.querySelector<HTMLElement>(`[data-id='${id}']`);
    if (!el) return;
    el.classList.add('wait');
    const to = (): [number, number] => {
      const r = el.getBoundingClientRect();
      return [r.left + 30, r.top + r.height / 2];
    };
    this.drips.fly(from, to, {
      wait, ms: 300, size: 12, light: 1.25, left,
      land: () => {
        const at = to();
        if (!this.exists) this.born(at);
        el.classList.remove('wait'), el.classList.add('come'), after(700, () => el.classList.remove('come'));
        Object.assign(this.glass.knock, { x: at[0], y: at[1], r: 0, a: 1 });
        arrives(high);
      },
    });
  }
  there(on: boolean) {
    this.on.go(on ? 1 : 0);
    this.el.inert = !on;
    this.el.classList.toggle('there', on);
    if (on && this.on.x < 0.02) this.fit(true), (this.y.x += this.tall ? 60 : 0), (this.x.x += this.tall ? 0 : 60);
    else if (!on && !calm()) this.tall ? this.y.go(this.y.x + 70) : this.x.go(this.x.x + 70);
    this.glass.wake();
  }
  private step = (dt: number) => {
    let busy = false;
    for (const s of [this.x, this.y, this.w, this.h_, this.on, this.grown, this.apps_]) {
      s.step(dt);
      if (!s.still(0.02)) busy = true;
    }
    const [x, y, w, hh] = [this.x.x, this.y.x, this.w.x, this.h_.x];
    // A drop that lands runs to both sides first, and then it rises.
    const k = this.grown.x;
    const up = clamp(k) ** 2.2;
    const [sx, sy] = this.seed;
    const all = k === 1 ? { x, y, w, h: hh } : { x: mix(sx - 12, x, k), y: mix(sy - 12, y, up), w: mix(24, w, k), h: mix(24, hh, up) };
    Object.assign(this.glass.panes[0], all, { r: 24, on: this.on.x, is: 0, light: 0 });
    this.stands();
    if (!this.h_.still(0.02) || !this.faded) (this.faded = this.h_.still(0.02)), this.ends();
    this.el.style.opacity = String(clamp(this.on.x * 1.6 - 0.6) * clamp((k - 0.5) / 0.4));
    for (const l of [this.app_, this.row]) {
      l.base = [x, y];
      if (l.step(dt)) busy = true;
      l.pane.on *= this.on.x * (l === this.app_ ? this.apps_.x : 1);
    }
    return busy;
  };

  // What is on it ---------------------------------------------------------------------------------------------------------------------
  private find_ = <T extends HTMLElement>(id: string, what = '') => this.el.querySelector<T>(`[data-id='${CSS.escape(id)}']${what}`);
  /** All lines, from the top. */
  ids = () => [...(this.layer?.querySelectorAll<HTMLElement>('.row[data-id]:not(.slot)') ?? [])].map((el) => el.dataset.id!);
  /** Where one of them is, in px. */
  place(id: string): [number, number] {
    const at = this.find_(id) ? id : id.split('|')[0];
    const r = (this.find_(at, ' > .sign') ?? this.find_(at) ?? this.el).getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  }
  /** The last thing that comes: for which app all of this counts. */
  whole() {
    this.apps_.go(1);
    this.bar.classList.remove('wait');
    this.bar.classList.add('come');
  }
  /** Shows what the window is about now. `first`: nothing was there before. `still`: it is only there, without coming from anywhere. `waits`: these lines, or all of them, come as drops, and the apps come last. */
  show(first = false, still = false, waits: boolean | string[] = false) {
    const [s, was] = [get(), this.was];
    const [a, b, order] = [under(was), under(s), pages(s)];
    // What stands further to the left in the words below comes from the left.
    const back = a === b ? depth(s) < depth(was) : b === null ? false : a === null || order.indexOf(b) < order.indexOf(a);
    const goes = !first && a === 'home' && b === 'home';
    const out = back && goes;
    const from = goes ? (out ? this.title?.querySelector('h1') : (this.layer?.querySelector(`[data-id='${CSS.escape(leads(s))}'] b`) ?? null))?.getBoundingClientRect() : null;
    const fromId = out ? leads(was) : null;
    this.was = s;
    this.over(null, true);
    this.find = '';
    const sameBar = !first && s.at === 'part' && was.at === 'part' && s.open === was.open && depth(s) === depth(was);
    const high = this.bar.offsetHeight;
    if (!sameBar) this.top(s, s.app !== was.app || s.os !== was.os || s.mouse !== was.mouse);
    else this.seg?.go(this.half(s)), this.looks(s);
    this.fill(s, still ? 'now' : sameBar ? 'swap' : back ? 'back' : 'in', s.at === 'home' && waits, high - this.bar.offsetHeight);
    this.bar.classList.remove('come'), this.bar.classList.toggle('wait', !!waits && s.at === 'home');
    this.apps_.jump(waits && s.at === 'home' ? 0 : 1);
    // One always sees where something came from.
    const to = out ? this.layer?.querySelector<HTMLElement>(`[data-id='${CSS.escape(fromId ?? '')}'] b`) : sameBar ? null : this.title?.querySelector<HTMLElement>('h1');
    this.fit(first);
    if (from?.width && to && !calm()) {
      const t = to.getBoundingClientRect();
      if (t.width) {
        // The slab is still on its way.
        const [dx, dy] = [from.left - t.left, from.top - t.top];
        const k = from.height / t.height;
        to.animate([{ transform: `translate(${dx}px,${dy}px) scale(${k})`, transformOrigin: '0 0', opacity: 1 }, { transform: 'none', transformOrigin: '0 0', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.2,.9,.24,1)', fill: 'backwards' });
      }
    }
  }
  /** Only what is written has changed. `from`: it comes out of there, drop by drop. */
  retext(from?: HTMLElement) {
    const [s, was] = [get(), this.was];
    this.was = s;
    if ((s.at === 'home' || s.at === 'part') && (s.app !== was.app || s.sets !== was.sets || s.lights !== was.lights)) this.appRow(s);
    // What is in the way comes and goes by itself, and so does an update.
    const tells = (x: State) => JSON.stringify([x.hears, x.presses, x.update?.phase, x.update?.available, x.update?.progress, x.paused, x.start]);
    if ((s.at === 'home' && inTheWay(s) !== inTheWay(was)) || (s.at === 'settings' && tells(s) !== tells(was) && !this.body.querySelector('.held, .ask'))) return void this.again();
    if (!mouse(s).id && s.at === 'home') return;
    if (s.at === 'home') (this.rows = []), this.values(this.home(s));
    else if (s.at === 'part' && s.many) this.links(s);
    else if (s.at === 'part' && s.app !== was.app) this.fill(s, 'swap'), this.fit();
    // While something is being written into a line it stays as it is.
    else if (this.body.querySelector('.act input, .act .keys')) return;
    else if (s.at === 'part') {
      const k = control(s.open);
      if (k && s.way === 'moves') {
        if ((moveOf(k.id, s).mode === 'ways') !== (moveOf(k.id, was).mode === 'ways')) this.again();
        else this.chips(k, s), this.values(this.ways(k, s), from);
      } else if (k) this.marks(s);
      else this.again();
    }
    for (const r of this.rows) {
      const el = this.find_(r.id);
      if (el) lives(el, r);
    }
    this.glass.wake();
  }
  /** The lines are others now, and everything else stays as it is. */
  again() {
    const s = get();
    const had = new Set([...(this.layer?.querySelectorAll<HTMLElement>('[data-id]') ?? [])].map((el) => el.dataset.id));
    const { scrollTop } = this.body;
    const at = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.layer [data-id]')?.dataset.id;
    this.over(null, true);
    this.fill(s, 'now');
    for (const el of this.layer!.querySelectorAll<HTMLElement>('[data-id]')) if (!had.has(el.dataset.id)) el.classList.add('news');
    this.body.scrollTop = scrollTop;
    if (at) (this.find_(at, ' button') ?? this.find_(at))?.focus({ preventScroll: true });
    this.fit();
  }
  private half = (s: State) => (s.way === 'moves' || (s.way === 'press' && !!control(s.open)?.turns) ? 1 : 0);
  /** For which app it counts stays at the top, whatever is below it. */
  private top(s: State, other: boolean) {
    const { bar } = this;
    this.seg = null;
    this.input = null;
    bar.className = `bar ${s.at}`;
    this.title?.remove(), this.chain.el.remove();
    this.title = null;
    const row = (s.at === 'home' || s.at === 'part') && s.each && s.follows && !!mouse(s).id;
    if (!row) this.apps?.parentElement?.remove(), (this.apps = null), this.app_.to(null);
    else if (!this.apps || !this.apps.isConnected) {
      this.apps = h('div.apps', { role: 'radiogroup', 'aria-label': 'For which app', onscroll: () => this.runs() });
      const plus = h('button.app.plus', { type: 'button', 'aria-label': 'Add an app', title: 'Add an app', onpointerenter: () => void installed(), onclick: (e: MouseEvent) => void this.adds(e.currentTarget as HTMLElement) }, h('i.sign', { html: ICON.plus }));
      bar.replaceChildren(h('div.which', null, this.apps, plus, h('span.space'), h('button.round.more', { type: 'button', 'aria-label': 'More about this app', onclick: (e: MouseEvent) => this.about(e.currentTarget as HTMLElement) }, h('i', { html: ICON.dots }))));
      this.appRow(s);
    } else if (other) this.appRow(s);
    if (!row && !this.title) bar.replaceChildren();
    if (s.at !== 'part') return;
    const k = control(s.open);
    const back = h('button.round.back', { type: 'button', 'aria-label': 'Back', onclick: () => this.back() }, h('i', { html: ICON.back }));
    if (k && s.many) {
      const ids = this.steps(k, s);
      this.chain.show(ids, s.os, true);
      this.title = h('div.title', null, back, h('h1', null, 'Several in a row'), h('span.space'), h('button.small.tries', { type: 'button', hidden: !ids.length, onclick: () => this.ears.plays() }, 'Try it'));
      bar.append(this.title, this.chain.el);
      return this.looks(s);
    }
    const deep = depth(s) === 2;
    const name = !k ? 'Pointer speed' : deep ? `${k.name}, ${k.turns ? (s.way === 'left' ? 'one way' : 'the other way') : SAYS[s.way as Way].toLowerCase()}` : k.name;
    const parts: (HTMLElement | null)[] = [back, h('h1', null, name), h('span.space')];
    if (k && !deep && k.ways.length > 1) {
      const all = k.turns ? (['roll', 'press'] as const) : (['press', 'moves'] as const);
      this.seg = new Seg(k.turns ? ['Turn', 'Tap'] : ['Press', 'Hold and move'], (i) => set({ way: all[i] }), this.half(s));
      parts.push(this.seg.el);
    }
    this.title = h('div.title', null, parts);
    bar.append(this.title);
    this.looks(s);
  }
  /** Where there is much to choose from, one can look for it. */
  private looks(s: State) {
    const much = s.at === 'part' && !!control(s.open) && s.way !== 'moves' && s.way !== 'roll';
    if (much === !!this.input) return void (this.input && (this.input.value = ''));
    this.title?.querySelector('.find')?.remove();
    this.input = null;
    if (!much) return;
    this.input = h<HTMLInputElement>('input', { type: 'text', placeholder: 'Search', spellcheck: false, autocomplete: 'off', 'aria-label': 'Search', oninput: () => ((this.find = this.input!.value), this.fill(get(), 'now')), onkeydown: (e: KeyboardEvent) => this.keys(e) });
    this.title!.append(h('label.find', null, h('i', { html: ICON.find }), this.input));
  }
  back() {
    const s = get();
    if (s.many) set({ many: false });
    else if (depth(s) === 2) set({ way: control(s.open)?.turns ? 'roll' : 'moves' });
    else if (s.at === 'part' || s.at === 'settings') set({ at: 'home', open: null, way: 'press' });
  }
  /** Another app gets a setup of its own. The one that was just in use comes first. */
  private async adds(from: HTMLElement) {
    const all = await installed();
    const { front } = get();
    const has = new Set(apps().flatMap((a) => a.ids).map((id) => id.toLowerCase()));
    const list = [...all.filter((a) => a.id === front?.id), ...all.filter((a) => a.id !== front?.id)].filter((a) => !has.has(a.id.toLowerCase()));
    if (!list.length && front && !has.has(front.id.toLowerCase())) list.push(front);
    menu(from, list.length ? list.map((a) => ({ label: a.name, image: iconOf([a.id], 20), run: () => this.ears.shows(addApp(a)) })) : [{ label: 'No app was found', run() {} }], 'Look for an app');
  }
  /** For which app it all counts. */
  private appRow(s: State) {
    const el = this.apps;
    if (!el) return;
    const all = apps(s);
    const is = all.map((a) => a.id + a.name).join();
    if (el.dataset.is !== is) {
      el.dataset.is = is;
      fetches(all);
      el.replaceChildren(
        ...all.map((a) => h('button.app', { type: 'button', role: 'radio', 'data-id': a.id, title: a.name, onclick: () => this.ears.shows(a.id) }, a.ids.length ? iconOf(a.ids, 22, 'sign') : h('i.sign', { html: ICON.all }), h('span', null, h('b', null, a.name)))),
      );
    }
    const k = s.at === 'part' ? control(s.open) : undefined;
    for (const b of el.querySelectorAll<HTMLElement>('.app')) {
      const id = b.dataset.id!;
      b.classList.toggle('on', id === s.app), b.setAttribute('aria-checked', String(id === s.app));
      b.classList.toggle('off', !all.find((a) => a.id === id)!.on);
      // Whoever looks at one button sees in which apps that does something of its own.
      b.classList.toggle('plain', !!k && id !== 'all' && !special(k, { ...s, app: id }));
    }
    this.app_.to(el.querySelector<HTMLElement>('.app.on'));
    this.bar.querySelector('.more')?.classList.toggle('there', s.app !== 'all');
    // It grows as wide as its name while the lens is on its way, and all of it is to be seen.
    const on = el.querySelector<HTMLElement>('.app.on');
    let left = 0.5;
    run((dt) => {
      if (on && el.scrollWidth > el.clientWidth) el.scrollLeft = clamp(el.scrollLeft, on.offsetLeft + on.offsetWidth + 24 - el.clientWidth, Math.max(0, on.offsetLeft - 24));
      this.runs();
      return (left -= dt) > 0;
    });
  }
  /** There are more apps than there is room for, so they go on at one end, or at both. */
  private runs() {
    const { apps: el } = this;
    if (!el) return;
    const more = el.scrollWidth - el.clientWidth;
    el.style.setProperty('--l', `${clamp(el.scrollLeft, 0, 22)}px`), el.style.setProperty('--r', `${clamp(more - el.scrollLeft, 0, 22)}px`);
    this.glass.wake();
  }
  /** What can be done with the setup of an app. */
  private about(from: HTMLElement) {
    const s = get();
    const a = app(s);
    if (a.id === 'all') return;
    const is = off(s);
    menu(from, [
      { label: is ? `Turn on in ${a.name}` : `Turn off in ${a.name}`, sign: ICON.power, run: () => turnApp(a.id, is) },
      ...(is || !owns(a, s) ? [] : [{ label: 'Same as everywhere', sign: ICON.undo, run: () => sameAll() }]),
      { label: `Remove ${a.name}`, sign: ICON.trash, run: () => removeApp(a.id) },
    ]);
  }
  /** What stands below the bar. `slip`: so far the bar has become lower. */
  private fill(s: State, how: 'in' | 'back' | 'swap' | 'now', waits: boolean | string[] = false, slip = 0) {
    const old = this.layer;
    this.rows = [];
    const list = this.list(s);
    const layer = (this.layer = h(`div.layer.${s.at}`, this.input ? { role: 'listbox' } : null, list));
    [...layer.querySelectorAll<HTMLElement>('.row, .set, p')].forEach((el, i) => el.style.setProperty('--i', String(Math.min(i, 18))));
    if (how !== 'now') layer.classList.add(how);
    // What comes as a drop is not there before.
    if (waits) layer.querySelectorAll<HTMLElement>('.row').forEach((el) => (waits === true || waits.includes(el.dataset.id!)) && el.classList.add('wait'));
    this.body.append(layer);
    this.body.scrollTop = 0;
    this.faded = false;
    if (old) {
      if ((how === 'now' && waits !== true) || calm()) old.remove();
      else (old.inert = true), (old.style.top = `${slip}px`), old.classList.add('old', how), after(170, () => old.remove());
    }
    const now = layer.querySelector<HTMLElement>('.now:not([data-id=nothing])');
    if (now && this.input && how !== 'now' && now.offsetTop > this.body.clientHeight * 0.6) this.body.scrollTop = now.offsetTop - 90;
  }
  /** What can be set on this page. */
  private rows: Row[] = [];
  private sets(all: Row[]) {
    this.rows.push(...all);
    return all.map(setting);
  }
  private list(s: State): (HTMLElement | null)[] {
    if (s.at === 'learn') return [];
    if (!mouse(s).id && s.at !== 'settings' && s.at !== 'news') return this.sets(this.ears.empty());
    if (s.at === 'home') return this.home(s);
    if (s.at !== 'part') return this.sets(this.ears.rows(s.at));
    const k = control(s.open);
    if (!k) return this.sets(this.ears.speed());
    if (s.many) return this.then(k, s);
    return s.way === 'moves' ? this.moves(k, s) : s.way === 'roll' ? this.dials(k, s) : this.acts(k, s.way, s);
  }
  /** The buttons of this mouse, as one would tell them: the large ones first, then what is around them. */
  parts(s: State): HTMLElement[] {
    return mouse(s).controls.map((k) => {
      const d = does(k, s);
      return this.row_({ id: k.id, name: k.name, value: d.name, sign: job(d.id, 18), also: d.also, go: () => set({ at: 'part', open: k.id, way: mainWay(k) }), over: 'part', dim: s.app !== 'all' && !d.own, fixed: k.fixed, only: d.own });
    });
  }
  private home(s: State): HTMLElement[] {
    const all = [...this.sets(this.ears.first()), ...this.parts(s)];
    // The system tells of a button only once it was pressed.
    if (mouse(s).plain && mouse(s).here && !mouse(s).controls.some((k) => k.id.startsWith('k'))) all.push(h('div.row.slot', { 'data-id': 'slot' }, h('b', null, 'Another button? Press it')));
    // How fast the pointer is everywhere has a page of its own.
    if (s.app !== 'all' && skill(s)('speed')) {
      const { dpi, own } = speed(s);
      all.push(this.row_({ id: 'speed', name: 'Pointer speed', value: dpi.toLocaleString('en'), sign: ICON.pointer, go: () => set({ at: 'part', open: 'speed', way: 'press' }), over: 'part', dim: !own, only: own }));
    }
    return all;
  }
  /** `only`: it is so only in this app. */
  private row_(r: { id: string; name: string; value: string; sign: string; also?: string; go: () => void; over: Over; dim?: boolean; fixed?: boolean; only?: boolean }): HTMLElement {
    const el = h('button.row', { type: 'button', 'data-id': r.id, 'data-over': r.over, disabled: r.fixed, onclick: r.go }, h('b', null, r.name), r.only && app().ids.length ? iconOf(app().ids, 15, 'only', `Only in ${app().name}`) : null, h('span.val', null, h('em', null, r.value)), r.also ? h('i.also', { title: `Held and moved: ${r.also}`, html: ICON.moves }) : null, h('i.sign', { html: r.sign }));
    el.classList.toggle('dim', !!r.dim);
    return el;
  }
  /** Something else was chosen, or another app: only what is different is written anew. */
  private values(next: HTMLElement[], from?: HTMLElement) {
    const { layer } = this;
    if (!layer) return;
    next = next.filter((el) => el.classList.contains('row'));
    const now = [...layer.querySelectorAll<HTMLElement>('.row[data-id]')];
    // In an app there is one line more.
    const [had, has] = [new Set(now.map((el) => el.dataset.id)), new Map(next.map((el) => [el.dataset.id!, el]))];
    for (const el of now) if (!has.has(el.dataset.id!)) el.remove();
    let last: HTMLElement | null = null;
    for (const el of next) {
      if (!had.has(el.dataset.id)) last ? last.after(el) : now[0] ? now[0].before(el) : layer.append(el), el.classList.add('news');
      last = had.has(el.dataset.id) ? now.find((x) => x.dataset.id === el.dataset.id)! : el;
    }
    if (had.size !== has.size || [...had].some((id) => !has.has(id!))) this.fit();
    const tail = (el: HTMLElement) => [el.querySelector('.val')?.textContent, el.querySelector('.also')?.getAttribute('title'), el.querySelector<HTMLElement>('.only')?.dataset.app].join();
    let i = 0;
    for (const el of now) {
      const to = has.get(el.dataset.id!);
      if (!to || to === el) continue;
      if (tail(el) === tail(to)) {
        dress(el, to);
        continue;
      }
      const wait = i++ * 34;
      const swap = () => this.swap(el, to);
      if (!from || calm()) after(wait, swap);
      else {
        const at = from.getBoundingClientRect();
        this.drips.fly(() => [at.left + at.width / 2, at.top + at.height / 2], () => this.place(el.dataset.id!), { ms: 240, wait: wait * 1.4, size: 9, light: 1.1, land: () => (swap(), arrives(0.3 + i * 0.1, 0.03)) });
      }
    }
  }
  private swap(el: HTMLElement, to: HTMLElement) {
    if (!el.isConnected) return;
    dress(el, to);
    const [a, b] = [el.querySelector('.val')!, to.querySelector('.val')!];
    if (a.textContent !== b.textContent) {
      const [was, is] = [a.lastElementChild as HTMLElement, h('em.fresh', null, b.textContent)];
      a.append(is);
      was.classList.add('gone');
      after(260, () => was.remove());
    }
    for (const q of ['.only', '.also']) {
      const [x, y] = [el.querySelector(q), to.querySelector(q)];
      if (x && y) x.replaceWith(y);
      else if (x) x.remove();
      else if (y) (q === '.only' ? a.before(y) : a.after(y));
    }
    const sign = el.querySelector<HTMLElement>('.sign')!;
    sign.innerHTML = to.querySelector('.sign')!.innerHTML;
    if (!calm()) sign.animate([{ transform: 'scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(.2,1.3,.4,1)' });
  }

  // One button ----------------------------------------------------------------------------------------------------------------------------
  /** In an app there is one thing more to choose: what it does everywhere. */
  private everywhere(k: Control, s: State): HTMLElement | null {
    if (s.app === 'all') return null;
    const all = { ...s, app: 'all' };
    const way = s.way;
    const what = way === 'moves' ? moved(k, all) || 'Nothing' : none(common(k.id, way, s)) ? 'Nothing' : nameOf(common(k.id, way, s), s.os);
    const el = h('button.row.act.same', { type: 'button', role: 'option', 'data-id': SAME, onclick: () => this.ears.take(SAME) }, h('i.sign', { html: ICON.all }), h('b', null, 'Same as everywhere'), h('kbd', null, what), h('i.tick', { html: TICK }));
    el.classList.toggle('now', this.plain(k, s));
    return el;
  }
  private plain = (k: Control, s: State) => (s.way === 'moves' ? !MOVES.some((w) => bound(k.id, w, s).own) && !feels(k.id, s) : !bound(k.id, s.way, s).own);
  /** What it does when it is held and moved: four jobs that belong together, or four of one's own, and how that feels. */
  private moves(k: Control, s: State): (HTMLElement | null)[] {
    const chips = h('div.set.chips.wide', { 'data-id': 'sets', role: 'group', 'aria-label': 'All four at once' }, h('span.many', null, [...SETS, null].map((x) => h('button.chip', { type: 'button', 'data-id': x?.id ?? 'none', 'data-over': 'set', onclick: (e: MouseEvent) => this.ears.takes(x, e.currentTarget as HTMLElement) }, h('i', { html: job(x?.sign ?? 'nothing', 17) }), h('span', null, x?.short ?? x?.name ?? 'Off')))));
    const all = [this.everywhere(k, s), chips, ...(moveOf(k.id, s).mode === 'ways' ? this.ways(k, s) : []), h('p', null, 'How it feels'), ...this.sets(this.ears.feels(k))];
    this.chips(k, s, chips);
    return all;
  }
  private chips(k: Control, s: State, el = this.find_('sets')) {
    const is = moving(k, s) ? setOf(k.id, s)?.id : 'none';
    el?.querySelectorAll<HTMLElement>('.chip').forEach((c) => (c.classList.toggle('on', c.dataset.id === is), c.setAttribute('aria-pressed', String(c.dataset.id === is))));
    if (s.app !== 'all') this.find_(SAME)?.classList.toggle('now', this.plain(k, s));
  }
  private ways(k: Control, s: State): HTMLElement[] {
    return MOVES.map((w) => {
      const b = bound(k.id, w, s);
      return this.row_({ id: w, name: SAYS[w], value: none(b.id) ? 'Nothing' : nameOf(b.id, s.os), sign: WAY[w], go: () => set({ way: w }), over: 'way', dim: none(b.id) || (s.app !== 'all' && !b.own), only: b.own });
    });
  }
  /** What it does when it is turned. */
  private dials(k: Control, s: State): (HTMLElement | null)[] {
    const now = bound(k.id, 'roll', s);
    const all = jobs(s.os, true, () => true);
    const is = now.own || s.app === 'all' ? now.id : SAME;
    const two = now.id === 'dial-two' ? (['left', 'right'] as const).map((w, i) => {
      const b = bound(k.id, w, s);
      return this.row_({ id: w, name: i ? 'The other way' : 'One way', value: none(b.id) ? 'Nothing' : nameOf(b.id, s.os), sign: WAY[w], go: () => set({ way: w }), over: 'way', dim: none(b.id) });
    }) : [];
    return [this.everywhere(k, s), ...all.map((a) => this.act(a.id, is, s)), ...(two.length ? [h('p', null, 'Two of your own'), ...two] : []), h('p', null, 'How it turns'), ...this.sets(this.ears.turns(k))];
  }
  private act(id: string, now: string | undefined, s: State, came = false): HTMLElement {
    const a = ACT.get(id.split('|')[0])!;
    const is = now ?? 'nothing';
    const on = id.includes('|') ? id === is : a.id === is.split('|')[0];
    const own = on && is.includes('|');
    const el = h('button.row.act', { type: 'button', role: 'option', 'data-id': id, 'data-over': 'act', onclick: () => this.pick(id, el) }, h('i.sign', { html: job(a.id, 18) }), h('b', null, nameOf(own ? is : id, s.os), a.asks && !own ? '…' : ''), h('kbd', null, came ? 'as it came' : own && a.id === 'several' ? `${doings(is).length} in a row` : keysOf(a, s.os)), h('i.tick', { html: TICK }));
    el.classList.toggle('now', on);
    return el;
  }
  /** Every computer it can go to is a job of its own, and so is every speed there is to choose from. */
  private each = (all: Act[], s: State) =>
    all.flatMap((a) => (a.id === 'host' ? hostsOf(s).names.flatMap((n, i) => (n ? [{ ...a, id: `host|${i + 1}` }] : [])) : a.id === 'dpi' ? [...pointOf(s).steps].sort((x, y) => x - y).map((n) => ({ ...a, id: `dpi|${n}` })) : [a]));
  /** All the others, under what they have to do with. */
  private groups(all: Act[], top: string[], is: string | undefined, s: State): HTMLElement[] {
    const out: HTMLElement[] = [];
    let group = '';
    for (const a of all) {
      if (top.includes(a.id)) continue;
      if (a.group !== group) out.push(h('p', null, (group = a.group)));
      out.push(this.act(a.id, is, s));
    }
    return out;
  }
  // Several in a row -------------------------------------------------------------------------------------------------------------------------
  private steps = (k: Control, s: State) => stepsOf(bound(k.id, s.way as Way, s).id);
  /** What could come next, and first of all what often does. */
  private then(k: Control, s: State): (HTMLElement | null)[] {
    const ids = this.steps(k, s);
    const looks = this.find.trim();
    const next = nextTo(ids, s.os);
    const all = this.each(jobs(s.os, false, skill(s), looks, next, true), s);
    if (looks) return all.length ? all.map((a) => this.act(a.id, '', s)) : [h('p.none', null, 'Nothing by that name.'), this.act('keys', '', s)];
    return [...(ids.length ? [h('p', null, 'What often comes next')] : [h('p', null, 'For example'), ...READY.map((r) => this.ready(r)), h('p', null, 'What comes first')]), ...next.map((id) => this.act(id, '', s)), ...this.groups(all, next, '', s)];
  }
  /** One that is there already, with all that it does. */
  private ready(r: Ready, wide = false): HTMLElement {
    const el = h(wide ? 'button.row.act.wide' : 'button.row.act', { type: 'button', role: 'option', 'data-id': inRow(r.ids), 'data-over': 'act', onclick: () => (this.waits(), this.twice() || this.ears.chains(r.ids, el)) }, h('b', null, r.name), h('span.signs', null, r.ids.map((id) => h('i', { html: job(id, 16) }))), h('i.tick', { html: TICK }));
    return el;
  }
  /** There is one more of them, or one less. */
  private links(s: State) {
    const k = control(s.open)!;
    const ids = this.steps(k, s);
    this.chain.show(ids, s.os);
    this.title?.querySelector<HTMLElement>('.tries')?.toggleAttribute('hidden', !ids.length);
    if (this.input) (this.input.value = ''), (this.find = '');
    this.again();
  }
  private acts(k: Control, way: Way, s: State): (HTMLElement | null)[] {
    const now = bound(k.id, way, s);
    const is = now.own || s.app === 'all' ? now.id : SAME;
    const looks = this.find.trim();
    const came = mouse(s).came[k.id]?.[way];
    const first = [...new Set([...(came && !none(came) ? [came] : []), ...fits(k.id, way, kindOf(app(s))?.fits)])];
    const all = this.each(jobs(s.os, false, skill(s), looks, first), s);
    if (looks) return all.length ? all.map((a) => this.act(a.id, is, s)) : [h('p.none', null, 'Nothing by that name.'), this.act('keys', is, s)];
    const has = now.id && !none(now.id) ? (/^(host|dpi)\|/.test(now.id) ? now.id : now.id.split('|')[0]) : null;
    const top = [...new Set([...(has && has !== came ? [has] : []), ...first.filter((id) => works(id, s.os)), 'nothing'])];
    return [this.everywhere(k, s), h('p', null, 'Suggested'), ...top.map((id) => this.act(id, is, s, id === came)), ...READY.filter((r) => way === 'press' && r.on.includes(k.id) && !stepsOf(is).length && r.ids.every((id) => id.includes('|') || works(id, s.os))).map((r) => this.ready(r, true)), ...this.groups(all, top, is, s)];
  }
  private marks(s: State) {
    const k = control(s.open);
    if (!k || s.way === 'moves') return;
    const b = bound(k.id, s.way, s);
    const id = b.own || s.app === 'all' ? (b.id ?? 'nothing') : SAME;
    const is = /^(host|dpi)\|/.test(id) || this.find_(id) ? id : id.split('|')[0];
    // Something that was only one of many before has to say what it does now.
    if (id.includes('|') && is !== id && this.find_(is)?.querySelector('b')?.textContent !== nameOf(id, s.os)) return void this.again();
    for (const el of this.layer?.querySelectorAll<HTMLElement>('.act') ?? []) el.classList.toggle('now', el.dataset.id === is);
    // Two of one's own have to be chosen, too.
    if (s.way === 'roll' && (b.id === 'dial-two') !== !!this.find_('left')) this.again();
  }
  // The pointer, and the keys -----------------------------------------------------------------------------------------------------------
  over(el: HTMLElement | null, now = false) {
    if (el === this.at) return;
    this.at = el;
    this.row.to(el && el.dataset.over !== 'set' && el.dataset.over !== 'chip' ? el : null);
    this.waits();
    const tell = () => (el ? this.ears.over(el.dataset.over as Over, el.dataset.id!) : this.ears.over(null, ''));
    if (now) tell();
    else this.waits = after(el ? 40 : 90, tell);
    this.glass.wake();
  }
  /** One of the lines is meant, because the hand has just done that. */
  shows(id: string) {
    const el = this.layer?.querySelector<HTMLElement>(`.row[data-id='${CSS.escape(id)}']`);
    if (!el) return;
    this.at = el;
    this.row.to(el), this.row.flash();
    el.scrollIntoView({ block: 'nearest' });
  }
  type(e: KeyboardEvent): boolean {
    if (!this.input || document.activeElement === this.input || e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1 || e.key === ' ') return false;
    this.input.focus({ preventScroll: true });
    return true;
  }
  private keys(e: KeyboardEvent) {
    const all = [...this.layer!.querySelectorAll<HTMLElement>('.act')];
    const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    const i = this.at ? all.indexOf(this.at) : -1;
    if (by) {
      e.preventDefault();
      const next = all[clamp(i + by, 0, all.length - 1)];
      this.over(next ?? null);
      next?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') (all[Math.max(0, i)] as HTMLButtonElement | undefined)?.click();
    else if (e.key === 'Escape' && this.input!.value) {
      e.stopPropagation();
      (this.input!.value = ''), (this.find = ''), this.fill(get(), 'now');
    }
  }
  private picked = 0;
  /** Whoever presses twice out of habit means it once: where one comes after the other there is something else below the pointer by now. */
  private twice(): boolean {
    const was = this.picked;
    this.picked = time();
    return get().many && this.picked - was < 300;
  }
  private pick(id: string, row: HTMLElement) {
    this.waits();
    if (this.twice()) return;
    const a = ACT.get(id.split('|')[0])!;
    if (!a.asks) return this.ears.take(id);
    if (a.asks === 'several') return set({ many: true });
    // It has to be told which keys, what to type, or which of many.
    if (row.querySelector('input, .keys')) return;
    const words = row.querySelector<HTMLElement>('b')!;
    const takes = (own: string) => {
      if (!own) return;
      words.textContent = nameOf(own, get().os);
      this.ears.take(own);
    };
    if (a.asks === 'keys') return listens(words, 'Press the keys', this.hears, takes);
    if (a.asks === 'open') return void this.opens(row, words, takes);
    if (a.asks === 'shortcut') return void this.shortcuts(row, takes);
    writes(words, { hint: a.asks === 'text' ? 'Type it here' : 'Command', name: a.name }, (v) => takes(v && `${a.id}|${v}`));
  }
  /** The next keys, from the window where it can tell them, and from the page everywhere else. */
  private hears = (tell: (says: string, id: string | null) => void) => {
    let on = true;
    const key = (e: KeyboardEvent) => {
      e.preventDefault(), e.stopPropagation();
      const k = pressed(e, get().os);
      if (k) tell(k.display!, keysId(k));
    };
    void records((k, only) => on && tell(k.display ?? '', only ? null : keysId(k))).then((does) => on && !does && addEventListener('keydown', key, true));
    return () => ((on = false), removeEventListener('keydown', key, true), void records(null));
  };
  /** An app, a file or a page of the web. */
  private async opens(row: HTMLElement, words: HTMLElement, takes: (id: string) => void) {
    const all = await installed();
    const page = (v: string) => (/^[a-z][a-z0-9+.-]*:/i.test(v) || v.startsWith('/') || v.startsWith('~') ? v : `https://${v}`);
    const items: Item[] = [
      { label: 'A page of the web', sign: ICON.all, run: () => writes(words, { hint: 'Its address', name: 'Address' }, (v) => takes(v && openId(page(v)))) },
      { label: 'A file or a folder', sign: ICON.find, run: () => void say({ cmd: 'pick', name: 'file' }).then((r) => takes(r.ok && r.text ? openId(r.text) : '')) },
      ...all.map((x) => ({ label: x.name, image: iconOf([x.id], 20), run: () => takes(openId(x.id)) })),
    ];
    menu(row.querySelector<HTMLElement>('.sign') ?? row, items, 'Look for an app');
  }
  private async shortcuts(row: HTMLElement, takes: (id: string) => void) {
    const r = await say({ cmd: 'shortcuts' });
    const all = r.ok && r.text ? (JSON.parse(r.text) as string[]) : [];
    menu(row.querySelector<HTMLElement>('.sign') ?? row, all.length ? all.map((x) => ({ label: x, run: () => takes(`shortcut|${x}`) })) : [{ label: 'There is none in the Shortcuts app yet', run() {} }], 'Look for a shortcut');
  }
}
