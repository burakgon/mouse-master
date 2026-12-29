// The picture: a desk in the dark, a lamp that the hand moves, and a mouse of glass between the two.
import { BLIND, calm, FILM, film, LIGHT, run } from '../kit/clock';
import { clamp, smooth, Spring, type Feel } from '../kit/spring';
import { nobody, program, type GL, type Program, net } from './gl';
import type { Shape } from './shape';
import { ident, move, mul, put, turn, type M4 } from '../kit/m4';
import { AROUND, Mould, SOMETHING, RINGS, rollerNet, type Form, type V3 } from './form';
import { Light } from './light';
import { BLUR_F, BODY_F, BODY_V, DESK_F, DRIPS, FIELD, FINE, FLOW_F, LAST_F, PANES, RAY_F, RAY_V, RAYS, ROLL_V, SCREEN_V, SMALL_F, SPARK_V, SPARKS, TOP, TOP_F } from './shaders';

const LOOK = 16;
/** How the light in the glass follows, and how it runs to a button that was pressed. */
const LIVES: Feel = [13, 0.7];
export const RUNS: Feel = [34, 0.9];
/** Turned and moved, never bent: the way back is simple. */
function inverse(m: M4): M4 {
  const o = ident();
  const k = m[0] * m[0] + m[1] * m[1] + m[2] * m[2];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[j * 4 + i] = m[i * 4 + j] / k;
  for (let i = 0; i < 3; i++) o[12 + i] = -(o[i] * m[12] + o[4 + i] * m[13] + o[8 + i] * m[14]);
  return o;
}
/** A drop on its way, in px. */
export interface Drip {
  /** Its front: where it is, how large it is, and how much of it there is. */
  head: [number, number, number, number];
  /** Its back: where it is, how large it is; and how bright the light in it is. */
  tail: [number, number, number, number];
  hue: readonly number[];
}
/** Glass that stands in front of the picture, in px: a slab, a lens on it, or a drop on the desk. */
export interface Pane {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  on: number;
  /** 0: a slab, 1: a lens on it, 2: a drop, 3: a bar. The fourth pane goes from 3 to 0 when it opens. */
  is: number;
  light: number;
}
interface Board {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}
export class Glass {
  readonly gl: GL;
  readonly mould: Mould;
  private prog: Record<'top' | 'rollTop' | 'ray' | 'spark' | 'desk' | 'body' | 'roll' | 'small' | 'blur' | 'last' | 'flow', Program>;
  private none: WebGLVertexArrayObject;
  private rays: { vao: WebGLVertexArrayObject; n: number };
  private sparks: { vao: WebGLVertexArrayObject; n: number };
  private boards: Board[] = [];
  private top: Board & { looks: WebGLTexture };
  private roller: { vao: WebGLVertexArrayObject; n: number };
  /** How far its wheels have turned. */
  readonly roll = new Spring(0, [34, 0.72]);
  private caust: Board[];
  private many: { fb: WebGLFramebuffer; stuff: WebGLRenderbuffer[] } | null = null;
  private lit4: { fb: WebGLFramebuffer; stuff: WebGLRenderbuffer };
  w = 1;
  h = 1;
  private dpr = 1;
  // The eye
  readonly x = new Spring(0, [12, 1]);
  readonly y = new Spring(0, [12, 1]);
  readonly scale = new Spring(4.4, [12, 1]);
  readonly high = new Spring(0.92, [10, 1]);
  readonly sway = new Spring(0, [7, 1]);
  // The lamp: where the hand is, and how strong it is
  readonly lampX = new Spring(-60, [60, 1]);
  readonly lampY = new Spring(70, [60, 1]);
  readonly lampZ = new Spring(86, [10, 1]);
  readonly power = new Spring(1, [6, 1]);
  readonly room = new Spring(1, [6, 1]);
  /** The light that lives in the glass: where it is, in mm of the mouse, and how strong. */
  readonly inX = new Spring(0, [15, 0.72]);
  readonly inY = new Spring(0, [15, 0.72]);
  readonly inZ = new Spring(14, [15, 0.72]);
  readonly spark = new Spring(0.9, [5, 1]);
  /** So far the glass is filled with light: up to where, in mm, how strong that is, and how its surface leans. */
  readonly level = new Spring(-60, [5.4, 0.5]);
  readonly full = new Spring(0, [7, 1]);
  readonly leans = new Spring(0, [9.5, 0.13]);
  fillHue: [number, number, number] = [1, 1, 1];
  /** That moves by itself for a while after it was touched, and then it comes to rest: its own seconds, how much it moves, and how long it still will. */
  private wet = 0;
  private readonly swell = new Spring(0);
  private stirred = 0;
  // The mouse
  readonly px = new Spring(0, [10, 1]);
  readonly py = new Spring(0, [10, 1]);
  readonly yaw = new Spring(-0.42, [8, 0.8]);
  readonly nod = new Spring(0, [11, 0.5]);
  readonly lean = new Spring(0, [11, 0.5]);
  readonly up = new Spring(9, [9, 0.6]);
  readonly there = new Spring(1, [8, 1]);
  /** Where every place of the glass is while it flows, and how fast it goes: two of them, one is read while the other is written. */
  private nets: { fb: WebGLFramebuffer; tex: WebGLTexture[] }[];
  private flowing = false;
  /** Seconds since it began to flow. How much of a drop it becomes on the way, how quick it is, and where it begins, in mm. */
  private age = 9;
  private drop = 1;
  private pace = 1;
  pours: [number, number] = [0, 64];
  /** How far the joints of its buttons are closed. */
  private shut = new Spring(0, [16, 1]);
  private wants: Shape | null = null;
  /** The form that was waited for is there. */
  came: () => void = () => {};
  readonly down = Array.from({ length: 32 }, () => new Spring(0, [26, 0.5]));
  readonly more: Spring[] = [];
  readonly also: ((dt: number) => boolean)[] = [];
  private rings: { x: number; y: number; r: number; a: number }[] = [];
  /** What the glass writes. */
  readonly light: Light;
  /** How bright that is, how far its colours part, and how much it trembles. */
  readonly bold = new Spring(1.15, [9, 1]);
  readonly parts = new Spring(0.34, [9, 1]);
  readonly shimmer = new Spring(0.12, [3, 1]);
  /** What is painted on the desk: how much of it there is, and how far it has gone. */
  private sheet: WebGLTexture;
  readonly painted = new Spring(0, [9, 1]);
  page = { at: [0, 0, 100, 100], gone: 0, by: 0, all: 0, top: 900, low: -900 };
  /** The colour of the light, and what it was before. */
  private hues: [number, number, number][] = [[1, 1, 1], [1, 1, 1]];
  /** Drops of the same glass on their way from one thing to another. */
  readonly drips: Drip[] = [];
  /** What stands in front of it. */
  readonly panes: Pane[] = Array.from({ length: PANES }, () => ({ x: 0, y: 0, w: 0, h: 0, r: 0, on: 0, is: 0, light: 0 }));
  /** Where the pointer is, in px, for the rims of the glass; and a wave in the slab. */
  readonly hand = { x: -900, y: -900, on: new Spring(0, [9, 1]) };
  readonly knock = { x: 0, y: 0, r: 0, a: 0 };
  readonly lit = Array.from({ length: 32 }, () => new Spring(0, [14, 1]));
  form: Form = SOMETHING;
  private next: Form | null = null;
  night: [number, number, number] = [0.024, 0.024, 0.026];
  bloom: [number, number] = [0.16, 0.2];
  model: M4 = ident();
  private t = 0;
  private dirty = true;

