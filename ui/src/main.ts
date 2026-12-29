// The window: a desk in the dark, a mouse of glass on it, one slab of glass with everything that can be chosen, and below it the
// words that say what else there is about this mouse. The pointer is the light. Whatever the hand does goes through the glass,
// and what comes out of it is written on the desk.
import './style.css';
import { after, calm } from './kit/clock';
import { h } from './kit/dom';
import { clamp, Spring } from './kit/spring';
import { Glass } from './glass/glass';
import { Stage, type Pose } from './stage';
import { Column, does, inTheWay, SAYS } from './column';
import { First } from './first';
import { Drips } from './drips';
import { Picker } from './picker';
import { Tabs, EDGE, GAP, HIGH } from './tabs';
import { Naming } from './naming';
import { Pages, takesOver, update } from './pages';
import { Osd } from './osd';
import { doings, inRow, isWait, nameOf, SETS, stepsOf } from './data/acts';
import { colours, kindOf, lightOf } from './data/apps';
import * as live from './data/live';
import { canMove, mainWay, MOVES, type Way } from './data/mice';
import { app, away, bind, bindAll, bound, canUndo, control, far, get, hostsOf, listen, looksLike, mouse, mouseOf, moveOf, moving, named, off, owns, pages, pointOf, rename, SAME, same, set, setOf, speed, takeSet, tapsOf, tune, turnApp, under, undo, wheelOf, type Page, type State } from './data/store';
import { demo, say as ask } from './host';
import { Hand } from './hand';
import { Desk } from './desk';
import { job } from './icons';
import * as S from './glass/shapes';
import { arrives, done, drip, ready, tick, tock } from './voice';
import type { Tap } from './data/taps';

const canvas = h<HTMLCanvasElement>('canvas', { 'aria-hidden': 'true' });
const glass = new Glass(canvas);
ready();
const stage = new Stage(glass);
const drips = new Drips(glass);
const desk = new Desk(glass);
const osd = new Osd(glass);
const root = document.documentElement;
root.dataset.os = get().os;

