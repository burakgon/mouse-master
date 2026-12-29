// The lines of every page but the one with the buttons: how the pointer goes, how the wheel scrolls, the computers a mouse knows,
// how it taps the hand, what there is to know about it, what counts for the whole app, and what is new in it.
import type { AgentState } from '../../contract/types';
import cheese from './art/free-cheese.webp';
import nobody from './art/nobody-home.webp';
import pushed from './art/pushed-around.webp';
import moon from './art/maker.png';
import { changes, newer } from './data/changes';
import { does, goes, setups } from './data/live';
import { bound, far, feels, fresh, get, hostsOf, mouse, moveOf, named, pointOf, set, setMove, setPoint, setSpeed, setTaps, setTurn, setWheel, speed, tapsOf, tune, turnOf, wheelOf, looksLike, type At } from './data/store';
import { lookers, LOOKS, type Control } from './data/mice';
import { lookOf } from './glass/shapes';
import { demo, say } from './host';
import { after } from './kit/clock';
import { mini } from './kit/dom';
import { TAPS, type Tap } from './data/taps';
import { clamp } from './kit/spring';
import type { Row } from './ui/rows';
import { done, tick, tock } from './voice';

export interface Ears {
  /** The lines are others now. */
  again(): void;
  /** Three notches of the wheel, as it is set now; and the dots of the pointer. */
  rolls(): void;
  dots(): void;
  /** It goes to that computer. The line is there. */
  goes(n: number, line: HTMLElement): void;
  taps(x: Tap): void;
  /** What the computer would show just now. */
  shows(): void;
  /** It gets another name. */
  names(): void;
  /** It looks like this one, whose small picture is there. */
  likes(look: string, el: HTMLElement): void;
}
export const HOME = 'https://github.com/burakgon/mouse-master';
const flip = (on: boolean, f: (on: boolean) => void) => ({ on, set: (v: boolean) => (tock(v, 0.08), f(v)) });
const log = (v: number, min: number, max: number) => clamp(Math.log(v / min) / Math.log(max / min));
const exp = (v: number, min: number, max: number) => min * (max / min) ** v;
const num = (n: number) => n.toLocaleString('en');
const link = (name: string) => void say({ cmd: 'open-url', name });

/** What an update is doing, in a line, and what can be done about it. */
export function update(s = get()): { says: string; does?: string } | null {
  const u = s.update;
  if (!u) return null;
  const is = `Mouse Master ${u.latestVersion ?? ''}`.trim();
  if (u.phase === 'ready') return { says: `${is} is here`, does: 'Restart' };
  if (u.phase === 'installing') return { says: `${is} takes over…` };
  if (u.phase === 'downloading') return { says: `${is} is on its way, ${Math.round((u.progress ?? 0) * 100)}%` };
  if (u.available) return { says: `There is ${is}`, does: 'Get it' };
  return null;
}
/** It takes over now. The window comes back by itself. */
export const takesOver = () => void does({ cmd: 'install-update' });