  /** Nothing can be drawn here, or only so slowly that nobody would want it. Everything is there without light and glass too. */
  blind = false;
  dims: () => void = () => {};
  /** The system is still getting ready what it draws with. The first time that takes seconds, and until then nothing is drawn. */
  asleep = true;
  constructor(readonly canvas: HTMLCanvasElement) {
    const real = BLIND ? null : canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    this.blind = !real;
    const gl = (this.gl = real ?? nobody());
    for (const x of ['EXT_color_buffer_float', 'EXT_color_buffer_half_float', 'OES_texture_float_linear']) gl.getExtension(x);
    this.prog = {
      top: program(gl, BODY_V, TOP_F), rollTop: program(gl, ROLL_V, TOP_F), roll: program(gl, ROLL_V, BODY_F), ray: program(gl, RAY_V, RAY_F), spark: program(gl, SPARK_V, RAY_F), desk: program(gl, SCREEN_V, DESK_F), body: program(gl, BODY_V, BODY_F),
      small: program(gl, SCREEN_V, SMALL_F), blur: program(gl, SCREEN_V, BLUR_F), last: program(gl, SCREEN_V, LAST_F), flow: program(gl, SCREEN_V, FLOW_F),
    };
    this.nets = [0, 1].map(() => {
      const fb = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      const tex = [0, 1, 2, 3].map((i) => {
        const t = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, AROUND, RINGS, 0, gl.RGBA, gl.FLOAT, null);
        for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
        for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
        return t;
      });
      gl.drawBuffers([0, 1, 2, 3].map((i) => gl.COLOR_ATTACHMENT0 + i));
      return { fb, tex };
    });
    this.mould = new Mould(gl);
    this.none = gl.createVertexArray()!;
    // The rays of the lamp, and those of the light in the glass
    this.rays = net(gl, RAYS, RAYS), (this.sparks = net(gl, SPARKS, SPARKS));
    this.sheet = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.sheet);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, null);
    this.light = new Light(gl);
    this.roller = rollerNet(gl);
    const looks = this.board(TOP[0], TOP[1]).tex;
    this.top = { ...this.board(TOP[0], TOP[1], true), looks };
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, looks, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    this.caust = [this.board(FINE, FINE), this.board(FINE, FINE), this.board(FINE, FINE)];
    const stuff = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, stuff);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, gl.RGBA16F, FINE, FINE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, stuff);
    this.lit4 = { fb, stuff };
    film.ends.push(() => this.draw());
  }
  private board(w: number, h: number, deep = false): Board {
    const { gl } = this;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.LINEAR);
    for (const f of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, f, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (deep) {
      const s = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, s);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, s);
    }
    return { fb, tex, w, h };
  }
  /** What it is, or is becoming. */
  get coming(): Form {
    return this.next ?? this.form;
  }
  /** It takes this form now: at once, or by flowing there. `drop`: how much of a drop it is on the way. `pace`: how quick it is. */
  take(shape: Shape, flows = true, drop = 1, pace = 1) {
    this.wants = shape;
    const to = this.mould.has(shape);
    if (!to) return void this.mould.open(shape).then(() => this.wants === shape && (this.take(shape, flows, drop, pace), this.came()));
    if (this.coming === to) return;
    // Little motion: the light goes out, and comes up over the other one.
    if (calm() && flows) (flows = false), this.power.jump(0).go(1, [11, 1]);
    if (!flows || this.asleep) (this.form = to), (this.next = null), (this.flowing = false), this.shut.jump(0);
    else {
      if (!this.flowing) this.flows(0, this.form, true);
      (this.next = to), (this.flowing = true), (this.age = 0), (this.drop = drop), (this.pace = pace);
      this.shut.go(1, [70, 1]);
    }
    this.wake();
  }
  /** Every place of the glass goes on for a moment to where it belongs. `now`: it is there. */
  private flows(dt: number, to: Form, now = false) {
    const { gl, prog: P, nets } = this;
    const [old, next] = nets;
    gl.disable(gl.BLEND), gl.disable(gl.DEPTH_TEST), gl.disable(gl.CULL_FACE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.fb);
    gl.viewport(0, 0, AROUND, RINGS);
    P.flow.use();
    ['oldP', 'oldV', 'oldN', 'oldW'].forEach((k, i) => P.flow.tex(k, i, old.tex[i]));
    P.flow.tex('posB', 4, to.pos), P.flow.tex('norB', 5, to.nor);
    P.flow.set('flow', [dt, this.drop * (1 - smooth(0.07, 0.17, this.age * this.pace)), this.pace, now ? 1 : 0]), P.flow.set('pours', this.pours);
    gl.bindVertexArray(this.none);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.nets = [next, old];
  }
  /** Where the pictures come too slowly they are made a little coarser, until they come in time. */
  private late = 0;
  private fine = 1;
  private at = 0;
  private keeps() {
    const [now, was] = [performance.now(), this.at];
    this.at = now;
    // The first one after a rest says nothing.
    if (FILM || LIGHT || this.blind || this.asleep || now - was > 900) return;
    const dt = (now - was) / 1000;
    this.late = clamp(this.late + (dt > 1 / 42 ? Math.min(8, dt * 42) : -0.6), 0, 40);
    if (this.late < 40) return;
    this.late = 0;
    if (this.fine > 0.5) (this.fine *= 0.78), this.resize(this.w, this.h);
    else if (dt > 1 / 12) (this.blind = true), this.dims();
  }
  resize(w: number, h: number, dpr = Math.max(1, Math.min(2, devicePixelRatio) * this.fine)) {
    [this.w, this.h, this.dpr] = [w, h, dpr];
    if (this.asleep) return;
    this.boarded();
    this.dirty = true;
    this.draw();
  }
  /** What it is drawn on, as large as the window is now. */
  private boarded() {
    const { gl, w, h, dpr } = this;
    const [W, H] = [(this.canvas.width = Math.max(2, Math.round(w * dpr))), (this.canvas.height = Math.max(2, Math.round(h * dpr)))];
    for (const b of this.boards) gl.deleteFramebuffer(b.fb), gl.deleteTexture(b.tex);
    this.boards = [1, 4, 4, 16, 16].map((k) => this.board(Math.max(1, Math.ceil(W / k)), Math.max(1, Math.ceil(H / k))));
    if (this.many) gl.deleteFramebuffer(this.many.fb), this.many.stuff.forEach((s) => gl.deleteRenderbuffer(s));
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    const stuff = [gl.RGBA16F, gl.DEPTH_COMPONENT24].map((format, i) => {
      const s = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, s);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, format, W, H);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, i ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, s);
      return s;
    });
    this.many = { fb, stuff };
  }
  wake = () => void run(this.step);
  /** The lamp is held here, in px. */
  hold(px: number, py: number) {
    const [x, y] = this.ground(px, py, 18);
    this.lampX.go(clamp(x, -260, 260)), this.lampY.go(clamp(y, -260, 260));
    this.light.stir(), (this.stirred = 4);
    this.wake();
  }
  /** Something hits the glass there, in mm of the mouse, and a wave runs through it. */
  hit(x: number, y: number, a = 1.4) {
    if (calm()) return;
    this.rings.unshift({ x, y, r: 2, a });
    this.rings.length = Math.min(6, this.rings.length);
    this.wake();
  }
  /** The glass writes something else, in letters `half` mm high in half, around x, y. It comes with a wave from there. */
  write(text: string, x: number, y: number, half: number, from: readonly [number, number] | null = null, a = 1, quick = false) {
    this.light.write(text, x, y, half, 1 / Math.sin(this.high.to), quick);
    if (from) this.surge(from[0], from[1], a);
    else Object.assign(this.light.wave, { r: 999, a: 0 });
    this.wake();
  }
  /** The light has another colour, behind the next wave. */
  tint(c: readonly [number, number, number]) {
    this.hue = [...c];
  }
  private hue: [number, number, number] | null = null;
  /** A wave goes over the desk from there, in mm. */
  surge(x: number, y: number, a = 1) {
    this.hues = [this.hues[1], this.hue ?? this.hues[1]];
    this.hue = null;
    if (calm()) (this.hues[0] = this.hues[1]), Object.assign(this.light.wave, { r: 999, a: 0 });
    else Object.assign(this.light.wave, { x, y, r: 0, a });
    this.light.stir(2);
    this.wake();
  }
  /** The light in the glass goes to that place, or as close as it can and still be in it. */
  seek(x: number, y: number, feel: Feel = LIVES) {
    const b = this.coming.body;
    let [a, c] = [0, 1];
    if (!b.inside(x / 0.8, y / 0.86)) for (let i = 0; i < 7; i++) b.inside((x * (a + c)) / 1.6, (y * (a + c)) / 1.72) ? (a = (a + c) / 2) : (c = (a + c) / 2);
    else a = 1;
    this.inX.go(x * a, feel), this.inY.go(y * a, feel), this.inZ.go(Math.max(7, b.at(x * a, y * a) * 0.52), feel);
    this.wake();
  }
  /** It is filled with light up to there: `k` of its length. `null`: it runs out. */
  fills(k: number | null, hue: [number, number, number] = [1, 1, 1], by = 1) {
    const { rim } = this.coming.body;
    let [a, b] = [1e9, -1e9];
    for (let i = 1; i < rim.length; i += 2) (a = Math.min(a, rim[i])), (b = Math.max(b, rim[i]));
    if (this.full.x < 0.02) this.level.jump(a - 4);
    if (k === null) this.level.go(a - 4), this.full.go(0);
    else (this.fillHue = hue), this.level.go(a + (b - a) * k), this.full.go(by);
    if (calm()) this.level.jump(this.level.to);
    this.stirred = 4;
    this.wake();
  }
  /** It flares up. */
  flare(a = 3) {
    this.spark.x = Math.max(this.spark.x, a), (this.spark.v = 0);
    this.wake();
  }
  /** What is painted on the desk now, `wide` mm wide; it goes on for ever. */
  paper(c: HTMLCanvasElement, x: number, y: number, wide: number, long: number, all = false) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.sheet);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, all ? gl.REPEAT : gl.CLAMP_TO_EDGE), gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    (this.page.at = [x, y, wide, long]), (this.page.all = all ? 1 : 0);
    this.wake();
  }
  private step = (dt: number) => {
    this.t += dt;
    this.keeps();
    let busy = false;
    for (const s of [this.x, this.y, this.scale, this.high, this.sway, this.lampX, this.lampY, this.lampZ, this.power, this.room, this.px, this.py, this.yaw, this.nod, this.lean, this.up, this.there, this.shut, this.roll, this.bold, this.parts, this.shimmer, this.painted, this.hand.on, this.inX, this.inY, this.inZ, this.spark, this.full, this.level, this.leans, ...this.down, ...this.lit, ...this.more]) {
      s.step(dt);
      if (!s.still(0.0005)) busy = true;
    }
    // Whoever pushes the glass makes it slosh. Left alone it comes to rest, and then nothing has to be painted any more.
    if (this.full.x > 0.01 && !calm()) {
      this.leans.v -= (this.px.v * 0.3 + this.level.v * 0.05) * dt;
      this.stirred = Math.max(this.leans.v ? 0.5 : 0, this.stirred - dt);
      this.swell.go(this.stirred ? 1 : 0, this.stirred ? [5, 1] : [1, 1]);
      this.wet += dt * this.swell.step(dt);
      if (this.stirred || !this.swell.still(0.004)) busy = true;
    }
    // The light swims on it, wherever along it the hand wants it to be.
    if (this.full.to) {
      const [x, y] = [this.inX.x, this.level.x + this.leans.x * this.inX.x - 6];
      this.inY.go(y + (calm() ? 0 : Math.sin(this.wet * 1.9) * 0.9 * this.swell.x), [9, 0.4]), this.inZ.go(Math.max(7, this.coming.body.at(x, y) * 0.66), LIVES);
    }
    if (this.flowing) {
      this.age += dt;
      this.flows(dt, this.coming);
      const a = this.age * this.pace;
      // The buttons of the one before have closed by now, and those of the next one open when it is nearly there.
      if (this.next && a > 0.15 && this.shut.x > 0.94) (this.form = this.next), (this.next = null);
      if (!this.next && a > 0.3) this.shut.go(0, [15, 1]);
      if (!this.next && a > 1.5) this.flowing = false;
      busy = true;
    }
    if (calm()) this.knock.a = 0;
    if (this.knock.a > 0.004) (this.knock.r += dt * 900), (this.knock.a *= Math.exp(-dt * 5)), (busy = true);
    for (const r of this.rings) (r.r += dt * 190), (r.a *= Math.exp(-dt * 3.6));
    this.rings = this.rings.filter((r) => r.a > 0.01 && r.r < 260);
    if (this.rings.length) busy = true;
    for (const f of this.also) if (f(dt)) busy = true;
    // The light it writes with comes from the lamp, so it goes the other way when that is moved.
    if (!this.asleep && this.light.step(dt, this.t, [(this.lampX.x - this.home[0]) * -this.sways, (this.lampY.x - this.home[1]) * -this.sways])) busy = true;
    this.dirty = true;
    if (film.last) this.draw();
    return busy;
  };
  // From the world to the picture and back -------------------------------------------------------------------------------------
  private get far() {
    return 2600 / this.scale.x;
  }
  eyes([wx, wy, wz]: V3): V3 {
    const { far } = this;
    const [s, c, a, b] = [Math.sin(this.high.x), Math.cos(this.high.x), Math.cos(this.sway.x), Math.sin(this.sway.x)];
    const [x, y, z] = [wx * a - wy * b, wx * b + wy * a, wz - LOOK];
    const d = far + y * c - z * s;
    return [this.x.x + (this.scale.x * far * x) / d, this.y.x - (this.scale.x * far * (y * s + z * c)) / d, d];
  }
  seen = (p: V3): V3 => this.eyes(put(this.model, p));
  /** `then`: once everything has come to rest. */
  ground(px: number, py: number, z = 0, then = false): [number, number] {
    const at = (k: Spring) => (then ? k.to : k.x);
    const far = 2600 / at(this.scale);
    const [s, c] = [Math.sin(at(this.high)), Math.cos(at(this.high))];
    const [u, v, h] = [(px - at(this.x)) / at(this.scale), (at(this.y) - py) / at(this.scale), z - LOOK];
    const y = (v * (1 - (h * s) / far) - h * c) / (s - (v * c) / far);
    const x = (u * (far + y * c - h * s)) / far;
    const [a, b] = [Math.cos(at(this.sway)), Math.sin(at(this.sway))];
    return [x * a + y * b, -x * b + y * a];
  }
  /** What of the mouse is there, seen from the eye, in mm of the mouse. */
  inwards(px: number, py: number): [number, number] {
    const [wx, wy] = this.ground(px, py, 14 + this.up.x);
    const [x, y] = put(inverse(this.model), [wx, wy, 14 + this.up.x]);
    return [x, y];
  }
  touched(px: number, py: number): string | null {
    const back = inverse(this.model);
    const b = this.form.body;
    for (let z = b.high + 2; z > 0.5; z -= 0.8) {
      const [wx, wy] = this.ground(px, py, z + this.up.x);
      const [x, y] = put(back, [wx, wy, z + this.up.x]);
      const id = b.touched(x, y, z);
      if (id) return id;
    }
    return null;
  }

  private alone = false;
  /** A small picture of a form, as large as that many points of the screen: the glass by itself in the dark, with so much light in it. The pictures in `public/mice` were taken this way. */
  portrait(form: Form, size: number, light: number): HTMLCanvasElement {
    const { panes, drips } = this;
    const moves = [this.x, this.y, this.scale, this.high, this.sway, this.lampX, this.lampY, this.lampZ, this.power, this.room, this.inX, this.inY, this.inZ, this.spark, this.px, this.py, this.yaw, this.nod, this.lean, this.up, this.there, this.painted, this.roll, ...this.down, ...this.lit];
    const was = { form: this.form, next: this.next, rings: this.rings, hues: this.hues, x: moves.map((m) => m.x), on: panes.map((p) => p.on), drips: drips.splice(0) };
    const { rim } = form.body;
    let long = 0;
    for (let i = 0; i < rim.length; i += 8) long = Math.max(long, Math.hypot(rim[i], rim[i + 1]));
    const LARGE = 300;
    for (const m of [...this.down, ...this.lit, this.sway, this.px, this.py, this.nod, this.lean, this.painted, this.roll]) m.x = 0;
    for (const p of panes) p.on = 0;
    (this.form = form), (this.next = null), (this.rings = []), (this.hues = [[1, 1, 1], [1, 1, 1]]), (this.alone = true);
    (this.x.x = this.w / 2), (this.y.x = this.h / 2), (this.scale.x = LARGE / (long * 2)), (this.high.x = 1.06), (this.yaw.x = -0.42), (this.up.x = 9), (this.there.x = 1), (this.power.x = 1), (this.room.x = 1);
    (this.lampX.x = -46), (this.lampY.x = 62), (this.lampZ.x = 86), (this.inX.x = 0), (this.inY.x = -6), (this.inZ.x = 16), (this.spark.x = light);
    (this.dirty = true), this.draw();
    // It is drawn large, and made smaller by halves, so that every line of it stays.
    const k = this.canvas.width / this.w;
    let px = Math.round(LARGE * 1.06 * k);
    let from: HTMLCanvasElement = this.canvas;
    let at = [(from.width - px) / 2, (from.height - px) / 2];
    let c!: HTMLCanvasElement;
    let x!: CanvasRenderingContext2D;
    while (px > size) {
      const to = px / 2 > size ? Math.ceil(px / 2) : size;
      c = Object.assign(document.createElement('canvas'), { width: to, height: to });
      x = c.getContext('2d', { willReadFrequently: true })!;
      x.imageSmoothingQuality = 'high';
      x.drawImage(from, at[0], at[1], px, px, 0, 0, to, to);
      (from = c), (px = to), (at = [0, 0]);
    }
    // Where nothing shines there is nothing.
    const d = x.getImageData(0, 0, size, size);
    for (let i = 0; i < d.data.length; i += 4) {
      const [r, g, b] = [0, 1, 2].map((q) => Math.max(0, d.data[i + q] - 15) * 1.9);
      const a = Math.min(255, Math.max(r, g, b));
      d.data.set([(r / (a || 1)) * 255, (g / (a || 1)) * 255, (b / (a || 1)) * 255, a], i);
    }
    x.putImageData(d, 0, 0);
    moves.forEach((m, i) => (m.x = was.x[i]));
    panes.forEach((p, i) => (p.on = was.on[i]));
    drips.push(...was.drips);
    (this.form = was.form), (this.next = was.next), (this.rings = was.rings), (this.hues = was.hues), (this.alone = false);
    (this.dirty = true), this.draw();
    return c;
  }

  /** It can be drawn from now on, and nothing has to be got ready while something moves: everything was drawn once where nobody sees it.
      That is done bit by bit, so that the hand gets its answer meanwhile. */
  async wakes(formed: Promise<unknown>) {
    const { gl } = this;
    // Whoever asks it something waits until it has done everything before that. So it is asked often, and after a while the others have a turn.
    let since = performance.now();
    const rest = async (now = false) => {
      gl.getError();
      if (FILM || (!now && performance.now() - since < 7)) return;
      await new Promise((f) => setTimeout(f));
      since = performance.now();
    };
    if (!this.blind) {
      const programs = [...Object.values(this.prog), ...this.light.programs];
      for (const p of programs) p.begin(), await rest();
      if (!FILM) for (const p of programs) while (!p.done()) await rest(true);
      await formed;
      this.boarded();
      const all = [this.there, this.spark, this.painted, this.room, this.power, ...this.lit];
      this.light.step(1 / 240, 0, [0, 0]);
      const parts = this.paints();
      for (let more = true; more; await rest()) {
        const was = all.map((s) => s.x);
        all.forEach((s) => (s.x = 1)), (this.rings = [{ x: 0, y: 0, r: 20, a: 1 }]);
        more = !parts.next().done;
        all.forEach((s, i) => (s.x = was[i])), (this.rings = []);
      }
      /** Everything it was asked for so far has really been drawn. */
      const drawn = async () => {
        const all = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        for (gl.flush(); all && !gl.isContextLost() && gl.getSyncParameter(all, gl.SYNC_STATUS) !== gl.SIGNALED; ) await rest(true);
      };
      // Where a whole picture takes long it is coarser from the beginning, and where that doesn't help nobody would want to see it move.
      const takes = async () => {
        let ms = Infinity;
        await drawn();
        for (let i = 0; i < 3 && ms > 40; i++) {
          const from = performance.now();
          for (const _ of this.paints());
          await drawn();
          ms = Math.min(ms, performance.now() - from);
        }
        return ms;
      };
      if (!FILM && !LIGHT && (await takes()) > 40) {
        this.fine = 0.6;
        this.resize(this.w, this.h), this.boarded();
        if ((await takes()) > 1000 / 12) (this.blind = true), this.dims();
      }
    }
    await formed;
    (this.asleep = false), (this.dirty = true);
  }
  draw() {
    if (this.blind || this.asleep || !this.dirty || !this.many) return;
    this.dirty = false;
    for (const _ of this.paints());
  }
  /** Draws the picture, one part after the other. */
  private *paints() {
    const { gl, w, h, dpr, prog: P, form: A } = this;
    const [W, H] = [this.canvas.width, this.canvas.height];
    const mid = 16;
    this.model = [move(this.px.x, this.py.x, this.up.x + mid), turn(2, this.yaw.x), turn(1, this.lean.x), turn(0, -this.nod.x), move(0, 0, -mid)].reduce(mul);
    const back = inverse(this.model);
    const shut = this.alone ? 0 : clamp(this.shut.x);
    const [netP, netN] = this.flowing && !this.alone ? [this.nets[0].tex[0], this.nets[0].tex[2]] : [A.pos, A.nor];
    const down = new Float32Array(this.down.map((s) => s.x));
    const lit = new Float32Array(this.lit.map((s) => s.x));
    const rings = new Float32Array(24);
    this.rings.forEach((r, i) => rings.set([r.x, r.y, r.r, r.a * clamp(r.r / 14)], i * 4));
    const net = (p: Program) => {
      p.set('model', this.model), p.set('back', back), p.set('shut', shut), p.set('down', down), p.set('rings', rings);
      ([['netP', netP], ['netN', netN], ['marks', A.marks]] as const).forEach(([k, t], i) => p.tex(k, i, t));
    };
    gl.disable(gl.BLEND), gl.disable(gl.CULL_FACE);
    // How the glass looks from above
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.top.fb);
    gl.viewport(0, 0, TOP[0], TOP[1]);
    gl.enable(gl.DEPTH_TEST), gl.depthMask(true), gl.depthFunc(gl.LEQUAL);
    gl.clearColor(0, 0, 0, 0), gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const wheels = (p: Program) => {
      // They sink before the glass flows, and those of the next one come up when it is there.
      const [f, there] = [A, 1 - shut];
      if (there < 0.02) return;
      gl.bindVertexArray(this.roller.vao);
      f.rollers.forEach((r) => {
        const d = this.down[f.names.indexOf(r.id)]?.x ?? 0;
        p.set('at', [r.at[0], r.at[1], r.at[2] - d * 0.7, -this.roll.x]), p.set('size', [r.half, r.r, r.ribs, there * there * (3 - 2 * there)]);
        gl.drawElements(gl.TRIANGLES, this.roller.n, gl.UNSIGNED_INT, 0);
      });
    };
    const body = () => (gl.bindVertexArray(this.mould.net.vao), gl.drawElements(gl.TRIANGLES, this.mould.net.n, gl.UNSIGNED_INT, 0));
    P.top.use(), net(P.top), P.top.set('mirror', 0);
    P.rollTop.use(), net(P.rollTop), P.rollTop.set('mirror', 0);
    gl.colorMask(true, true, false, false);
    P.top.use(), P.top.set('flat_', 1), body();
    P.rollTop.use(), P.rollTop.set('flat_', 1), wheels(P.rollTop);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.colorMask(false, false, true, true);
    P.top.use(), P.top.set('flat_', 2), body();
    gl.colorMask(true, true, true, true);
    gl.disable(gl.DEPTH_TEST);
    yield;
    // Where the light of the lamp goes
    const lamp = [this.lampX.x, this.lampY.x, this.lampZ.x];
    const field = [this.px.x, this.py.x, FIELD, 0];
    const spark = [this.inX.x, this.inY.x, this.inZ.x, this.spark.x * this.there.x];
    const falls = (p: Program, net: { vao: WebGLVertexArrayObject; n: number }, colours: number, to: Board) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.lit4.fb);
      gl.viewport(0, 0, FINE, FINE);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND), gl.blendFunc(gl.ONE, gl.ONE);
      p.use(), p.tex('high', 0, this.top.tex), p.tex('looks', 1, this.top.looks), p.set('model', this.model), p.set('back', back), p.set('lamp', lamp), p.set('spark', spark), p.set('field', [field[0], field[1], FIELD, this.gathers]);
      gl.bindVertexArray(net.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, net.n, gl.UNSIGNED_INT, 0, colours);
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.lit4.fb), gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.fb);
      gl.blitFramebuffer(0, 0, FINE, FINE, 0, 0, FINE, FINE, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindVertexArray(this.none);
      this.wash(to, this.caust[2], this.soft);
    };
    falls(P.ray, this.rays, 5, this.caust[0]);
    yield;
    if (spark[3] > 0.004) falls(P.spark, this.sparks, 5, this.caust[1]);
    yield;
    // The words, as the glass sees them
    const { wave, ink } = this.light;
    const says = { t: this.t, parts: this.parts.x * (this.light.half / 14), shimmer: this.shimmer.x, streak: 1, hues: this.hues, bold: this.bold.x, from: [this.px.x, this.py.x] as const };
    gl.bindFramebuffer(gl.FRAMEBUFFER, ink.fb);
    gl.viewport(0, 0, ink.w, ink.h);
    gl.clearColor(0, 0, 0, 0), gl.clear(gl.COLOR_BUFFER_BIT);
    if (!this.alone) this.light.draw(null, says);
    gl.bindVertexArray(this.none);
    yield;
    // The desk, and the glass on it
    const all = (p: Program) => {
      p.use();
      p.set('pane', [w, h, dpr, this.t]), p.set('eye', [this.x.x, this.y.x, this.scale.x, this.far]), p.set('look', [this.sway.x, 0, LOOK, this.high.x]);
      p.set('lamp', lamp), p.set('field', field), p.set('glow', [this.power.x, this.room.x, this.bright, this.paint]);
      p.set('atPage', this.page.at), p.set('onPage', [this.painted.x, this.page.gone, this.page.by, this.page.all]), p.set('ends', [this.page.top, this.page.low]), p.set('wave', [wave.x, wave.y, wave.r, wave.a]);
      p.tex('page', 10, this.sheet), p.tex('ink', 11, this.light.ink.tex), p.set('box', this.light.box), p.set('hueA', this.hues[0]), p.set('hueB', this.hues[1]);
      p.tex('caust', 8, this.caust[0].tex), p.tex('caust2', 13, this.caust[1].tex), p.set('spark', spark);
    };
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.many!.fb);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 1), gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!this.alone) all(P.desk), P.desk.set('inked', 0), gl.drawArrays(gl.TRIANGLES, 0, 3);
    yield;
    if (!this.alone) this.light.draw((p) => (p.set('pane', [w, h, dpr, this.t]), p.set('eye', [this.x.x, this.y.x, this.scale.x, this.far]), p.set('look', [this.sway.x, 0, LOOK, this.high.x])), says);
    yield;
    if (this.there.x > 0.004) {
      gl.enable(gl.BLEND), gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const p of [P.body, P.roll]) all(p), net(p), p.tex('high', 9, this.top.tex), p.tex('looks', 12, this.top.looks), p.set('flat_', 0), p.set('there', this.there.x), p.set('inked', 1), p.set('lit', lit), p.set('fill', [this.level.x, this.alone ? 0 : this.full.x, clamp(this.leans.x, -0.5, 0.5), clamp(Math.abs(this.leans.v) * 0.7, 0, 1.6)]), p.set('fillHue', this.fillHue), p.set('wet', this.wet);
      gl.enable(gl.CULL_FACE), gl.cullFace(gl.BACK);
      P.body.use(), P.body.set('mirror', 1), this.alone || body();
      yield;
      P.body.use();
      gl.enable(gl.DEPTH_TEST);
      gl.cullFace(gl.FRONT);
      P.body.set('mirror', 0), body();
      gl.disable(gl.CULL_FACE);
      yield;
      P.roll.use(), P.roll.set('mirror', 0), wheels(P.roll);
      gl.disable(gl.DEPTH_TEST), gl.disable(gl.CULL_FACE);
    }
    yield* this.finish(W, H);
    if (this.debug) gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.lit4.fb), gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.caust[0].fb), gl.blitFramebuffer(0, 0, FINE, FINE, 0, 0, FINE, FINE, gl.COLOR_BUFFER_BIT, gl.NEAREST), gl.bindVertexArray(this.none), P.last.use(), P.last.tex('all', 0, this.debug === 2 ? this.top.looks : this.debug === 3 ? this.top.tex : this.caust[0].tex), P.last.set('bloom', [0, 0]), this.fill(null, W, H);
  }
  debug = 0;
  paint = 0.9;
  /** Where the lamp is when nobody moves it, and how far its words go when somebody does. */
  home: [number, number] = [-40, 60];
  sways = 0.045;
  gathers = 26;
  soft = 0.6;
  bright = 0.05;
  private fill(to: Board | null, W = 0, H = 0) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.fb ?? null);
    gl.viewport(0, 0, to?.w ?? W, to?.h ?? H);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  private wash(a: Board, b: Board, by = 1) {
    const p = this.prog.blur;
    p.use();
    p.tex('all', 0, a.tex), p.set('way', [by / a.w, 0]), this.fill(b);
    p.tex('all', 0, b.tex), p.set('way', [0, by / a.h]), this.fill(a);
  }
  private *finish(W: number, H: number) {
    const { gl, prog: P } = this;
    gl.disable(gl.BLEND);
    const [one, a1, a2, b1, b2] = this.boards;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.many!.fb), gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, one.fb);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindVertexArray(this.none);
    const shrink = (from: Board, to: Board) => (P.small.use(), P.small.tex('all', 0, from.tex), P.small.set('px', [1 / from.w, 1 / from.h]), this.fill(to));
    shrink(one, a1), this.wash(a1, a2), shrink(a1, b1), this.wash(b1, b2);
    yield;
    gl.bindVertexArray(this.none), P.last.use();
    P.last.tex('all', 0, one.tex), P.last.tex('near', 1, a1.tex), P.last.tex('wide', 2, b1.tex);
    P.last.set('night', [...this.night, 1]), P.last.set('bloom', this.bloom), P.last.set('pane', [this.w, this.h, this.dpr, this.t]), P.last.set('hue', this.hues[1]);
    P.last.set('at', new Float32Array(this.panes.flatMap((p) => [p.x, p.y, p.w, p.h]))), P.last.set('is_', new Float32Array(this.panes.flatMap((p) => [p.r, p.on, p.is, p.light])));
    const drips = this.drips.slice(-DRIPS);
    P.last.set('drips', drips.length);
    if (drips.length) {
      const pad = (a: number[], n: number) => new Float32Array([...a, ...new Array(DRIPS * n - a.length).fill(0)]);
      P.last.set('head', pad(drips.flatMap((d) => d.head), 4)), P.last.set('tail', pad(drips.flatMap((d) => d.tail), 4)), P.last.set('tint', pad(drips.flatMap((d) => [...d.hue]), 3));
    }
    P.last.set('hand', [this.hand.x, this.hand.y, this.hand.on.x, 0]), P.last.set('knock', [this.knock.x, this.knock.y, this.knock.r, this.knock.a]);
    this.fill(null, W, H);
  }
}
