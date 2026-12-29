// What can be set: a switch, a way with something on it that can be moved, one of a few, or a line that only tells something.
import { h } from '../kit/dom';
import { clamp } from '../kit/spring';
import { Seg } from '../kit/seg';
import { ICON } from '../icons';

export interface Chip {
  id: string;
  name: string;
  sign?: string;
  /** It is only a picture, and this is what is on it. */
  picture?: string;
  /** It can be taken away. */
  less?(): void;
}
export interface Row {
  id: string;
  title: string;
  sub?: string;
  /** It only says what comes after it. */
  head?: boolean;
  /** It is as wide as all of the slab. */
  wide?: boolean;
  /** What it is just now, at the end of the line. */
  says?: string | (() => string);
  /** It can be written anew. */
  pen?: boolean;
  flip?: { on: boolean; set(on: boolean): void };
  /** `mark`: where it was in the beginning. It holds on to that a little. */
  slide?: { value: number; stops?: number; mark?: number; says(v: number): string; set(v: number, last: boolean): void };
  pick?: { all: string[]; at: number; set(i: number): void };
  /** `at`: the one it is now. `more`: what one can add just now, if there is anything. */
  chips?: { all: Chip[]; at?(): string; set(id: string, el: HTMLElement): void; more?: { name(): string; add(): void } };
  /** It leads somewhere, or does something. `el`: the line itself. */
  go?(el: HTMLElement): void;
  /** Just now it makes no difference. */
  idle?(): boolean;
  /** Before it does it, it asks. */
  asks?: { title: string; yes: string; no: string };
  /** One of the computers: which one, and whether the mouse is with it. */
  host?: { n: number; on: boolean; empty: boolean; rename?(name: string): void };
  /** Something that can be done about it, at the end of the line. */
  does?: { name: string; run(el: HTMLElement): void; strong?: boolean };
  /** A picture that tells something, what it shows, and how large it is. */
  art?: { src: string; alt: string; width: number; height: number };
  /** What is new, point by point. */
  points?: string[];
  /** Who has made all of this. */
  maker?: { sign: string; run(): void };
}
const GOES = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6.2 3.6 10.6 8l-4.4 4.4"/></svg>';
/** Something is written into this line. `end` gets nothing if somebody thinks better of it. */
export function writes(into: HTMLElement, o: { value?: string; hint: string; name: string }, end: (v: string) => void) {
  const was = [...into.childNodes];
  const input = h<HTMLInputElement>('input', { type: 'text', spellcheck: false, autocomplete: 'off', placeholder: o.hint, value: o.value ?? '', 'aria-label': o.name });
  into.replaceChildren(input);
  input.focus({ preventScroll: true }), input.select();
  let over = false;
  const out = (v: string) => {
    if (over) return;
    over = true;
    into.replaceChildren(...was);
    end(v.trim());
  };
  input.addEventListener('blur', () => out(o.value !== undefined ? input.value : ''));
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') out(input.value);
    else if (e.key === 'Escape') out('');
  });
}
/** The keys that are pressed next are written into this line. `hears` tells them, and says how to stop that. */
export function listens(into: HTMLElement, hint: string, hears: (tell: (says: string, id: string | null) => void) => () => void, end: (id: string) => void) {
  const was = [...into.childNodes];
  const says = h('em.keys', { tabindex: -1 }, hint);
  into.replaceChildren(says);
  says.focus({ preventScroll: true });
  let over = false;
  const out = (id: string) => {
    if (over) return;
    over = true;
    stop(), removeEventListener('pointerdown', away, true);
    into.replaceChildren(...was);
    end(id);
  };
  const away = () => out('');
  const stop = hears((text, id) => (id === null ? (says.textContent = text || hint) : out(id)));
  addEventListener('pointerdown', away, true);
}
/** What is different about a line as soon as something else is. */
export function lives(el: HTMLElement, r: Row) {
  if (r.idle) el.classList.toggle('idle', r.idle());
  if (typeof r.says === 'function') el.querySelector('.value')!.textContent = r.says();
  const { at, more } = r.chips ?? {};
  if (at) for (const c of el.querySelectorAll<HTMLElement>('.chip[data-id]')) c.classList.toggle('on', c.dataset.id === at()), c.setAttribute('aria-pressed', String(c.dataset.id === at()));
  const plus = more && el.querySelector<HTMLElement>('.plus');
  if (!plus) return;
  const name = more.name();
  plus.classList.toggle('out', !name), ((plus as HTMLButtonElement).disabled = !name);
  if (name) plus.lastElementChild!.textContent = name;
}
export function setting(r: Row): HTMLElement {
  const el = made(r);
  lives(el, r);
  if (r.wide) el.classList.add('wide');
  return el;
}
function made(r: Row): HTMLElement {
  if (r.head) return h('p', { 'data-id': r.id }, r.title);
  if (r.art) return h('div.art', { 'data-id': r.id }, h('img', { ...r.art, draggable: false }), r.title ? h('b', null, r.title) : null, r.sub ? h('small', null, r.sub) : null);
  if (r.points) return h('div.points', { 'data-id': r.id }, r.title ? h('h2', null, r.title, r.sub ? h('small', null, r.sub) : null) : null, r.points.map((x) => h(x.startsWith('#') ? 'b' : 'span', null, x.replace(/^#/, ''))));
  if (r.maker) return h('button.set.maker', { type: 'button', 'data-id': r.id, onclick: () => r.maker!.run() }, h('img', { src: r.maker.sign, alt: '', width: 40, height: 40, draggable: false }), h('span.words', null, h('b', null, r.title), h('small', null, r.sub)));
  const words = h('span.words', null, h('b', null, r.title), r.sub ? h('small', null, r.sub) : null);
  if (r.flip) {
    const el = h('button.set', { type: 'button', role: 'switch', 'data-id': r.id, 'aria-checked': String(r.flip.on), onclick: () => { r.flip!.on = !r.flip!.on; el.setAttribute('aria-checked', String(r.flip!.on)); r.flip!.set(r.flip!.on); } }, words, h('span.switch', null, h('u')));
    return el;
  }
  if (r.host) return host(r);
  if (r.chips) return chips(r);
  if (r.pick) {
    const seg = new Seg(r.pick.all, (i) => r.pick!.set(i), r.pick.at).el;
    // Where there are more than two of them they have a line of their own.
    return h(r.pick.all.length > 2 ? 'div.set.stacked' : 'div.set', { 'data-id': r.id }, words, seg);
  }
  if (r.slide) return slides(r, r.slide);
  if (r.does) { const el = h('div.set', { 'data-id': r.id }, words, h(r.does.strong ? 'button.small.strong' : 'button.small', { type: 'button', onclick: () => r.does!.run(el) }, r.does.name)); return el; }
  const now = typeof r.says === 'function' ? r.says() : r.says;
  if (!r.go) return h('div.set.fact', { 'data-id': r.id }, words, h('span.value', null, now ?? ''));
  const el = h(r.pen ? 'button.set.fact' : 'button.set', { type: 'button', 'data-id': r.id, onclick: () => (r.asks ? ask(el, r) : r.go!(el)) }, words, now !== undefined ? h('span.value', null, now) : h('i.goes', { html: GOES }), r.pen ? h('i.pens', { html: ICON.pen }) : null);
  return el;
}
/** The line itself asks once more, and nothing comes in front of anything. */
function ask(el: HTMLElement, r: Row) {
  const { title, yes, no } = r.asks!;
  const shut = () => (q.remove(), (el.hidden = false), removeEventListener('pointerdown', away, true));
  const away = (e: PointerEvent) => !q.contains(e.target as Node) && shut();
  const q = h('div.set.ask', { 'data-id': r.id, onkeydown: (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), shut(), el.focus({ preventScroll: true })) }, h('span.words', null, h('b', null, title)), h('span.both', null, h('button.small', { type: 'button', onclick: shut }, no), h('button.small.strong', { type: 'button', onclick: () => (shut(), r.go!(el)) }, yes)));
  if (el.classList.contains('wide')) q.classList.add('wide');
  (el.hidden = true), el.after(q);
  q.querySelector<HTMLElement>('.strong')!.focus({ preventScroll: true });
  addEventListener('pointerdown', away, true);
}
function host(r: Row): HTMLElement {
  const { n, on, empty, rename } = r.host!;
  const name = h('b', null, r.title);
  const el = h('div.set.host', { 'data-id': r.id }, h('button.whole', { type: 'button', disabled: on || empty || !r.go, 'aria-label': on ? `${r.title}, here now` : `Go to ${r.title}`, onclick: () => (r.asks ? ask(el, r) : r.go?.(el)) }), h('i.num', null, String(n)), h('span.words', null, name, r.sub ? h('small', null, r.sub) : null), empty || !rename ? null : h('button.round.pen', { type: 'button', 'aria-label': `Another name for ${r.title}`, onclick: () => writes(name, { value: r.title, hint: 'Name', name: 'Name' }, (v) => v && v !== r.title && rename(v)) }, h('i', { html: ICON.pen })));
  el.classList.toggle('on', on), el.classList.toggle('empty', empty);
  return el;
}
function chips(r: Row): HTMLElement {
  const { all, set, more } = r.chips!;
  const chip = (c: Chip) => {
    if (c.picture) return h('button.chip.look', { type: 'button', 'data-id': c.id, title: c.name, 'aria-label': c.name, onclick: (e: MouseEvent) => set(c.id, e.currentTarget as HTMLElement) }, h('img', { src: c.picture, alt: '', width: 48, height: 48, draggable: false }));
    const el = h('button.chip', { type: 'button', 'data-id': c.id, 'data-over': 'chip', onclick: () => set(c.id, el) }, c.sign ? h('i', { html: c.sign }) : null, h('span', null, c.name));
    return c.less ? h('span.pair', null, el, h('button.less', { type: 'button', 'aria-label': `Without ${c.name}`, onclick: () => c.less!() }, h('i', { html: ICON.close }))) : el;
  };
  return h(all[0]?.picture ? 'div.set.chips.alike' : 'div.set.chips', { 'data-id': r.id, role: 'group', 'aria-label': r.title }, r.title ? h('span.words', null, h('b', null, r.title), r.sub ? h('small', null, r.sub) : null) : null, h('span.many', null, all.map(chip), more ? h('button.chip.plus', { type: 'button', onclick: () => more.add() }, h('i', { html: ICON.plus }), h('span')) : null));
}
function slides(r: Row, s: NonNullable<Row['slide']>): HTMLElement {
  const says = h('span.value', null, s.says(s.value));
  const bar = h('span.track', null, s.stops && s.stops < 14 ? Array.from({ length: s.stops }, (_, k) => h('u', { style: { left: `${(k / (s.stops! - 1)) * 100}%` } })) : null, h('span.fill'), s.mark !== undefined && !s.stops ? h('u.mark', { style: { left: `${s.mark * 100}%` } }) : null, h('span.knob'));
  const el = h('div.set.slides', { 'data-id': r.id, role: 'slider', tabindex: 0, 'aria-label': r.title, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('span.top', null, h('b', null, r.title), says), bar, r.sub ? h('small', null, r.sub) : null);
  const put = (v: number, last: boolean, tell = true) => {
    v = clamp(v);
    if (s.mark !== undefined && !s.stops && Math.abs(v - s.mark) < 0.014) v = s.mark;
    const k = s.stops ? Math.round(v * (s.stops - 1)) / (s.stops - 1) : v;
    const other = k !== s.value;
    s.value = k;
    el.style.setProperty('--at', String(k));
    says.textContent = s.says(k);
    el.setAttribute('aria-valuenow', String(Math.round(k * 100)));
    el.setAttribute('aria-valuetext', s.says(k));
    if (tell && (other || last)) s.set(k, last);
  };
  put(s.value, false, false);
  const at = (e: PointerEvent) => { const b = bar.getBoundingClientRect(); return (e.clientX - b.left) / b.width; };
  el.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    el.setPointerCapture(e.pointerId);
    el.classList.add('held');
    put(at(e), false);
    const move = (m: PointerEvent) => put(at(m), false);
    const up = () => (el.removeEventListener('pointermove', move), el.classList.remove('held'), put(s.value, true));
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up, { once: true });
    el.addEventListener('pointercancel', up, { once: true });
  });
  el.addEventListener('keydown', (e) => {
    const by = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
    if (!by) return;
    e.preventDefault(), e.stopPropagation();
    put(s.value + by * (s.stops ? 1 / (s.stops - 1) : 0.02), true);
  });
  return el;
}
