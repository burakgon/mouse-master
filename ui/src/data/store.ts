// What the window knows. How a mouse is set belongs to the agent: here is always what it has said last, and whatever is changed
// is sent back to it at once (live.ts).
import type { Config, DeviceConfig, General, HardwareState, Update } from '../../../contract/types';
import { ACT, called, SETS, type Os, type Set_, type Skill } from './acts';
import { ALL, type App } from './apps';
import { canMove, mainWay, MOVES, NONE, type Control, type Mouse, type Way } from './mice';
import { back as laid, CALM, page, setup, slower, slowOf, turned, type Knob, type Move, type Other, type Page as Was_ } from './setup';

export type { Move } from './setup';
/** What can be known and set about a mouse, in the order in which it is shown. */
export type Page = 'home' | 'pointer' | 'scrolling' | 'computers' | 'haptics' | 'about';
export type At = Page | 'part' | 'settings' | 'news' | 'learn';
/** What a hand does with a button; `moves` stands for all four ways it can go while it holds it down. */
export type Doing = Way | 'moves';
export interface WheelSet { smooth: boolean; way: 'natural' | 'standard' | 'pad'; flip: boolean; speed: number; pull: number; free: boolean; lets: boolean; soon: number; force: number }
export interface PointSet { dpi: number; steps: number[]; slow: number; hz: number; here: boolean }
export interface Taps { on: boolean; force: number }
/** `here`: which of them is this computer. */
export interface Hosts { names: string[]; at: number; here: number }
export interface State {
  at: At;
  /** Which part, and what is done with it. */
  open: string | null;
  way: Doing;
  /** It is about several things, one after the other. */
  many: boolean;
  mouse: string;
  app: string;

  // What the agent has said
  /** Those that are connected first. */
  mice: Mouse[];
  /** How each of them is set, and what it says itself about how it is. */
  sets: Record<string, DeviceConfig>;
  now: Record<string, HardwareState>;
  os: Os;
  desktop: string;
  /** Nobody answers just now. */
  lost: boolean;
  paused: boolean;
  start: boolean;
  menu: boolean;
  level: boolean;
  screen: boolean;
  low: boolean;
  lowAt: number;
  sounds: boolean;
  /** Every app may have a setup of its own; and the system says which one is in front. */
  each: boolean;
  follows: boolean;
  newer: boolean;
  /** What the system lets it do: hear the mouse, and press keys. */
  hears: boolean;
  presses: boolean;
  version: string;
  update: Update | null;
  /** The version that was here before, until somebody has looked at what is new. */
  news: string | null;
  /** Others that want the mouse for themselves. */
  rivals: { id: string; name: string }[];
  /** The app that was in front before this window. */
  front: { id: string; name: string } | null;
  /** To which computer a mouse has gone from here. */
  went: Record<string, number>;
  /** The colour of an app is known now. */
  lights: number;
  /** What somebody is just calling this mouse, letter by letter. */
  calls: string | null;

