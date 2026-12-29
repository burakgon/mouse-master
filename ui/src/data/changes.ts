// What is new. The changelog comes with every version, so it can be read without the internet; the same text stands on the
// page of the release.
import changelog from '../../../CHANGELOG.md?raw';
import type { Os } from './acts';

export interface Changes {
  version: string;
  /** `2026-12-30`; not there for the oldest ones. */
  date: string;
  /** Point by point; one that begins with `#` stands above those that follow. */
  points: string[];
}
const plain = (t: string) => t.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*`]/g, '').replace(/(\p{L})'(\p{L})/gu, '$1’$2');
function points(text: string): string[] {
  const all: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const [head, point] = [/^### +(.+)/.exec(line), /^[-*] +(.+)/.exec(line)];
    if (head) all.push(`#${plain(head[1].trim())}`);
    else if (point) all.push(plain(point[1].trim()));
    // A point that goes on.
    else if (/^ +\S/.test(line) && all.length) all[all.length - 1] += ` ${plain(line.trim())}`;
  }
  return all;
}
const all: Changes[] = changelog.split(/^## /m).slice(1).flatMap((text) => {
  const is = /^\[?(\d+\.\d+(?:\.\d+)?)\]?(?: - (\d{4}-\d\d-\d\d))?/.exec(text);
  return is ? [{ version: is[1], date: is[2] ?? '', points: points(text) }] : [];
});
/** Every version there was, the newest first. What counts only for the other system is left out. */
export function changes(os: Os): Changes[] {
  const other = os === 'mac' ? '#On Linux' : '#On a Mac';
  const own = os === 'mac' ? '#On a Mac' : '#On Linux';
  return all.flatMap((v) => {
    let out = false;
    const points = v.points.filter((p) => {
      if (p.startsWith('#')) out = p === other;
      return !out;
    });
    // Where nothing else is said nobody has to say for whom.
    return points.length ? [{ ...v, points: points[0] === own ? points.slice(1) : points }] : [];
  });
}
/** What is new since that version was here. Nothing, if only the other system has got something. */
export const newsFor = (os: Os, since: string): Changes[] => changes(os).filter((c) => newer(c.version, since));
/** Is `a` newer than `b`? */
export function newer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}
