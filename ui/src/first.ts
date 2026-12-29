// Two who meet. In the dark there is only the light of the pointer, and a drop of glass falls into it. If the computer knows
// which mouse is in the hand, the glass takes its shape and says its name, and out of each of its buttons falls a drop that
// becomes a line of the list. If nobody knows it the hand shows it: every button that is pressed appears in the glass, and goes
// into the list the same way. Nothing is counted, and nobody has to say when it is enough.
import { RUNS, type Glass } from './glass/glass';
import type { Stage } from './stage';
import type { Column } from './column';
import { after } from './kit/clock';
import { clamp } from './kit/spring';
import { learnt, MOUSE, NAMES } from './data/mice';
import { get, named, set } from './data/store';
import type { Drips } from './drips';
import * as S from './glass/shapes';
import { drip, tock } from './voice';

/** The browser's numbers for them. */
export const SEES = ['left', 'wheel', 'right', 'back', 'forward'];
/** Where a button will be, in mm, as long as the glass does not have it yet. */
const ABOUT: Record<string, [number, number, number]> = { left: [-13, 38, 22], right: [13, 38, 22], wheel: [0, 37, 28], forward: [-29, 18, 16], back: [-29, -3, 18] };
export class First {
  says = 'Hello';
  /** There is only light on the desk. */
  private bare = true;
  /** What a quick hand has pressed before it was asked. */
  private early: string[] = [];
  /** The list is being made out of drops, so the slab does not come by itself. */
  makes = false;
  private waits: (() => void)[] = [];
  private pause: () => void = () => {};
  constructor(
    private glass: Glass,
    private stage: Stage,
    private column: Column,
    private drips: Drips,
    /** The mouse that is connected, if the computer has said so by now. */
    private real: () => string | null,
    /** What is written next comes out of the glass. */
    private speaks: () => void,
    /** All that belongs to the mouse is there, but the words that say what else there is. */
    private ready: (meets: boolean) => void,
  ) {}
  /** The computer has said which one it is, so nobody has to press anything. */
  private sure = false;
  /** The two do not know each other yet, or only since a moment. */
  meets = false;
  begin(hello: boolean) {
    const { glass: g } = this;
    this.stop();
    this.early.length = 0;
    this.sure = false;
    this.makes = this.meets = true;
    this.column.there(false);
    this.bare = hello;
    if (!hello) return this.asks(0.34, 0.2);
    g.take(S.own([]), false);
    g.there.jump(0), g.up.jump(190), g.room.jump(0), g.power.jump(0).go(1), g.spark.jump(0);
    this.says = 'Hello';
    this.stage.say('Hello', [0, 0], 0.4);
    const step = (ms: number, f: () => void) => this.waits.push(after(ms, f));
    step(1500, () => this.fall());
    // What it wrote goes into the glass, and lives there from now on.
    step(2150, () => {
      this.bare = false;
      g.spark.go(0.9);
      const id = this.real();
      const early = this.early.splice(0);
      if (id) this.knows(id);
      else if (!early.length) this.asks(0.5, 0.3);
      // It has seen that. Nobody has to press anything twice.
      early.forEach((b, i) => !id && step(i * 260, () => (this.press(b), step(110, () => this.lift(b)))));
    });
  }
  /** The drop. */
  private fall() {
    const { glass: g } = this;
    g.there.jump(1), g.room.go(1);
    (g.up.feel = [9.5, 0.62]), g.up.go(9);
    this.waits.push(after(190, () => (g.surge(0, 0, 2), g.hit(0, 10, 3.2), g.light.throw(0, 900), drip())));
  }
  private asks(first: number, last: number) {
    this.says = 'Press a button';
    this.stage.tell(this.says, null, 1.4, { first, last });
  }
  /** Nobody has to be asked. */
  private knows(id: string) {
    this.sure = true;
    this.says = named(MOUSE.get(id)!);
    this.stage.tell(this.says, null, 1.4, { first: 0.5, last: 0.3 });
    set({ mouse: id });
    this.waits.push(after(1050, () => this.rains()));
  }
  /** The lines that are still to come when the window turns to the whole mouse. */
  late: true | string[] = true;
  /** The window is what it will always be now. Only the list is still being made. */
  private home(late: true | string[] = true) {
    this.late = late;
    this.goes = true;
    set({ at: 'home', met: true });
    this.goes = false;
  }
  /** Is it this one who changes the window, and not the hand? */
  goes = false;
  /** Another mouse comes, and brings a list of its own. `turn`: this makes it the one the window is about. */
  brings(turn: () => void, wait: number) {
    this.stop();
    this.makes = this.column.awaits = true;
    this.column.there(false);
    this.goes = true;
    turn();
    this.goes = false;
    this.waits.push(after(wait, () => this.rains(420)));
  }
  /** Out of every button falls what it does. All of them have left after so many ms. */
  private rains(ms = 88 * 9) {
    this.home();
    const all = this.column.ids();
    const each = clamp(ms / all.length, 27, 88);
    all.forEach((id, i) => this.falls(id, i * each, i / (all.length - 1)));
    this.waits.push(after(all.length * each + 260, () => this.done()));
  }
  private falls(id: string, wait: number, high: number) {
    const { glass: g } = this;
    this.column.comes(id, () => this.spot(id), wait, high, () => {
      const p = g.coming.spot.get(id);
      const i = g.coming.names.indexOf(id);
      if (i > 0) g.lit[i].jump(1.3).go(0), g.down[i].jump(1.6).go(0, [26, 0.5]);
      g.seek(p ? p[0] : 0, p ? p[1] : -6, RUNS), g.flare(1.5);
    });
  }
  /** Where a part of the glass is in the window. */
  spot(id: string | null): [number, number] {
    const { glass: g } = this;
    const [x, y] = g.seen(id ? (g.coming.spot.get(id) ?? ABOUT[id] ?? [0, 0, 16]) : [0, -8, 18]);
    return [x, y];
  }
  /** A button that is pressed. Says whether that was news. */
  press(id: string): boolean {
    if (this.bare) return this.early.includes(id) || this.early.push(id), false;
    if (this.sure) return false;
    const { glass: g } = this;
    const found = get().found ?? [];
    const news = !found.includes(id);
    tock(false, 0.12);
    if (news) {
      learnt([...found, id], get().looks.mine);
      set({ found: [...found, id] });
      drip(0.05);
    }
    const i = g.coming.names.indexOf(id);
    if (i > 0) g.down[i].go(2.6, [70, 0.85]), g.lit[i].jump(1.4).go(0.25);
    const p = g.coming.spot.get(id) ?? ABOUT[id];
    if (p) g.hit(p[0], p[1], 1.6);
    this.says = NAMES[id];
    this.stage.tell(this.says, id, 1.4);
    if (news) this.column.comes(id, () => this.spot(id), 90, 0.2 + 0.16 * found.length);
    // Whoever has shown everything stops by themselves.
    this.pause();
    if (get().at === 'learn') this.pause = after(found.length < 2 ? 9000 : 3600, () => this.ends());
    return news;
  }
  lift(id: string) {
    const i = this.glass.coming.names.indexOf(id);
    if (i > 0) this.glass.down[i].go(0, [30, 0.34]);
    tock(true, 0.1);
    this.glass.wake();
  }
  /** The wheel shows itself when it is turned. */
  rolls() {
    if (this.bare || get().found?.includes('wheel')) return;
    this.press('wheel');
    after(120, () => this.lift('wheel'));
  }
  /** It is known now. */
  private ends() {
    if (get().at !== 'learn') return;
    this.speaks();
    this.home([]);
    this.waits.push(after(260, () => this.done()));
  }
  private done() {
    const { meets } = this;
    this.makes = this.meets = this.column.awaits = false;
    this.column.whole();
    this.ready(meets);
  }
  stop() {
    this.waits.splice(0).forEach((f) => f());
    this.pause();
    if (this.makes) this.drips.settle(), this.column.whole();
    this.makes = this.meets = this.column.awaits = false;
    const { glass: g } = this;
    g.there.go(1), g.room.go(1), g.up.go(9), g.power.go(1), g.spark.go(0.9);
    g.lit.forEach((l) => l.go(0));
  }
}