  // Kept by the window itself
  met: boolean;
  knows: boolean;
}
const first: State = {
  at: 'home', open: null, way: 'press', many: false, mouse: '', app: 'all',
  mice: [], sets: {}, now: {}, os: /Linux|X11/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent) ? 'linux' : 'mac', desktop: '', lost: false,
  paused: false, start: true, menu: true, level: false, screen: true, low: true, lowAt: 15, sounds: true, each: true, follows: true, newer: true, hears: true, presses: true,
  version: '', update: null, news: null, rivals: [], front: null, went: {}, lights: 0, calls: null, met: false, knows: false,
};
const KEEP = 'mouse-master';
const KEPT = ['mouse', 'met', 'knows', 'os', 'sounds'] as const;
const read = (): Partial<State> => {
  try {
    return JSON.parse(localStorage.getItem(KEEP) ?? '{}');
  } catch {
    return {};
  }
};
let state: State = { ...first, ...read() };
if (!state.met) state = { ...state, at: 'learn' };
const heard = new Set<(s: State, was: State) => void>();
export const get = () => state;
/** `quiet`: nobody has seen anything yet, so nobody has to be told. */
export function set(p: Partial<State>, quiet = false) {
  const was = state;
  // Whoever is somewhere else than at the first meeting has met.
  if (p.at && p.at !== 'learn' && !was.met) p = { ...p, met: true };
  // Whoever goes on to something else is done with what came in a row.
  if (was.many && p.many === undefined && (p.at ?? p.way ?? p.mouse) !== undefined) p = { ...p, many: false };
  if (!Object.keys(p).some((k) => !Object.is(p[k as keyof State], was[k as keyof State]))) return;
  state = { ...state, ...p };
  if (!quiet) for (const f of [...heard]) f(state, was);
  // At once, because the window may be closed a moment later. It happens rarely.
  if (KEPT.every((k) => state[k] === was[k])) return;
  try {
    localStorage.setItem(KEEP, JSON.stringify(Object.fromEntries(KEPT.map((k) => [k, state[k]]))));
  } catch {
    // Then nothing is kept.
  }
}
export const listen = (f: (s: State, was: State) => void) => (heard.add(f), () => void heard.delete(f));
/** The two meet once more. */
export function forget() {
  localStorage.removeItem(KEEP);
  location.reload();
}

/** Whatever is changed here goes out by these. */
export const out = {
  /** This mouse is set in another way. `now`: what it will say about itself as soon as it has heard that. */
  mouse: (_id: string, _now?: HardwareState): void => {},
  /** And so is the whole app. */
  general: (_g: General): void => {},
};

// The mice -----------------------------------------------------------------------------------------------------------------------------
export const mouse = (s = state): Mouse => s.mice.find((m) => m.id === s.mouse) ?? NONE;
export const mouseOf = (id: string, s = state) => s.mice.find((m) => m.id === id);
/** Is it not connected now? */
export const far = (id = state.mouse, s = state) => !mouseOf(id, s)?.here;
export const setsOf = (s = state): DeviceConfig => s.sets[s.mouse] ?? EMPTY;
const EMPTY: DeviceConfig = { settings: {}, bindings: { buttons: {} }, profiles: [] };
const nowOf = (s = state): HardwareState => s.now[s.mouse] ?? {};
/** What it is called: what somebody calls it, or what it says itself. */
export const named = (m: Mouse, s = state): string => (s.calls !== null && m.id === s.mouse ? s.calls : s.sets[m.id]?.title) || m.name;
export const control = (id: string | null, s = state): Control | undefined => mouse(s).controls.find((k) => k.id === id);
/** What this mouse has something to say about. */
export const pages = (s = state): Page[] => {
  const { id, can, dpi } = mouse(s);
  if (!id) return ['home'];
  return [
    'home', ...(dpi.step || can.speed ? (['pointer'] as const) : []), ...(can.smooth || can.way || can.flip || can.pace || can.free ? (['scrolling'] as const) : []),
    ...(can.hosts ? (['computers'] as const) : []), ...(can.haptics ? (['haptics'] as const) : []), 'about',
  ];
};
/** Under which of them the window is now. */
export const under = (s = state): Page | null => (s.at === 'part' ? 'home' : s.at === 'settings' || s.at === 'learn' || s.at === 'news' ? null : s.at);
export const skill = (s = state) => (x: Skill): boolean => {
  const m = mouse(s);
  return x === 'free' ? !!m.can.free : x === 'hosts' ? !!m.can.hosts : x === 'speed' ? !!m.dpi.step : m.battery !== null;
};

