// Where other rules apply. Only what is different there is written down.
import type { Os } from './acts';
import type { Way } from './mice';
export interface App {
  id: string;
  name: string;
  icon?: string;
  /** It exists only there. */
  only?: Os;
  binds: Record<string, Partial<Record<Way, string>>>;
  /** The pointer is slower or faster there. */
  dpi?: number;
  /** The colour of the light, for as long as this app is meant. */
  light?: [number, number, number];
}
const TABS = { up: 'new-tab', down: 'close-tab', left: 'previous-tab', right: 'next-tab' };
const MUSIC = { up: 'volume-up', down: 'volume-down', left: 'previous-track', right: 'next-track' };
const WEB: App['binds'] = { right: TABS, mode: { press: 'refresh' }, gesture: { press: 'reopen-tab', ...TABS }, thumb: { roll: 'dial-tabs' }, middle: { press: 'new-tab' }, k7: { press: 'refresh' }, k10: { press: 'new-tab' }, swipe: { roll: 'dial-tabs' }, tap: { press: 'zoom-in' } };
export const APPS: App[] = [
  { id: 'all', name: 'Everywhere', binds: {} },
  { id: 'safari', light: [0.42, 0.8, 1.42], name: 'Safari', icon: 'safari', only: 'mac', binds: WEB },
  { id: 'zen', light: [1.36, 0.8, 0.6], name: 'Zen', icon: 'zen', only: 'linux', binds: WEB },
  { id: 'blender', light: [1.46, 0.78, 0.34], name: 'Blender', icon: 'blender', dpi: 600, binds: { wheel: { press: 'zoom-reset' }, back: { press: 'undo' }, forward: { press: 'redo' }, thumb: { roll: 'dial-zoom' }, mode: { press: 'precise' }, pad: { press: 'copy' }, ring: { roll: 'dial-zoom' }, k1: { press: 'undo' }, k2: { press: 'redo' }, k7: { press: 'zoom-in' }, k8: { press: 'zoom-out' }, swipe: { roll: 'dial-zoom' } } },
  { id: 'imovie', light: [1.02, 0.68, 1.5], name: 'iMovie', icon: 'imovie', only: 'mac', binds: { wheel: { press: 'play-pause' }, back: { press: 'undo' }, forward: { press: 'cut' }, thumb: { roll: 'dial-zoom' }, ring: { roll: 'dial-zoom' }, k1: { press: 'cut' }, k2: { press: 'play-pause' }, swipe: { roll: 'dial-side' } } },
  { id: 'office', light: [1.4, 0.7, 0.42], name: 'ONLYOFFICE', icon: 'onlyoffice', only: 'linux', binds: { wheel: { press: 'paste-plain' }, back: { press: 'undo' }, forward: { press: 'redo' }, gesture: { press: 'find' }, thumb: { roll: 'dial-zoom' }, ring: { roll: 'dial-zoom' }, k1: { press: 'undo' }, k2: { press: 'redo' }, swipe: { roll: 'dial-zoom' }, tap: { press: 'find' } } },
  { id: 'code', light: [0.36, 1.02, 1.3], name: 'Visual Studio Code', icon: 'visual-studio-code', binds: { wheel: { press: 'find' }, back: { press: 'previous-tab' }, forward: { press: 'next-tab' }, gesture: { press: 'spotlight' }, k1: { press: 'previous-tab' }, k2: { press: 'next-tab' }, middle: { press: 'save' }, tap: { press: 'find' } } },
  { id: 'music', light: [1.5, 0.52, 0.66], name: 'Music', icon: 'music', only: 'mac', binds: { wheel: { press: 'play-pause' }, right: MUSIC, back: { press: 'previous-track' }, forward: { press: 'next-track' }, thumb: { roll: 'dial-volume' }, ring: { roll: 'dial-volume' }, k1: { press: 'previous-track' }, k2: { press: 'next-track' }, swipe: { roll: 'dial-tracks' }, tap: { press: 'play-pause' } } },
  { id: 'stremio', light: [0.82, 0.72, 1.5], name: 'Stremio', icon: 'stremio', only: 'linux', binds: { wheel: { press: 'play-pause' }, right: MUSIC, back: { press: 'escape' }, forward: { press: 'fullscreen' }, thumb: { roll: 'dial-volume' }, ring: { roll: 'dial-volume' }, k1: { press: 'play-pause' }, swipe: { roll: 'dial-tracks' }, tap: { press: 'play-pause' } } },
];
const LIGHT: Record<string, [number, number, number]> = { photos: [1.3, 0.86, 0.7], notes: [1.4, 1.02, 0.4], mail: [0.4, 0.84, 1.4], preview: [0.5, 0.86, 1.36], xcode: [0.4, 0.8, 1.46], maps: [0.56, 1.22, 0.72], calendar: [1.44, 0.6, 0.56], freeform: [0.6, 1, 1.24], garageband: [1.44, 0.72, 0.36], obsidian: [0.94, 0.7, 1.5], telegram: [0.42, 0.92, 1.36], brave: [1.46, 0.7, 0.44], ghostty: [0.5, 0.8, 1.44] };
/** More of them, for whoever adds one. */
export const MORE: App[] = [
  ...[['photos', 'Photos'], ['notes', 'Notes'], ['mail', 'Mail'], ['preview', 'Preview'], ['xcode', 'Xcode'], ['maps', 'Maps'], ['calendar', 'Calendar'], ['freeform', 'Freeform'], ['garageband', 'GarageBand']].map(([id, name]) => ({ id, name, icon: id, only: 'mac' as const, binds: {}, light: LIGHT[id] })),
  ...[['obsidian', 'Obsidian'], ['telegram', 'Telegram'], ['brave', 'Brave'], ['ghostty', 'Ghostty']].map(([id, name]) => ({ id, name, icon: id, binds: {}, light: LIGHT[id] })),
];
