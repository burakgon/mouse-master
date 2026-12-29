// The mice that are really there. The computer knows what each of them is called, and the mouse itself says how many buttons it
// has. How it looks nobody knows, unless its name is known here: then its glass is a simple one, with as many buttons as it has.
// Where a Mouse Master already runs it knows more: how each of them is set, how much is left in it, and what the hand does with
// buttons that no browser has ever heard of. All of that is only read.
import { guest } from '../kit/dom';
import { clamp } from '../kit/spring';
import { ACT, inRow } from './acts';
import { MICE, MOUSE, MOVES, resembles, usual, type Has, type Mouse, type Way } from './mice';
import { get, type State } from './store';

interface Action { type: string; id?: string; display?: string; button?: string; command?: string; target?: string; name?: string; text?: string; host?: number; mode?: string; click?: Action; up?: Action; down?: Action; left?: Action; right?: Action; steps?: { step: string; id?: string; display?: string; button?: string; ms?: number; command?: string; text?: string }[]; thresholdMM?: number; trigger?: string; repeatVertical?: boolean; repeatHorizontal?: boolean; panSpeed?: number; panInvert?: boolean; zoomSpeed?: number }
interface Bindings { buttons?: Record<string, Action>; thumbwheel?: { type: string; speed?: number; left?: Action; right?: Action }; thumbwheelTap?: Action }
interface Setup {
  firmware?: string;
  controls: string[];
  can: { dpi?: { min: number; max: number; step?: number; defaultValue?: number }; smartShift?: boolean; smartShiftTorque?: boolean; haptics?: boolean; hosts?: number; thumbwheel?: boolean; thumbwheelTap?: boolean };
  now: { dpi?: number; wheelMode?: string; smartShiftThreshold?: number; smartShiftTorque?: number; smoothScrolling?: boolean; haptics?: boolean; hapticsLevel?: number; currentHost?: number; hosts: { name: string }[] };
  settings: { dpiPresets?: number[]; smartShift?: boolean; scrollDirection?: 'natural' | 'standard'; scrollSpeed?: number; scrollAcceleration?: number; thumbwheelInvert?: boolean };
  bindings: Bindings;
  profiles: { name: string; apps: string[]; enabled?: boolean; bindings?: Bindings; dpi?: number }[];
}
interface Heard { name: string; maker: string; link: Mouse['link']; battery: number | null; charging?: boolean; here: boolean; buttons: number; wheel: boolean; side: boolean; setup?: Setup }
interface General { showMenuBarIcon?: boolean; showBatteryInMenuBar?: boolean; osd?: boolean; notifications?: boolean; lowBatteryPercent?: number; appProfiles?: boolean; paused?: boolean; checkForUpdates?: boolean }
interface All { mice: Heard[]; app?: { general: General; hears: boolean; presses: boolean } }
export interface There {
  /** Those that are connected, by what they are called here; and those that are only known. */
  here: string[];
  near: string[];
  /** How the app that runs here is set. */
  app: Partial<State> | null;
  /** Something is not what it was when it was asked last. */
  fresh: boolean;
}
const LIKE: [RegExp, string][] = [
  [/mx master/i, 'master'], [/magic mouse/i, 'touch'], [/naga|scimitar|g600|\bmmo\b/i, 'dozen'], [/vertical|\blift\b|evoluent/i, 'upright'], [/expert mouse|trackball|mx ergo|slimblade|orbit|ergo m57/i, 'ball'],
];
// `?alone`: as if it were a mouse that nobody knows. `?deaf`: only what the system itself says, and nothing of how it is set.
const [ALONE, DEAF, FILM] = ['alone', 'deaf', 'film'].map((x) => new URLSearchParams(location.search).has(x));
let was = '';
let last: There | null = null;
/** There is somebody who hears more than the browser does. */
let follows = false;
/** Those that are there; or null, if there is nobody who could say it. */
export async function hear(): Promise<There | null> {
  // As a guest in another page there is nobody to ask.
  if (guest || ALONE) return null;
  try {
    const r = await fetch('./mouse.json', { signal: AbortSignal.timeout(2500) });
    if (!r.ok || !r.headers.get('content-type')?.includes('json')) return null;
    const text = await r.text();
    if (text === was && last) return { ...last, fresh: false };
    was = text;
    let { mice, app } = JSON.parse(text) as All;
    if (DEAF) (app = undefined), (mice = mice.filter((m) => m.here).map((m) => ({ ...m, setup: undefined })));
    const all = mice.filter((m) => m.name && !/receiver/i.test(m.name)).map((m) => [known(m), m.here] as const);
    const g = app?.general ?? {};
    follows = !!app;
    return (last = {
      fresh: true, here: all.filter(([, here]) => here).map(([id]) => id), near: all.filter(([, here]) => !here).map(([id]) => id),
      app: app ? { paused: !!g.paused, menu: g.showMenuBarIcon !== false, level: g.showBatteryInMenuBar !== false, screen: g.osd !== false, low: g.notifications !== false, lowAt: g.lowBatteryPercent ?? 15, each: g.appProfiles !== false, newer: g.checkForUpdates !== false, hears: app.hears, presses: app.presses } : null,
    });
  } catch {
    // A page that stands by itself hears nothing.
    return null;
  }
}
/** As a person would write it: without its maker, and not all in capitals. */
const tidy = (name: string) =>
  name.replace(/\s+/g, ' ').trim().replace(/^(razer|logitech|logi|steelseries|corsair|microsoft|apple|hp|dell|lenovo|asus|trust|zowie|glorious|kensington|anker)\s+(?=\S)/i, '').split(' ').map((w) => (/^[A-Z]{5,}$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w)).join(' ');