export class Pages {
  /** Older versions are shown too. */
  private older = false;
  constructor(private ears: Ears) {}
  rows(at: At): Row[] {
    this.older &&= at === 'news';
    return at === 'pointer' ? this.pointer() : at === 'scrolling' ? this.scrolling() : at === 'computers' ? this.computers() : at === 'haptics' ? this.haptics() : at === 'about' ? this.about() : at === 'settings' ? this.settings() : at === 'news' ? this.news() : [];
  }
  /** What stands above the buttons as long as something is in the way of all of them. */
  first(): Row[] {
    const s = get();
    const mac = s.os === 'mac';
    const allows = (id: 'hears' | 'presses', title: string, sub: string): Row => ({ id, title, sub, wide: true, does: { name: 'Allow', strong: true, run: () => void does({ cmd: 'allow', name: id === 'hears' ? 'hear' : 'press' }) } });
    const all: Row[] = [];
    if (!s.hears || !s.presses) all.push({ id: 'locked', title: mac ? 'macOS asks you first' : 'The system asks you first', head: true });
    if (!s.hears) all.push(allows('hears', 'Hear the mouse', mac ? 'Switch on Mouse Master in Input Monitoring' : 'It asks for your password, once'));
    if (!s.presses) all.push(allows('presses', 'Press keys for you', mac ? 'Switch on Mouse Master in Accessibility' : 'It asks for your password, once'));
    for (const r of s.rivals) all.push({ id: `rival-${r.id}`, title: `${r.name} wants this mouse too`, sub: 'Only one of them can have it', wide: true, does: { name: `Quit ${r.name}`.length > 18 ? 'Quit it' : `Quit ${r.name}`, run: () => void does({ cmd: 'quit-conflict', name: r.id }) } });
    if (all.length && mouse().id) all.push({ id: 'then', title: 'And what your mouse does then', head: true });
    return all;
  }
  /** Nobody is home. */
  empty(): Row[] {
    return [...this.first(), { id: 'nobody', title: 'Nobody is home', sub: 'Connect a mouse, any mouse: with a cable, a receiver or Bluetooth. It is here by itself.', wide: true, art: { src: nobody, width: 860, height: 473, alt: 'Somebody bends down and looks into a mouse hole full of light, and a friend leans beside it.' } }];
  }
  /** Something that a mouse can only do in steps is said in steps. */
  private round(v: number) {
    const { min, max, step, only } = mouse().dpi;
    const is = exp(v, min, max);
    return only ? only.reduce((a, x) => (Math.abs(x - is) < Math.abs(a - is) ? x : a)) : clamp(Math.round(is / step) * step, min, max);
  }
  private pointer(): Row[] {
    const { ears } = this;
    const m = mouse();
    const p = pointOf();
    const { min, max, step, now } = m.dpi;
    if (!step) return [{ id: 'speed', title: 'Speed', sub: `Your mouse knows only one, so ${get().os === 'mac' ? 'your Mac' : 'your computer'} makes more or less of it`, wide: true, slide: { value: log(p.dpi, 200, 3000), mark: log(1000, 200, 3000), says: (v) => `${Math.round(exp(v, 200, 3000) / 10)}%`, set: (v) => (setPoint({ dpi: Math.round(exp(v, 200, 3000) / 10) * 10 }), ears.dots()) } }];
    const all: Row[] = [{ id: 'speed', title: 'Speed', wide: true, slide: { value: log(p.dpi, min, max), mark: log(now, min, max), says: (v) => `${num(this.round(v))} dpi`, set: (v) => (setPoint({ dpi: this.round(v) }), ears.dots()) } }];
    const next = m.controls.find((k) => bound(k.id, 'press', { ...get(), app: 'all' }).id === 'dpi-cycle');
    const steps = [...p.steps].sort((a, b) => a - b).filter((x) => x <= max);
    all.push({
      id: 'steps', title: 'Speeds to choose from', sub: next ? `${next.name}: from one to the next` : 'For a button that does “Next speed”',
      chips: {
        all: steps.map((x) => ({ id: String(x), name: num(x), less: steps.length > 2 ? () => (setPoint({ steps: steps.filter((y) => y !== x) }), ears.again()) : undefined })),
        at: () => String(pointOf().dpi),
        set: (id) => (tick(0.05), setPoint({ dpi: +id }), ears.dots(), ears.again()),
        // What one can add is the speed it has now.
        more: steps.length < 6 ? { name: () => (steps.includes(pointOf().dpi) ? '' : num(pointOf().dpi)), add: () => (setPoint({ steps: [...steps, pointOf().dpi] }), ears.again()) } : undefined,
      },
    });
    const top = Math.min(1600, max);
    all.push({ id: 'slow', title: 'Slow speed', sub: 'While a button with “Slow pointer” is held', slide: { value: log(p.slow, min, top), says: (v) => `${num(Math.round(exp(v, min, top) / step) * step)} dpi`, set: (v) => setPoint({ slow: Math.round(exp(v, min, top) / step) * step }) } });
    if (m.hz) all.push({ id: 'hz', title: 'Tells where it is', sub: 'More often feels closer, and needs more battery', slide: { value: Math.max(0, m.hz.indexOf(p.hz)) / (m.hz.length - 1), stops: m.hz.length, says: (v) => `${num(m.hz![Math.round(v * (m.hz!.length - 1))])} times a second`, set: (v) => (setPoint({ hz: m.hz![Math.round(v * (m.hz!.length - 1))] }), tick(0.05)) } });
    if (m.can.memory) all.push({ id: 'here', title: 'Use what is set here', sub: 'And not what is in the memory of the mouse', flip: flip(p.here, (on) => setPoint({ here: on })) });
    return all;
  }
  /** In one app the pointer may be slower or faster. */
  speed(): Row[] {
    const m = mouse();
    const { min, max, now } = m.dpi;
    const { dpi, own } = speed();
    return [
      { id: 'own', title: 'Same as everywhere', wide: true, flip: flip(!own, (on) => (setSpeed(on ? null : pointOf().dpi), this.ears.dots(), this.ears.again())) },
      ...(own ? [{ id: 'dpi', title: 'Speed', wide: true, slide: { value: log(dpi, min, max), mark: log(now, min, max), says: (v: number) => `${num(this.round(v))} dpi`, set: (v: number) => (setSpeed(this.round(v)), this.ears.dots()) } }] : []),
    ];
  }
  private scrolling(): Row[] {
    const { ears } = this;
    const w = wheelOf();
    const { can, controls } = mouse();
    const ways = ['natural', 'standard', 'pad'] as const;
    const pulls = ['off', 'gentle', 'normal', 'strong'];
    const all: Row[] = [];
    if (can.smooth) all.push({ id: 'smooth', title: 'Smooth scrolling', sub: 'It glides, and does not jump', flip: flip(w.smooth, (on) => (setWheel({ smooth: on }), ears.rolls())) });
    if (can.way) all.push({ id: 'way', title: 'Direction', pick: { all: ['Natural', 'Classic', get().os === 'mac' ? 'Like macOS' : 'Like Linux'], at: ways.indexOf(w.way), set: (i) => (setWheel({ way: ways[i] }), ears.rolls()) } });
    if (can.flip) all.push({ id: 'flip', title: 'The other way round', sub: 'Only for this mouse', flip: flip(w.flip, (on) => (setWheel({ flip: on }), ears.rolls())) });
    if (can.pace) all.push({ id: 'speed', title: 'Speed', slide: { value: log(w.speed, 0.3, 3), mark: log(1, 0.3, 3), says: (v) => `${exp(v, 0.3, 3).toFixed(1)}×`, set: (v, last) => (setWheel({ speed: Math.round(exp(v, 0.3, 3) * 10) / 10 }), last && ears.rolls()) } });
    if (can.pull) all.push({ id: 'pull', title: 'Faster when you turn faster', slide: { value: w.pull / 3, stops: 4, says: (v) => pulls[Math.round(v * 3)], set: (v, last) => (setWheel({ pull: Math.round(v * 3) }), tick(0.05), last && ears.rolls()) } });
    if (can.free)
      all.push(
        { id: 'free', title: 'The wheel turns', pick: { all: ['In clicks', 'Freely'], at: w.free ? 1 : 0, set: (i) => setWheel({ free: !!i }) } },
        { id: 'lets', title: 'Free when you spin it', sub: 'And back to clicks when it stops', idle: () => wheelOf().free, flip: flip(w.lets, (on) => setWheel({ lets: on })) },
        { id: 'soon', title: 'It lets go', idle: () => wheelOf().free || !wheelOf().lets, slide: { value: w.soon, says: (v) => (v < 0.2 ? 'at a light push' : v < 0.45 ? 'soon' : v < 0.75 ? 'later' : 'only at a strong push'), set: (v) => setWheel({ soon: v }) } },
      );
    if (can.force) all.push({ id: 'force', title: 'Strength of the clicks', idle: () => wheelOf().free, slide: { value: w.force, says: (v) => `${Math.max(1, Math.round(v * 100))}%`, set: (v) => setWheel({ force: v }) } });
    const thumb = controls.find((k) => k.turns);
    if (thumb) all.push({ id: 'thumb', title: thumb.name, wide: true, go: () => set({ at: 'part', open: thumb.id, way: 'roll' }) });
    return all;
  }
  private computers(): Row[] {
    const { names, at, here } = hostsOf();
    const { id, can } = mouse();
    const gone = at !== here;
    // Once it is with another one nobody here can call it back, but the button under it can.
    return names.map((name, i): Row => ({
      id: `host-${i}`, title: name || 'Free', sub: i === at ? 'Your mouse is here' : !name ? 'Hold the button under the mouse until it blinks' : gone ? 'The button under the mouse goes there' : 'Press to go there',
      wide: true, go: gone ? undefined : (el) => this.ears.goes(i, el), asks: i !== here ? { title: `Go to ${name}? The mouse leaves this one.`, yes: 'Go', no: 'Stay' } : undefined,
      host: { n: i + 1, on: i === at, empty: !name, rename: can.names && !gone ? (to) => void does({ cmd: 'set-host-name', device: id, host: i, name: to }).then(() => this.ears.again()) : undefined },
    }));
  }
  private haptics(): Row[] {
    const { on, force } = tapsOf();
    const hard = ['Light', 'Medium', 'Strong', 'Very strong'];
    const idle = () => !tapsOf().on;
    const knows = TAPS.filter((x) => mouse().can.haptics?.includes(x.id));
    const feel = (x?: Tap) => x && this.ears.taps(x);
    return [
      { id: 'haptics', title: 'Haptics', sub: 'The mouse taps your hand', flip: flip(on, (v) => (setTaps({ on: v }), v && feel(knows[0]))) },
      { id: 'force', title: 'Strength', idle, slide: { value: force / 3, stops: 4, says: (v) => hard[Math.round(v * 3)], set: (v) => (setTaps({ force: Math.round(v * 3) }), feel(knows[0])) } },
      ...(knows.length ? [{ id: 'taps', title: 'Feel one', idle, wide: true, chips: { all: knows.map((x) => ({ id: x.id, name: x.name })), set: (id: string) => feel(TAPS.find((x) => x.id === id)) } }] : []),
    ];
  }
  private about(): Row[] {
    const m = mouse();
    const { can } = m;
    const looks = m.strange ? lookers(m.controls.map((k) => k.id)) : [];
    const facts: [string, string, string | null | undefined][] = [
      ['error', 'Something is wrong', m.error],
      ['battery', 'Battery', m.battery === null ? (m.link === 'Cable' ? 'none, it has a cable' : null) : `${m.battery}%${m.charging ? ', and it charges' : m.here ? '' : ' when it was here'}`],
      ['link', 'Connected by', !m.here ? 'not here now' : { Bluetooth: 'Bluetooth', Cable: 'cable', Receiver: 'its receiver' }[m.link]],
      ['maker', 'Made by', m.maker || null],
      ['firmware', 'Software in the mouse', m.firmware],
      ['buttons', 'Buttons and wheels', String(m.controls.length)],
      ['more', 'And more', [can.free && 'free wheel', can.haptics && 'haptics', can.hosts && `${can.hosts} computers`, can.memory && 'own memory'].filter(Boolean).join(', ') || null],
    ];
    return [
      { id: 'name', title: 'Name', says: () => named(m), pen: true, go: () => this.ears.names() },
      ...(looks.length > 1 ? [{ id: 'looks', title: 'Looks like', chips: { all: looks.map((id) => ({ id, name: LOOKS[id], picture: mini(`${id}-lit`) })), at: () => lookOf(mouse().shape.key!), set: (id: string, el: HTMLElement) => this.ears.likes(id, el) } }] : []),
      ...facts.filter(([, , says]) => says).map(([id, title, says]) => ({ id, title, says: says! })),
      { id: 'renew', title: 'As it was in the beginning', wide: m.here, asks: { title: 'Forget everything you have set for it?', yes: 'Forget it', no: 'Keep it' }, go: () => void does({ cmd: 'reset-device', device: m.id }).then(() => (fresh(m.id), done(), this.ears.again())) },
      ...(m.here ? [] : [{ id: 'gone', title: 'Remove this mouse', wide: true, asks: { title: `Remove ${named(m)}?`, yes: 'Remove', no: 'Keep it' }, go: () => void does({ cmd: 'forget-device', device: m.id }) }]),
    ];
  }
  private settings(): Row[] {
    const { ears } = this;
    const s = get();
    const mac = s.os === 'mac';
    const allows = (id: 'hears' | 'presses', title: string, sub: string): Row => (s[id] ? { id, title, sub, says: 'Allowed' } : { id, title, sub, does: { name: 'Allow', strong: true, run: () => void does({ cmd: 'allow', name: id === 'hears' ? 'hear' : 'press' }) } });
    const is = update(s);
    const on = <K extends 'each' | 'menu' | 'level' | 'screen' | 'sounds' | 'low' | 'newer'>(id: K, title: string, sub?: string, more: Partial<Row> = {}, then?: (on: boolean) => void): Row => ({ id, title, sub, ...more, flip: flip(s[id], (v) => (tune({ [id]: v }), then?.(v))) });
    return [
      ...(is ? [{ id: 'update', title: is.says, sub: is.does ? (is.does === 'Restart' ? 'It takes a second, and nothing you have set is lost' : undefined) : undefined, wide: true, ...(is.does ? { does: { name: is.does, strong: true, run: takesOver } } : null) }] : []),
      { id: 'on', title: 'Mouse Master is on', sub: 'Off, your mouse is as it came', wide: true, flip: flip(!s.paused, (v) => tune({ paused: !v })) },
      { id: 'start', title: 'Open at login', flip: flip(s.start, (v) => (set({ start: v }), void does({ cmd: 'set-start', flag: v }))) },
      s.follows ? on('each', 'A setup for every app', undefined, {}, () => set({ app: 'all' })) : { id: 'each', title: 'A setup for every app', sub: 'Not on this desktop: it doesn’t say which one is in front' },
      on('menu', mac ? 'Show in the menu bar' : 'Show in the tray'),
      ...(mac ? [on('level', 'With the battery level', undefined, { idle: () => !get().menu })] : []),
      { id: 'h1', title: 'What it tells you', head: true },
      on('screen', 'Changes, on the screen', 'Speed, wheel and battery', {}, (v) => v && ears.shows()),
      on('sounds', 'Sounds', undefined, {}, (v) => v && done()),
      on('low', 'When the battery is low'),
      { id: 'lowAt', title: 'That is', idle: () => !get().low, slide: { value: (s.lowAt - 5) / 45, stops: 10, says: (v) => `at ${Math.round(5 + v * 45)}%`, set: (v) => (tune({ lowAt: Math.round(5 + v * 45) }), tick(0.04)) } },
      { id: 'h2', title: mac ? 'What macOS allows' : 'What the system allows', head: true },
      allows('hears', 'Hear the mouse', mac ? 'Input Monitoring' : 'Access to the device'),
      allows('presses', 'Press keys for you', mac ? 'Accessibility' : 'A virtual keyboard'),
      { id: 'h3', title: 'The app itself', head: true },
      ...(s.update ? [on('newer', 'Update by itself', 'While this window is closed'), { id: 'check', title: 'Look for an update', go: (el: HTMLElement) => looks(el) }] : []),
      { id: 'new', title: `What is new in ${s.version}`, go: () => set({ at: 'news', open: null }) },
      { id: 'out', title: 'Save all setups', go: (el) => saves(el) },
      { id: 'in', title: 'Open saved setups', go: (el) => opens(el, () => ears.again()) },
      { id: 'wrong', title: 'Tell us what is wrong', go: () => link(`${HOME}/issues`) },
      { id: 'code', title: 'Look at the source code', go: () => link(HOME) },
      { id: 'cheese', title: '', art: { src: cheese, width: 860, height: 450, alt: 'Somebody walks out of a giant mousetrap with the cheese, and a friend holds the bar.' }, wide: true },
      { id: 'maker', title: 'Made by BGN Research', sub: 'Free and open source. There is no trap.', wide: true, maker: { sign: moon, run: () => link('https://bgnresearch.com') } },
    ];
  }
  /** What is new since the version that was here before, and on demand everything before that. */
  private news(): Row[] {
    const s = get();
    const since = s.news;
    const every = changes(s.os);
    const fresh = every.filter((c, i) => (since ? newer(c.version, since) : i === 0));
    const all = this.older ? every : fresh.length ? fresh : every.slice(0, 1);
    const day = (d: string) => (d ? new Date(`${d}T12:00`).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' }) : '');
    return [
      { id: 'pushed', title: '', art: { src: pushed, width: 860, height: 358, alt: 'Somebody lies on a giant mouse, and a friend pushes it along on its own light.' }, wide: true },
      ...all.map((c): Row => ({ id: `v-${c.version}`, title: `Mouse Master ${c.version}`, sub: day(c.date), points: c.points, wide: true })),
      ...(all.length < every.length ? [{ id: 'older', title: 'Earlier versions', wide: true, go: () => ((this.older = true), this.ears.again()) }] : []),
    ];
  }
  /** How it feels to hold a button down and move. */
  feels(k: Control): Row[] {
    const v = moveOf(k.id);
    const says = (x: number) => `${exp(x, 0.25, 4).toFixed(1)}×`;
    const pace: Row = { id: 'pace', title: 'Speed', wide: v.mode === 'zoom', slide: { value: log(v.speed, 0.25, 4), mark: 0.5, says, set: (x) => setMove(k.id, { speed: Math.round(exp(x, 0.25, 4) * 10) / 10 }) } };
    if (v.mode === 'zoom') return [pace];
    if (v.mode === 'page') return [pace, { id: 'drag', title: 'The page sticks to the hand', flip: flip(v.drag, (on) => setMove(k.id, { drag: on })) }];
    return [
      { id: 'far', title: 'So far it has to go', slide: { value: (v.far - 3) / 17, stops: 18, says: (x) => `${Math.round(3 + x * 17)} mm`, set: (x) => setMove(k.id, { far: Math.round(3 + x * 17) }) } },
      { id: 'late', title: 'Only when let go', flip: flip(v.late, (on) => setMove(k.id, { late: on })) },
      { id: 'tall', title: 'Goes on while you move', sub: 'Up and down', flip: flip(v.tall, (on) => setMove(k.id, { tall: on })) },
      { id: 'across', title: 'Goes on while you move', sub: 'Left and right', flip: flip(v.wide, (on) => setMove(k.id, { wide: on })) },
    ];
  }
  turns(k: Control): Row[] {
    const v = turnOf(k.id);
    const still = bound(k.id, 'roll').id === 'dial-native';
    return [
      ...(still ? [] : [{ id: 'pace', title: 'Speed', slide: { value: log(v.speed, 0.25, 4), mark: 0.5, says: (x: number) => `${exp(x, 0.25, 4).toFixed(1)}×`, set: (x: number) => setTurn(k.id, { speed: Math.round(exp(x, 0.25, 4) * 10) / 10 }) } }]),
      // That is so in every app.
      ...(get().app === 'all' ? [{ id: 'back', title: 'The other way round', flip: flip(v.back, (on) => setTurn(k.id, { back: on })) }] : []),
    ];
  }
}
/** The line says for a moment what came of it. */
function tells(el: HTMLElement, text: string, stays = 3200) {
  const at = el.querySelector<HTMLElement>('.goes, .value.told');
  if (!at) return;
  const goes = el.querySelector<HTMLElement>('.goes') ?? (at as HTMLElement & { was?: HTMLElement }).was!;
  const says = Object.assign(document.createElement('span'), { className: 'value told news', textContent: text, was: goes });
  at.replaceWith(says);
  after(stays, () => says.isConnected && says.replaceWith(goes));
}
async function looks(el: HTMLElement) {
  tells(el, 'It is looking…', 60000);
  const r = await does({ cmd: 'check-updates' });
  tells(el, r.text || r.error || 'This is the newest');
}
async function saves(el: HTMLElement) {
  if (demo) return tells(el, 'Not in an example');
  const r = await say({ cmd: 'save', name: 'Mouse Master setups.json', text: setups() });
  if (r.ok || r.error) tells(el, r.ok ? 'Saved' : r.error!);
}
async function opens(el: HTMLElement, then: () => void) {
  if (demo) return tells(el, 'Not in an example');
  const r = await say({ cmd: 'open' });
  if (!r.ok || !r.text) return void (r.error && tells(el, r.error));
  try {
    const all = JSON.parse(r.text) as Partial<AgentState['config']>;
    if (typeof all.devices !== 'object' || !all.devices) throw 0;
    const set_ = await does({ cmd: 'set-config', name: r.text });
    then(), tells(el, set_.ok ? 'It is all back' : (set_.error ?? 'That is something else'));
  } catch {
    tells(el, 'That is something else');
  }
}
export { far, feels, goes, looksLike };
