// Two who meet. In the dark there is only the light of the pointer, and a drop of glass falls into it. It takes the shape of the
// mouse that is in the hand and says its name, and out of each of its buttons falls a drop that becomes a line of the list.
// Nobody is asked anything. Every other mouse that comes later brings its list in the same way.
import { RUNS, type Glass } from './glass/glass';
import type { Stage } from './stage';
import type { Column } from './column';
import { after } from './kit/clock';
import { clamp } from './kit/spring';
import { get, mouse, named, set } from './data/store';
import type { Drips } from './drips';
import * as S from './glass/shapes';
import { drip } from './voice';

export class First {
  says = 'Hello';
  /** The list is being made out of drops, so the slab does not come by itself. */
  makes = false;
  /** The two do not know each other yet, or only since a moment. */
  meets = false;
  private waits: (() => void)[] = [];
  constructor(
    private glass: Glass,
    private stage: Stage,
    private column: Column,
    private drips: Drips,
    /** All that belongs to the mouse is there, but the words that say what else there is. */
    private ready: (meets: boolean) => void,
  ) {}
  begin() {
    const { glass: g } = this;
    this.stop();
    this.makes = this.meets = true;
    this.column.there(false);
    g.take(S.own([]), false);
    g.there.jump(0), g.up.jump(190), g.room.jump(0), g.power.jump(0).go(1), g.spark.jump(0);
    this.says = 'Hello';
    this.stage.say('Hello', [0, 0], 0.4);
    const step = (ms: number, f: () => void) => this.waits.push(after(ms, f));
    step(1500, () => this.fall());
    // What it wrote goes into the glass, and lives there from now on.
    // Whatever works behind the window may only be starting itself, the first time.
    let waits = 20;
    const meets = () => {
      if (mouse().id) return this.knows();
      if (!get().version && !get().lost && waits--) return step(200, meets);
      this.makes = this.meets = false;
      set({ at: 'home' });
      this.ready(false);
    };
    step(2150, () => (g.spark.go(0.9), meets()));
  }
  /** The drop. */
  private fall() {
    const { glass: g } = this;
    g.there.jump(1), g.room.go(1);
    (g.up.feel = [9.5, 0.62]), g.up.go(9);
    this.waits.push(after(190, () => (g.surge(0, 0, 2), g.hit(0, 10, 3.2), g.light.throw(0, 900), drip())));
  }
  private knows() {
    this.says = named(mouse());
    this.glass.take(mouse().shape, true, 1);
    this.stage.tell(this.says, null, 1.4, { first: 0.5, last: 0.3 });
    this.waits.push(after(1050, () => this.rains()));
  }
  /** The window is what it will always be now. Only the list is still being made. */
  private home() {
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
    if (get().at === 'learn') this.home();
    const all = this.column.ids();
    const each = clamp(ms / all.length, 27, 88);
    all.forEach((id, i) => this.falls(id, i * each, i / Math.max(1, all.length - 1)));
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
  /** Where a part of the glass is in the window; where nobody knows that, its middle. */
  spot(id: string | null): [number, number] {
    const { glass: g } = this;
    const [x, y] = g.seen((id ? g.coming.spot.get(id) : null) ?? [0, id ? 0 : -8, id ? 16 : 18]);
    return [x, y];
  }
  private done() {
    const { meets } = this;
    this.makes = this.meets = this.column.awaits = false;
    this.column.whole();
    this.ready(meets);
  }
  stop() {
    this.waits.splice(0).forEach((f) => f());
    if (this.makes) this.drips.settle(), this.column.whole();
    this.makes = this.meets = this.column.awaits = false;
    const { glass: g } = this;
    g.there.go(1), g.room.go(1), g.up.go(9), g.power.go(1), g.spark.go(0.9);
    g.lit.forEach((l) => l.go(0));
  }
}