function known(is: Heard): string {
  let m = MICE.find((x) => x.name.toLowerCase() === is.name.toLowerCase() || x.id === `real:${is.name}`);
  if (!m) {
    const id = `real:${is.name}`;
    const like = MOUSE.get(LIKE.find(([r]) => r.test(is.name))?.[1]!);
    // There is no button that the mouse itself does not know of.
    const ids = is.setup ? ['left', 'right', 'wheel', ...['mode', 'forward', 'back'].filter((k) => is.setup!.controls.some((x) => KEYS[x] === k))] : ['left', 'right', 'wheel', 'back', 'forward', 'mode'].slice(0, Math.max(3, is.buttons));
    m = { ...(like ?? { ...MICE[ids.length > 3 ? 0 : 1], ...resembles(ids, get().looks[id]), strange: true }), id, name: tidy(is.name), maker: is.maker, can: {}, firmware: undefined, hz: undefined };
    if (/anywhere|\bgo\b|mini|mobile/i.test(is.name)) m.size = 0.84;
    MICE.push(m), MOUSE.set(m.id, m);
  }
  Object.assign(m, { link: is.link, charging: !!is.charging, battery: is.battery ?? (m.id.startsWith('real:') ? m.battery : null) });
  if (is.setup) Object.assign(m, set(m, is.setup));
  return m.id;
}