// What stands on the desk besides the glass: hardly anything.
const lights = h('div.lights', { 'aria-hidden': 'true' }, h('u'), h('u'), h('u'));
const shuts = h('div.shuts', { 'aria-hidden': 'true' }, ['M4 8h8', 'M5.2 4h5.6A1.2 1.2 0 0 1 12 5.2v5.6a1.2 1.2 0 0 1-1.2 1.2H5.2A1.2 1.2 0 0 1 4 10.8V5.2A1.2 1.2 0 0 1 5.2 4Z', 'm4.5 4.5 7 7M11.5 4.5l-7 7'].map((d) => h('u', { html: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>` })));
const hint = h('p.hint');
const word = h('p.word', { 'aria-live': 'polite' });
stage.wrote = (text) => (word.textContent = text);
// Without light everything has edges instead.
glass.dims = () => root.classList.add('flat');
if (glass.blind) glass.dims();
// The system has taken away what it is drawn with. Everything that counts is with the agent.
canvas.addEventListener('webglcontextlost', () => location.reload());

// Which way the word came --------------------------------------------------------------------------------------------------------------
type From = { at: string | readonly [number, number]; a: number } | { out: string | null; a: number; first?: number; last?: number; back?: boolean };
let from: From | null = null;
/** What comes out when the hand does this. As long as that is nothing, what the hand did. */
function tells(part: string, way: Way, s: State): string {
  const { id } = bound(part, way, s);
  return (id ?? 'nothing') === 'nothing' ? (way === 'press' || way === 'roll' ? 'Nothing' : SAYS[way]) : nameOf(id, s.os);
}
const MOVE = 'Hold and move';
/** What is written as long as nothing else is meant. */
function resting(s = get()): string {
  const m = mouse(s);
  const dpi = (n: number) => (m.dpi.step ? n.toLocaleString('en') : `${Math.round(n / 10)}%`);
  if (s.at === 'learn') return first.says;
  if (naming.writing) return stage.word;
  if (s.at === 'news') return s.version;
  if (!m.id && s.at !== 'settings') return 'No mouse here';
  if (s.at === 'part') {
    const k = control(s.open);
    if (!k) return dpi(speed(s).dpi);
    if (s.way === 'moves') return moving(k, s) ? (setOf(k.id, s)?.name ?? MOVE) : MOVE;
    const row = doings(bound(k.id, s.way, s).id).length;
    if (s.many && row !== 1) return row ? `${row} in a row` : 'In a row';
    return tells(k.id, s.way, s);
  }
  if (s.at === 'scrolling') return desk.says();
  if (s.at === 'pointer') return dpi(pointOf(s).dpi);
  if (s.at === 'computers') return hostsOf(s).names[hostsOf(s).at];
  if (s.at === 'haptics') return tapsOf(s).on ? 'Haptics' : 'Quiet';
  if (s.at === 'about') return m.battery === null ? named(m, s) : `${m.battery}%`;
  if (s.at === 'settings') return s.paused ? 'Off' : 'Mouse Master';
  return s.app === 'all' ? named(m, s) : app(s).name;
}
const pose = (s = get()): Pose => (picker.open ? { kind: 'alone' } : s.at === 'part' && control(s.open) ? { kind: 'part', part: s.open } : s.at === 'settings' || s.at === 'news' || s.at === 'pointer' || s.at === 'part' ? { kind: 'far' } : { kind: 'whole', foot: hints(s) ? 32 : 0 });
/** Which part of the mouse the window is about, if it is about one. */
const part = (s = get()) => (s.at === 'part' ? (control(s.open, s) ? s.open : null) : s.at === 'scrolling' ? 'wheel' : s.at === 'haptics' && control('pad', s) ? 'pad' : null);
/** What the pointer rests on, in the column or on the glass. */
let meant: string | null = null;
function shine() {
  const open = part();
  const names = glass.coming.names;
  glass.lit.forEach((l, i) => l.go(names[i] && names[i] === meant ? 0.7 : names[i] === open ? 0.5 : 0));
  glass.wake();
}
const say = (text: string) => {
  const f = from;
  from = null;
  // As long as one thing comes after the other nothing else is said.
  if (hops.length) return;
  if (f && 'out' in f) stage.tell(text, f.out, f.a, f);
  else stage.say(text, f?.at ?? null, f?.a ?? 1);
};

/** So long a drop is on its way into the glass, in seconds; and how bright the word is. */
const [GOES, BOLD] = [0.25, 1.15];
/** Of a mouse that is not here now there is only a glimmer. */
const bolds = (id = get().mouse) => (far(id) ? 0.55 : BOLD);
/** A drop falls into a part of the glass, and what is written next bursts out of there. */
function into(at: [number, number], id: string) {
  drips.fly(() => at, () => first.spot(id), { ms: GOES * 1000, light: 1.5, land: () => (dip(id), glass.bold.jump(2.4).go(bolds())) });
  from = { out: id, a: 1.5, first: GOES, last: 0.15 };
}
/** The chosen set falls apart into its four jobs, and they come out of there. */
let pours: HTMLElement | null = null;
const column = new Column(glass, drips, {
  born: () => place(),
  over(what, id) {
    const s = get();
    if (what) stops();
    if (what === 'part') {
      const k = control(id);
      mean(k ? id : null);
      if (!onDesk) stage.rest(k ? id : null);
      say(k ? does(k).name : resting({ ...s, at: 'part', open: 'speed' }));
    } else if (what === 'act') say(nameOf(id, s.os) || resting());
    else if (what === 'way') {
      say(tells(s.open!, id as Way, s));
      thrown(id as Way, 0.5);
    } else if (what === 'set') say(SETS.find((x) => x.id === id)?.name ?? 'Off');
    else if (what === null) mean(null), !onDesk && stage.rest(part()), say(resting());
  },
  take(id) {
    const s = get();
    if (!s.open || !control(s.open)) return;
    if (s.many) return adds(id);
    // It goes out of the list and into the button, and that says what it is now.
    into(column.place(id), s.open);
    if (id === SAME) same(s.open, s.way === 'moves' ? MOVES : [s.way], s.way);
    else bind(s.open, { [s.way]: id }, s.way);
    column.row.flash();
    done();
    say(resting());
  },
  takes(x, el) {
    const s = get();
    if (!s.open) return;
    const r = el.getBoundingClientRect();
    into([r.left + r.width / 2, r.top + r.height / 2], s.open);
    pours = el;
    takeSet(s.open, x);
    pours = null;
    done();
    // The light goes round once, as the hand will.
    if (x?.mode === 'ways') (['up', 'right', 'down', 'left'] as const).forEach((w, i) => after(520 + i * 130, () => thrown(w, 0.5)));
    say(resting());
  },
  chains(ids, el) {
    // Where each of them is in the line, before that is gone.
    const signs = el && [...el.querySelectorAll<HTMLElement>('.signs i')].map((i) => ({ i, at: middle(i) }));
    links(ids, !!signs);
    if (signs) plays(get().open!, ids, signs);
    else done(), say(resting());
  },
  plays: () => plays(get().open!, rowOf(get().open!, get().way as Way)),
  shows(id) {
    const s = get();
    if (id === s.app) return;
    // Its colour falls into the glass.
    const light = lightOf(app({ ...s, app: id })) ?? [1, 1, 1];
    const sign = column.place(id);
    drips.fly(() => sign, () => first.spot(null), { ms: GOES * 1000, size: 12, light: 1.7, hue: light });
    from = { out: part(s), a: 1.3, first: GOES, last: 0.15 };
    tick(0.05);
    set({ app: id });
  },
  rows: (at) => lines.rows(at),
  first: () => lines.first(),
  empty: () => lines.empty(),
  feels: (k) => lines.feels(k),
  turns: (k) => lines.turns(k),
  speed: () => lines.speed(),
});
const middle = (el: Element): [number, number] => {
  const r = el.getBoundingClientRect();
  return [r.left + r.width / 2, r.top + r.height / 2];
};
// Several things, one after the other -----------------------------------------------------------------------------------------------------
/** What is still to come of them. */
let hops: (() => void)[] = [];
const stops = () => {
  if (!hops.length) return;
  hops.splice(0).forEach((f) => f());
  column.chain.lights(-1);
};
const rowOf = (k: string, way: Way) => stepsOf(bound(k, way).id);
/** The button does these now, and nobody says anything about it yet. `waits`: the new ones come as drops. */
function links(ids: string[], waits: boolean) {
  const s = get();
  stops();
  (column.chain.awaits = waits), (hops = [() => {}]);
  bind(s.open!, { [s.way]: ids.length ? inRow(ids) : 'nothing' }, s.way);
  (column.chain.awaits = false), (hops = []);
}
/** A drop has become a bead of the string. */
function lands(i: number) {
  column.chain.lands(i);
  const [x, y] = column.chain.at(i);
  Object.assign(glass.knock, { x, y, r: 0, a: 1 }), glass.wake();
}
/** One more falls to the end of the string, and from there into the button. */
function adds(id: string) {
  const s = get();
  const k = s.open!;
  const at = column.place(id);
  const ids = [...rowOf(k, s.way as Way), id === 'wait' ? 'wait|200' : id];
  const i = ids.length - 1;
  links(ids, true);
  drips.fly(() => at, () => column.chain.at(i), { ms: 240, light: 1.4, land: () => (lands(i), arrives(i / 5), into(column.chain.at(i), k), say(nameOf(ids[i], s.os))) });
}
/** What a button does one after the other is seen like that too: a light hops from one to the next, and each of them comes out of the button. `falls`: they come from there, one by one. */
function plays(k: string, ids: string[], falls?: { i: HTMLElement; at: readonly [number, number] }[]) {
  stops();
  from = null;
  const { chain } = column;
  const each = clamp(2700 / ids.length, 430, 640);
  const seen = get().many;
  let t = falls ? 240 : 0;
  ids.forEach((id, i) => {
    const at = t;
    // Where there is no string to be seen they go into the button at once.
    if (falls) hops.push(after(at - 230, () => {
      const { i: sign, at: from } = falls[i];
      drips.fly(() => from, () => (seen ? chain.at(i) : first.spot(k)), { ms: 230, size: 10, light: 1.4, land: () => seen && lands(i) });
      if (!calm()) sign.animate([{ transform: 'scale(1.35)', color: '#fff' }, { transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    }));
    else if (i && seen) hops.push(after(at - 200, () => drips.fly(() => chain.at(i - 1), () => chain.at(i), { ms: 200, size: 7, bow: -18, light: 1.3 })));
    hops.push(after(at, () => {
      chain.lights(i);
      stage.tell(isWait(id) ? '…' : nameOf(id, get().os), k, isWait(id) ? 0.6 : 1.2, { first: 0.07, last: 0.12 });
      if (!isWait(id)) dip(k), arrives(i / 5);
    }));
    t += isWait(id) ? clamp(+id.slice(5), 320, 1000) : each;
  });
  hops.push(after(t + 260, () => ((hops = []), chain.lights(-1), say(resting()))));
}
const lines = new Pages({
  again: () => column.again(),
  rolls: () => desk.demo(),
  dots: () => desk.dots(),
  goes,
  taps,
  names: () => names(),
  likes(look, el) {
    if (el.classList.contains('on')) return;
    const r = el.getBoundingClientRect();
    drips.fly(() => [r.left + r.width / 2, r.top + r.height / 2], () => first.spot(null), { ms: 230, size: 12, light: 1.5, land: () => glass.flare(2.6) });
    tick(0.05), after(120, () => looksLike(look));
  },
  shows: display,
});
/** Where one was before the settings. */
let last: Page = 'home';
const picker = new Picker(glass, drips, {
  // Everything else makes room: there are only the names, and the glass that shows whose they are.
  opens() {
    if (first.makes) hurries();
    mean(null);
    column.there(false);
    glass.bold.go(0, [16, 1]);
    tick(0.05);
    around(get());
    place();
    stage.rest();
  },
  shuts: returns,
  over(id) {
    glass.power.go(far(id) ? 0.34 : 1);
    glass.take(mouseOf(id)!.shape, true, 0.3, 1.1);
    glass.flare(1.6);
    tick(0.03);
    place();
  },
  pick,
  settings() {
    const s = get();
    if (s.at === 'settings') return tabs.go(last);
    last = under(s) ?? last;
    set({ at: 'settings', open: null, way: 'press' });
  },
});
const tabs = new Tabs(glass, drips, (to) => {
  tabs.flash();
  if (get().at === to) return;
  tick(0.05);
  set({ at: to, open: null, way: 'press' });
});
const SWAYS = glass.sways;
/** The pointer rests on the name. */
let onName = false;
let called = '';
const naming = new Naming(stage, {
  asks: () => names(),
  over(on) {
    onName = on;
    if (!naming.writing) glass.bold.go(on ? 1.5 : bolds(), [16, 1]);
    around(get());
  },
  // What is written is its name at once, everywhere.
  writes(text, x, y) {
    const m = mouse();
    stage.types(text.trim() ? text : m.name);
    glass.bold.go(text.trim() ? 1.3 : 0.42, [22, 1]);
    // The pen is the lamp.
    glass.hold(x, y + 40), glass.hit(0, 12, 0.35);
    set({ calls: text.trim() });
  },
  ends(text) {
    const m = mouse();
    if (text === null) set({ calls: null });
    else rename(text === m.name ? '' : text);
    glass.bold.go(bolds(), [9, 1]), (glass.sways = SWAYS);
    // It goes into the glass once, and is its own from now on.
    if (text !== null && text !== (called || m.name)) done(), (from = { out: null, a: 1.5, first: 0.16, last: 0.2 }), (stage.word = '');
    if (!onDesk) stage.rest(part());
    around(get()), say(resting()), place();
  },
});
/** Somebody gives it another name. */
function names() {
  const m = mouse();
  called = get().sets[m.id]?.title ?? '';
  onName = false;
  // As long as somebody writes it stays where it is, whatever the lamp does.
  glass.sways = 0;
  mean(null), tick(0.05);
  if (get().app !== 'all') set({ app: 'all' });
  naming.begin(named(m));
  around(get()), place();
}
const stand = h('main.stage', null, canvas, word, lights, shuts, hint, naming.el, picker.el);
document.getElementById('app')!.append(stand, column.el, tabs.el, osd.el);
const first = new First(glass, stage, column, drips, (meets) => {
  // The words that say what else there is are the last drop.
  if (meets) tabs.born(() => first.spot(null), get());
  around(get());
  asked(meets ? 1100 : 300);
});
/** What somebody has asked to see while the two were still meeting. */
let later: string | null = null;
function asked(ms: number) {
  const name = later;
  later = null;
  if (name) after(ms, () => ears.shows(name));
}
/** Whoever goes on before the list is done does not wait for the rest of it, and no longer wants to see what was asked for before. */
const hurries = () => (first.stop(), (later = null));

function mean(id: string | null) {
  if (id === meant) return;
  meant = id;
  shine();
}
/** A button goes down and comes up again, though nobody pressed it. */
function dip(id: string) {
  press(id);
  after(110, () => lift(id));
}
function press(id: string, a = 1.15) {
  const i = glass.coming.names.indexOf(id);
  if (i > 0) glass.down[i].go(2.6, [70, 0.85]);
  const p = glass.coming.spot.get(id);
  if (p) glass.hit(p[0], p[1], a);
  glass.wake();
}
function lift(id: string) {
  const i = glass.coming.names.indexOf(id);
  if (i > 0) glass.down[i].go(0, [30, 0.34]);
  glass.wake();
}
/** The light goes where the hand went. */
function thrown(way: Way, by = 1) {
  const [x, y] = { left: [-1, 0], right: [1, 0], up: [0, 1.1], down: [0, -1.1], roll: [0, -0.7], press: [0, 0] }[way];
  if (x || y) glass.light.throw(x * 1500 * by, y * 1500 * by), glass.wake();
}
/** Everything is as it was before the list was opened. */
function returns() {
  glass.take(mouse().shape, true, 0.3, 1.1);
  glass.bold.go(bolds(), [9, 1]);
  column.there(true);
  place();
  around(get());
  shine();
}
/** This mouse: a drop falls from its name into the glass, that flares up and says who it is, and out of its buttons falls what they do. */
function pick(id: string, at = picker.at(id)) {
  const s = get();
  if (id === s.mouse && s.at !== 'learn') return returns();
  const all = s.mice.map((m) => m.id);
  drips.fly(() => at, () => first.spot(null), { ms: 270, size: 13, light: 1.6 });
  from = { out: null, a: 1.4, first: 0.29, last: 0.2, back: all.indexOf(id) < all.indexOf(s.mouse) };
  // What was written before has gone out, and does not come back.
  if (glass.bold.to < 0.1) after(230, () => picker.open || glass.bold.go(bolds(id), [22, 1]));
  else glass.bold.go(bolds(id), [9, 1]);
  tick(0.05);
  first.brings(() => set({ mouse: id, at: 'home', open: null, way: 'press', app: 'all', met: true }), 370);
}
function turn(d: number) {
  const all = get().mice.map((m) => m.id);
  if (all.length > 1) pick(all[(all.indexOf(get().mouse) + d + all.length) % all.length]);
}

// What only some mice can do ------------------------------------------------------------------------------------------------------------
/** The mouse goes to another computer, and its light goes with it. */
function goes(n: number, line: HTMLElement) {
  const { at, names } = hostsOf();
  if (n === at || away()) return;
  const r = (column.el.querySelector(`[data-id='host-${n}'] .num`) ?? line).getBoundingClientRect();
  const there: [number, number] = [r.left + r.width / 2, r.top + r.height / 2];
  // All of it leaves the glass.
  glass.flare(3.4);
  drips.fly(() => first.spot(null), () => there, { ms: 380, size: 15, light: 2.2, land: () => (done(), Object.assign(glass.knock, { x: there[0], y: there[1], r: 0, a: 1.4 })) });
  from = { at: [0, 0], a: 1.5 };
  live.goes(get().mouse, n);
  say(names[n]);
  after(340, () => column.again());
}
let beats: (() => void)[] = [];
/** The mouse taps the hand like this. What the hand would feel the glass shows. */
function taps(x: Tap) {
  const { on, force } = tapsOf();
  if (!on) return;
  beats.splice(0).forEach((f) => f());
  void ask({ cmd: 'play-haptic', device: get().mouse, name: x.id });
  stage.say(x.name);
  const hard = [0.42, 0.66, 0.86, 1.1][force];
  const id = part();
  const [px, py] = (id && glass.coming.spot.get(id)) || [0, 0];
  beats = x.beats.map(([ms, a], i) => after(70 + ms, () => {
    const by = a * hard;
    const side = i % 2 ? -1 : 1;
    glass.hit(px, py, 3.2 * by);
    stage.wave(id ?? [0, 0], 1.5 * by);
    glass.flare(1 + 1.9 * by);
    if (!calm()) (glass.px.v += side * 70 * by), (glass.lean.v += side * 1.1 * by), (glass.nod.v += 0.7 * by), glass.light.throw(side * 700 * by, 260 * by);
    tock(side < 0, 0.16 * by);
  }));
  beats.push(after(x.beats[x.beats.length - 1][0] + 1500, () => get().at === 'haptics' && !meant && say(resting())));
}
/** What the computer shows for a moment when a button changes something about the mouse. */
function display(what = get().at === 'scrolling' ? 'wheel' : 'speed') {
  const s = get();
  if (!s.screen) return;
  const { min, max, step } = mouse(s).dpi;
  if (what === 'wheel') return osd.show(job('wheel-mode-toggle'), wheelOf(s).free ? 'Free wheel' : 'In clicks');
  if (!step) return osd.show(job('scroll-direction-toggle'), 'Scrolling turned round');
  const { dpi } = pointOf(s);
  osd.show(job('dpi-cycle'), `${dpi.toLocaleString('en')} dpi`, clamp(Math.log(dpi / min) / Math.log(max / min)));
}

// Something is different now --------------------------------------------------------------------------------------------------------------
function place(now = false) {
  const [W, H] = [innerWidth, innerHeight];
  if (glass.w !== W || glass.h !== H) glass.resize(W, H);
  column.foot = get().at === 'learn' || (!mouse().id && under()) ? 0 : HIGH + GAP;
  column.fit(now);
  // What stands at the top and at the bottom stays where it is while the list is open.
  const { room } = column;
  const top = column.leaves(true);
  stand.style.setProperty('--w', `${picker.open ? top.w : room.w}px`);
  stand.style.setProperty('--h', `${picker.open ? top.h : room.h}px`);
  picker.measure();
  tabs.place(top.w / 2, H - (column.tall ? EDGE : EDGE + 4), now);
  naming.place();
  const { y, em } = stage.box();
  Object.assign(word.style, { top: `${(y - em * 0.6).toFixed(1)}px`, fontSize: `${em.toFixed(2)}px` });
  osd.place(room.w / 2, picker.foot + 12);
  const low = picker.low + 6;
  stage.look(pose(), picker.open ? { x: 0, y: low, w: top.w, h: H - low, behind: 0 } : room, now);
  desk.place(room);
  root.classList.toggle('tall', column.tall);
}
interface Hint { text: string; does?: string; run?(): void }
/** What there is to say about it, and what can be done at once. */
function hints(s: State): Hint | null {
  if (s.at === 'learn' || picker.open) return null;
  if (s.lost) return { text: 'Mouse Master is starting' };
  const m = mouse(s);
  if (naming.writing) return { text: 'Write its name, and press Enter' };
  if (onName) return { text: 'Press to give it another name' };
  const is = update(s);
  if (is && s.update?.phase === 'ready' && s.at !== 'settings') return { text: is.says, does: 'Restart', run: takesOver };
  if (!m.id) return null;
  if (s.paused) return s.at === 'settings' ? null : { text: 'Mouse Master is off', does: 'Turn on', run: () => tune({ paused: false }) };
  // What the system has to be asked for stands in the list of the buttons, and in the settings.
  if (!s.hears || !s.presses) return s.at === 'home' || s.at === 'settings' || s.at === 'news' ? null : { text: `${s.os === 'mac' ? 'macOS' : 'The system'} does not let Mouse Master ${s.hears ? 'press keys' : 'hear your mouse'} yet`, does: 'Allow', run: () => set({ at: 'home', open: null, way: 'press' }) };
  if (away(s)) return { text: s.at === 'computers' ? 'The button under the mouse brings it back' : `Your mouse is with ${hostsOf(s).names[hostsOf(s).at] || 'another computer'}` };
  if (s.at !== 'home') return null;
  if (far(s.mouse, s)) return { text: `${named(m, s)} is not here now. What you choose waits for it` };
  if (s.news && s.app === 'all') return { text: `This is Mouse Master ${s.version}`, does: 'What is new', run: () => set({ at: 'news' }) };
  if (s.app === 'all') return s.knows ? null : { text: 'Press a button to change what it does' };
  const a = app(s);
  if (off(s)) return { text: `Turned off in ${a.name}`, does: 'Turn on', run: () => turnApp(a.id, true) };
  const n = owns(a, s);
  if (n) return { text: `${n === 1 ? 'One button does' : `${n} buttons do`} something else in ${a.name}` };
  return { text: `In ${a.name} everything is as everywhere`, ...(suits(s) ? { does: 'Set it up for me', run: sets } : null) };
}
/** What would suit the buttons of this mouse in the app that the window is about. */
function suits(s = get()) {
  const all = kindOf(app(s))?.binds ?? {};
  const has = Object.entries(all).flatMap(([id, ways]) => {
    const k = control(id, s);
    // Only what would be another thing than now.
    const can = k ? Object.entries(ways).filter(([way, does]) => k.ways.includes(way as Way) && !k.fixed && bound(id, way as Way, s).id !== does) : [];
    return can.length ? [[id, Object.fromEntries(can)] as const] : [];
  });
  return has.length ? Object.fromEntries(has) : null;
}
/** The app is set up in one go: a drop falls into each of these buttons. */
function sets() {
  const all = suits();
  if (!all) return;
  const from = middle(hint);
  done();
  Object.keys(all).forEach((id, i) => after(i * 90, () => drips.fly(() => from, () => first.spot(id), { ms: 260, size: 11, light: 1.6, hue: tintOf(get()), land: () => (dip(id), arrives(i / 5)) })));
  after(250, () => bindAll(all));
}
/** The glass has light in it as long as it is here, and Mouse Master is on. */
const alive = (s: State) => !s.paused && !s.lost && s.hears && !away(s) && !far(s.mouse, s);
/** There is hardly anything left in it, and what there is glows like embers. */
const EMBER: [number, number, number] = [1.25, 0.5, 0.24];
const low = (s: State) => (mouse(s).battery ?? 100) <= s.lowAt && !mouse(s).charging;
const tintOf = (s: State): [number, number, number] => (s.at === 'about' && low(s) ? EMBER : under(s) === 'home' && s.app !== 'all' && !off(s) ? lightOf(app(s)) : null) ?? [1, 1, 1];
let tint = '1,1,1';
let hinted = '';
function around(s: State) {
  // Until the two have met there is nothing to choose from.
  picker.show(s, s.met);
  tabs.show(s, s.met && s.at !== 'learn' && !picker.open && !first.meets && (!!mouse(s).id || !under(s)));
  const now = hints(s);
  const is = now ? now.text + (now.does ?? '') : '';
  if (now && is !== hinted) {
    hint.replaceChildren(h('span', null, now.text), ...(now.does ? [h('button.small', { type: 'button', onclick: () => now.run?.() }, now.does)] : []));
    hint.classList.remove('news'), void hint.offsetWidth, hint.classList.add('news');
  }
  hinted = is;
  hint.classList.toggle('on', !!is);
  // Its name can be written anew wherever it stands on the desk.
  naming.show(!picker.open && !first.makes && s.met && !!mouse(s).id && ((s.at === 'home' && s.app === 'all') || (s.at === 'about' && mouse(s).battery === null)));
  if (first.meets) return;
  glass.power.go(alive(s) ? 1 : 0.34), glass.spark.go(alive(s) ? 0.9 : 0);
  const { battery } = mouse(s);
  glass.fills(s.at === 'about' && battery !== null && !picker.open ? battery / 100 : null, low(s) ? [2.4, 0.5, 0.14] : [1, 1, 1], alive(s) ? 1 : 0.3);
}
const has = (s: State) => mouse(s).controls.map((k) => k.id).join();
listen((s, was) => {
  const moved = s.at !== was.at || s.open !== was.open || s.way !== was.way || s.many !== was.many;
  root.dataset.os = s.os;
  const [m, w] = [mouse(s), mouse(was)];
  // Another one; the same one that looks like another one now; or one that has shown one button more.
  const turned = m.id !== w.id;
  const looks = !turned && m.shape.key !== w.shape.key;
  const more = !turned && has(s) !== has(was);
  const other = turned || looks || more;
  if (moved || other || s.app !== was.app) stops();
  // Where only a button is added the glass does not have to become a drop first.
  if (other) glass.take(m.shape, true, glass.coming.shape.outline === m.shape.outline ? 0.22 : 1), mean(null);
  // While a list is being made much is told that has nothing to do with it. Only what makes another one of it ends that before its time.
  const anew = moved || other || s.os !== was.os || s.follows !== was.follows;
  if (s.at !== 'learn' && first.makes && !first.goes && (anew || s.app !== was.app || inTheWay(s) !== inTheWay(was))) moved ? hurries() : (first.stop(), asked(300));
  // Another page comes out of the glass, and the light has the colour of what it is about.
  const [a, b] = [under(was), under(s)];
  if (a !== b && s.at !== 'learn' && was.at !== 'learn') from ??= { out: part(s), a: 1.2, first: 0.09, last: 0.15, back: !!a && !!b && pages(s).indexOf(b) < pages(s).indexOf(a) };
  if (tintOf(s).join() !== tint) {
    tint = tintOf(s).join();
    glass.tint(tintOf(s)), (from ??= { out: part(s), a: 1.1, first: 0.1, last: 0.15 });
  }
  if (alive(s) !== alive(was)) {
    from ??= { out: null, a: 1.1, first: 0.1, last: 0.15 };
    if (!turned) glass.bold.go(bolds(), [7, 1]);
    // It is switched on: the light comes back into its glass.
    if (alive(s) && !turned && m.here !== w.here) (from.a = 1.5), (stage.word = ''), glass.flare(3.4), glass.hit(0, 0, 2.4), drip(0.07);
  }
  if (anew) {
    meant = null;
    if (!first.makes) column.there(true);
    if (looks && !moved) column.retext();
    else column.show(false, first.makes || (more && !moved));
    place();
    if (s.at !== was.at || s.open !== was.open) desk.about(s.at === 'part' && s.open === 'speed' ? 'pointer' : s.at);
    shine();
    if (!onDesk) stage.rest(part(s));
  } else {
    column.retext(pours ?? undefined);
    if (hints(s)?.text !== hints(was)?.text) place();
  }
  around(s);
  say(resting(s));
  // Whoever has opened the page has seen it.
  if (s.at === 'news' && was.at !== 'news' && s.news) seen = s.news;
  if (s.at !== 'news' && was.at === 'news' && seen) (seen = ''), void live.does({ cmd: 'seen-news' });
});
let seen = '';
// The colour of an app comes with its picture.
colours.news = () => set({ lights: get().lights + 1 });

// The hand ----------------------------------------------------------------------------------------------------------------------------------
/** Is the pointer over the desk? Then it is the lamp. */
let onDesk = false;
/** Is it over the window at all? */
let inside = false;
addEventListener('blur', () => (inside = false));
let idle: () => void = () => {};
const drift = new Spring(0, [2, 1]);
let phase = 0;
glass.also.push((dt) => {
  // A desk at rest: the light goes on by itself for a while, very slowly.
  drift.step(dt);
  if (drift.x < 0.002 && !drift.to) return false;
  phase += dt * drift.x;
  if (!onDesk) (glass.lampX.v += Math.cos(phase * 0.8) * 14 * dt * drift.x), (glass.lampY.v += Math.sin(phase * 0.55) * 14 * dt * drift.x);
  return true;
});
function awake() {
  idle();
  drift.go(0);
}
// The first time that something new lies under the pointer, Chromium on a Mac asks the system for its keys and waits a tenth of
// a second for the answer. So that is not at the first press, but as soon as the pointer comes in.
addEventListener('pointermove', () => {
  const u = h('u');
  stand.append(u);
  setTimeout(() => u.remove(), 300);
}, { once: true });
function moves(e: PointerEvent) {
  const t = e.target as Element | null;
  const slab = !!t?.closest?.('.col, .menu, .list, .tabs');
  inside = true;
  glass.hand.x = e.clientX;
  glass.hand.y = e.clientY;
  glass.hand.on.go(1);
  awake();
  if (slab) {
    if (onDesk) (onDesk = false), stage.rest(meant ?? part());
    glass.wake();
    return;
  }
  onDesk = true;
  stage.hold(e.clientX, e.clientY);
  carries(e.movementX, e.movementY);
  if (get().at !== 'home' || hand.held || picker.open) return;
  const id = t?.closest('button') ? null : glass.touched(e.clientX, e.clientY);
  const row = id ? column.el.querySelector<HTMLElement>(`.row[data-id='${id}']`) : null;
  if (id !== meant) column.over(row);
}
/** The glass is light enough for the hand to take it along a little. */
function carries(x: number, y: number) {
  if (calm()) return;
  const [dx, dy] = [clamp(x, -60, 60), clamp(y, -60, 60)];
  glass.px.v += dx * 0.7, (glass.py.v -= dy * 0.7);
  glass.lean.v += dx * 0.0052, (glass.nod.v += dy * 0.0042);
}
addEventListener('pointermove', moves, { passive: true });
document.addEventListener('pointerleave', () => {
  glass.hand.on.go(0);
  inside = false;
  onDesk = false;
  column.over(null);
  stage.rest(part());
});
/** The real button tells the window that it is there. */
let spoke = 0;
const hand = new Hand(stand, {
  which: (n) => (picker.busy || get().at === 'learn' ? null : (mouse().controls.find((k) => k.sees === n)?.id ?? null)),
  under: (x, y) => (get().at === 'learn' || picker.busy ? null : glass.touched(x, y)),
  down(h_) {
    if (get().at === 'learn' || !control(h_.control)) return;
    press(h_.control);
    tock(false, 0.12);
  },
  did(h_, did) {
    const s = get();
    const k = control(h_.control);
    if (s.at === 'learn' || did === 'roll' || !k) return;
    if (k.fixed) {
      // The desk was pressed: a wave, and what is open closes.
      if (h_.by === 'hand' && s.at === 'part') return ((from = { at: glass.ground(glass.hand.x, glass.hand.y), a: 0.9 }), column.back());
      stage.tell('Click', k.id, 1.2);
      const now = ++spoke;
      return void after(1100, () => now === spoke && !meant && say(resting()));
    }
    const push = MOVES.includes(did as Way) && canMove(k) ? (did as Way) : null;
    // A wheel that is pressed, and not turned.
    const way = push || (did === 'hold' && canMove(k)) ? 'moves' : h_.told && k.turns ? 'press' : mainWay(k);
    if (!s.knows) set({ knows: true });
    const here = s.at === 'part' && s.open === k.id;
    from = { out: k.id, a: did === 'press' ? 1.4 : 1, back: push === 'left' };
    // Whoever is choosing for one direction and pushes another one goes on with that one.
    const speaks = (w: Way) => (rowOf(k.id, w).length ? plays(k.id, rowOf(k.id, w)) : say(tells(k.id, w, get())));
    if (here && push && MOVES.includes(s.way as Way)) return push === s.way ? speaks(push) : set({ way: push });
    if (!here || s.way !== way) set({ at: 'part', open: k.id, way });
    from ??= { out: k.id, a: 1, back: push === 'left' };
    if (push && moveOf(k.id).mode === 'ways') column.shows(push), speaks(push), thrown(push, 0.6);
    else way !== 'moves' && rowOf(k.id, way).length ? speaks(way) : say(resting());
  },
  up(h_) {
    lift(h_.control);
    tock(true, 0.1);
  },
  moved() {},
  // The pointer stands still, but the lamp and the glass go with the hand.
  pulls(dx, dy) {
    awake(), carries(dx, dy);
    const { hand: at } = glass;
    (at.x = clamp(at.x + dx, 0, innerWidth)), (at.y = clamp(at.y + dy, 0, innerHeight));
    onDesk ? stage.hold(at.x, at.y) : glass.light.throw(dx * 26, dy * -26);
    glass.wake();
  },
  roll(n, side, h_, whole, target) {
    const s = get();
    if (picker.open) return picker.roll(n), true;
    if (target?.closest('.menu')) return false;
    const list = target?.closest('.body');
    // The hand moves the page like this, and not with the wheel.
    if (h_?.told) return !list;
    const apps = target?.closest('.apps');
    if (!h_ && apps && apps.scrollWidth > apps.clientWidth + 1) return (apps.scrollLeft += n * 38), true;
    if (!h_ && list && list.scrollHeight > list.clientHeight + 2) return void column.over(null), false;
    glass.roll.go(glass.roll.to + n * (whole ? 0.42 : 0.3), whole ? [30, 0.6] : [60, 1]);
    if (s.at === 'scrolling') desk.roll(n, whole);
    else if (!calm()) glass.light.throw(side ? -n * 260 : 0, side ? 0 : n * 210);
    if (whole) tick(0.035);
    glass.wake();
    return true;
  },
});

// The keys ----------------------------------------------------------------------------------------------------------------------------------
addEventListener('keydown', (e) => {
  const s = get();
  const [writing, command] = [e.target instanceof HTMLInputElement, e.metaKey || e.ctrlKey];
  if (e.key === 'Escape' && !e.defaultPrevented) {
    if (s.at === 'learn') return;
    if (s.at === 'part') column.back();
    else if (s.at === 'news') picker.ears.settings();
    else if (s.at !== 'home') tabs.go(s.at === 'settings' ? last : 'home');
  } else if (command && e.key.toLowerCase() === 'z' && canUndo(e.shiftKey) && !writing) {
    e.preventDefault();
    const u = undo(e.shiftKey);
    if (u) (from = { out: u.k, a: 1.2 }), dip(u.k), say(resting());
  } else if (/^[1-6]$/.test(e.key) && !writing && s.at !== 'learn' && !picker.open && (command || s.at !== 'part') && pages(s)[+e.key - 1]) {
    e.preventDefault();
    tabs.go(pages(s)[+e.key - 1]);
  } else if (s.at === 'home' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !(e.target as Element).closest?.('.col, .tabs')) turn(e.key === 'ArrowLeft' ? -1 : 1);
  else if (s.at === 'part' && !writing) column.type(e);
});

glass.came = () => (place(), shine());
// It begins ----------------------------------------------------------------------------------------------------------------------------------
addEventListener('resize', () => place(true));
/** The light goes on, and writes what stood there without it. */
function dawns() {
  root.classList.replace('dark', 'dawn');
  after(900, () => root.classList.remove('dawn'));
  glass.power.jump(0).go(1, [5, 1]);
  glass.light.gather(0, 0, 24);
  stage.again();
}
async function begins() {
  // The agent says at once which mice there are. If it is only starting itself nobody waits in front of nothing, and the first word of all
  // needs nobody else.
  const learns = get().at === 'learn';
  const answered = live.begin();
  const soon = await Promise.race([answered, new Promise<null>((f) => setTimeout(f, learns ? 60 : 900, null))]);
  if (soon === null && !learns) set({ lost: true }, true);
  const s = get();
  const drop = S.own([]);
  const formed = glass.mould.open(learns ? drop : mouse(s).shape).then(() => (glass.take(learns ? drop : mouse().shape, false), place(true)));
  void glass.mould.open(learns ? mouse(s).shape : drop);
  const light = glass.wakes(formed);
  column.warm();
  await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
  column.fit(true);
  if (!learns) column.there(true), column.show(true);
  place(true);
  glass.tint(tintOf(s)), (tint = tintOf(s).join());
  around(s);
  desk.about(s.at);
  stage.rest();
  // Everything comes at once, together with the light. Only where that takes the system longer, which can be seconds the very first time,
  // nobody waits for it: whatever can be read and pressed is there, with edges of its own, and then the light goes on.
  await Promise.race([light, new Promise((f) => setTimeout(f, 450 - performance.now()))]);
  if (glass.asleep) root.classList.add('dark'), void light.then(dawns);
  glass.light.gather(0, 0, 24);
  learns ? (word.textContent = first.says) : say(resting(s));
  // What it is to show may be the answer to that.
  live.follow(ears);
  void ask({ cmd: 'ready' });
  // Two only meet once, and they do it in the light.
  if (learns) await Promise.race([light, new Promise((f) => setTimeout(f, 6000))]), first.begin(), place(true);
  Object.assign(window, { ready: 1 });
  // It has answered while the glass was made.
  if (soon === null) void answered.then(() => live.asks());
  // The others are made while nobody waits for them.
  await new Promise((f) => setTimeout(f, s.met ? 300 : 1200));
  for (const m of get().mice) await glass.mould.open(m.shape);
}

// What the agent tells ------------------------------------------------------------------------------------------------------------------
/** Is somebody here? What a hand does elsewhere is none of its business. */
const heeds = () => !document.hidden && (inside || document.hasFocus()) && !picker.busy;
const ears: live.Ears = {
  mice(was) {
    const s = get();
    if (s.at === 'about') column.again();
    if (s.at === 'learn' || picker.open || naming.writing) return;
    // Another one is connected while the window is open: it comes by itself, with its name.
    const news = s.mice.find((m) => m.here && !was.some((w) => w.id === m.id && w.here));
    const own = mouse(s);
    if (news && news.id !== s.mouse && was.length && (!own.here || !was.some((w) => w.id === news.id))) void glass.mould.open(news.shape).then(() => mouseOf(news.id) && pick(news.id));
  },
  button(of, id, on) {
    const s = get();
    if (!on) return hand.told(id, false);
    if (!heeds() || s.at === 'learn') return;
    // Whoever has another of their mice in the hand and presses something means that one.
    if (of !== s.mouse) return void (s.at !== 'part' && !naming.writing && pick(of));
    if (control(id)) hand.told(id, true);
  },
  pulls: (x, y) => hand.pulls(x, y),
  // What was changed on the mouse itself is so here too, and is shown. A wheel that is spun lets go by itself.
  turned(what) {
    display(what);
    if (['scrolling', 'pointer'].includes(get().at)) column.again();
  },
  ends: () => hand.held?.told && hand.release(true),
  shows(name) {
    if (get().at === 'learn' || first.meets) return void (later = name);
    if (picker.open) picker.go(false);
    if (name === 'settings' || name === 'news') set({ at: name, open: null, way: 'press' });
    else if (mouseOf(name)) name === get().mouse ? tabs.go('home') : pick(name);
  },
  sight(on) {
    if (!on) hand.release(true), glass.hand.on.go(0), (inside = false);
  },
};
// The empty top of the window is where one takes hold of it.
if (!demo && get().os === 'mac') {
  const top = (e: MouseEvent) => e.button === 0 && e.clientY < 52 && !(e.target as Element).closest?.('button, a, input, [data-ui]');
  addEventListener('mousedown', (e) => top(e) && void ask({ cmd: e.detail === 2 ? 'zoom' : 'drag' }), true);
}
root.classList.toggle('example', demo);
void begins();
Object.assign(window, { naming, glass, stage, column, get, set, turn, first, hand, desk, picker, drips, pick, tabs, osd });
