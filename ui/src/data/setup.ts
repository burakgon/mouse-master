// How a mouse is set. The agent keeps that as one large object, with a few kinds of actions in it; the window wants to know of
// each button what it does with every way a hand can go. Here one becomes the other, and nothing else is ever touched.
import type { Action, AppProfile, Bindings, DeviceConfig, Gestures, Thumbwheel } from '../../../contract/types';
import { actionOf, jobOf } from './action';
import { MOVES, type Binds, type Mouse, type Way } from './mice';

/** How it feels to hold a button down and move. */
export interface Move { mode: 'ways' | 'page' | 'zoom'; speed: number; drag: boolean; far: number; late: boolean; tall: boolean; wide: boolean }
/** One button, or one wheel for the thumb: what it does, how it feels, and how fast it turns. */
export interface Knob { binds: Binds; move: Move; speed: number }
/** Something about one that is to be different. `null`: as it is everywhere. */
export interface Other { binds?: Partial<Record<Way, string | null>>; move?: Partial<Move> | null; speed?: number }
export const CALM: Move = { mode: 'ways', speed: 1, drag: false, far: 7, late: false, tall: false, wide: false };

/** What goes both ways with one turn: what it does one way, and the other, and after how many degrees. */
const DIALS: Record<string, [left: string, right: string, each: number]> = {
  'dial-steps': ['zoom-out', 'zoom-in', 15], 'dial-volume': ['volume-down', 'volume-up', 15], 'dial-brightness': ['brightness-down', 'brightness-up', 15], 'dial-tabs': ['previous-tab', 'next-tab', 25],
  'dial-spaces': ['space-left', 'space-right', 40], 'dial-undo': ['undo', 'redo', 20], 'dial-tracks': ['previous-track', 'next-track', 40], 'dial-two': ['', '', 20],
};
const TIDY = (v: number) => Math.round(v * 100) / 100;
function moveOf(g: Gestures): Move {
  const mode = g.mode === 'pan' ? 'page' : g.mode === 'zoom' ? 'zoom' : 'ways';
  return { mode, speed: (mode === 'zoom' ? g.zoomSpeed : g.panSpeed) ?? 1, drag: !!g.panInvert, far: Math.round(g.thresholdMM ?? CALM.far), late: g.trigger === 'release', tall: !!g.repeatVertical, wide: !!g.repeatHorizontal };
}
function dialOf(t: Thumbwheel): Pick<Knob, 'binds' | 'speed'> {
  if (t.type === 'scroll' || t.type === 'zoom') return { binds: { roll: t.type === 'scroll' ? 'dial-side' : 'dial-zoom' }, speed: t.speed ?? 1 };
  if (t.type !== 'actions') return { binds: { roll: 'dial-native' }, speed: 1 };
  const [left, right] = [jobOf(t.left) ?? 'nothing', jobOf(t.right) ?? 'nothing'];
  const roll = Object.keys(DIALS).find((id) => DIALS[id][0] === left && DIALS[id][1] === right) ?? 'dial-two';
  return { binds: { roll, ...(roll === 'dial-two' ? { left, right } : null) }, speed: TIDY(DIALS[roll][2] / (t.stepDegrees || DIALS[roll][2])) };
}
/** What stands there for one of them, or nothing. `under`: what counts as long as nothing does. */
function read(b: Bindings | undefined, m: Mouse, k: string, under: Knob): Knob | null {
  if (k === 'thumb') {
    const [t, tap] = [b?.thumbwheel, b?.thumbwheelTap];
    if (!t && !tap) return null;
    const dial = t ? dialOf(t) : under;
    return { ...under, speed: dial.speed, binds: { ...dial.binds, press: tap ? (jobOf(tap) ?? 'nothing') : under.binds.press } };
  }
  const a = b?.buttons?.[m.keys[k]];
  if (!a) return null;
  const press = jobOf(a) ?? m.came[k]?.press ?? 'nothing';
  const quiet = { up: 'nothing', down: 'nothing', left: 'nothing', right: 'nothing' };
  if (a.type !== 'gestures') return { binds: { press, ...quiet }, move: CALM, speed: 1 };
  return { binds: { press, ...Object.fromEntries(MOVES.map((w) => [w, jobOf(a[w as 'up']) ?? 'nothing'])) }, move: moveOf(a), speed: 1 };
}
const quiet = (m: Mouse, k: string): Knob => ({ binds: { ...(k === 'thumb' ? null : { up: 'nothing', down: 'nothing', left: 'nothing', right: 'nothing' }), ...m.came[k] }, move: CALM, speed: 1 });

