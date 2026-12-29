// The mice. The agent says which ones there are, what they are called and which buttons they have; here is what they look like,
// and what a person would call each of their buttons.
import type { Device } from '../../../contract/types';
import * as S from '../glass/shapes';
import type { Shape } from '../glass/shape';

/** What a hand does with a button: it presses it, holds it down and moves, or turns it. */
export type Way = 'press' | 'up' | 'down' | 'left' | 'right' | 'roll';
export const MOVES: Way[] = ['up', 'down', 'left', 'right'];
export type Binds = Partial<Record<Way, string>>;
export interface Control {
  id: string;
  name: string;
  /** What the browser calls it. */
  sees?: number;
  ways: Way[];
  /** Something has to click. */
  fixed?: boolean;
  /** It turns. */
  turns?: boolean;
}
/** What there is to set about it. */
export interface Can {
  /** The wheel: it glides; its direction, one of three or only the other way round; how fast, and faster when it is turned faster. */
  smooth?: boolean;
  way?: boolean;
  flip?: boolean;
  pace?: boolean;
  pull?: boolean;
  /** It can let go and run free; and how hard its clicks are. */
  free?: boolean;
  force?: boolean;
  /** So many computers know it, and it keeps their names. */
  hosts?: number;
  names?: boolean;
  /** It taps the hand, in these ways. */
  haptics?: string[];
  /** It has a memory of its own. */
  memory?: boolean;
  /** The mouse knows only one speed, and the system makes more or less of it. */
  speed?: boolean;
}
export interface Mouse {
  id: string;
  /** What it says itself. */
  name: string;
  maker: string;
  shape: Shape;
  /** How large it is shown, against the others. */
  size?: number;
  /** Nobody knows what it looks like, but its owner can say it. */
  strange?: boolean;
  /** The system passes on what it does: a button that it has not told of yet is there once it was pressed. */
  plain?: boolean;
  /** It is connected now. */
  here: boolean;
  link: 'Bluetooth' | 'Cable' | 'Receiver';
  battery: number | null;
  charging: boolean;
  firmware?: string;
  controls: Control[];
  /** What the agent calls them. */
  keys: Record<string, string>;
  /** What each of them does without anybody. */
  came: Record<string, Binds>;
  /** `step`: 0 where it knows only one. */
  dpi: { now: number; min: number; max: number; step: number; only?: number[] };
  hz?: number[];
  can: Can;
  /** Something is wrong with it, in a sentence. */
  error?: string;
}

// What they look like ------------------------------------------------------------------------------------------------------------------
const SHAPES: Record<string, Shape> = { racer: S.racer, office: S.office, master: S.master, touch: S.touch, upright: S.upright, ball: S.ball, dozen: S.dozen };
const SIZES: Record<string, number> = { master: 0.96, upright: 0.92, ball: 0.62, dozen: 0.96 };
/** Those whose name says it. */
const LIKE: [RegExp, string][] = [
  [/magic mouse/i, 'touch'], [/naga|scimitar|g600|\bmmo\b/i, 'dozen'], [/vertical|\blift\b|evoluent/i, 'upright'],
  [/expert mouse|slimblade|orbit/i, 'ball'], [/mx master|mx ergo|\bm5(70|75)|triathlon/i, 'master'],
];
/** Some are smaller than their shape. */
const SMALL = /anywhere|\bgo\b|mini|mobile|pebble|\blift\b/i;
/** What its owner may say, where nobody knows. */
export const LOOKS: Record<string, string> = { racer: 'Long and low', office: 'Short', master: 'With a rest for the thumb', upright: 'Upright' };
const has = (look: string, id: string) => SHAPES[look].parts.some((p) => p.id === id);
const placed = (id: string) => Object.keys(LOOKS).some((x) => has(x, id));
/** Which of them have a place for all of these buttons that can have one. */
export const lookers = (ids: readonly string[]) => Object.keys(LOOKS).filter((x) => ids.every((id) => !placed(id) || has(x, id)));
function resembles(ids: readonly string[], look?: string): string {
  const all = lookers(ids);
  return look && all.includes(look) ? look : all.includes('office') ? 'office' : (all[0] ?? 'racer');
}

