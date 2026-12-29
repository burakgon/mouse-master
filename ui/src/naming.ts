// The name of a mouse is written anew where it stands: in light. Whoever presses the word writes, and the glass writes along,
// letter by letter.
import { calm } from './kit/clock';
import { h } from './kit/dom';
import { steps } from './glass/light';
import type { Stage } from './stage';
import { tick } from './voice';

export interface Ears {
  /** Somebody wants to write. */
  asks(): void;
  /** The pointer is over the word, or it is not any more. */
  over(on: boolean): void;
  /** That is what is written now; and where the pen is, in px. */
  writes(text: string, x: number, y: number): void;
  /** It is over. `text`: what it is called now, or `null` if somebody thought better of it. */
  ends(text: string | null): void;
}
export class Naming {
  private input = h<HTMLInputElement>('input', { type: 'text', maxlength: '26', spellcheck: false, autocomplete: 'off', 'aria-label': 'Name of the mouse' });
  private caret = h('i.caret');
  private word = h('button', { type: 'button', 'aria-label': 'Give it another name' });
  readonly el = h('div.naming', { 'data-ui': '' }, this.word, this.input, this.caret);
  writing = false;
  private blinks: Animation | null = null;
  constructor(
    private stage: Stage,
    private ears: Ears,
  ) {
    const { input, word } = this;
    word.addEventListener('click', () => ears.asks());
    word.addEventListener('pointerenter', () => ears.over(true));
    word.addEventListener('pointerleave', () => ears.over(false));
    input.addEventListener('input', () => (tick(0.03), this.says()));
    // Wherever the caret goes, the pen goes with it.
    for (const k of ['selectionchange', 'keyup', 'pointerup']) input.addEventListener(k, () => this.writing && this.place());
    input.addEventListener('blur', () => this.end(true));
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' || e.key === 'Tab') e.preventDefault(), this.end(true);
      else if (e.key === 'Escape') e.preventDefault(), this.end(false);
    });
  }
  /** Is there a name on the desk that can be written anew? */
  show(can: boolean) {
    this.el.classList.toggle('there', can || this.writing);
    this.place();
  }
  begin(name: string) {
    if (this.writing) return;
    this.writing = true;
    this.el.classList.add('there', 'writes');
    this.input.value = name;
    this.input.focus({ preventScroll: true });
    this.input.setSelectionRange(name.length, name.length);
    this.blinks = calm() ? null : this.caret.animate([{ opacity: 1 }, { opacity: 1, offset: 0.52 }, { opacity: 0.08, offset: 0.64 }, { opacity: 0.08, offset: 0.9 }, { opacity: 1 }], { duration: 1080, iterations: Infinity });
    this.says();
  }
  end(keep: boolean) {
    if (!this.writing) return;
    this.writing = false;
    this.blinks?.cancel();
    this.el.classList.remove('writes');
    const text = this.input.value.replace(/\s+/g, ' ').trim();
    if (document.activeElement === this.input) this.input.blur();
    this.ears.ends(keep ? text : null);
  }
  private says() {
    this.ears.writes(this.input.value, ...this.place());
  }
  /** Where the word is now, and where the pen is in it. */
  place(): [number, number] {
    const { value } = this.input;
    const { x, y, em, wide } = this.stage.box(this.writing ? value || undefined : undefined);
    const w = this.writing ? innerWidth : wide;
    this.el.style.cssText = `font-size:${em.toFixed(2)}px;width:${w.toFixed(1)}px;transform:translate3d(${(x - w / 2).toFixed(1)}px,${(y - em * 0.6).toFixed(1)}px,0)`;
    if (!this.writing) return [x, y];
    const at = value ? steps(value)[Math.min(value.length, this.input.selectionEnd ?? value.length)] * em : 0;
    this.caret.style.transform = `translate3d(${(w / 2 + at).toFixed(1)}px,0,0)`;
    if (this.blinks) this.blinks.currentTime = 0;
    return [x + at, y];
  }
}
