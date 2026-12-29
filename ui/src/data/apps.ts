// The apps: those that have a setup of their own, those that there are on this computer, and what is worth setting in which.
import type { AppInfo } from '../../../contract/types';
import { say } from '../host';
import { titles } from './acts';
import type { Binds, Way } from './mice';

export interface App {
  /** The id of its setup, or `all`. */
  id: string;
  name: string;
  /** What the system calls it. */
  ids: string[];
  on: boolean;
}
export const ALL: App = { id: 'all', name: 'Everywhere', ids: [], on: true };

// What it is good for ------------------------------------------------------------------------------------------------------------------
interface Kind {
  is: RegExp;
  /** What suits the buttons in it. */
  binds: Record<string, Binds>;
  /** And what is done most in it. */
  fits: Partial<Record<Way, string[]>>;
}
const TABS = { up: 'new-tab', down: 'close-tab', left: 'previous-tab', right: 'next-tab' };
const SONGS = { up: 'volume-up', down: 'volume-down', left: 'previous-track', right: 'next-track' };
const DRAWS: Kind['binds'] = { wheel: { press: 'zoom-reset' }, back: { press: 'undo' }, forward: { press: 'redo' }, mode: { press: 'precise' }, thumb: { roll: 'dial-zoom' } };
const KINDS: Kind[] = [
  {
    is: /safari|chrom|firefox|brave|browser|\bzen\b|vivaldi|opera|librewolf|epiphany|falkon|\bedge\b|edgemac|waterfox|\barc\b/i,
    binds: { right: TABS, gesture: { press: 'reopen-tab', ...TABS }, mode: { press: 'refresh' }, thumb: { roll: 'dial-tabs' } },
    fits: { press: ['reopen-tab', 'new-tab', 'close-tab'], up: ['new-tab', 'home'], down: ['close-tab', 'end'], left: ['back', 'previous-tab'], right: ['forward', 'next-tab'], roll: ['dial-tabs', 'dial-zoom'] },
  },
  {
    is: /music|spotify|\bvlc\b|iina|\bmpv\b|stremio|elisa|rhythmbox|quicktime|apple\.tv|plex|deezer|tidal|haruna|celluloid|podcast/i,
    binds: { wheel: { press: 'play-pause' }, right: SONGS, gesture: { press: 'play-pause', ...SONGS }, back: { press: 'previous-track' }, forward: { press: 'next-track' }, thumb: { roll: 'dial-volume' } },
    fits: { press: ['play-pause', 'next-track', 'mute'], up: ['volume-up'], down: ['volume-down'], left: ['previous-track'], right: ['next-track'], roll: ['dial-volume', 'dial-tracks'] },
  },
  {
    is: /imovie|final ?cut|finalcut|resolve|premiere|kdenlive|shotcut|openshot|capcut|logic\.?pro|garageband|ableton|audacity/i,
    binds: { wheel: { press: 'play-pause' }, back: { press: 'undo' }, forward: { press: 'cut' }, thumb: { roll: 'dial-zoom' } },
    fits: { press: ['play-pause', 'cut', 'undo'], up: ['zoom-in'], down: ['zoom-out'], left: ['undo'], right: ['redo'], roll: ['dial-zoom', 'dial-side'] },
  },
  {
    is: /blender|figma|sketch|photoshop|illustrator|indesign|lightroom|affinity|pixelmator|gimp|inkscape|krita|freecad|autocad|fusion|cinema|houdini|darktable|penpot|freeform|miro|openscad|orca|bambu|prusa/i,
    binds: DRAWS,
    fits: { press: ['undo', 'redo', 'save'], up: ['zoom-in'], down: ['zoom-out'], left: ['undo'], right: ['redo'], roll: ['dial-zoom', 'dial-undo'] },
  },
  {
    is: /vscode|visual ?studio|cursor|\bzed\b|dev\.zed|xcode|jetbrains|intellij|pycharm|webstorm|goland|clion|rider|sublime|\bnova\b|\bkate\b|kdevelop|android ?studio|emacs|\bcode\b/i,
    binds: { wheel: { press: 'find' }, back: { press: 'previous-tab' }, forward: { press: 'next-tab' }, thumb: { roll: 'dial-tabs' } },
    fits: { press: ['find', 'terminal', 'save'], up: ['home'], down: ['end'], left: ['previous-tab', 'undo'], right: ['next-tab', 'redo'], roll: ['dial-tabs', 'dial-undo', 'dial-zoom'] },
  },
  {
    is: /onlyoffice|libreoffice|openoffice|microsoft\.(word|excel|powerpoint|outlook|onenote)|iwork|\b(word|excel|powerpoint|pages|numbers|keynote)\b|\.notes|obsidian|notion|textedit|\bbear\b|craft|preview|okular|evince|acrobat/i,
    binds: { wheel: { press: 'paste-plain' }, back: { press: 'undo' }, forward: { press: 'redo' }, mode: { press: 'find' }, thumb: { roll: 'dial-zoom' } },
    fits: { press: ['copy', 'paste-plain', 'undo'], up: ['home'], down: ['end'], left: ['undo'], right: ['redo'], roll: ['dial-zoom', 'dial-undo'] },
  },
];
export const kindOf = (a: Pick<App, 'ids' | 'name'>): Kind | undefined => (a.ids.length ? KINDS.find((k) => k.is.test(`${a.name} ${a.ids.join(' ')}`)) : undefined);