// What their buttons are called ----------------------------------------------------------------------------------------------------------
/** The agent's names for them, and what they are here: by where they are, so that the glass knows them too. */
const IDS: Record<string, string> = { middle: 'wheel', 'mode-shift': 'mode', 'haptic-panel': 'pad' };
const OF: Record<string, Record<string, string>> = { ball: { middle: 'middle', back: 'forward' } };
const NAMES: Record<string, string> = {
  left: 'Left button', right: 'Right button', wheel: 'Wheel', back: 'Back side button', forward: 'Front side button', mode: 'Behind the wheel', dpi: 'Speed button',
  gesture: 'Thumb button', pad: 'Thumb rest', thumb: 'Thumb wheel', 'scroll-left': 'Wheel, pushed left', 'scroll-right': 'Wheel, pushed right',
};
const ITS: Record<string, Record<string, string>> = { ball: { left: 'Lower left button', right: 'Lower right button', middle: 'Upper left button', forward: 'Upper right button' } };
const SEES: Record<string, number> = { left: 0, middle: 1, right: 2, back: 3, forward: 4 };
const ORDER = ['left', 'right', 'wheel', 'mode', 'dpi', 'gesture', 'forward', 'back'];
/** The large ones first, then what is around them. */
const rank = (id: string) => ORDER.indexOf(id) + 1 || 90;
const CAME: Record<string, string> = { left: 'left-click', right: 'right-click', middle: 'middle-click', back: 'back', forward: 'forward', dpi: 'dpi-cycle', 'scroll-left': 'scroll-left', 'scroll-right': 'scroll-right' };

/** As a person would write it: without its maker, and not all in capitals. */
const tidy = (name: string) =>
  name.replace(/\s+/g, ' ').trim().replace(/^(razer|logitech|logi|steelseries|corsair|microsoft|apple|hp|dell|lenovo|asus|trust|zowie|glorious|kensington|anker)\s+(?=\S)/i, '').split(' ').map((w) => (/^[A-Z]{5,}$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w)).join(' ') || 'Mouse';

/** `look`: what its owner says it looks like. */
export function seen(d: Device, look?: string): Mouse {
  const { capabilities: c, state } = d;
  const known = LIKE.find(([r]) => r.test(d.name))?.[1];
  const told = d.controls.filter((x) => x.key !== 'left');
  const by = (l: string | undefined, key: string) => {
    if (l === 'dozen' && /^button-\d+$/.test(key)) return `k${+key.slice(7) - 5}`;
    // A button for the speed stands where others have the one behind the wheel.
    if (key === 'dpi' && !told.some((x) => x.key === 'mode-shift')) return 'mode';
    return OF[l ?? '']?.[key] ?? IDS[key] ?? key;
  };
  const plainly = ['left', ...told.map((x) => by(undefined, x.key)), ...(c.thumbwheel ? ['thumb'] : [])];
  const like = known ?? resembles(plainly, look);
  const keys: Record<string, string> = { left: 'left', ...Object.fromEntries(told.map((x) => [by(like, x.key), x.key])) };
  const name = (id: string, says?: string) => ITS[like]?.[id] ?? NAMES[id] ?? (/^k\d+$/.test(id) ? `Key ${id.slice(1)}` : (says ?? id));
  const controls: Control[] = [
    { id: 'left', name: name('left'), sees: 0, ways: ['press'], fixed: true },
    ...told.map((x): Control => ({ id: by(like, x.key), name: name(by(like, x.key), x.name), sees: SEES[x.key], ways: x.gestures ? ['press', ...MOVES] : ['press'] })),
    ...(c.thumbwheel ? [{ id: 'thumb', name: name('thumb'), turns: true, ways: (c.thumbwheelTap ? ['roll', 'press'] : ['roll']) as Way[] }] : []),
  ];
  controls.sort((a, b) => rank(a.id) - rank(b.id));
  const came: Record<string, Binds> = Object.fromEntries(Object.entries(keys).map(([id, key]) => [id, { press: key === 'mode-shift' ? (c.smartShift ? 'wheel-mode-toggle' : 'dpi-cycle') : (CAME[key] ?? 'nothing') }]));
  if (c.thumbwheel) came.thumb = { roll: 'dial-native', press: 'nothing' };
  const { dpi } = c;
  const only = dpi?.values?.length ? [...dpi.values].sort((a, b) => a - b) : undefined;
  return {
    id: d.id, name: tidy(d.name), maker: d.maker ?? '', plain: d.plain, here: d.online, strange: !known, controls, keys, came, size: (SIZES[like] ?? 1) * (SMALL.test(d.name) ? 0.86 : 1),
    // A ball and its ring belong to the body, and not to the buttons.
    shape: S.own([...controls.map((k) => k.id), 'ball', 'ring'], SHAPES[like]),
    link: ({ bluetooth: 'Bluetooth', usb: 'Cable', receiver: 'Receiver' } as const)[d.connection.transport] ?? 'Cable',
    battery: d.battery?.percent ?? null, charging: !!d.battery?.charging, firmware: d.firmware?.[0]?.version.replace(/\b0+(?=\d)/g, ''), error: d.error ?? undefined,
    dpi: dpi && dpi.max > dpi.min ? { now: dpi.defaultValue || state.dpi || 1000, min: only?.[0] ?? dpi.min, max: only?.[only.length - 1] ?? dpi.max, step: dpi.step || 50, only } : { now: 1000, min: 1000, max: 1000, step: 0 },
    hz: c.reportRates && c.reportRates.length > 1 ? [...c.reportRates].sort((a, b) => a - b) : undefined,
    can: {
      smooth: c.smoothScroll, way: c.scrollDirection, flip: !c.scrollDirection && c.invertScroll, pace: c.scrollSpeed, pull: c.scrollAcceleration, free: c.smartShift, force: c.smartShiftTorque,
      hosts: c.hosts && c.hosts > 1 ? c.hosts : undefined, names: c.hostNamesWritable, haptics: c.haptics ? (c.waveforms ?? []) : undefined, memory: c.onboard, speed: c.pointerSpeed,
    },
  };
}
/** Where a mouse could be. */
export const NONE: Mouse = { id: '', name: 'No mouse', maker: '', shape: S.own([]), here: false, link: 'Cable', battery: null, charging: false, controls: [], keys: {}, came: {}, dpi: { now: 1000, min: 1000, max: 1000, step: 0 }, can: {} };