export interface Setup {
  /** What each of them does everywhere, with everything that nobody has set. */
  all: Record<string, Knob>;
  /** And what is set for an app, by the id of its profile: only those that have something there. */
  apps: Record<string, Record<string, Knob>>;
}
const kept = new WeakMap<DeviceConfig, { of: Mouse; is: Setup }>();
const FRESH: DeviceConfig = { settings: {}, bindings: { buttons: {} }, profiles: [] };
export function setup(m: Mouse, c: DeviceConfig = FRESH): Setup {
  const had = kept.get(c);
  if (had?.of === m) return had.is;
  const ids = m.controls.filter((k) => !k.fixed).map((k) => k.id);
  const all = Object.fromEntries(ids.map((k) => { const q = quiet(m, k); return [k, read(c.bindings, m, k, q) ?? q]; }));
  const apps = Object.fromEntries(c.profiles.map((p) => [p.id, Object.fromEntries(ids.flatMap((k) => { const is = read(p.bindings, m, k, all[k]); return is ? [[k, is]] : []; }))]));
  kept.set(c, { of: m, is: { all, apps } });
  return { all, apps };
}

// And back -------------------------------------------------------------------------------------------------------------------------------
const none = (id: string | undefined) => (id ?? 'nothing') === 'nothing';
/** These two click whether anybody hears them or not, and most quickly if nobody does. */
const CLICKS = ['right', 'middle'];
function buttonOf(m: Mouse, k: string, { binds, move }: Knob, slow: number, was?: Action): Action {
  if (move.mode === 'ways' && MOVES.every((w) => none(binds[w]))) return binds.press === m.came[k]?.press && CLICKS.includes(m.keys[k]) ? { type: 'default' } : actionOf(binds.press, slow);
  const to = (w: Way) => actionOf(binds[w] ?? 'nothing', slow);
  return {
    ...(was?.type === 'gestures' ? was : null), type: 'gestures', mode: move.mode === 'page' ? 'pan' : move.mode === 'zoom' ? 'zoom' : 'directional', up: to('up'), down: to('down'), left: to('left'), right: to('right'), click: to('press'),
    thresholdMM: move.far, trigger: move.late ? 'release' : 'move', repeatVertical: move.tall, repeatHorizontal: move.wide, panInvert: move.drag, ...(move.mode === 'zoom' ? { zoomSpeed: move.speed } : { panSpeed: move.speed }),
  };
}
function wheelOf({ binds, speed }: Knob, slow: number): Thumbwheel {
  const { roll = 'dial-native', left, right } = binds;
  if (roll === 'dial-side' || roll === 'dial-zoom') return { type: roll === 'dial-side' ? 'scroll' : 'zoom', speed };
  const d = DIALS[roll];
  return d ? { type: 'actions', left: actionOf(d[0] || left || 'nothing', slow), right: actionOf(d[1] || right || 'nothing', slow), stepDegrees: TIDY(d[2] / speed) } : { type: 'native' };
}
/** Is one part of it the same? A wheel turns, and it can be tapped: these are two. */
const alike = (a: Knob, b: Knob, k: string, tap = false) =>
  k !== 'thumb' ? ['press', ...MOVES].every((w) => a.binds[w as Way] === b.binds[w as Way]) && JSON.stringify(a.move) === JSON.stringify(b.move)
    : tap ? a.binds.press === b.binds.press : a.speed === b.speed && ['roll', 'left', 'right'].every((w) => a.binds[w as Way] === b.binds[w as Way]);
/** It stands there now. `all`: what it does everywhere, if this is about an app: what is the same there is not written down once more. */
function put(b: Bindings, m: Mouse, k: string, is: Knob, slow: number, all?: Knob): Bindings {
  const same = (tap = false) => !!all && alike(is, all, k, tap);
  if (k === 'thumb') {
    const { thumbwheel: _, thumbwheelTap: __, ...rest } = b;
    const taps = (all ? !same(true) : !none(is.binds.press) || !!b.thumbwheelTap);
    return { ...rest, ...(same() ? null : { thumbwheel: wheelOf(is, slow) }), ...(taps ? { thumbwheelTap: actionOf(is.binds.press ?? 'nothing', slow) } : null) };
  }
  const { [m.keys[k]]: was, ...buttons } = b.buttons ?? {};
  return { ...b, buttons: same() ? buttons : { ...buttons, [m.keys[k]]: buttonOf(m, k, is, slow, was) } };
}
function mix(is: Knob, o: Other, all: Knob): Knob {
  const binds = { ...is.binds };
  for (const [w, id] of Object.entries(o.binds ?? {})) binds[w as Way] = id === null ? all.binds[w as Way] : id;
  // Only two of one's own have something for each way of their own.
  if (binds.roll === 'dial-two') (binds.left ??= 'nothing'), (binds.right ??= 'nothing');
  else if (binds.roll) delete binds.left, delete binds.right;
  return { binds, move: o.move === null ? all.move : { ...is.move, ...o.move }, speed: o.speed ?? is.speed };
}
/** Something about one of them is different now: everywhere, or in one app, by the id of its profile. */
export function turned(c: DeviceConfig, m: Mouse, app: string | null, k: string, o: Other): DeviceConfig {
  const now = setup(m, c);
  const slow = slowOf(c);
  const was = now.all[k];
  if (app) {
    const is = mix(now.apps[app]?.[k] ?? was, o, was);
    // Whoever sets something for an app wants it to count there.
    return { ...c, profiles: c.profiles.map((p) => (p.id === app ? { ...p, enabled: true, bindings: put(p.bindings ?? { buttons: {} }, m, k, is, slow, was) } : p)) };
  }
  const is = mix(was, o, was);
  // What is the same in an app goes along with it.
  const goes = (p: AppProfile): AppProfile => {
    const own = now.apps[p.id]?.[k];
    if (!own) return p;
    const binds = Object.fromEntries(Object.entries(own.binds).map(([w, id]) => [w, id === was.binds[w as Way] ? is.binds[w as Way] : id])) as Binds;
    const move = JSON.stringify(own.move) === JSON.stringify(was.move) ? is.move : own.move;
    return { ...p, bindings: put(p.bindings, m, k, { binds, move, speed: own.speed === was.speed ? is.speed : own.speed }, slow, is) };
  };
  return { ...c, bindings: put(c.bindings ?? { buttons: {} }, m, k, is, slow), profiles: c.profiles.map(goes) };
}

