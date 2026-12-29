// The mice. Every one has a shape, buttons that can be told apart by a hand, and things it can do that others can not.
import * as S from '../glass/shapes';
import type { Shape } from '../glass/shape';
import type { Hosts, Move, PointSet, Taps, Turn, WheelSet } from './store';

/** What a hand does with a button: it presses it, holds it down and moves, or turns it. */
export type Way = 'press' | 'up' | 'down' | 'left' | 'right' | 'roll';
export const MOVES: Way[] = ['up', 'down', 'left', 'right'];
export interface Control {
  id: string;
  name: string;
  /** Where its string passes, in mm. */
  at: [number, number];
  /** What a browser calls it. */
  sees?: number;
  ways: Way[];
  /** Something has to click. */
  fixed?: boolean;
  /** It turns. */
  turns?: boolean;
}
export interface Can {
  /** Its wheel can let go and run free; and how hard its clicks are can be set. */
  free?: boolean;
  force?: boolean;
  /** So many computers know it. */
  hosts?: number;
  /** It taps the hand. */
  haptics?: boolean;
  /** It has a memory of its own. */
  memory?: boolean;
}
/** How a mouse is set already, by a Mouse Master that runs on this computer. */
export interface Has {
  moves?: Record<string, Partial<Move>>;
  turns?: Record<string, Partial<Turn>>;
  wheel?: Partial<WheelSet>;
  point?: Partial<PointSet>;
  taps?: Partial<Taps>;
  hosts?: Hosts;
  apps?: Record<string, { binds: Mouse['binds']; moves?: Record<string, Partial<Move>>; dpi?: number }>;
}
export interface Mouse {
  id: string;
  name: string;
  maker: string;
  shape: Shape;
  link: 'Bluetooth' | 'Cable' | 'Receiver';
  battery: number | null;
  charging?: boolean;
  controls: Control[];
  dpi: { now: number; min: number; max: number; step: number };
  hz?: number[];
  can: Can;
  firmware?: string;
  binds: Record<string, Partial<Record<Way, string>>>;
  /** What its buttons do without anybody, where that is something else. */
  came?: Record<string, Partial<Record<Way, string>>>;
  has?: Has;
  /** Nobody knows what it looks like, but its owner can say it. */
  strange?: boolean;
  /** How large it is shown, against the others. */
  size?: number;
}
const c = (id: string, name: string, x: number, y: number, more: Partial<Control> = {}): Control => ({ id, name, at: [x, y], ways: ['press', ...MOVES], ...more });
const click = (x: number, y: number) => c('left', 'Left button', x, y, { sees: 0, ways: ['press'], fixed: true });
const other = (x: number, y: number) => c('right', 'Right button', x, y, { sees: 2 });
const wheel = (x: number, y: number) => c('wheel', 'Wheel', x, y, { sees: 1 });
export const NAMES: Record<string, string> = { left: 'Left button', wheel: 'Wheel', right: 'Right button', back: 'Back side button', forward: 'Front side button' };
export const usual: Record<string, Partial<Record<Way, string>>> = { left: { press: 'left-click' }, right: { press: 'right-click' }, wheel: { press: 'middle-click' }, back: { press: 'back' }, forward: { press: 'forward' } };

