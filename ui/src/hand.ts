// The hand on the real mouse. It says what is done with it in the only words this app has: pressed, held, pushed, rolled.
import type { Way } from './data/mice';
import { guest, view } from './kit/dom';

/** What a hand does with it: it presses, holds it down, holds and pushes, or holds and rolls. */
export type Did = Way | 'hold';

export interface Held {
  control: string;
  since: number;
  /** How far the hand has gone since, in px. */
  x: number;
  y: number;
  /** What it has turned out to be. */
  did: Did | null;
  by: 'hand' | 'screen';
  /** It was not the browser that has said so. */
  told?: boolean;
}
export interface Ears {
  /** Which button of this mouse the browser's number stands for. */
  which(button: number): string | null;
  /** Is a button of the mouse drawn at this place? */
  under(x: number, y: number): string | null;
  down(h: Held): void;
  did(h: Held, way: Did): void;
  up(h: Held): void;
  moved(dx: number, dy: number, x: number, y: number): void;
  /** The hand goes on while it holds a button down, but the pointer stands still. */
  pulls(dx: number, dy: number): void;
  /** The wheel was turned by `n` notches, or by a part of one. `whole`: it came as a notch. */
  roll(n: number, side: boolean, h: Held | null, whole: boolean, target: Element | null): boolean;
}
/** So far a hand goes before it is a push, in px. */
export const REACH = 46;
export const HOLD = 520;
/** That many px stand for a millimetre of the hand. */
const MM = 9.2;
const isUi = (t: EventTarget | null) => t instanceof Element && !!t.closest('button, a, input, [data-ui]');

export class Hand {
  held: Held | null = null;
  constructor(
    readonly el: HTMLElement,
    private ears: Ears,
  ) {
    const on = <K extends keyof WindowEventMap>(k: K, f: (e: WindowEventMap[K]) => void, more?: AddEventListenerOptions) => addEventListener(k, f, { capture: true, ...more });
    // Where there is no mouse a finger may stand for one.
    let finger = [0, 0];
    on('pointerdown', (e) => void (finger = [e.clientX, e.clientY]));
    on('pointermove', (e) => {
      if (e.pointerType === 'touch') {
        const [x, y] = finger;
        finger = [e.clientX, e.clientY];
        return this.moves((e.clientX - x) / view.scale, (e.clientY - y) / view.scale, e.clientX, e.clientY);
      }
      const all = e.getCoalescedEvents?.() ?? [];
      const [dx, dy] = all.length ? [all.reduce((n, x) => n + x.movementX, 0), all.reduce((n, x) => n + x.movementY, 0)] : [e.movementX, e.movementY];
      this.moves(dx / view.scale, dy / view.scale, e.clientX, e.clientY);
    });
    on('mousedown', (e) => {
      if (e.button) e.preventDefault();
      if (e.button === 0) {
        if (isUi(e.target) || !el.contains(e.target as Node)) return;
        const c = ears.under(e.clientX, e.clientY);
        const own = ears.which(0);
        if (c ?? own) this.press((c ?? own)!, c && c !== own ? 'screen' : 'hand');
        return;
      }
      const c = ears.which(e.button);
      if (c) this.press(c, 'hand');
    });
    on('mouseup', (e) => {
      if (e.button) e.preventDefault();
      const h = this.held;
      if (h && (e.button === 0 ? h.by === 'screen' || h.control === ears.which(0) : ears.which(e.button) === h.control)) this.release();
    });
    for (const k of ['contextmenu', 'auxclick'] as const) on(k, (e) => e.preventDefault());
    on('dragstart', (e) => e.preventDefault());
    on('wheel', (e) => this.wheel(e), { passive: guest });
    on('blur', () => this.release(true));
    // A mouse that sends “back” must not take the window away with it.
    if (guest) return;
    history.pushState({ here: 1 }, '');
    on('popstate', () => {
      history.pushState({ here: 1 }, '');
      const c = ears.which(3);
      if (c && !this.held) {
        this.press(c, 'hand');
        setTimeout(() => this.release(), 90);
      }
    });
  }
  press(control: string, by: Held['by']) {
    if (this.held) return;
    const h: Held = (this.held = { control, since: performance.now(), x: 0, y: 0, did: null, by });
    this.ears.down(h);
    setTimeout(() => {
      if (this.held === h && !h.did && Math.hypot(h.x, h.y) < 12) this.is('hold');
    }, HOLD);
  }
  release(lost = false) {
    const h = this.held;
    if (!h) return;
    if (!h.did && !lost) this.is('press');
    this.held = null;
    this.last = [h.control, performance.now()];
    this.ears.up(h);
  }
  private last: [string, number] = ['', 0];
  /** Somebody who knows more than the browser says that this button goes down, or comes up again. */
  told(control: string, on: boolean) {
    if (!on) return void (this.held?.told && this.held.control === control && this.release());
    // The browser may have said the same a moment ago.
    if (this.held || (this.last[0] === control && performance.now() - this.last[1] < 160)) return;
    this.press(control, 'hand');
    this.held!.told = true;
  }
  /** So far the hand has gone with it, in mm. */
  pulls(x: number, y: number) {
    if (!this.held) return;
    this.ears.pulls(x * MM, y * MM);
    this.moves(x * MM, y * MM, NaN, NaN);
  }
  private is(way: Did) {
    this.held!.did = way;
    this.ears.did(this.held!, way);
  }
  private moves(dx: number, dy: number, x: number, y: number) {
    if (!dx && !dy) return;
    const h = this.held;
    if (h && h.control !== 'left') {
      h.x += dx;
      h.y += dy;
      if ((!h.did || h.did === 'hold') && Math.hypot(h.x, h.y) > REACH) this.is(Math.abs(h.x) > Math.abs(h.y) ? (h.x < 0 ? 'left' : 'right') : h.y < 0 ? 'up' : 'down');
    }
    this.ears.moved(dx, dy, x, y);
  }
  private wheel(e: WheelEvent) {
    if (e.ctrlKey) return guest ? undefined : e.preventDefault();
    const side = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    const d = side ? e.deltaX : e.deltaY;
    if (!d) return;
    // A wheel with notches says so by its numbers; anything else comes in parts.
    const near = (v: number, of: number) => Math.abs(v / of - Math.round(v / of)) < 0.004;
    const abs = Math.abs(d);
    let n: number;
    let whole = true;
    if (e.deltaMode === 1) n = d / 3;
    else if (near(abs, 120) && abs >= 120) n = d / 120;
    else if (near(abs, 100) && abs >= 100) n = d / 100;
    else if (abs >= 4 && near(abs, 4.000244140625)) n = Math.sign(d);
    else {
      n = d / 42;
      whole = false;
    }
    if (whole) n = Math.sign(n) * Math.max(1, Math.round(Math.abs(n)));
    const h = this.held && this.held.control !== 'left' ? this.held : null;
    if (h && !h.told && !side && h.did !== 'roll') this.is('roll');
    if (this.ears.roll(n, side, h, whole, e.target instanceof Element ? e.target : null) && !guest) e.preventDefault();
  }
}