/** What stands for it in a list: what it does when it is pressed, or turned. */
export const mainWay = (k: Control): Way => k.ways[0];
export const canMove = (k: Control) => k.ways.includes('up');

// What would fit well, for places where nothing is yet -----------------------------------------------------------------------------------
const FITS: Record<string, Partial<Record<Way, string[]>>> = {
  right: { press: ['right-click'], up: ['mission-control'], down: ['app-expose'], left: ['space-left'], right: ['space-right'] },
  wheel: { press: ['middle-click', 'mission-control'], up: ['tile-fill'], down: ['minimize'], left: ['tile-left'], right: ['tile-right'] },
  back: { press: ['back', 'copy', 'undo'], up: ['copy'], down: ['paste'], left: ['undo'], right: ['redo'] },
  forward: { press: ['forward', 'paste', 'redo'], up: ['screenshot-region'], down: ['emoji'], left: ['previous-track'], right: ['next-track'] },
  gesture: { press: ['mission-control', 'app-switcher'] },
  mode: { press: ['dpi-cycle', 'precise', 'mute'], up: ['volume-up'], down: ['volume-down'], left: ['previous-track'], right: ['next-track'] },
  pad: { press: ['apps', 'play-pause', 'screenshot-region', 'emoji'] },
  thumb: { roll: ['dial-side', 'dial-volume', 'dial-zoom'], press: ['play-pause', 'mute', 'middle-click'] },
};
/** What suits a way by itself: what goes left, goes left. */
const GOES: Partial<Record<Way, string[]>> = {
  press: ['mission-control', 'copy', 'paste', 'play-pause', 'screenshot-region'],
  up: ['mission-control', 'volume-up', 'tile-fill', 'home', 'zoom-in'],
  down: ['app-expose', 'show-desktop', 'volume-down', 'minimize', 'end'],
  left: ['space-left', 'back', 'previous-tab', 'previous-track', 'tile-left'],
  right: ['space-right', 'forward', 'next-tab', 'next-track', 'tile-right'],
  roll: ['dial-volume', 'dial-zoom', 'dial-tabs'],
};
/** `kind`: what is done most in an app of that kind. */
export const fits = (control: string, way: Way, kind?: Partial<Record<Way, string[]>>): string[] =>
  [...new Set([...(kind?.[way] ?? []), ...((FITS[control] ?? FITS.back)[way] ?? []), ...(GOES[way] ?? [])])].slice(0, 5);
