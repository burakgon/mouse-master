// What the window knows, and what is kept until next time.
import { ACT, called, SETS, type Os, type Set_, type Skill } from './acts';
import { APPS, MORE, type App } from './apps';
import { canMove, learnt, mainWay, MICE, MOUSE, MOVES, resembles, type Control, type Mouse, type Way } from './mice';

/** What can be known and set about a mouse, in the order in which it is shown. */
export type Page = 'home' | 'pointer' | 'scrolling' | 'computers' | 'haptics' | 'about';
export type At = Page | 'part' | 'settings' | 'learn';
/** What a hand does with a button; `moves` stands for all four ways it can go while it holds it down. */
export type Doing = Way | 'moves';
type Binds = Record<string, Record<string, Partial<Record<Way, string>>>>;
/** For each mouse, for each app, for each button. */
type For<T> = Record<string, Record<string, Record<string, Partial<T>>>>;
export interface WheelSet { smooth: boolean; way: 'natural' | 'standard' | 'pad'; speed: number; pull: number; free: boolean; lets: boolean; soon: number; force: number }
export interface PointSet { dpi: number; steps: number[]; slow: number; hz: number; here: boolean }
/** How it feels to hold a button down and move. */
export interface Move { mode: 'ways' | 'page' | 'zoom'; speed: number; drag: boolean; far: number; late: boolean; tall: boolean; wide: boolean }
/** How a wheel for the thumb turns. */
export interface Turn { speed: number; back: boolean }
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
  /** The mice that are really connected, the newest first, if the computer has said which ones. */
  real: string[];
  /** Those that a Mouse Master on this computer knows, and that are not connected now. */
  near: string[];
  /** So often something about them has turned out to be different. */
  heard: number;
  // Kept
  os: Os;
  paused: boolean;
  start: boolean;
  menu: boolean;
  level: boolean;
  screen: boolean;
  low: boolean;
  lowAt: number;
  sounds: boolean;
  /** Every app may have a setup of its own. */
  each: boolean;
  newer: boolean;
  /** What the system lets it do: hear the mouse, and press keys. */
  hears: boolean;
  presses: boolean;
  met: boolean;
  knows: boolean;
  /** The app that runs here has said how it is set. */
  told: boolean;
  /** The buttons a hand has found on a mouse that nobody knew. */
  found: string[] | null;
  /** What somebody calls a mouse. */
  names: Record<string, string>;
  /** What it looks like, where nobody else knows it. */
  looks: Record<string, string>;
  /** Mice that somebody wants to see no more. */
  gone: string[];
  added: string[];
  /** Apps that were taken away, and those that are turned off for a while. */
  less: string[];
  offs: string[];
  binds: Record<string, Binds>;
  moves: For<Move>;
  turns: For<Turn>;
  /** The pointer is slower or faster in an app. */
  speeds: Record<string, Record<string, number>>;
  wheel: Record<string, Partial<WheelSet>>;
  point: Record<string, Partial<PointSet>>;
  taps: Record<string, Partial<Taps>>;
  hosts: Record<string, Partial<Hosts>>;
}
const first: State = {
  at: 'home', open: null, way: 'press', many: false, mouse: 'racer', app: 'all', real: [], near: [], heard: 0,
  os: /Linux|X11/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent) ? 'linux' : 'mac', paused: false, start: true, menu: true, level: false, screen: true, low: true, lowAt: 15, sounds: true, each: true, newer: true, hears: true, presses: true,
  met: false, knows: false, told: false, found: null, names: {}, looks: {}, gone: [], added: [], less: [], offs: [], binds: {}, moves: {}, turns: {}, speeds: {}, wheel: {}, point: {}, taps: {}, hosts: {},
};
const KEEP = 'mouse-master-7';
const KEPT = ['mouse', 'os', 'paused', 'start', 'menu', 'level', 'screen', 'low', 'lowAt', 'sounds', 'each', 'newer', 'hears', 'presses', 'met', 'knows', 'told', 'found', 'names', 'looks', 'gone', 'added', 'less', 'offs', 'binds', 'moves', 'turns', 'speeds', 'wheel', 'point', 'taps', 'hosts'] as const;
const read = (): Partial<State> => {
  try {
    const now = localStorage.getItem(KEEP);
    if (now) return JSON.parse(now);
    // Whoever has been here before does not have to begin again.
    const { mouse, os, sounds, met, found } = JSON.parse(localStorage.getItem('mouse-master-6') ?? '{}');
    return JSON.parse(JSON.stringify({ mouse, os, sounds, met, found }));
  } catch {
    return {};
  }
};
let state: State = { ...first, ...read() };
learnt(state.found, state.looks.mine);
if (!state.met) state = { ...state, mouse: 'mine', at: 'learn' };
/** The one that was chosen last, if nobody knows of it yet: it is one that is really there. */
export const wanted = MOUSE.has(state.mouse) ? null : state.mouse;
if (!MOUSE.has(state.mouse) || (state.mouse === 'mine' && !state.found && state.at !== 'learn')) state.mouse = first.mouse;
const heard = new Set<(s: State, was: State) => void>();
let later = 0;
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
  clearTimeout(later);
  later = window.setTimeout(() => {
    try {
      localStorage.setItem(KEEP, JSON.stringify(Object.fromEntries(KEPT.map((k) => [k, state[k]]))));
    } catch {
      // Then nothing is kept.
    }
  }, 300);
}
export const listen = (f: (s: State, was: State) => void) => (heard.add(f), () => void heard.delete(f));
export function forget() {
  localStorage.removeItem(KEEP);
  localStorage.removeItem('mouse-master-6');
  location.reload();
}