// Changes ------------------------------------------------------------------------------------------------------------------------------
/** Something about this mouse is set in another way. `now`: that is how the mouse will say it is in a moment. */
export function edit(f: (c: DeviceConfig, m: Mouse) => DeviceConfig, now?: HardwareState, more?: Partial<State>) {
  const m = mouse();
  if (!m.id) return;
  set({ sets: { ...state.sets, [m.id]: f(setsOf(), m) }, ...(now ? { now: { ...state.now, [m.id]: { ...nowOf(), ...now } } } : null), ...more });
  out.mouse(m.id, now);
}
const settings = (p: DeviceConfig['settings'], now?: HardwareState) => edit((c) => ({ ...c, settings: { ...c.settings, ...p } }), now);
const GENERAL = { paused: 'paused', menu: 'showMenuBarIcon', level: 'showBatteryInMenuBar', screen: 'osd', low: 'notifications', lowAt: 'lowBatteryPercent', sounds: 'sounds', each: 'appProfiles', newer: 'checkForUpdates' } as const;
type Whole = keyof typeof GENERAL;
/** Something that counts for the whole app. */
export function tune(p: Partial<Pick<State, Whole>> & Partial<State>) {
  set(p);
  out.general(Object.fromEntries((Object.keys(GENERAL) as Whole[]).flatMap((k) => (k in p ? [[GENERAL[k], p[k]]] : []))));
}
export const general = (g: Config['general']): Partial<State> => ({
  paused: !!g.paused, menu: g.showMenuBarIcon !== false, level: !!g.showBatteryInMenuBar, screen: g.osd !== false, low: g.notifications !== false, lowAt: g.lowBatteryPercent ?? 15, sounds: g.sounds !== false, each: g.appProfiles !== false, newer: g.checkForUpdates !== false,
});
/** Nothing: what it says itself. */
export const rename = (title: string) => edit((c) => (title ? { ...c, title } : (({ title: _, ...rest }) => rest)(c)), undefined, { calls: null });
export const looksLike = (look: string) => edit((c) => ({ ...c, look }));

// The apps -----------------------------------------------------------------------------------------------------------------------------
const rows = new WeakMap<DeviceConfig, App[]>();
/** Everywhere, and then every app that has a setup of its own on this mouse. */
export function apps(s = state): App[] {
  if (!s.each || !s.follows) return [ALL];
  const c = setsOf(s);
  if (!rows.has(c)) rows.set(c, [ALL, ...c.profiles.map((p) => ({ id: p.id, name: p.name || p.apps[0] || 'An app', ids: p.apps, on: p.enabled }))]);
  return rows.get(c)!;
}
export const app = (s = state): App => apps(s).find((a) => a.id === s.app) ?? ALL;
/** Is it about one app, and not about all of them? */
const alone = (s: State) => app(s).id !== 'all';
export const off = (s = state) => !app(s).on;
/** It gets a setup of its own, that is the same as everywhere at first. Says what it is called from now on. */
export function addApp(a: { id: string; name: string }): string {
  const had = setsOf().profiles.find((p) => p.apps.some((x) => x.toLowerCase() === a.id.toLowerCase()));
  if (had) return had.id;
  const id = crypto.randomUUID().toUpperCase();
  edit((c) => ({ ...c, profiles: [...c.profiles, { id, name: a.name, apps: [a.id], enabled: true, bindings: { buttons: {} } }] }));
  return id;
}
const profile = (c: DeviceConfig, id: string, p: Partial<DeviceConfig['profiles'][number]>): DeviceConfig => ({ ...c, profiles: c.profiles.map((x) => (x.id === id ? { ...x, ...p } : x)) });
export const turnApp = (id: string, on: boolean) => edit((c) => profile(c, id, { enabled: on }));
export const removeApp = (id: string) => edit((c) => ({ ...c, profiles: c.profiles.filter((p) => p.id !== id) }), undefined, state.app === id ? { app: 'all' } : {});

