// One clock for everything that moves. It stands still as long as nothing does, and it can be led by hand, picture by
// picture (`?film`), so that every movement can be looked at the way an animator does.

type Step = (dt: number, now: number) => boolean | void;
const asks = new URLSearchParams(location.search);
export const FILM = asks.has('film');
/** Nothing is drawn (`?blind`): for tests on computers that have nothing to draw with. */
export const BLIND = asks.has('blind');
/** There is light however long it takes (`?light`): somebody wants it so. */
export const LIGHT = asks.has('light');
const less = matchMedia('(prefers-reduced-motion: reduce)');
/** Whoever asks for less motion gets light that fades, and everything else is where it belongs at once. */
export const calm = () => less.matches;

const live = new Set<Step>();
const waits: { at: number; f: () => void }[] = [];
let t = FILM ? 0 : performance.now();
let last = t;
let frame = 0;

/** In a film only the last of many small steps is painted. `ends` paint it. */
export const film = { last: true, ends: [] as (() => void)[] };
/** Milliseconds, the same for everybody within one picture. */
export const now = () => t;

function pass(dt: number) {
  for (const f of [...live]) if (f(dt, t) === false) live.delete(f);
}
function loop(ts: number) {
  // After a hiccup nothing jumps: it goes on from where it was.
  const dt = Math.min(1 / 30, Math.max(0.0005, (ts - last) / 1000));
  t = ts;
  last = ts;
  pass(dt);
  frame = live.size ? requestAnimationFrame(loop) : 0;
}
/** The time just now, also while nothing moves. */
export const time = () => (FILM ? t : performance.now());
/** Calls `f` for each picture until it says `false`. Asking twice is asking once. */
export function run(f: Step) {
  live.add(f);
  if (FILM || frame) return;
  last = performance.now();
  t = last;
  frame = requestAnimationFrame(loop);
}
export const stop = (f: Step) => void live.delete(f);

export function after(ms: number, f: () => void): () => void {
  if (!FILM) {
    const id = setTimeout(f, ms);
    return () => clearTimeout(id);
  }
  const w = { at: t + ms, f };
  waits.push(w);
  return () => void waits.splice(waits.indexOf(w), waits.includes(w) ? 1 : 0);
}

if (FILM)
  Object.assign(window, {
    /** Goes on by `ms`, in steps as small as those of a 240 Hz screen. */
    __go(ms: number) {
      const end = t + ms;
      film.last = false;
      while (t < end - 1e-6) {
        const dt = Math.min(1000 / 240, end - t);
        t += dt;
        for (const w of waits.filter((x) => x.at <= t)) {
          waits.splice(waits.indexOf(w), 1);
          w.f();
        }
        pass(dt / 1000);
      }
      film.last = true;
      for (const f of film.ends) f();
      // What the stylesheet moves goes by the same clock.
      for (const a of document.getAnimations()) {
        a.pause();
        const at = Number(a.currentTime ?? 0) + ms;
        const all = Number(a.effect?.getComputedTiming().endTime ?? 0);
        if (at >= all && Number.isFinite(all)) a.finish();
        else a.currentTime = at;
      }
      return live.size;
    },
  });