// The mice -----------------------------------------------------------------------------------------------------------------------------
/** The mice there are: those that are really connected first, then the one that was found by hand, then the others. */
export const shelf = (s = state): Mouse[] => {
  const first = (m: Mouse) => (s.real.includes(m.id) ? s.real.indexOf(m.id) : s.near.includes(m.id) ? 50 + s.near.indexOf(m.id) : m.id === 'mine' ? 98 : 99);
  return MICE.filter((m) => (m.id !== 'mine' || s.found?.length) && (!s.gone.includes(m.id) || s.real.includes(m.id))).sort((a, b) => first(a) - first(b));
};
/** Is it one of one's own, and not one that is only here to be tried? */
export const ones = (id: string, s = state) => id === 'mine' || s.real.includes(id) || s.near.includes(id);
export const mouse = (s = state): Mouse => MOUSE.get(s.mouse) ?? MICE[0];
/** What it is called: what somebody calls it, or what it says itself. */
export const named = (m: Mouse, s = state): string => s.names[m.id] || m.name;
/** Its owner says what it looks like. */
export function looksLike(look: string) {
  const m = mouse();
  Object.assign(m, resembles(m.controls.map((k) => k.id), look));
  set({ looks: { ...state.looks, [m.id]: look } });
}
export const control = (id: string | null, s = state): Control | undefined => mouse(s).controls.find((k) => k.id === id);
/** What this mouse has something to say about. */
export const pages = (s = state): Page[] => {
  const { can } = mouse(s);
  return ['home', 'pointer', 'scrolling', ...(can.hosts ? (['computers'] as const) : []), ...(can.haptics ? (['haptics'] as const) : []), 'about'];
};
/** Under which of them the window is now. */
export const under = (s = state): Page | null => (s.at === 'part' ? 'home' : s.at === 'settings' || s.at === 'learn' ? null : s.at);
export const skill = (s = state) => (x: Skill): boolean => {
  const m = mouse(s);
  return x === 'free' ? !!m.can.free : x === 'hosts' ? !!m.can.hosts : x === 'speed' ? !!m.dpi.step : m.battery !== null;
};

