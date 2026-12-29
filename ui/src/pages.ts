// The lines of every page but the one with the buttons: how the pointer goes, how the wheel scrolls, the computers a mouse knows,
// how it taps the hand, what there is to know about it, and what counts for the whole app.
import { bound, forget, get, hostsOf, mouse, moveOf, named, pointOf, renew, set, setHosts, setMove, setPoint, setSpeed, setTaps, setTurn, setWheel, speed, tapsOf, turnOf, wheelOf, type Page } from './data/store';
import { lookers, LOOKS, type Control } from './data/mice';
import { lookOf } from './glass/shapes';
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
  /** It is not to be seen any more. */
  leaves(): void;
  /** It gets another name. */
  names(): void;
  /** It looks like this one, whose small picture is there. */
  likes(look: string, el: HTMLElement): void;
  begins(): void;
}
const flip = (on: boolean, f: (on: boolean) => void) => ({ on, set: (v: boolean) => (tock(v, 0.08), f(v)) });
const log = (v: number, min: number, max: number) => clamp(Math.log(v / min) / Math.log(max / min));
const exp = (v: number, min: number, max: number) => min * (max / min) ** v;
const num = (n: number) => n.toLocaleString('en');

export class Pages {
  constructor(private ears: Ears) {}
  rows(at: Page | 'settings'): Row[] {
    return at === 'pointer' ? this.pointer() : at === 'scrolling' ? this.scrolling() : at === 'computers' ? this.computers() : at === 'haptics' ? this.haptics() : at === 'about' ? this.about() : at === 'settings' ? this.settings() : [];
  }
  /** Something that a mouse can only do in steps is said in steps. */
  private round(v: number) {
    const { min, max, step } = mouse().dpi;
    return clamp(Math.round(exp(v, min, max) / step) * step, min, max);
  }
  private pointer(): Row[] {
    const { ears } = this;
    const m = mouse();
    const p = pointOf();
    const { min, max, step, now } = m.dpi;
    if (!step) return [{ id: 'speed', title: 'Speed', sub: 'This mouse knows only one. The computer makes more or less of it.', wide: true, slide: { value: p.dpi / 2000, mark: 0.5, says: (v) => `${Math.round(v * 200)}%`, set: (v) => (setPoint({ dpi: Math.max(20, v * 2000) }), ears.dots()) } }];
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
    const m = mouse();
    const ways = ['natural', 'standard', 'pad'] as const;
    const pulls = ['off', 'gentle', 'normal', 'strong'];
    const all: Row[] = [
      { id: 'smooth', title: 'Smooth scrolling', sub: 'It glides, and does not jump', flip: flip(w.smooth, (on) => (setWheel({ smooth: on }), ears.rolls())) },
      { id: 'way', title: 'Direction', pick: { all: ['Natural', 'Classic', get().os === 'mac' ? 'Like macOS' : 'Like Linux'], at: ways.indexOf(w.way), set: (i) => (setWheel({ way: ways[i] }), ears.rolls()) } },
      { id: 'speed', title: 'Speed', slide: { value: log(w.speed, 0.3, 3), mark: log(1, 0.3, 3), says: (v) => `${exp(v, 0.3, 3).toFixed(1)}×`, set: (v, last) => (setWheel({ speed: Math.round(exp(v, 0.3, 3) * 10) / 10 }), last && ears.rolls()) } },
      { id: 'pull', title: 'Faster when you turn faster', slide: { value: w.pull / 3, stops: 4, says: (v) => pulls[Math.round(v * 3)], set: (v, last) => (setWheel({ pull: Math.round(v * 3) }), tick(0.05), last && ears.rolls()) } },
    ];
    if (m.can.free)
      all.push(
        { id: 'free', title: 'The wheel turns', pick: { all: ['In clicks', 'Freely'], at: w.free ? 1 : 0, set: (i) => (setWheel({ free: !!i }), ears.shows()) } },
        { id: 'lets', title: 'Free when you spin it', sub: 'And back to clicks when it stops', idle: () => wheelOf().free, flip: flip(w.lets, (on) => setWheel({ lets: on })) },
        { id: 'soon', title: 'It lets go', idle: () => wheelOf().free || !wheelOf().lets, slide: { value: w.soon, says: (v) => (v < 0.2 ? 'at a light push' : v < 0.45 ? 'soon' : v < 0.75 ? 'later' : 'only at a strong push'), set: (v) => setWheel({ soon: v }) } },
      );
    if (m.can.force) all.push({ id: 'force', title: 'Strength of the clicks', idle: () => wheelOf().free, slide: { value: w.force, says: (v) => `${Math.max(1, Math.round(v * 100))}%`, set: (v) => setWheel({ force: v }) } });
    const thumb = m.controls.find((k) => k.turns);
    if (thumb) all.push({ id: 'thumb', title: thumb.name, wide: true, go: () => set({ at: 'part', open: thumb.id, way: 'roll' }) });
    return all;
  }
  private computers(): Row[] {
    const { names, at, here } = hostsOf();
    return [
      ...names.map((name, i): Row => ({
        id: `host-${i}`, title: name || 'Free', sub: i === at ? 'Your mouse is here' : !name ? 'Hold the button under the mouse until it blinks' : i !== here ? 'Press to go there' : 'Press to bring it back',
        wide: true, go: (el) => this.ears.goes(i, el), asks: at === here && i !== here ? { title: `Go to ${name}? The mouse leaves this one.`, yes: 'Go', no: 'Stay' } : undefined,
        host: { n: i + 1, on: i === at, empty: !name, rename: (to) => (setHosts({ names: names.map((x, j) => (j === i ? to : x)) }), this.ears.again()) },
      })),
    ];
  }
  private haptics(): Row[] {
    const { on, force } = tapsOf();
    const hard = ['Light', 'Medium', 'Strong', 'Very strong'];
    const idle = () => !tapsOf().on;
    return [
      { id: 'haptics', title: 'Haptics', sub: 'The mouse taps your hand', flip: flip(on, (v) => (setTaps({ on: v }), v && this.ears.taps(TAPS[0]))) },
      { id: 'force', title: 'Strength', idle, slide: { value: force / 3, stops: 4, says: (v) => hard[Math.round(v * 3)], set: (v) => (setTaps({ force: Math.round(v * 3) }), this.ears.taps(TAPS[0])) } },
      { id: 'taps', title: 'Feel one', idle, wide: true, chips: { all: TAPS.map((x) => ({ id: x.id, name: x.name })), set: (id) => this.ears.taps(TAPS.find((x) => x.id === id)!) } },
    ];
  }
  private about(): Row[] {
    const m = mouse();
    const s = get();
    const [real, near] = [s.real.includes(m.id), s.near.includes(m.id)];
    const { can } = m;
    const looks = m.strange ? lookers(m.controls.map((k) => k.id)) : [];
    // Of one that a hand has shown nobody knows more than that.
    const found = m.id === 'mine';
    const facts: [string, string, string | null | undefined][] = [
      ['battery', 'Battery', found ? null : m.battery === null ? (m.link === 'Cable' ? 'none, it has a cable' : null) : `${m.battery}%${m.charging ? ', and it charges' : near ? ' when it was here' : ''}`],
      ['link', 'Connected by', found ? null : near ? 'not here now' : { Bluetooth: 'Bluetooth', Cable: 'cable', Receiver: 'its receiver' }[m.link]],
      ['maker', 'Made by', m.maker || null],
      ['firmware', 'Software in the mouse', m.firmware],
      ['buttons', 'Buttons and wheels', String(m.controls.length)],
      ['more', 'And more', [can.free && 'free wheel', can.haptics && 'haptics', can.hosts && `${can.hosts} computers`, can.memory && 'own memory'].filter(Boolean).join(', ') || null],
    ];
    return [
      { id: 'name', title: 'Name', says: () => named(m), pen: true, go: () => this.ears.names() },
      ...(looks.length > 1 ? [{ id: 'looks', title: 'Looks like', chips: { all: looks.map((id) => ({ id, name: LOOKS[id], picture: mini(`${id}-lit`) })), at: () => lookOf(mouse().shape.key!), set: (id: string, el: HTMLElement) => this.ears.likes(id, el) } }] : []),
      ...facts.filter(([, , says]) => says).map(([id, title, says]) => ({ id, title, says: says! })),
      { id: 'renew', title: 'As it was in the beginning', wide: !real && !near, asks: { title: 'Forget everything you have set for it?', yes: 'Forget it', no: 'Keep it' }, go: () => (renew(), done(), this.ears.again()) },
      ...(real || near || m.id === 'mine' ? [] : [{ id: 'gone', title: 'Remove this mouse', wide: true, asks: { title: `Remove ${named(m)}?`, yes: 'Remove', no: 'Keep it' }, go: () => this.ears.leaves() }]),
    ];
  }
  private settings(): Row[] {
    const { ears } = this;
    const s = get();
    const mac = s.os === 'mac';
    const allows = (id: 'hears' | 'presses', title: string, sub: string): Row => ({ id, title, sub, flip: flip(s[id], (on) => set({ [id]: on })) });
    return [
      { id: 'on', title: 'Mouse Master is on', sub: 'Off, your mouse is as it came', wide: true, flip: flip(!s.paused, (on) => set({ paused: !on })) },
      { id: 'start', title: 'Open at login', flip: flip(s.start, (on) => set({ start: on })) },
      { id: 'each', title: 'A setup for every app', flip: flip(s.each, (on) => set({ each: on, app: 'all' })) },
      { id: 'menu', title: mac ? 'Show in the menu bar' : 'Show in the tray', flip: flip(s.menu, (on) => set({ menu: on })) },
      { id: 'level', title: 'With the battery level', idle: () => !get().menu, flip: flip(s.level, (on) => set({ level: on })) },
      { id: 'h1', title: 'What it tells you', head: true },
      { id: 'screen', title: 'Changes, on the screen', sub: 'Speed, wheel and battery', flip: flip(s.screen, (on) => (set({ screen: on }), on && ears.shows())) },
      { id: 'sounds', title: 'Sounds', flip: flip(s.sounds, (on) => (set({ sounds: on }), on && done())) },
      { id: 'low', title: 'When the battery is low', flip: flip(s.low, (on) => set({ low: on })) },
      { id: 'lowAt', title: 'That is', idle: () => !get().low, slide: { value: (s.lowAt - 5) / 45, stops: 10, says: (v) => `at ${Math.round(5 + v * 45)}%`, set: (v) => (set({ lowAt: Math.round(5 + v * 45) }), tick(0.04)) } },
      { id: 'h2', title: mac ? 'What macOS allows' : 'What the system allows', head: true },
      allows('hears', 'Hear the mouse', mac ? 'Input Monitoring' : 'Access to the device'),
      allows('presses', 'Press keys for you', mac ? 'Accessibility' : 'A virtual keyboard'),
      { id: 'h3', title: 'The app itself', head: true },
      { id: 'newer', title: 'Update by itself', flip: flip(s.newer, (on) => set({ newer: on })) },
      { id: 'check', title: 'Look for an update', go: (el) => tells(el, 'This is the newest') },
      { id: 'out', title: 'Save all setups', go: (el) => saves(el) },
      { id: 'in', title: 'Open saved setups', go: (el) => opens(el, () => ears.again()) },
      { id: 'os', title: 'Shown for', pick: { all: ['macOS', 'Linux'], at: mac ? 0 : 1, set: (i) => set({ os: i ? 'linux' : 'mac', app: 'all' }) } },
      { id: 'over', title: 'Begin again', asks: { title: 'Forget all of it?', yes: 'Forget it', no: 'Keep it' }, go: () => ears.begins() },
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
    return [
      { id: 'pace', title: 'Speed', slide: { value: log(v.speed, 0.25, 4), mark: 0.5, says: (x) => `${exp(x, 0.25, 4).toFixed(1)}×`, set: (x) => setTurn(k.id, { speed: Math.round(exp(x, 0.25, 4) * 10) / 10 }) } },
      { id: 'back', title: 'The other way round', flip: flip(v.back, (on) => setTurn(k.id, { back: on })) },
    ];
  }
}
/** The line says for a moment what came of it. */
function tells(el: HTMLElement, text: string) {
  const goes = el.querySelector<HTMLElement>('.goes, .value');
  if (!goes) return;
  const says = document.createElement('span');
  (says.className = 'value news'), (says.textContent = text);
  goes.replaceWith(says);
  setTimeout(() => says.replaceWith(goes), 2600);
}
const ALL = ['binds', 'moves', 'turns', 'speeds', 'wheel', 'point', 'taps', 'hosts', 'added', 'less', 'offs'] as const;
function saves(el: HTMLElement) {
  const s = get();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ 'Mouse Master': 1, ...Object.fromEntries(ALL.map((k) => [k, s[k]])) }, null, 2)], { type: 'application/json' }));
  a.download = 'Mouse Master setups.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  tells(el, 'Saved');
}
function opens(el: HTMLElement, then: () => void) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'application/json,.json' });
  input.onchange = async () => {
    try {
      const all = JSON.parse(await input.files![0].text());
      if (!all['Mouse Master']) throw 0;
      set(Object.fromEntries(ALL.filter((k) => all[k] && typeof all[k] === 'object').map((k) => [k, all[k]])));
      then(), tells(el, 'It is all back');
    } catch {
      tells(el, 'That is something else');
    }
  };
  input.click();
}
/** All of it is forgotten, and the two meet once more. */
export const begin = forget;
