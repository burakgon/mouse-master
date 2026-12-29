// A small sheet that comes out of what was pressed.
import { after } from '../kit/clock';
import { h } from '../kit/dom';

export interface Item {
  label: string;
  /** A picture; it may come a little later. */
  image?: HTMLImageElement;
  sign?: string;
  hint?: string;
  run(): void;
}
let open: (() => void) | null = null;
/** `looks`: where there are many of them one can look for one, and this is what it says there. */
export function menu(from: HTMLElement, items: Item[], looks = '') {
  open?.();
  const r = from.getBoundingClientRect();
  const back = document.activeElement as HTMLElement | null;
  const rows = items.map((x) => h('button', { type: 'button', role: 'menuitem', onclick: () => (shut(), x.run()) }, x.image ? x.image : x.sign ? h('i', { html: x.sign }) : null, h('span', null, x.label), x.hint ? h('kbd', null, x.hint) : null));
  const plain = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const input = looks && items.length > 7 ? h<HTMLInputElement>('input', { type: 'text', placeholder: looks, spellcheck: false, autocomplete: 'off', 'aria-label': looks, oninput: () => rows.forEach((b, i) => (b.hidden = !plain(items[i].label).includes(plain(input!.value.trim())))) }) : null;
  const el = h('div.menu', { role: 'menu', 'data-ui': '' }, input ? h('label.looks', null, input) : null, rows);
  document.body.append(el);
  const high = Math.min(el.offsetHeight, innerHeight - 24, input ? 420 : 9999);
  const top = Math.max(12, Math.min(innerHeight - high - 12, r.top - 6));
  el.style.left = `${Math.max(12, Math.min(innerWidth - el.offsetWidth - 12, r.left - 4))}px`;
  el.style.top = `${top}px`;
  el.style.height = `${high}px`;
  el.style.transformOrigin = `${r.left + r.width / 2 - parseFloat(el.style.left)}px ${r.top + r.height / 2 - top}px`;
  const away = (e: PointerEvent) => !el.contains(e.target as Node) && shut();
  const keys = (e: KeyboardEvent) => {
    const all = rows.filter((b) => !b.hidden);
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') shut(), back?.focus({ preventScroll: true });
    else if (e.key === 'ArrowDown') all[(i + 1) % all.length]?.focus();
    else if (e.key === 'ArrowUp') all[(i - 1 + all.length) % all.length]?.focus();
    else if (e.key === 'Enter' && document.activeElement === input) all[0]?.click();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const shut = () => {
    open = null;
    removeEventListener('pointerdown', away, true);
    removeEventListener('keydown', keys, true);
    el.classList.add('old');
    after(130, () => el.remove());
  };
  open = shut;
  input?.focus({ preventScroll: true });
  addEventListener('pointerdown', away, true);
  addEventListener('keydown', keys, true);
}