// The apps -----------------------------------------------------------------------------------------------------------------------------
const here = (s: State) => (a: App) => !a.only || a.only === s.os;
export const apps = (s = state): App[] => (s.each ? [...APPS.filter(here(s)), ...MORE.filter((a) => s.added.includes(a.id) && here(s)(a))].filter((a) => !s.less.includes(a.id)) : APPS.slice(0, 1));
export const moreApps = (s = state): App[] => [...APPS.filter((a) => s.less.includes(a.id)), ...MORE.filter((a) => !s.added.includes(a.id) || s.less.includes(a.id))].filter(here(s));
export const app = (s = state): App => apps(s).find((a) => a.id === s.app) ?? APPS[0];
/** Is it about one app, and not about all of them? Where that is turned off everything is as it is everywhere. */
const alone = (s: State) => s.app !== 'all' && s.each;
export const off = (s = state) => alone(s) && s.offs.includes(s.app);
export function addApp(id: string) {
  set({ added: MORE.some((a) => a.id === id) ? [...new Set([...state.added, id])] : state.added, less: state.less.filter((x) => x !== id), offs: state.offs.filter((x) => x !== id) });
}
export const turnApp = (id: string, on: boolean) => set({ offs: on ? state.offs.filter((x) => x !== id) : [...new Set([...state.offs, id])] });
export function removeApp(id: string) {
  const gone = (all: Record<string, Record<string, unknown>>) => Object.fromEntries(Object.entries(all).map(([m, by]) => [m, Object.fromEntries(Object.entries(by).filter(([a]) => a !== id))]));
  set({ app: state.app === id ? 'all' : state.app, less: [...new Set([...state.less, id])], binds: gone(state.binds) as State['binds'], moves: gone(state.moves) as State['moves'], turns: gone(state.turns) as State['turns'], speeds: gone(state.speeds) as State['speeds'] });
}