// What is taken back ------------------------------------------------------------------------------------------------------------------------
/** Everything that stood there about some of them, everywhere and in every app. */
export interface Page { all: Bindings; apps: Record<string, { enabled: boolean; bindings: Bindings }> }
const only = (b: Bindings | undefined, m: Mouse, ks: string[]): Bindings => ({
  buttons: Object.fromEntries(ks.flatMap((k) => (b?.buttons?.[m.keys[k]] ? [[m.keys[k], b.buttons[m.keys[k]]]] : []))),
  ...(ks.includes('thumb') ? { thumbwheel: b?.thumbwheel, thumbwheelTap: b?.thumbwheelTap } : null),
});
export const page = (c: DeviceConfig, m: Mouse, ks: string[]): Page => ({ all: only(c.bindings, m, ks), apps: Object.fromEntries(c.profiles.map((p) => [p.id, { enabled: p.enabled, bindings: only(p.bindings, m, ks) }])) });
export function back(c: DeviceConfig, m: Mouse, ks: string[], to: Page): DeviceConfig {
  const lay = (b: Bindings | undefined, is: Bindings): Bindings => {
    const buttons = Object.fromEntries(Object.entries(b?.buttons ?? {}).filter(([key]) => !ks.some((k) => m.keys[k] === key)));
    const all = { ...b, ...is, buttons: { ...buttons, ...is.buttons } };
    for (const x of ['thumbwheel', 'thumbwheelTap'] as const) if (!all[x]) delete all[x];
    return all;
  };
  return { ...c, bindings: lay(c.bindings, to.all), profiles: c.profiles.map((p) => (to.apps[p.id] ? { ...p, enabled: to.apps[p.id].enabled, bindings: lay(p.bindings, to.apps[p.id].bindings) } : p)) };
}

// Slow pointer -------------------------------------------------------------------------------------------------------------------------------
/** Goes through everything that something in there does. */
function every(c: DeviceConfig, f: (a: Action) => Action): DeviceConfig {
  const one = (a: Action): Action => (a.type === 'gestures' ? { ...a, ...Object.fromEntries((['up', 'down', 'left', 'right', 'click'] as const).flatMap((w) => (a[w] ? [[w, f(a[w])]] : []))) } : f(a));
  const all = (b: Bindings): Bindings => ({
    ...b, buttons: Object.fromEntries(Object.entries(b.buttons ?? {}).map(([k, a]) => [k, one(a)])),
    ...(b.thumbwheel?.type === 'actions' ? { thumbwheel: { ...b.thumbwheel, left: f(b.thumbwheel.left), right: f(b.thumbwheel.right) } } : null), ...(b.thumbwheelTap ? { thumbwheelTap: f(b.thumbwheelTap) } : null),
  });
  return { ...c, bindings: all(c.bindings ?? { buttons: {} }), profiles: c.profiles.map((p) => ({ ...p, bindings: all(p.bindings ?? { buttons: {} }) })) };
}
/** What “Slow pointer” goes down to: what is written down, or else what one of its buttons says. */
export function slowOf(c: DeviceConfig): number {
  if (c.settings.slowDpi) return c.settings.slowDpi;
  let slow = 0;
  every(c, (a) => (a.type === 'shift-dpi' && !slow && (slow = a.dpi), a));
  return slow || 400;
}
export const slower = (c: DeviceConfig, dpi: number): DeviceConfig => ({ ...every(c, (a) => (a.type === 'shift-dpi' ? { ...a, dpi } : a)), settings: { ...c.settings, slowDpi: dpi } });