export const MICE: Mouse[] = [
  {
    id: 'racer', name: 'Viper V3 Pro', maker: 'Razer', shape: S.racer, link: 'Receiver', battery: 64, can: { memory: true }, firmware: '1.07',
    controls: [click(-15, 45), wheel(0, 39), other(15, 33), c('forward', 'Front side button', -30, 18, { sees: 4 }), c('mode', 'Behind the wheel', 0, 16.5), c('back', 'Back side button', -30, -3, { sees: 3 })],
    dpi: { now: 1600, min: 100, max: 35000, step: 50 }, hz: [500, 1000, 2000, 4000, 8000],
    binds: { ...usual, mode: { press: 'dpi-cycle' } },
  },
  {
    id: 'office', name: 'Office Mouse', maker: '', shape: S.office, link: 'Cable', battery: null, can: {},
    controls: [click(-14, 45), wheel(0, 34), other(14, 26)],
    dpi: { now: 1000, min: 1000, max: 1000, step: 0 }, binds: { left: usual.left, right: usual.right, wheel: usual.wheel },
  },
  {
    id: 'master', name: 'MX Master 4', maker: 'Logitech', shape: S.master, link: 'Bluetooth', battery: 82, size: 0.96, can: { free: true, force: true, hosts: 3, haptics: true }, firmware: '24.0.7',
    controls: [
      click(-12, 47), wheel(2, 38), c('gesture', 'Thumb button', -31.5, 27), other(17, 31), c('thumb', 'Thumb wheel', -31, 7.5, { ways: ['roll', 'press'], turns: true }), c('mode', 'Behind the wheel', 2, 12),
      c('forward', 'Front side button', -30, -8, { sees: 4 }), c('back', 'Back side button', -30.6, -21, { sees: 3 }), c('pad', 'Thumb rest', -39.6, -29),
    ],
    dpi: { now: 1000, min: 200, max: 8000, step: 50 },
    binds: { ...usual, mode: { press: 'wheel-mode-toggle' }, thumb: { roll: 'dial-side' }, gesture: { press: 'mission-control', up: 'mission-control', down: 'app-expose', left: 'space-left', right: 'space-right' } },
  },
  {
    id: 'touch', name: 'Magic Mouse', maker: 'Apple', shape: S.touch, link: 'Bluetooth', battery: 91, can: {}, firmware: '3.1.2',
    controls: [click(-14, 41), other(14, 30), c('swipe', 'Two fingers sideways', 0, 3, { ways: ['roll'], turns: true }), c('tap', 'Tap with two fingers', 0, -20, { ways: ['press'] })],
    dpi: { now: 1300, min: 400, max: 2600, step: 100 }, binds: { left: usual.left, right: usual.right, tap: { press: 'mission-control' }, swipe: { roll: 'dial-spaces' } },
  },
  {
    id: 'upright', name: 'Vertical Mouse', maker: 'Anker', shape: S.upright, link: 'Receiver', battery: 47, size: 0.92, can: {},
    controls: [click(0, 45), c('forward', 'Front side button', -28, 21, { sees: 4 }), wheel(11, 27), other(24, 18), c('back', 'Back side button', -28, 0, { sees: 3 }), c('mode', 'Behind the wheel', 8.5, 4)],
    dpi: { now: 1000, min: 400, max: 4000, step: 100 }, binds: { ...usual, mode: { press: 'dpi-cycle' } },
  },
  {
    id: 'ball', name: 'Expert Mouse', maker: 'Kensington', shape: S.ball, link: 'Cable', battery: null, size: 0.62, can: {},
    controls: [c('middle', 'Upper left button', -38, 53, { sees: 1 }), c('forward', 'Upper right button', 40, 52, { sees: 4 }), c('ring', 'Ring around the ball', -32.5, 6, { ways: ['roll'], turns: true }), { ...click(-41, -36), name: 'Lower left button' }, { ...other(41, -42), name: 'Lower right button' }],
    dpi: { now: 800, min: 400, max: 1600, step: 400 }, binds: { left: usual.left, right: usual.right, middle: { press: 'middle-click' }, forward: { press: 'back' }, ring: { roll: 'dial-scroll' } },
  },
  {
    id: 'dozen', name: 'Naga V2 Pro', maker: 'Razer', shape: S.dozen, link: 'Receiver', battery: 38, size: 0.96, can: { free: true, force: true, memory: true }, firmware: '1.12',
    controls: [click(-7, 49), other(22, 48), wheel(4, 38), ...Array.from({ length: 12 }, (_, i) => c(`k${i + 1}`, `Key ${i + 1}`, -34.2 + (i % 3) * 6.2, 24 - Math.floor(i / 3) * 12.4)), c('mode', 'Behind the wheel', 4, 12)],
    dpi: { now: 1600, min: 100, max: 30000, step: 50 }, hz: [125, 500, 1000, 4000],
    binds: {
      left: usual.left, right: usual.right, wheel: usual.wheel, mode: { press: 'dpi-cycle' }, k1: { press: 'back' }, k2: { press: 'forward' }, k3: { press: 'copy' }, k4: { press: 'paste' }, k5: { press: 'undo' }, k6: { press: 'screenshot-region' },
      k7: { press: 'mission-control' }, k8: { press: 'play-pause' }, k9: { press: 'mute' }, k10: { press: 'new-tab' }, k11: { press: 'close-tab' }, k12: { press: 'nothing' },
    },
  },
];
/** What a mouse that nobody knows may look like. */
export const LOOKS: Record<string, string> = { racer: 'Long and low', office: 'Short', master: 'With a rest for the thumb', upright: 'Upright' };
/** Which of them have a place for all of these buttons. */
export const lookers = (ids: readonly string[]) => Object.keys(LOOKS).filter((x) => ids.every((id) => MOUSE.get(x)!.shape.parts.some((p) => p.id === id)));
/** Its glass has the buttons that it has itself, and no other, in the order in which they are named. */
export function resembles(ids: readonly string[], look?: string): Pick<Mouse, 'shape' | 'controls'> {
  const all = lookers(ids);
  const base = MOUSE.get(look && all.includes(look) ? look : all.includes('office') ? 'office' : (all[0] ?? 'racer'))!;
  return { shape: S.own(ids, base.shape), controls: ids.flatMap((id) => base.controls.find((k) => k.id === id) ?? []) };
}
/** Any mouse, once a hand has shown what there is on it. Before that: a place where it could stand. */
export function mine(found: readonly string[] | null, look?: string): Mouse {
  const { shape, controls } = resembles(found ?? [], look);
  return {
    id: 'mine', name: found ? 'Your mouse' : 'Another mouse', maker: '', shape, strange: true, link: 'Cable', battery: null, controls, can: {},
    dpi: { now: 1000, min: 1000, max: 1000, step: 0 }, binds: Object.fromEntries(controls.map((k) => [k.id, usual[k.id]])),
  };
}
const MINE = MICE.length;
export const MOUSE = new Map(MICE.map((m) => [m.id, m]));
export function learnt(found: readonly string[] | null, look?: string) {
  MICE[MINE] = mine(found, look);
  MOUSE.set('mine', MICE[MINE]);
}
/** What stands for it in a list: what it does when it is pressed, or turned. */
export const mainWay = (k: Control): Way => k.ways[0];
export const canMove = (k: Control) => k.ways.includes('up');