// Those that there are -------------------------------------------------------------------------------------------------------------------
let all: Promise<AppInfo[]> | null = null;
/** Every app of this computer, by its name. */
export const installed = () =>
  (all ??= say({ cmd: 'apps' }).then((r) => {
    // Something new may be there the next time.
    setTimeout(() => (all = null), 60000);
    const list = r.ok && r.text ? (JSON.parse(r.text) as AppInfo[]).sort((a, b) => a.name.localeCompare(b.name)) : [];
    for (const { id, name } of list) titles.of.set(id.toLowerCase(), name);
    return list;
  }));
// Somebody opens an app whose name is not known yet.
titles.asks = () => {
  titles.asks = () => {};
  void installed().then(() => colours.news());
};

// What they look like, and which light they have --------------------------------------------------------------------------------------------
type Light = [number, number, number];
const pictures = new Map<string, Promise<string>>();
const there = new Map<string, string>();
const lights = new Map<string, Light>();
const EMPTY = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 22 22%22%3E%3Crect x=%222%22 y=%222%22 width=%2218%22 height=%2218%22 rx=%225%22 fill=%22%23fff%22 fill-opacity=%22.14%22/%3E%3C/svg%3E';
/** Something is known about an app now: its name, or the colour of its light. */
export const colours = { news: (): void => {} };
function load(id: string): Promise<string> {
  if (!pictures.has(id)) pictures.set(id, say({ cmd: 'icon', name: id }).then(async (r) => {
    const src = r.ok && r.text ? r.text : EMPTY;
    const img = Object.assign(new Image(), { src });
    await img.decode().catch(() => {});
    there.set(id, src);
    const light = src === EMPTY ? null : shines(img);
    if (light) lights.set(id, light), colours.news();
    return src;
  }));
  return pictures.get(id)!;
}
/** What its picture shines like: the colours in it that are colours, all of them together, as bright as white. */
function shines(img: HTMLImageElement): Light | null {
  const c = Object.assign(document.createElement('canvas'), { width: 24, height: 24 });
  const x = c.getContext('2d', { willReadFrequently: true });
  if (!x || !img.naturalWidth) return null;
  x.drawImage(img, 0, 0, 24, 24);
  const d = x.getImageData(0, 0, 24, 24).data;
  let [r, g, b, n] = [0, 0, 0, 0];
  for (let i = 0; i < d.length; i += 4) {
    const [p, q, s] = [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255];
    const w = (Math.max(p, q, s) - Math.min(p, q, s)) ** 1.5 * (d[i + 3] / 255);
    (r += p * w), (g += q * w), (b += s * w), (n += w);
  }
  if (n < 9) return null;
  // Never quite one colour alone, or the glass would be only a lamp.
  const top = Math.max(r, g, b);
  const lit = [r, g, b].map((v) => 0.34 + 0.66 * (v / top));
  const all = 0.3 * lit[0] + 0.5 * lit[1] + 0.2 * lit[2];
  return lit.map((v) => Math.min(1.5, (v / all) * 0.94)) as Light;
}
export const lightOf = (a: Pick<App, 'ids'>): Light | null => a.ids.map((id) => lights.get(id)).find((l) => !!l) ?? null;
const near = new IntersectionObserver((all) => {
  for (const { target, isIntersecting } of all) if (isIntersecting) near.unobserve(target), void load((target as HTMLImageElement).dataset.app!).then((src) => ((target as HTMLImageElement).src = src));
});
/** The picture of an app. It comes as soon as somebody could see it. */
export function iconOf(ids: readonly string[], size: number, cls = '', alt = ''): HTMLImageElement {
  const id = ids[0] ?? '';
  const el = Object.assign(new Image(size, size), { className: cls, alt, draggable: false, src: there.get(id) ?? EMPTY });
  el.dataset.app = id;
  if (id && !there.has(id)) near.observe(el);
  return el;
}
/** Those that will be asked for in a moment. */
export const fetches = (all: readonly App[]) => all.forEach((a) => a.ids[0] && void load(a.ids[0]));