// What a button does -------------------------------------------------------------------------------------------------------------------
/** In an app: there it does nothing of its own. */
export const SAME = 'same';
const knob = (k: string, s: State): { all?: Knob; own?: Knob } => {
  const is = setup(mouse(s), s.sets[s.mouse]);
  return { all: is.all[k], own: alone(s) && !off(s) ? is.apps[s.app]?.[k] : undefined };
};
/** What something does, and whether that is only so in this app. */
export function bound(k: string, way: Way, s = state): { id: string | undefined; own: boolean } {
  const { all, own } = knob(k, s);
  const id = all?.binds[way] ?? mouse(s).came[k]?.[way];
  const its = own?.binds[way];
  return own && its !== id ? { id: its, own: true } : { id, own: false };
}
/** What it does everywhere. */
export const common = (k: string, way: Way, s = state) => bound(k, way, { ...s, app: 'all' }).id;
/** What some buttons did before that was changed, and where that was seen. */
interface Was { m: string; ks: string[]; way: Doing; app: string; page: Was_ }
let undoes: Was[] = [];
let redoes: Was[] = [];
function keep(ks: string[], way: Doing) {
  undoes = [...undoes.slice(-99), { m: state.mouse, ks, way, app: state.app, page: page(setsOf(), mouse(), ks) }];
  redoes = [];
}
/** One button does something else now, in the app it is about. */
const change = (k: string, o: Other) => edit((c, m) => turned(c, m, alone(state) ? state.app : null, k, o));
const others = (ways: Partial<Record<Way, string>>) => Object.fromEntries(Object.entries(ways).map(([w, id]) => [w, id === SAME ? null : id])) as Other['binds'];
export function bind(k: string, ways: Partial<Record<Way, string>>, say: Doing) {
  keep([k], say);
  change(k, { binds: others(ways) });
}
/** Several buttons at once, as one thing that can be taken back. */
export function bindAll(all: Record<string, Partial<Record<Way, string>>>) {
  const ks = Object.keys(all);
  keep(ks, 'press');
  edit((c, m) => ks.reduce((n, k) => turned(n, m, alone(state) ? state.app : null, k, { binds: others(all[k]) }), c));
}
/** This button does in this app what it does everywhere. */
export function same(k: string, ways: Way[], say: Doing) {
  const all = ways.includes('roll') ? ([...ways, 'left', 'right'] as Way[]) : ways;
  keep([k], say);
  change(k, { binds: Object.fromEntries(all.map((w) => [w, null])), ...(say === 'moves' ? { move: null } : null), ...(ways.includes('roll') ? { speed: knob(k, state).all?.speed } : null) });
}
/** And so do all of them. */
export function sameAll() {
  const ks = mouse().controls.filter((k) => special(k)).map((k) => k.id);
  keep(ks, 'press');
  edit((c, m) => laid(c, m, ks, { ...page(c, m, ks), apps: { ...page(c, m, ks).apps, [state.app]: { enabled: true, bindings: { buttons: {} } } } }));
}
/** The last one of this mouse. Where nothing was different afterwards there is nothing to take back. */
function last(all: Was[]): number {
  for (let i = all.length - 1; i >= 0; i--) {
    const { m, ks, page: was } = all[i];
    if (m !== state.mouse) continue;
    if (JSON.stringify(was) !== JSON.stringify(page(setsOf(), mouse(), ks))) return i;
    all.splice(i, 1);
  }
  return -1;
}
/** Takes the last change of this mouse back, and the one before that the next time. `again`: no, that was right. Says which it was. */
export function undo(again = false) {
  const [here, there] = again ? [redoes, undoes] : [undoes, redoes];
  const i = last(here);
  if (i < 0) return null;
  const [u] = here.splice(i, 1);
  there.push({ ...u, page: page(setsOf(), mouse(), u.ks) });
  edit((c, m) => laid(c, m, u.ks, u.page), undefined, { app: apps().some((a) => a.id === u.app) ? u.app : 'all' });
  return { ...u, k: u.ks[0] };
}
export const canUndo = (again = false) => last(again ? redoes : undoes) >= 0;

