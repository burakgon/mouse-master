// What is heard, very quietly: a key that goes down, a tone of glass, and a drop.
import { get } from './data/store';

let a: AudioContext | null = null;
let out: AudioNode | null = null;
let last = 0;
/** To get it ready takes a third of a second, so it is done before anything moves. It is silent until something is pressed. */
export function ready() {
  if (get().sounds) make();
}
function make() {
  try {
    a = new AudioContext({ latencyHint: 'interactive' });
    const [soft, all] = [a.createBiquadFilter(), a.createGain()];
    soft.type = 'lowpass';
    soft.frequency.value = 4200;
    all.gain.value = 0.5;
    soft.connect(all).connect(a.destination);
    out = soft;
  } catch {
    a = null;
  }
}
function on(): AudioContext | null {
  if (!get().sounds || navigator.userActivation?.hasBeenActive === false) return null;
  if (!a) make();
  if (a?.state === 'suspended') void a.resume();
  return a;
}
/** A drop of glass: one clear tone, and a higher one that is gone at once. */
function drop(f: number, loud: number, long: number, at = 0) {
  const c = on();
  if (!c) return;
  const t = c.currentTime + at;
  for (const [k, l, d] of [[1, 1, 1], [2.76, 0.22, 0.34], [5.4, 0.08, 0.16]]) {
    const [o, g] = [c.createOscillator(), c.createGain()];
    o.frequency.value = f * k;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(loud * l, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + long * d);
    o.connect(g).connect(out!);
    o.start(t);
    o.stop(t + long * d + 0.02);
  }
}
/** A signal is there. `high`: 0 low to 1 high. */
export function arrives(high = 0.4, loud = 0.045) {
  const t = performance.now();
  if (t - last < 40) return;
  last = t;
  drop(587.33 * 2 ** (Math.round(high * 5) / 5), loud, 0.16);
}
/** It is done, and stays so. */
export const done = () => (drop(659.26, 0.05, 0.22), drop(987.77, 0.045, 0.34, 0.085));
/** A key goes down, or up. */
export function tock(up = false, loud = 0.1) {
  const c = on();
  if (!c) return;
  const [o, g] = [c.createOscillator(), c.createGain()];
  const t = c.currentTime;
  o.type = 'triangle';
  o.frequency.setValueAtTime(up ? 420 : 250, t);
  o.frequency.exponentialRampToValueAtTime(up ? 300 : 120, t + 0.03);
  g.gain.setValueAtTime(loud * (up ? 0.5 : 1), t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
  o.connect(g).connect(out!);
  o.start(t);
  o.stop(t + 0.04);
}
export const tick = (loud = 0.03) => tock(true, loud);

let air: AudioBuffer | null = null;
/** Air through a narrow place: from this height to that one. */
function breath(from: number, to: number, long: number, loud: number, at = 0) {
  const c = on();
  if (!c) return;
  if (!air) {
    air = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = air.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = c.currentTime + at;
  const [n, f, g] = [c.createBufferSource(), c.createBiquadFilter(), c.createGain()];
  n.buffer = air;
  f.type = 'bandpass';
  f.Q.value = 3.2;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + long);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(loud, t + long * 0.45);
  g.gain.exponentialRampToValueAtTime(0.0001, t + long);
  n.connect(f).connect(g).connect(out!);
  n.start(t, Math.random() * 0.4);
  n.stop(t + long + 0.02);
}
/** The light goes into the glass, stays there so long (s), and comes out again: the glass rings a little. */
export function gulp(stays = 0.1, loud = 1) {
  breath(1500, 320, 0.1 + stays * 0.4, 0.05 * loud);
  breath(420, 2600, 0.3, 0.075 * loud, stays);
  drop(1174.66, 0.022 * loud, 0.5, stays + 0.01), drop(1760, 0.014 * loud, 0.62, stays + 0.06);
}
/** Water: one tone that slides up and is gone. */
export function drip(loud = 0.09) {
  const c = on();
  if (!c) return;
  const t = c.currentTime;
  for (const [f, to, l, d, at] of [[340, 920, 1, 0.16, 0], [610, 1480, 0.34, 0.12, 0.045]]) {
    const [o, g] = [c.createOscillator(), c.createGain()];
    o.frequency.setValueAtTime(f, t + at);
    o.frequency.exponentialRampToValueAtTime(to, t + at + d * 0.7);
    g.gain.setValueAtTime(0, t + at);
    g.gain.linearRampToValueAtTime(loud * l, t + at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + at + d);
    o.connect(g).connect(out!);
    o.start(t + at);
    o.stop(t + at + d + 0.02);
  }
}
