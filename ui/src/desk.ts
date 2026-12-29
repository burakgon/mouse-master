// What is painted on the desk while something is being set that can only be seen on something: a page for the wheel, and dots
// for the pointer.
import type { Glass } from './glass/glass';
import { after, calm } from './kit/clock';
import { clamp, Spring } from './kit/spring';
import { mouse, pointOf, wheelOf, type At } from './data/store';
import type { Room } from './stage';

const TEXT = 'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, “and what is the use of a book,” thought Alice, “without pictures or conversations?” So she was considering in her own mind (as well as she could, for the hot day made her feel very sleepy and stupid), whether the pleasure of making a daisy-chain would be worth the trouble of getting up and picking the daisies, when suddenly a White Rabbit with pink eyes ran close by her. There was nothing so very remarkable in that; nor did Alice think it so very much out of the way to hear the Rabbit say to itself, “Oh dear! Oh dear! I shall be late!”';
const LINES = 22;
export class Desk {
  private kind: At = 'home';
  /** How far the page has gone, in lines; and where it is on its way to. */
  private far = new Spring(0, [14, 1]);
  private was = 0;
  private demos: (() => void)[] = [];
  private size = 1;
  private mid = 0;
  constructor(private glass: Glass) {
    glass.also.push((dt) => {
      if (this.kind !== 'scrolling' || glass.painted.x < 0.003) return false;
      this.far.step(dt);
      const v = this.far.x / LINES;
      glass.page.gone = v % 1;
      glass.page.by = clamp((v - this.was) * 0.8, -0.05, 0.05);
      this.was = v;
      return !this.far.still(0.002);
    });
  }
  says = () => (wheelOf().smooth ? 'Smooth' : 'In steps');
  place(room: Room) {
    this.size = room.w / this.glass.scale.to;
    this.mid = this.glass.ground(room.x + room.w / 2, room.y + room.h * 0.6, 0, true)[0];
    // Above it is the word.
    this.glass.page.top = this.glass.ground(room.x + room.w / 2, room.y + clamp(room.h * 0.3, 150, 260), 0, true)[1];
    // It goes under the slab, or under the words at the foot, and does not come out again on the other side.
    this.glass.page.low = this.glass.ground(room.x + room.w / 2, room.h < innerHeight - 90 ? room.y + room.h + 34 : innerHeight - 44, 0, true)[1];
    if (this.kind === 'scrolling') this.page();
    else if (this.kind === 'pointer') this.dots();
  }
  about(at: At) {
    this.kind = at;
    this.demos.forEach((f) => f());
    this.glass.painted.go(at === 'scrolling' ? 1 : at === 'pointer' ? 0.8 : 0);
    if (at === 'scrolling') this.page(), this.demo(700);
    if (at === 'pointer') this.dots();
  }
  private page() {
    const c = document.createElement('canvas');
    (c.width = 1024), (c.height = 1408);
    const x = c.getContext('2d')!;
    x.fillStyle = '#fff';
    x.font = '460 40px -apple-system, "SF Pro Text", Inter, system-ui, sans-serif';
    const words = TEXT.split(' ');
    let i = 0;
    for (let n = 0; n < LINES; n++) {
      let line = '';
      while (x.measureText(`${line} ${words[i % words.length]}`).width < 1000) line += `${line && ' '}${words[i++ % words.length]}`;
      x.fillText(line, 8, 44 + n * 64);
    }
    const wide = Math.min(this.size * 0.8, 190);
    this.glass.paper(c, this.mid, 0, wide, ((wide * 1408) / 1024) * 1.25);
  }
  /** The finer it looks, the more of them. */
  dots() {
    const { min, max } = mouse().dpi;
    const k = max > min ? Math.log(pointOf().dpi / min) / Math.log(max / min) : clamp(pointOf().dpi / 2000);
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d')!;
    x.fillStyle = '#fff';
    x.beginPath(), x.arc(32, 32, 4.4 + k * 5, 0, 7), x.fill();
    const each = 15 * 0.16 ** k;
    this.glass.page.gone = 0, (this.glass.page.by = 0);
    this.glass.paper(c, 0, 0, each, each, true);
  }
  roll(n: number, whole: boolean) {
    const w = wheelOf();
    const by = n * 3 * w.speed * (w.way === 'standard' ? -1 : 1) * (whole ? 1 + w.pull * 0.12 : 0.6);
    if (!w.smooth && whole) return void this.far.jump(Math.round(this.far.to) + by), this.glass.wake();
    this.far.go(this.far.to + by, [10.6, 1]);
    this.glass.wake();
  }
  /** Three notches, as it is set now. */
  demo(wait = 80) {
    this.demos.forEach((f) => f());
    if (calm()) return;
    this.demos = [0, 1, 2].map((i) => after(wait + i * 150, () => (this.glass.roll.go(this.glass.roll.to + 0.42, [30, 0.6]), this.roll(1, true))));
  }
}