export const moveOf = (k: string, s = state): Move => { const { all, own } = knob(k, s); return own?.move ?? all?.move ?? CALM; };
export const setMove = (k: string, move: Partial<Move>) => change(k, { move });
/** Which of the sets that belong together it has, if it has one. */
export function setOf(k: string, s = state): Set_ | null {
  const { mode } = moveOf(k, s);
  return SETS.find((x) => x.mode === mode && (mode !== 'ways' || MOVES.every((w) => bound(k, w, s).id === x[w as 'up']))) ?? null;
}
/** All of it is taken at once. `null`: holding it and moving does nothing. */
export function takeSet(k: string, x: Set_ | null) {
  keep([k], 'moves');
  change(k, { ...(x?.mode === 'ways' || !x ? { binds: Object.fromEntries(MOVES.map((w) => [w, x?.[w as 'up'] ?? 'nothing'])) } : null), move: { mode: x?.mode ?? 'ways', tall: !!x?.tall, far: x?.far ?? CALM.far } });
}
const none = (id: string | undefined) => (id ?? 'nothing') === 'nothing';
/** Does it do something while it is held and moved? */
export const moving = (k: Control, s = state) => canMove(k) && (moveOf(k.id, s).mode !== 'ways' || MOVES.some((w) => !none(bound(k.id, w, s).id)));
/** Is how it feels only so in this app? */
export const feels = (k: string, s = state) => { const { all, own } = knob(k, s); return !!own && !!all && JSON.stringify(own.move) !== JSON.stringify(all.move); };
/** Is anything about it only so in this app? */
export const special = (k: Control, s = state) => !!knob(k.id, s).own && (k.ways.some((w) => bound(k.id, w, s).own) || feels(k.id, s));
/** How much is different in an app, on this mouse. */
export const owns = (a: App, s = state): number => mouse(s).controls.filter((k) => special(k, { ...s, app: a.id })).length;
/** How a wheel for the thumb turns. That it goes the other way round is so in every app. */
export const turnOf = (k: string, s = state) => { const { all, own } = knob(k, s); return { speed: own?.speed ?? all?.speed ?? 1, back: !!setsOf(s).settings.thumbwheelInvert }; };
export const setTurn = (k: string, p: { speed?: number; back?: boolean }) => (p.back === undefined ? change(k, { speed: p.speed }) : settings({ thumbwheelInvert: p.back }));

