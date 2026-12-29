// Words of light. The glass gathers what falls through it into letters: every ray has a place of its own in the word, and
// when the word is another one the same light goes there. No ray is ever lost, so it is thin on its way and bright where it
// comes together.
import type { GL, Program } from './gl';
import { program } from './gl';
import { EYE, SCREEN_V } from './shaders';
import { calm } from '../kit/clock';
import { clamp } from '../kit/spring';

/** So many rays to a side. */
export const [NU, NV] = [768, 192];
const N = (v: number) => (Number.isInteger(v) ? `${v}.` : `${v}`);
export const FACE = '-apple-system, "SF Pro Display", Inter, "Segoe UI", system-ui, sans-serif';

/** Where each ray lands in a word: first how far across, then how far up, so that every bit of ink gets as much light. */
export interface Plan {
  at: Float32Array;
  /** How wide it is for its height, and how much of it is ink. */
  wide: number;
  ink: number;
}
const sheet = document.createElement('canvas');
const plans = new Map<string, Plan>();
/** So far the net of rays reaches over the ink, in points of the sheet. */
const OVER = 2;
const pen = () => {
  const c = sheet.getContext('2d', { willReadFrequently: true })!;
  return { c, face: (size: number) => ((c.font = `700 ${size}px ${FACE}`), ((c as unknown as { letterSpacing: string }).letterSpacing = `${-0.035 * size}px`)) };
};
/** The sheet is so many times as high as its letters are large. */
export const SHEET = 1.14;
/** Where each letter of a line begins, and the last one ends, from the middle, in parts of how large they are. */
export function steps(text: string): number[] {
  const { c, face } = pen();
  face(200);
  const all = c.measureText(text).width;
  return Array.from({ length: text.length + 1 }, (_, i) => (c.measureText(text.slice(0, i)).width - all / 2) / 200);
}
/** The word in ink, on the sheet. */
function drawn(text: string) {
  const { c, face } = pen();
  const lines = text.split('\n');
  face(200);
  const most = Math.max(...lines.map((l) => c.measureText(l).width), 60);
  const size = Math.min(230, (1500 / most) * 200);
  const [w, h] = [Math.ceil((most * size) / 200 + size * 0.12), Math.ceil(size * (0.98 * lines.length + 0.16))];
  (sheet.width = w), (sheet.height = h);
  face(size);
  (c.fillStyle = '#fff'), (c.textAlign = 'center'), (c.textBaseline = 'alphabetic');
  lines.forEach((l, i) => c.fillText(l, w / 2 - 0.0175 * size, size * (0.86 + i * 0.96)));
  return { c, w, h };
}
export function plan(text: string): Plan {
  const had = plans.get(text);
  if (had) return had;
  const { c, w, h } = drawn(text);
  const d = c.getImageData(0, 0, w, h).data;
  // How much ink there is up to each column
  const upto = new Float64Array(w + 1);
  for (let x = 0; x < w; x++) {
    let m = 0;
    for (let y = 0; y < h; y++) m += d[(y * w + x) * 4 + 3];
    upto[x + 1] = upto[x] + m / 255;
  }
  const ink = upto[w];
  const at = new Float32Array(NU * NV * 2);
  const col = new Float64Array(h + 1);
  let x = 0;
  for (let i = 0; i < NU; i++) {
    const want = Math.min(ink * (1 - 1e-7), Math.max(ink * 1e-7, (i / (NU - 1)) * ink));
    while (x < w - 1 && upto[x + 1] < want) x++;
    const X = x + (want - upto[x]) / Math.max(1e-9, upto[x + 1] - upto[x]);
    // The two columns it lies between
    const l = Math.min(w - 1, Math.max(0, Math.floor(X - 0.5)));
    const r = Math.min(w - 1, l + 1);
    const k = Math.min(1, Math.max(0, X - 0.5 - l));
    for (let y = 0; y < h; y++) col[y + 1] = col[y] + d[(y * w + l) * 4 + 3] * (1 - k) + d[(y * w + r) * 4 + 3] * k;
    const all = col[h];
    let y = 0;
    for (let j = 0; j < NV; j++) {
      const to = Math.min(all * (1 - 1e-7), Math.max(all * 1e-7, (j / (NV - 1)) * all));
      while (y < h - 1 && col[y + 1] < to) y++;
      const Y = y + (to - col[y]) / Math.max(1e-9, col[y + 1] - col[y]) + (j === 0 ? -OVER : j === NV - 1 ? OVER : 0);
      const o = (j * NU + i) * 2;
      at[o] = (X / w) * 2 - 1;
      at[o + 1] = 1 - (Y / h) * 2;
    }
  }
  // The first and the last letter are as round as the others: there the net goes on as it was.
  for (const [i, by, side] of [[0, 1, -1], [NU - 1, -1, 1]])
    for (let j = 0; j < NV; j++) {
      const o = (j * NU + i) * 2;
      at[o] += (side * OVER * 2) / w;
      at[o + 1] = at[o + by * 2 + 1];
    }
  const p = { at, wide: w / h, ink: ink / (w * h) };
  plans.set(text, p);
  if (plans.size > 160) plans.delete(plans.keys().next().value!);
  return p;
}