// How it is set -----------------------------------------------------------------------------------------------------------------------
/** What the buttons are called there, and here. */
const KEYS: Record<string, string> = { middle: 'wheel', back: 'back', forward: 'forward', gesture: 'gesture', 'mode-shift': 'mode', 'haptic-panel': 'pad', thumbwheel: 'thumb', 'thumbwheel-tap': 'thumb', left: 'left', right: 'right' };
const DIALS: [string, string, string][] = [['dial-steps', 'zoom-out', 'zoom-in'], ['dial-volume', 'volume-down', 'volume-up'], ['dial-brightness', 'brightness-down', 'brightness-up'], ['dial-tabs', 'previous-tab', 'next-tab'], ['dial-spaces', 'space-left', 'space-right'], ['dial-undo', 'undo', 'redo'], ['dial-tracks', 'previous-track', 'next-track']];
const APPS: Record<string, string> = { 'com.apple.safari': 'safari', 'org.blenderfoundation.blender': 'blender', 'com.apple.imovieapp': 'imovie', 'com.microsoft.vscode': 'code', 'com.apple.music': 'music', 'com.apple.photos': 'photos', 'com.apple.notes': 'notes', 'com.apple.mail': 'mail', 'com.apple.preview': 'preview', 'com.apple.dt.xcode': 'xcode', 'com.apple.maps': 'maps', 'com.apple.ical': 'calendar', 'com.apple.freeform': 'freeform', 'com.apple.garageband10': 'garageband', 'md.obsidian': 'obsidian', 'ru.keepcoder.telegram': 'telegram', 'com.brave.browser': 'brave', 'com.mitchellh.ghostty': 'ghostty' };
/** What a job of its is called here. */
function job(a?: Action): string | undefined {
  switch (a?.type) {
    case 'none': return 'nothing';
    case 'builtin': return ACT.has(a.id!) ? a.id : undefined;
    case 'mouse': return { left: 'left-click', right: 'right-click', middle: 'middle-click', back: 'back', forward: 'forward' }[a.button!];
    case 'keys': return `keys|${a.display || 'Keys'}`;
    case 'macro': return inRow((a.steps ?? []).flatMap((x) => (x.step === 'delay' ? `wait|${x.ms ?? 100}` : job({ ...x, type: x.step === 'click' ? 'mouse' : x.step })) ?? []));
    case 'command': return `command|${a.command}`;
    case 'open': return `open|${(a.target ?? '').split('/').filter(Boolean).pop()?.replace(/\.app$/, '') ?? ''}`;
    case 'shortcut': return `shortcut|${a.name}`;
    case 'text': return `text|${a.text}`;
    case 'set-dpi': return 'dpi-cycle';
    case 'shift-dpi': return 'precise';
    case 'switch-host': return `host|${(a.host ?? 0) + 1}`;
  }
}
type Binds = Mouse['binds'];
function read(b: Bindings, came: Binds | null): { binds: Binds; moves: NonNullable<Has['moves']>; turns: NonNullable<Has['turns']> } {
  const binds: Binds = {};
  const moves: NonNullable<Has['moves']> = {};
  const turns: NonNullable<Has['turns']> = {};
  for (const [key, a] of Object.entries(b.buttons ?? {})) {
    const k = KEYS[key];
    if (!k) continue;
    if (a.type !== 'gestures') {
      const id = job(a) ?? came?.[k]?.press;
      if (id) binds[k] = { press: id };
      continue;
    }
    binds[k] = Object.fromEntries((['press', ...MOVES] as Way[]).flatMap((w) => { const id = job(w === 'press' ? a.click : a[w as 'up']); return id ? [[w, id]] : []; }));
    moves[k] = { mode: a.mode === 'pan' ? 'page' : a.mode === 'zoom' ? 'zoom' : 'ways', speed: (a.mode === 'zoom' ? a.zoomSpeed : a.panSpeed) ?? 1, drag: !!a.panInvert, far: Math.round(a.thresholdMM ?? 7), late: a.trigger === 'release', tall: !!a.repeatVertical, wide: !!a.repeatHorizontal };
  }
  const t = b.thumbwheel;
  if (t || came) {
    const [l, r] = [job(t?.left), job(t?.right)];
    const roll = !t || t.type === 'native' || t.type === 'default' ? 'dial-native' : t.type === 'scroll' ? 'dial-side' : t.type === 'zoom' ? 'dial-zoom' : (DIALS.find(([, x, y]) => x === l && y === r)?.[0] ?? 'dial-two');
    binds.thumb = { roll, ...(roll === 'dial-two' ? { left: l, right: r } : {}) };
    turns.thumb = { speed: t?.speed ?? 1 };
  }
  const tap = job(b.thumbwheelTap);
  if (tap) binds.thumb = { ...binds.thumb, press: tap };
  return { binds, moves, turns };
}
function set(m: Mouse, s: Setup): Partial<Mouse> {
  const { can, now, settings } = s;
  const keys = new Set(['left', 'right', 'wheel', ...s.controls.map((k) => KEYS[k]), ...(can.thumbwheel ? ['thumb'] : [])]);
  const controls = m.controls.filter((k) => m.strange || keys.has(k.id)).map((k) => (k.id === 'thumb' ? { ...k, ways: (can.thumbwheelTap ? ['roll', 'press'] : ['roll']) as Way[] } : k));
  // What each of them does without anybody.
  const came: Binds = { ...usual, mode: { press: can.smartShift ? 'wheel-mode-toggle' : 'dpi-cycle' }, gesture: { press: 'nothing' }, pad: { press: 'nothing' } };
  const all = read(s.bindings, came);
  const { smartShiftThreshold: soon = 10 } = now;
  const pull = settings.scrollAcceleration ?? 1;
  const level = now.hapticsLevel ?? 60;
  return {
    controls, came, firmware: s.firmware, binds: { ...came, ...all.binds },
    dpi: can.dpi ? { now: can.dpi.defaultValue ?? now.dpi ?? 1000, min: can.dpi.min, max: can.dpi.max, step: can.dpi.step || 50 } : m.dpi,
    can: { free: can.smartShift, force: can.smartShiftTorque, hosts: can.hosts, haptics: can.haptics },
    has: {
      moves: all.moves, turns: { thumb: { speed: all.turns.thumb?.speed ?? 1, back: !!settings.thumbwheelInvert } },
      wheel: { smooth: now.smoothScrolling ?? true, way: settings.scrollDirection ?? 'pad', speed: settings.scrollSpeed ?? 1, pull: pull < 0.1 ? 0 : pull < 0.8 ? 1 : pull < 1.5 ? 2 : 3, free: now.wheelMode === 'free-spin', lets: settings.smartShift ?? (soon > 0 && soon < 255), soon: clamp(soon / 50), force: clamp((now.smartShiftTorque ?? 50) / 100) },
      point: { dpi: now.dpi ?? 1000, ...(settings.dpiPresets?.length ? { steps: settings.dpiPresets } : {}) },
      taps: { on: now.haptics ?? true, force: level < 25 ? 0 : level < 50 ? 1 : level < 75 ? 2 : 3 },
      hosts: can.hosts ? { names: Array.from({ length: can.hosts }, (_, i) => now.hosts[i]?.name ?? ''), at: now.currentHost ?? 0, here: now.currentHost ?? 0 } : undefined,
      apps: Object.fromEntries(s.profiles.filter((p) => p.enabled !== false).flatMap((p) => { const id = p.apps.map((x) => APPS[x.toLowerCase()]).find((x) => x); return id ? [[id, { ...read(p.bindings ?? {}, null), dpi: p.dpi }]] : []; })),
    },
  };
}