// What a button does -------------------------------------------------------------------------------------------------------------------
/** In an app: there it does nothing of its own, though the app came with something. */
export const SAME = 'same';
const brought = (s: State, k: string, way: Way) => app(s).binds[k]?.[way];
/** What something does, and whether that is only so in this app. */
export function bound(k: string, way: Way, s = state): { id: string | undefined; own: boolean } {
  const m = mouse(s);
  const mine = s.binds[m.id];
  if (alone(s) && !off(s)) {
    const own = mine?.[s.app]?.[k]?.[way] ?? m.has?.apps?.[s.app]?.binds[k]?.[way] ?? brought(s, k, way);
    if (own && own !== SAME) return { id: own, own: true };
  }
  return { id: mine?.all?.[k]?.[way] ?? m.binds[k]?.[way], own: false };
}
/** What it does everywhere. */
export const common = (k: string, way: Way, s = state) => bound(k, way, { ...s, app: 'all' }).id;
/** Where something is written down now, and with that this app has a setup of its own again. */
const where = () => ({ m: state.mouse, a: alone(state) ? state.app : 'all', offs: off() ? state.offs.filter((x) => x !== state.app) : state.offs });
/** What a button did before that was changed, and where that was seen. */
interface Was { m: string; a: string; k: string; way: Doing; app: string; binds?: Partial<Record<Way, string>>; moves?: Partial<Move>; offs: string[] }
let undoes: Was[] = [];
let redoes: Was[] = [];
const holds = (m: string, a: string, k: string): Pick<Was, 'binds' | 'moves' | 'offs'> => ({ binds: state.binds[m]?.[a]?.[k], moves: state.moves[m]?.[a]?.[k], offs: state.offs });
function keep(k: string, way: Doing) {
  const { m, a } = where();
  undoes = [...undoes.slice(-99), { m, a, k, way, app: state.app, ...holds(m, a, k) }];
  redoes = [];
}
const put = <T,>(all: Record<string, Record<string, Record<string, T>>>, m: string, a: string, k: string, p: T) => ({ ...all, [m]: { ...all[m], [a]: { ...all[m]?.[a], [k]: { ...all[m]?.[a]?.[k], ...p } } } });
export function bind(k: string, ways: Partial<Record<Way, string>>, say: Doing) {
  keep(k, say);
  const { m, a, offs } = where();
  set({ binds: put(state.binds, m, a, k, ways), offs });
}
/** This button does in this app what it does everywhere. */
export function same(k: string, ways: Way[], say: Doing) {
  bind(k, Object.fromEntries(ways.map((w) => [w, SAME])), say);
  if (say !== 'moves') return;
  const { m, a } = where();
  const { [k]: _, ...rest } = state.moves[m]?.[a] ?? {};
  set({ moves: { ...state.moves, [m]: { ...state.moves[m], [a]: rest } } });
}
/** The last one of this mouse. Where nothing was different afterwards there is nothing to take back. */
function last(all: Was[]): number {
  for (let i = all.length - 1; i >= 0; i--) {
    const { m, a, k, binds, moves, offs } = all[i];
    if (m !== state.mouse) continue;
    if (JSON.stringify({ binds, moves, offs }) !== JSON.stringify(holds(m, a, k))) return i;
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
  there.push({ ...u, ...holds(u.m, u.a, u.k) });
  const back = <T,>(all: Record<string, Record<string, Record<string, T>>>, is?: T) => {
    const { [u.k]: _, ...rest } = all[u.m]?.[u.a] ?? {};
    return { ...all, [u.m]: { ...all[u.m], [u.a]: is ? { ...rest, [u.k]: is } : rest } };
  };
  set({ app: u.app, offs: u.offs, binds: back(state.binds, u.binds), ...(u.way === 'moves' ? { moves: back(state.moves, u.moves) } : null) });
  return u;
}
export const canUndo = (again = false) => last(again ? redoes : undoes) >= 0;

const CALM: Move = { mode: 'ways', speed: 1, drag: false, far: 7, late: false, tall: false, wide: false };
export const moveOf = (k: string, s = state): Move => ({ ...CALM, ...mouse(s).has?.moves?.[k], ...s.moves[s.mouse]?.all?.[k], ...(alone(s) && !off(s) ? { ...mouse(s).has?.apps?.[s.app]?.moves?.[k], ...s.moves[s.mouse]?.[s.app]?.[k] } : null) });
export function setMove(k: string, p: Partial<Move>) {
  const { m, a, offs } = where();
  set({ moves: put(state.moves, m, a, k, p), offs });
}
/** Which of the sets that belong together it has, if it has one. */
export function setOf(k: string, s = state): Set_ | null {
  const { mode } = moveOf(k, s);
  return SETS.find((x) => x.mode === mode && (mode !== 'ways' || MOVES.every((w) => bound(k, w, s).id === x[w as 'up']))) ?? null;
}
/** All of it is taken at once. `null`: holding it and moving does nothing. */
export function takeSet(k: string, x: Set_ | null) {
  keep(k, 'moves');
  const { m, a, offs } = where();
  set({
    offs,
    binds: x?.mode === 'ways' || !x ? put(state.binds, m, a, k, Object.fromEntries(MOVES.map((w) => [w, x?.[w as 'up'] ?? 'nothing']))) : state.binds,
    moves: put(state.moves, m, a, k, { mode: x?.mode ?? 'ways', tall: !!x?.tall, far: x?.far ?? CALM.far } as Partial<Move>),
  });
}
const none = (id: string | undefined) => (id ?? 'nothing') === 'nothing';
/** Does it do something while it is held and moved? */
export const moving = (k: Control, s = state) => canMove(k) && (moveOf(k.id, s).mode !== 'ways' || MOVES.some((w) => !none(bound(k.id, w, s).id)));
/** Is anything about it only so in this app? */
export const special = (k: Control, s = state) => alone(s) && !off(s) && (k.ways.some((w) => bound(k.id, w, s).own) || !!Object.keys(s.moves[s.mouse]?.[s.app]?.[k.id] ?? {}).length);
/** How much is different in an app, on this mouse. */
export const owns = (a: App, s = state): number => {
  const at = { ...s, app: a.id };
  return mouse(s).controls.filter((k) => special(k, at)).length;
};
const EVEN: Turn = { speed: 1, back: false };
export const turnOf = (k: string, s = state): Turn => ({ ...EVEN, ...mouse(s).has?.turns?.[k], ...s.turns[s.mouse]?.all?.[k], ...(alone(s) && !off(s) ? s.turns[s.mouse]?.[s.app]?.[k] : null) });
export function setTurn(k: string, p: Partial<Turn>) {
  const { m, a, offs } = where();
  set({ turns: put(state.turns, m, a, k, p), offs });
}

// The rest ------------------------------------------------------------------------------------------------------------------------------
export const wheelOf = (s = state): WheelSet => ({ smooth: true, way: 'natural', speed: 1, pull: 2, free: false, lets: true, soon: 0.3, force: 0.5, ...mouse(s).has?.wheel, ...s.wheel[s.mouse] });
export const pointOf = (s = state): PointSet => ({ dpi: mouse(s).dpi.now, steps: mouse(s).dpi.step ? [800, 1600, 3200] : [], slow: 400, hz: 1000, here: true, ...mouse(s).has?.point, ...s.point[s.mouse] });
export const setWheel = (p: Partial<WheelSet>) => set({ wheel: { ...state.wheel, [state.mouse]: { ...state.wheel[state.mouse], ...p } } });
export const setPoint = (p: Partial<PointSet>) => set({ point: { ...state.point, [state.mouse]: { ...state.point[state.mouse], ...p } } });
/** How fast the pointer is in the app it is about, and whether that is only so there. */
export function speed(s = state): { dpi: number; own: boolean } {
  const own = alone(s) && !off(s) ? (s.speeds[s.mouse]?.[s.app] ?? mouse(s).has?.apps?.[s.app]?.dpi ?? app(s).dpi) : 0;
  return own && mouse(s).dpi.step ? { dpi: own, own: true } : { dpi: pointOf(s).dpi, own: false };
}
/** `null`: as everywhere. */
export const setSpeed = (dpi: number | null) => {
  const { m, a, offs } = where();
  set({ offs, speeds: { ...state.speeds, [m]: { ...state.speeds[m], [a]: dpi ?? 0 } } });
};
export const tapsOf = (s = state): Taps => ({ on: true, force: 2, ...mouse(s).has?.taps, ...s.taps[s.mouse] });
export const setTaps = (p: Partial<Taps>) => set({ taps: { ...state.taps, [state.mouse]: { ...state.taps[state.mouse], ...p } } });
/** The computers it knows, and the one it is with. */
export const hostsOf = (s = state): Hosts => ({ ...(mouse(s).has?.hosts ?? { names: [s.os === 'mac' ? 'This Mac' : 'This computer', 'Studio', ''], at: 0, here: 0 }), ...s.hosts[s.mouse] });
export const setHosts = (p: Partial<Hosts>) => set({ hosts: { ...state.hosts, [state.mouse]: { ...state.hosts[state.mouse], ...p } } });
/** It is with another computer now. */
export const away = (s = state) => !!mouse(s).can.hosts && hostsOf(s).at !== hostsOf(s).here;
called.computer = (n) => hostsOf().names[n - 1] || `computer ${n}`;
export const known = (id: string | undefined) => (id ? ACT.get(id.split('|')[0]) : undefined);
/** Everything about this mouse is as it was at the beginning. */
export function renew() {
  const { mouse: m, looks } = state;
  const it = mouse();
  if (looks[m]) Object.assign(it, resembles(it.controls.map((k) => k.id)));
  const less = <T,>(all: Record<string, T>) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== m));
  (undoes = undoes.filter((u) => u.m !== m)), (redoes = redoes.filter((u) => u.m !== m));
  set({ binds: less(state.binds), moves: less(state.moves), turns: less(state.turns), speeds: less(state.speeds), wheel: less(state.wheel), point: less(state.point), taps: less(state.taps), hosts: less(state.hosts), names: less(state.names), looks: looks[m] ? less(looks) : looks, app: 'all' });
}
export { mainWay };
