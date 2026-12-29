type Child = Node | string | number | null | undefined | false | Child[];
type Props = Record<string, unknown>;

/** h('button.press.strong', { onclick, title }, 'Send') */
export function h<T extends HTMLElement = HTMLElement>(what: string, props?: Props | null, ...children: Child[]): T {
  const [tag, ...cls] = what.split('.');
  const el = document.createElement(tag || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (props) set(el, props);
  put(el, children);
  return el as T;
}
export function set(el: HTMLElement, props: Props) {
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'style') typeof v === 'string' ? (el.style.cssText = v) : Object.entries(v as Props).forEach(([p, x]) => (p.startsWith('--') ? el.style.setProperty(p, String(x)) : ((el.style as unknown as Props)[p] = x)));
    else if (k === 'html') el.innerHTML = v as string;
    else if (k in el && k !== 'list') (el as unknown as Props)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
}
export function put(el: HTMLElement, children: Child[]) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) put(el, c);
    else el.append(c instanceof Node ? c : String(c));
  }
}
export const $ = <T extends HTMLElement = HTMLElement>(q: string, at: ParentNode = document) => at.querySelector<T>(q)!;

/** Is this only a small window inside of a page that goes on around it? Then the wheel belongs to that page too. */
export const guest = 'guest' in window;
/** The picture of an app. A guest brings its own. */
const brought = (name: string) => (window as { guest?: { pictures?: Record<string, string> } }).guest?.pictures?.[name];
export const picture = (icon: string) => brought(icon) ?? `./apps/${icon}.png`;
/** The small picture of a mouse. They were taken of the same glass (`glass.portrait`), before anybody asks for them. */
export const mini = (name: string) => brought(`mice/${name}`) ?? `./mice/${name}.webp`;

/** In a narrow window the side is only a row of signs. In a very small one all of it is drawn smaller, so many times. */
export const view = { scale: 1, slim: false };
export const [NARROW, LEAST_W, LEAST_H] = [980, 690, 620];
export function fit() {
  view.scale = Math.min(1, innerWidth / LEAST_W, innerHeight / LEAST_H);
  view.slim = innerWidth / view.scale < NARROW;
  document.documentElement.classList.toggle('slim', view.slim);
  document.documentElement.style.setProperty('--scale', String(view.scale));
}