const WAVES = `
float hash1(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float wave1(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(hash1(i), hash1(i + vec2(1., 0.)), f.x), mix(hash1(i + vec2(0., 1.)), hash1(i + 1.), f.x), f.y); }`;
/** One step of every ray. Each is on a spring of its own. */
const STEP_F = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D now, goalA, goalB; uniform vec4 atA, atB; // where the word is, half of its size, in mm
uniform vec4 wave;  // from where, how far it is, how strong
uniform vec4 time;  // how long the step is, seconds, how firm it is, how it swings
uniform vec4 push;  // all of it is thrown that way (mm a second); and how far the lamp takes it with it
uniform float wild;  // how far it is from being calm again
uniform vec4 via;    // through the glass: where, for how long already (s), and for how long the last one waits (0: not at all)
uniform vec2 row;    // when the first one leaves, and whether they go from the right to the left
out vec4 o;
${WAVES}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); vec4 s = texelFetch(now, p, 0); vec2 u = vec2(p) / vec2(${N(NU - 1)}, ${N(NV - 1)}); float dt = time.x;
  float n = wave1(u * vec2(17., 3.) + 3.7), n2 = wave1(u * vec2(5., 9.) + 41.);
  vec2 a = atA.xy + texelFetch(goalA, p, 0).xy * atA.zw, b = atB.xy + texelFetch(goalB, p, 0).xy * atB.zw;
  float d = distance(a, wave.xy), gone = smoothstep(-8., 14., wave.z - d - n * 16.); vec2 goal = mix(a, b, gone) + push.zw * (1. + .1 * (n2 - .5)); float in_ = 0.;
  // First all of it goes into the glass; from there it comes out again, one after the other, and writes.
  if (via.w > 0.) { float k = row.x + via.w * (mix(u.x, 1. - u.x, row.y) * .86 + .14 * n2); in_ = 1. - smoothstep(k - .012, k + .012, via.z); vec2 q = u.yx * 2. - 1.; goal = mix(b + push.zw, via.xy + q * sqrt(1. - q.yx * q.yx * .5) * 2.4, in_); }
  // The front of a wave takes it along.
  float x = (distance(s.xy, wave.xy) - wave.z) / 13.; s.zw += normalize(s.xy - wave.xy + 1e-3) * exp(-x * x) * wave.w * 15000. * dt * (.3 + 1.2 * n * n);
  s.zw += push.xy * (.45 + 1.1 * n);
  // On its way it turns, as smoke does.
  float far = min(1., distance(s.xy, goal) / 22.) * (1. - in_ * .7); vec2 q = s.xy * .034 + vec2(time.y * .21, -time.y * .13); const float e = .08;
  float f0 = wave1(q), fx = wave1(q + vec2(e, 0.)), fy = wave1(q + vec2(0., e)); s.zw += vec2(fy - f0, f0 - fx) / e * far * wild * 6400. * dt;
  float w = mix((via.w > 0. ? 19. : time.z) * (.74 + .62 * n) * (1.5 - .5 * wild), 34., in_), z = mix(time.w, 1. - 1e-3, in_); vec2 D = s.xy - goal; float wd = w * sqrt(1. - z * z), E = exp(-z * w * dt), c = cos(wd * dt), S = sin(wd * dt); vec2 B = (s.zw + z * w * D) / wd;
  o = vec4(goal + E * (D * c + B * S), E * (s.zw * c - (z * w * B + wd * D) * S));
}`;
const DRAW_V = (screen: boolean) => `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D now; uniform vec4 box; uniform vec4 look2; // what of the desk is told; seconds, how far the colours part, how much it shimmers, nothing
uniform vec4 wave; uniform vec4 from2; // where the glass is, and how far away its light still parts
uniform sampler2D goal; uniform vec3 hueA, hueB; out vec2 old, g, spot; out float lies; out vec3 tint;
${screen ? EYE : ''}
${WAVES}
// It is light, so it is never quite still: it lies as it does under water. And the front of a wave lifts it.
vec2 sways(vec2 g) {
  vec2 q = g * .075; float t = look2.x * .35; vec2 to = (vec2(wave1(q + t), wave1(q.yx + 7.3 - t)) - .5) * look2.z * 2.2 + (vec2(wave1(g * .021 + 11. - t * .5), wave1(g.yx * .021 + 3. + t * .4)) - .5) * look2.z * 3.;
  float d = max(.01, distance(g + to, wave.xy)), x = (d - wave.z) / 15.; return to + (g + to - wave.xy) / d * exp(-x * x) * wave.w * 9. * sin(x * 2.4 + 1.1);
}
const vec3 HUE[3] = vec3[3](vec3(1., .12, .0), vec3(.0, .8, .06), vec3(.0, .08, .94));
void main() {
  ivec2 p = ivec2(gl_VertexID % ${NU}, gl_VertexID / ${NU}); vec4 s = texelFetch(now, p, 0); float c = float(gl_InstanceID); old = vec2(p) / vec2(${N(NU - 1)}, ${N(NV - 1)}); tint = HUE[gl_InstanceID];
  g = s.xy; spot = texelFetch(goal, p, 0).xy;
  // Where it is drawn together it is brighter, as on the ground of a pool.
  const float e = .5; vec2 by = sways(g), ax = (sways(g + vec2(e, 0.)) - by) / e, ay = (sways(g + vec2(0., e)) - by) / e; lies = 1. / max(.3, abs((1. + ax.x) * (1. + ay.y) - ax.y * ay.x)); g += by;
  // Each colour is bent a little more than the last one.
  vec2 out_ = (g - from2.xy) / from2.z; g += out_ * (c - 1.) * look2.y - s.zw / (1. + length(s.zw) / 700.) * .0045 * (c - .4) * look2.w;
  tint *= mix(hueA, hueB, smoothstep(6., -6., distance(g, wave.xy) - wave.z));
  gl_Position = ${screen ? 'seen(vec3(g, 0.)); gl_Position.z = 0.' : 'vec4((g - box.xy) / box.zw, 0., 1.)'};
}`;
/** On its way it is one sheet of light: thin where it is drawn out, bright where it comes together. Once it is there, every ray carries just the bit of the letter
 * that is at its place, so the word is as sharp as type. */
const DRAW_F = `#version 300 es
precision highp float; in vec2 old, g, spot; in float lies; in vec3 tint; out vec4 o; uniform vec4 lit; // how bright it is; and how much ink there is (mm²)
uniform sampler2D word; uniform float rests; // the letters; and how much of it has come to rest
float area(vec2 a, vec2 b) { return abs(a.x * b.y - a.y * b.x); }
void main() {
  float sheet = area(dFdx(old), dFdy(old)) / max(1e-9, area(dFdx(g), dFdy(g))) * lit.w, type = texture(word, vec2(.5 + .5 * spot.x, .5 - .5 * spot.y)).r * lies;
  o = vec4(lit.rgb * tint * min(3.2, mix(sheet, type, rests)), 0.);
}`;

/** How long it goes on after something happened. */
const LASTS = 2.2;
export class Light {
  private step_: Program;
  private toDesk: Program;
  private toView: Program;
  private net: { vao: WebGLVertexArrayObject; n: number };
  private state: { fb: WebGLFramebuffer; tex: WebGLTexture }[];
  private goals: { tex: WebGLTexture; at: number[]; ink: number }[];
  private none: WebGLVertexArrayObject;
  /** The letters themselves. */
  private word: WebGLTexture;
  /** The desk as the glass sees it. */
  readonly ink: { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number };
  box = [0, 0, 190, 95];
  wave = { x: 0, y: 0, r: 999, a: 0 };
  private left = 0;
  private fling = [0, 0];
  private via = { x: 0, y: 0, t: 0, first: 0, last: 0, back: false };
  /** Seconds since something was written or thrown. */
  private age = 9;
  /** Whoever asks for little motion: nothing flies, the word is there and its light comes up. */
  private shown = 1;
  text = '';
  /** How high it is, in half, in mm. */
  half = 14;
  firm = 17;
  swing = 0.74;
  constructor(private gl: GL) {
    this.step_ = program(gl, SCREEN_V, STEP_F);
    this.toDesk = program(gl, DRAW_V(false), DRAW_F);
    this.toView = program(gl, DRAW_V(true), DRAW_F);
    this.none = gl.createVertexArray()!;
    const index = new Uint32Array((NU - 1) * (NV - 1) * 6);
    let n = 0;
    for (let j = 0; j < NV - 1; j++) for (let i = 0; i < NU - 1; i++) (index.set([0, 1, NU, NU, 1, NU + 1].map((k) => j * NU + i + k), n), (n += 6));
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.net = { vao, n };
    const tex = (inner: number, w: number, h: number, format: number, type: number, soft: boolean, data: Float32Array | null = null) => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, format, type, data);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, soft ? gl.LINEAR : gl.NEAREST);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      return t;
    };
    const board = (t: WebGLTexture) => {
      const fb = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return fb;
    };
    const begin = new Float32Array(NU * NV * 4);
    this.state = [0, 1].map(() => {
      const t = tex(gl.RGBA32F, NU, NV, gl.RGBA, gl.FLOAT, false, begin);
      return { tex: t, fb: board(t) };
    });
    this.goals = [0, 1].map(() => ({ tex: tex(gl.RG32F, NU, NV, gl.RG, gl.FLOAT, false, new Float32Array(NU * NV * 2)), at: [0, 0, 1, 1], ink: 1 }));
    this.word = tex(gl.R8, 1, 1, gl.RED, gl.UNSIGNED_BYTE, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const [w, h] = [1280, 640];
    const t = tex(gl.RGBA16F, w, h, gl.RGBA, gl.HALF_FLOAT, true);
    this.ink = { tex: t, fb: board(t), w, h };
  }
  get busy() {
    return this.left > 0;
  }
  /** Something moved it. */
  stir(s = 1.3) {
    this.left = Math.max(this.left, s);
  }
  /** All of it is thrown somewhere, in mm a second. */
  throw(x: number, y: number) {
    if (calm()) return;
    this.fling = [this.fling[0] + x, this.fling[1] + y];
    this.age = Math.min(this.age, 0.12);
    this.stir(LASTS);
  }
  /** Every ray is there now. */
  gather(x: number, y: number, by = 1) {
    const { gl } = this;
    const d = new Float32Array(NU * NV * 4);
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) d.set([x + (i / (NU - 1) - 0.5) * by, y + (j / (NV - 1) - 0.5) * by, 0, 0], (j * NU + i) * 4);
    for (const s of this.state) gl.bindTexture(gl.TEXTURE_2D, s.tex), gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, NU, NV, 0, gl.RGBA, gl.FLOAT, d);
    this.stir(LASTS);
  }
  /** It becomes this word, `half` mm high in half and with its middle at x, y; from there comes the wave that says so. `quick`: somebody is writing it. */
  write(text: string, x: number, y: number, half: number, long: number, quick = false) {
    const { gl } = this;
    const p = plan(text);
    // Where somebody writes it is there at once, and does not dance first.
    calm() ? ((this.age = 9), quick || (this.shown = 0)) : (this.age = quick ? 0.3 : 0);
    this.firm = quick ? 38 : 17;
    this.via.last = 0;
    this.goals.reverse();
    const to = this.goals[1];
    gl.bindTexture(gl.TEXTURE_2D, to.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NU, NV, gl.RG, gl.FLOAT, p.at);
    drawn(text);
    gl.bindTexture(gl.TEXTURE_2D, this.word);
    // White on nothing: how much of it covers a point is in its red only once that is multiplied.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, sheet);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.place(x, y, half, long, text);
    this.stir(LASTS);
  }
  /** What was written last comes out of the glass there: all the light goes in first. `back`: the last letter is the first one. */
  through(x: number, y: number, first: number, last: number, back = false) {
    this.via = { x, y, t: 0, first, last, back };
    this.stir(LASTS + first + last);
  }
  /** The same word somewhere else. */
  place(x: number, y: number, half: number, long: number, text = this.text) {
    const p = plan(text);
    (this.text = text), (this.half = half);
    this.goals[1].at = [x, y, half * p.wide, half * long];
    this.goals[1].ink = p.ink * 4 * half * p.wide * half * long;
    this.stir();
  }
  get inkNow() {
    return this.goals[1].ink;
  }
  step(dt: number, t: number, shift: readonly [number, number]) {
    if (this.wave.r < 520) (this.wave.r += dt * 620), (this.wave.a *= Math.exp(-dt * 3));
    if (this.left <= 0) return false;
    this.left -= dt, (this.age += dt);
    const still = calm();
    this.shown = still ? Math.min(1, this.shown + dt / 0.22) : 1;
    const { via } = this;
    if (via.last) (via.t += dt), (this.age = Math.min(this.age, 0.12 + Math.max(0, via.t - via.first - via.last)));
    const { gl, step_: P } = this;
    this.state.reverse();
    const [was, is] = [this.state[1], this.state[0]];
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.none);
    gl.bindFramebuffer(gl.FRAMEBUFFER, is.fb);
    gl.viewport(0, 0, NU, NV);
    P.use();
    P.tex('now', 0, was.tex), P.tex('goalA', 1, this.goals[0].tex), P.tex('goalB', 2, this.goals[1].tex);
    P.set('atA', this.goals[0].at), P.set('atB', this.goals[1].at), P.set('wave', [this.wave.x, this.wave.y, this.wave.r, this.wave.a]);
    P.set('time', [still ? 10 : dt, t, this.firm, this.swing]), P.set('push', still ? [0, 0, 0, 0] : [this.fling[0], this.fling[1], shift[0], shift[1]]), P.set('via', [via.x, via.y, via.t, via.last]), P.set('row', [via.first, via.back ? 1 : 0]), P.set('wild', Math.exp(-(Math.max(0, this.age - 0.16) ** 2) * 14));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.fling = [0, 0];
    return true;
  }
  /** Adds it to what is bound now: to the desk that the glass sees, or to the picture. */
  draw(view: ((p: Program) => void) | null, o: { t: number; parts: number; shimmer: number; streak: number; hues: readonly (readonly number[])[]; bold: number; from: readonly [number, number] }) {
    const { gl } = this;
    const P = view ? this.toView : this.toDesk;
    P.use();
    view?.(P);
    P.tex('now', 0, this.state[0].tex), P.tex('goal', 1, this.goals[1].tex), P.tex('word', 2, this.word);
    P.set('box', this.box), P.set('look2', [o.t, o.parts, o.shimmer, o.streak]), P.set('from2', [o.from[0], o.from[1], 80, 0]), P.set('wave', [this.wave.x, this.wave.y, this.wave.r, this.wave.a]);
    P.set('rests', clamp((this.age - 0.32) / 0.34) ** 1.5), P.set('lit', [o.bold * this.shown, o.bold * this.shown, o.bold * this.shown, this.inkNow]), P.set('hueA', o.hues[0]), P.set('hueB', o.hues[1]);
    gl.enable(gl.BLEND), gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(this.net.vao);
    gl.drawElementsInstanced(gl.TRIANGLES, this.net.n, gl.UNSIGNED_INT, 0, 3);
    gl.disable(gl.BLEND);
  }
}