/** What would fit well, for places where nothing is yet. */
const FITS: Record<string, Partial<Record<Way, string[]>>> = {
  right: { press: ['right-click'], up: ['mission-control'], down: ['app-expose'], left: ['space-left'], right: ['space-right'] },
  wheel: { press: ['middle-click', 'mission-control'], up: ['tile-fill'], down: ['minimize'], left: ['tile-left'], right: ['tile-right'] },
  back: { press: ['back', 'copy', 'undo'], up: ['copy'], down: ['paste'], left: ['undo'], right: ['redo'] },
  forward: { press: ['forward', 'paste', 'redo'], up: ['screenshot-region'], down: ['emoji'], left: ['previous-track'], right: ['next-track'] },
  gesture: { press: ['mission-control', 'app-switcher'] },
  mode: { press: ['dpi-cycle', 'precise', 'mute'], up: ['volume-up'], down: ['volume-down'], left: ['previous-track'], right: ['next-track'] },
  pad: { press: ['apps', 'play-pause', 'screenshot-region', 'emoji'] },
  thumb: { roll: ['dial-side', 'dial-volume', 'dial-zoom'], press: ['play-pause', 'mute', 'middle-click'] },
  ring: { roll: ['dial-scroll', 'dial-volume', 'dial-zoom'] },
  swipe: { roll: ['dial-spaces', 'dial-tabs', 'dial-side'] },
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
const PAGES: Partial<Record<Way, string[]>> = { press: ['reopen-tab', 'new-tab', 'close-tab'], up: ['new-tab', 'home'], down: ['close-tab', 'end'], left: ['back', 'previous-tab'], right: ['forward', 'next-tab'], roll: ['dial-tabs', 'dial-zoom'] };
const SONGS: Partial<Record<Way, string[]>> = { press: ['play-pause', 'next-track', 'mute'], up: ['volume-up'], down: ['volume-down'], left: ['previous-track'], right: ['next-track'], roll: ['dial-volume', 'dial-tracks'] };
/** And what is done most in an app. */
const IN: Record<string, Partial<Record<Way, string[]>>> = {
  safari: PAGES, zen: PAGES, music: SONGS, stremio: SONGS,
  blender: { press: ['undo', 'redo', 'save'], up: ['zoom-in'], down: ['zoom-out'], left: ['undo'], right: ['redo'], roll: ['dial-zoom', 'dial-undo'] },
  imovie: { press: ['play-pause', 'cut', 'undo'], up: ['zoom-in'], down: ['zoom-out'], left: ['undo'], right: ['redo'], roll: ['dial-zoom', 'dial-side'] },
  office: { press: ['copy', 'paste-plain', 'undo'], up: ['home'], down: ['end'], left: ['undo'], right: ['redo'], roll: ['dial-zoom', 'dial-undo'] },
  code: { press: ['find', 'terminal', 'save'], up: ['home'], down: ['end'], left: ['previous-tab', 'undo'], right: ['next-tab', 'redo'], roll: ['dial-tabs', 'dial-undo', 'dial-zoom'] },
};
export const fits = (control: string, way: Way, app: string): string[] =>
  [...new Set([...(IN[app]?.[way] ?? []), ...((FITS[control] ?? FITS.back)[way] ?? []), ...(GOES[way] ?? [])])].slice(0, 5);