// The rest ------------------------------------------------------------------------------------------------------------------------------
/** What the four steps between nothing and a lot stand for. */
const PULLS = [0, 0.5, 1, 2];
const FORCES = [20, 45, 60, 100];
const nearest = (all: number[], v: number) => all.reduce((a, x, i) => (Math.abs(x - v) < Math.abs(all[a] - v) ? i : a), 0);
export function wheelOf(s = state): WheelSet {
  const { settings: c } = setsOf(s);
  const n = nowOf(s);
  const soon = c.smartShiftThreshold ?? n.smartShiftThreshold ?? 10;
  return {
    smooth: c.smoothScroll ?? n.smoothScrolling ?? true, way: c.scrollDirection ?? 'pad', flip: !!c.invertScroll, speed: c.scrollSpeed ?? 1, pull: nearest(PULLS, c.scrollAcceleration ?? 1),
    free: (n.wheelMode ?? c.wheelMode) === 'free-spin', lets: c.smartShift ?? (soon > 0 && soon < 255), soon: Math.min(1, (soon > 50 ? 10 : soon) / 50), force: Math.min(1, (c.smartShiftTorque ?? n.smartShiftTorque ?? 50) / 100),
  };
}
export function setWheel(p: Partial<WheelSet>) {
  const c: DeviceConfig['settings'] = {};
  const n: HardwareState = {};
  if (p.smooth !== undefined) c.smoothScroll = n.smoothScrolling = p.smooth;
  if (p.way) c.scrollDirection = p.way === 'pad' ? undefined : p.way;
  if (p.flip !== undefined) c.invertScroll = p.flip;
  if (p.speed !== undefined) c.scrollSpeed = p.speed;
  if (p.pull !== undefined) c.scrollAcceleration = PULLS[p.pull];
  if (p.free !== undefined) c.wheelMode = n.wheelMode = p.free ? 'free-spin' : 'ratchet';
  if (p.lets !== undefined) c.smartShift = p.lets;
  if (p.soon !== undefined) c.smartShiftThreshold = n.smartShiftThreshold = Math.max(1, Math.round(p.soon * 50));
  if (p.force !== undefined) c.smartShiftTorque = n.smartShiftTorque = Math.max(1, Math.round(p.force * 100));
  settings(c, n);
}
/** Where the mouse itself knows only one speed, 1000 stands for as much as it says. */
export function pointOf(s = state): PointSet {
  const m = mouse(s);
  const { settings: c } = setsOf(s);
  const n = nowOf(s);
  return { dpi: m.dpi.step ? (n.dpi ?? c.dpi ?? m.dpi.now) : (c.pointerSpeed ?? 1) * 1000, steps: m.dpi.step ? (c.dpiPresets?.length ? c.dpiPresets : [800, 1600, 3200]) : [], slow: slowOf(setsOf(s)), hz: c.reportRate ?? n.reportRate ?? m.hz?.at(-1) ?? 1000, here: c.hostMode ?? true };
}
export function setPoint(p: Partial<PointSet>) {
  if (p.slow !== undefined) return edit((c) => slower(c, p.slow!));
  const step = !!mouse().dpi.step;
  settings({ ...(p.dpi === undefined ? null : step ? { dpi: p.dpi } : { pointerSpeed: Math.round(p.dpi) / 1000 }), ...(p.steps && { dpiPresets: p.steps }), ...(p.hz && { reportRate: p.hz }), ...(p.here !== undefined && { hostMode: p.here }) }, p.dpi !== undefined && step ? { dpi: p.dpi } : p.hz ? { reportRate: p.hz } : undefined);
}
/** How fast the pointer is in the app it is about, and whether that is only so there. */
export function speed(s = state): { dpi: number; own: boolean } {
  const own = alone(s) && !off(s) ? setsOf(s).profiles.find((p) => p.id === s.app)?.dpi : 0;
  return own && mouse(s).dpi.step ? { dpi: own, own: true } : { dpi: pointOf(s).dpi, own: false };
}
/** `null`: as everywhere. */
export const setSpeed = (dpi: number | null) => edit((c) => profile(c, state.app, { dpi: dpi ?? undefined, enabled: true }));
export const tapsOf = (s = state): Taps => ({ on: nowOf(s).haptics ?? setsOf(s).settings.haptics ?? true, force: nearest(FORCES, nowOf(s).hapticsLevel ?? setsOf(s).settings.hapticsLevel ?? 60) });
export const setTaps = (p: Partial<Taps>) => settings({ ...(p.on === undefined ? null : { haptics: p.on }), ...(p.force === undefined ? null : { hapticsLevel: FORCES[p.force] }) }, { ...(p.on === undefined ? null : { haptics: p.on }), ...(p.force === undefined ? null : { hapticsLevel: FORCES[p.force] }) });
/** The computers it knows, and the one it is with. */
export function hostsOf(s = state): Hosts {
  const { hosts = [], currentHost } = nowOf(s);
  const here = currentHost ?? 0;
  const names = Array.from({ length: mouse(s).can.hosts ?? 0 }, (_, i) => { const x = hosts.find((h) => h.index === i); return x?.paired || i === here ? x?.name || (i === here ? (s.os === 'mac' ? 'This Mac' : 'This computer') : `Computer ${i + 1}`) : ''; });
  return { names, here, at: s.went[s.mouse] ?? here };
}
/** It is with another computer now. */
export const away = (s = state) => !!mouse(s).can.hosts && hostsOf(s).at !== hostsOf(s).here;
called.computer = (n) => hostsOf().names[n - 1] || `computer ${n}`;
export const known = (id: string | undefined) => (id ? ACT.get(id.split('|')[0]) : undefined);
/** Nothing of what was done to this mouse can be taken back any more: it is as it was at the beginning. */
export const fresh = (m = state.mouse) => ((undoes = undoes.filter((u) => u.m !== m)), (redoes = redoes.filter((u) => u.m !== m)));
export { mainWay };