// What the hand does --------------------------------------------------------------------------------------------------------------------
export interface Ears {
  /** A button of that mouse goes down, or comes up again. */
  button(mouse: string, id: string, on: boolean): void;
  /** The wheel under the thumb goes round, or rests again. */
  turns(mouse: string, on: boolean): void;
  /** So far the hand has gone while it holds one, in mm. The pointer does not move meanwhile. */
  pulls(mouse: string, x: number, y: number): void;
  /** Something about them is different. */
  other(): void;
  /** Nobody hears it any more. */
  ends(): void;
}
/** As long as somebody looks at the window it hears what the hand does. */
export function follow(ears: Ears) {
  if (!follows || FILM) return;
  let line: EventSource | null = null;
  const id = (name: string) => MICE.find((m) => m.id === `real:${name}` || m.name === name)?.id;
  const go = () => {
    if (document.hidden) return void (line?.close(), (line = null));
    if (line) return;
    line = new EventSource('./mouse-live');
    line.onmessage = (e) => {
      const m = JSON.parse(e.data) as { k: 'button' | 'moves' | 'way' | 'state' | 'gone'; of?: string; id?: string; on?: boolean; x?: number; y?: number };
      if (m.k === 'state') return ears.other();
      if (m.k === 'gone') return ears.ends();
      const of = id(m.of!);
      if (!of) return;
      if (m.k === 'moves') ears.pulls(of, m.x!, m.y!);
      else if (m.k === 'button' && m.id === 'thumbwheel') ears.turns(of, !!m.on);
      // The two that click every browser hears by itself.
      else if (m.k === 'button' && KEYS[m.id!] && m.id !== 'left' && m.id !== 'right') ears.button(of, KEYS[m.id!], !!m.on);
    };
    line.onerror = () => ears.ends();
  };
  document.addEventListener('visibilitychange', go);
  go();
}
