// The line to the agent. What it says becomes what the window shows; what is changed here goes back to it at once. While
// somebody is still changing something, what comes back about that is older than what they see, so it has to wait.
import type { AgentState, Config, DeviceConfig, General, HardwareState, Keys } from '../../../contract/types';
import { hear, say } from '../host';
import { here } from './acts';
import { newsFor } from './changes';
import { seen, type Mouse } from './mice';
import { general, get, out, set, type State } from './store';

export interface Ears {
  /** Some of the mice are others now, or something about one of them is. */
  mice(was: Mouse[]): void;
  /** A button of that mouse goes down, or comes up again. */
  button(mouse: string, id: string, on: boolean): void;
  /** So far the hand has gone while it holds one, in mm. The pointer does not move meanwhile. */
  pulls(x: number, y: number): void;
  /** Something about the mouse in the window was changed on the mouse itself. */
  turned(what: 'wheel' | 'speed'): void;
  /** Nobody hears it any more. */
  ends(): void;
  /** The window is to show this. */
  shows(name: string): void;
  /** It can be seen, or can't. */
  sight(visible: boolean): void;
}
let ears: Ears | null = null;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// What it says -----------------------------------------------------------------------------------------------------------------------
const known = new Map<string, { text: string; mouse: Mouse }>();
let config: Config = { version: 1, general: {}, devices: {} };
/** What a mouse will say about itself in a moment, and until when that is believed. */
const soon = new Map<string, { until: number; is: HardwareState }>();
/** Those that went to another computer from here: since when, and whether they are really gone by now. */
const went = new Map<string, { since: number; gone: boolean }>();
const whole = (c: Partial<DeviceConfig> = {}): DeviceConfig => ({ ...c, settings: c.settings ?? {}, bindings: { ...c.bindings, buttons: c.bindings?.buttons ?? {} }, profiles: (c.profiles ?? []).map((p) => ({ ...p, bindings: { ...p.bindings, buttons: p.bindings?.buttons ?? {} } })) });
function take(a: AgentState, quiet = false) {
  const s = get();
  ({ config } = a);
  here.works = a.actions ? new Set(a.actions) : null;
  const { permissions: may } = a;
  const news = a.news && newsFor(a.os ?? s.os, a.news).length ? a.news : null;
  if (a.news && !news) void does({ cmd: 'seen-news' });
  const p: Partial<State> = {
    lost: false, os: a.os ?? s.os, desktop: a.desktop ?? '', follows: a.followsApps !== false, version: a.agentVersion, start: a.start ?? s.start, news,
    hears: may.hear ?? !(may.inputMonitoringNeeded && !may.inputMonitoring), presses: may.press ?? may.accessibility ?? true, ...(tells ? null : general(a.config.general)), ...(a.followsApps === false ? { app: 'all' } : null),
  };
  for (const [k, v] of [['update', a.update ?? null], ['rivals', a.conflicts.map(({ id, name }) => ({ id, name }))], ['front', a.activeApp && !/mouse-?master/i.test(a.activeApp.bundleID) ? { id: a.activeApp.bundleID, name: a.activeApp.name } : s.front]] as const) if (!same(s[k], v)) Object.assign(p, { [k]: v });
  const all = a.devices.filter((d) => d.kind !== 'keyboard');
  const mice = all.map((d) => {
    const look = (waits.has(d.id) ? s.sets[d.id] : a.config.devices[d.id])?.look;
    const { state: _, activeProfile: __, busy: ___, ...is } = d;
    const text = JSON.stringify([is, look]);
    const had = known.get(d.id);
    if (had?.text === text) return had.mouse;
    const mouse = seen(d, look);
    known.set(d.id, { text, mouse });
    return mouse;
  }).sort((x, y) => +y.here - +x.here);
  if (mice.length !== s.mice.length || mice.some((m, i) => m !== s.mice[i])) p.mice = mice;
  const [sets, now] = [{ ...s.sets }, { ...s.now }];
  const [t, left] = [performance.now(), { ...s.went }];
  for (const d of all) {
    const c = whole(a.config.devices[d.id]);
    if (!waits.has(d.id) && !same(sets[d.id], c)) sets[d.id] = c;
    const hold = soon.get(d.id);
    const is = { ...d.state };
    for (const k of Object.keys(hold?.is ?? {}) as (keyof HardwareState)[]) {
      if (same(is[k], hold!.is[k]) || t > hold!.until) delete hold!.is[k];
      else Object.assign(is, { [k]: hold!.is[k] });
    }
    if (hold && !Object.keys(hold.is).length) soon.delete(d.id);
    if (!same(now[d.id], is)) now[d.id] = is;
    const trip = went.get(d.id);
    if (trip && !d.online) trip.gone = true;
    if (trip && d.online && (trip.gone || t - trip.since > 6000)) went.delete(d.id), delete left[d.id];
  }
  if (Object.keys(sets).some((id) => sets[id] !== s.sets[id])) p.sets = sets;
  if (Object.keys(now).some((id) => now[id] !== s.now[id])) p.now = now;
  if (!same(left, s.went)) p.went = left;
  // The one that was here last time, or one that is.
  if (!mice.some((m) => m.id === s.mouse) && mice.length) p.mouse = mice[0].id;
  const [free, dpi] = [s.now[s.mouse]?.wheelMode, s.now[s.mouse]?.dpi];
  set(p, quiet);
  if (quiet) return;
  if (p.mice) ears?.mice(s.mice);
  const is = now[s.mouse];
  if (!is || soon.has(s.mouse) || s.now[s.mouse] === is) return;
  if (free && is.wheelMode !== free) ears?.turned('wheel');
  else if (dpi && is.dpi !== dpi) ears?.turned('speed');
}

// What it is told ----------------------------------------------------------------------------------------------------------------------
/** The mice that somebody is just setting. `more`: there is something newer than what was sent last. */
const waits = new Map<string, { more: boolean }>();
const pause = (ms: number) => new Promise((f) => setTimeout(f, ms));
out.mouse = async (id, now) => {
  if (now) soon.set(id, { until: performance.now() + 1500, is: { ...soon.get(id)?.is, ...now } });
  const had = waits.get(id);
  if (had) return void (had.more = true);
  const w = { more: true };
  waits.set(id, w);
  while (w.more) {
    w.more = false;
    await say({ cmd: 'set-device-config', device: id, deviceConfig: get().sets[id] });
    // Whoever drags something changes it with every picture.
    await pause(50);
  }
  waits.delete(id);
  await asks();
  // The mouse itself takes a moment longer.
  if (soon.has(id)) setTimeout(asks, 1600);
};
let tells = 0;
let all: General = {};
out.general = async (g) => {
  all = { ...(tells ? all : config.general), ...g };
  tells++;
  await say({ cmd: 'set-general', general: all });
  tells--;
  if (!tells) await asks();
};
/** How it is now. */
export async function asks() {
  const r = await say({ cmd: 'state' });
  if (r.state) take(r.state);
}
/** Asks for something, and shows what came of it. */
export async function does(...request: Parameters<typeof say>) {
  const r = await say(...request);
  if (r.state) take(r.state);
  else await asks();
  return r;
}
export function goes(id: string, host: number) {
  went.set(id, { since: performance.now(), gone: false });
  set({ went: { ...get().went, [id]: host } });
  void does({ cmd: 'switch-host', device: id, host });
}
export const setups = () => JSON.stringify(config, null, 2);

// What the hand does --------------------------------------------------------------------------------------------------------------------
let keys: ((k: Keys, only: boolean) => void) | null = null;
/** The next keys that are pressed are told, also those that the menu bar would take. Says whether that works: if not the page hears them itself. */
export async function records(f: ((k: Keys, only: boolean) => void) | null): Promise<boolean> {
  keys = f;
  return (await say({ cmd: 'record', flag: !!f })).ok;
}
hear((m) => {
  if (m.event === 'state') return take(m.state);
  if (m.event === 'key') { const { event: _, only, ...is } = m; return keys?.(is, !!only); }
  if (!ears) return;
  if (m.event === 'gone') return set({ lost: true }), ears.ends();
  if (m.event === 'show') return ears.shows(m.name);
  if (m.event === 'window') return watch(m.visible), ears.sight(m.visible);
  const of = get().mice.find((x) => x.id === m.device);
  if (!of) return;
  if (m.event === 'motion') {
    // Whoever tells no numbers is taken for an ordinary one.
    const dpi = get().now[of.id]?.dpi || 1000;
    if (of.id === get().mouse) ears.pulls((m.dx / dpi) * 25.4, (m.dy / dpi) * 25.4);
  } else if (m.event === 'button') {
    const id = m.control === 'thumbwheel' ? 'thumb' : (Object.keys(of.keys).find((k) => of.keys[k] === m.control) ?? m.control);
    // The two that click every page hears by itself.
    if (id !== 'left' && id !== 'right') ears.button(of.id, id, m.pressed);
  }
});
let watches = true;
/** Nobody can see it, so nobody has to be told. */
function watch(on: boolean) {
  if (on === watches) return;
  watches = on;
  void say({ cmd: 'monitor', flag: on });
}
document.addEventListener('visibilitychange', () => (watch(!document.hidden), ears?.sight(!document.hidden)));
/** The first word. Says whether anybody has answered. */
export async function begin(): Promise<boolean> {
  const r = await say({ cmd: 'hello', flag: true });
  if (r.state) take(r.state, true);
  else set({ lost: true }, true);
  return !!r.state;
}
export const follow = (e: Ears) => void (ears = e);
