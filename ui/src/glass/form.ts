// What the glass takes the form of. Bodies are worked out beside the window; here they become something that can be drawn.
// Millimetres; x right, y to the nose, z up.
import { FILM } from '../kit/clock';
import type { V3 } from '../kit/m4';
import type { GL } from './gl';
import { AROUND, bodyOf, cast, LOW, RINGS, UP, type Body, type Cast } from './cast';
import Caster from './caster?worker&inline';
import { COLS, ROWS, type Shape } from './shape';

export { AROUND, LOW, RINGS, UP };
export type { V3 };
/** What turns. */
export interface Roller {
  id: string;
  at: V3;
  /** Half of how wide it is, how far it is round. */
  half: number;
  r: number;
  ribs: number;
}
export interface Form {
  shape: Shape;
  body: Body;
  /** Where each place is; and which way it looks, with how far it is to the edge of a button at the side. */
  pos: WebGLTexture;
  nor: WebGLTexture;
  /** Seen from above: how far it is to the edge of a small button, and of a large one (less than 0: on it); and which one it is. */
  marks: WebGLTexture;
  names: string[];
  rollers: Roller[];
  /** Where a button is touched. */
  spot: Map<string, V3>;
}
/** What there is until its form has been worked out: about as large as a mouse, and nobody sees it. */
export const SOMETHING: Form = {
  shape: { outline: [], back: [], parts: [] } as unknown as Shape,
  body: { rim: Float32Array.from({ length: 128 }, (_, i) => (i % 2 ? 60 : 32) * (i % 2 ? Math.sin : Math.cos)(((i >> 1) / 64) * 2 * Math.PI)), high: 40, middle: new Map(), at: () => 24, inside: (x, y) => (x / 32) ** 2 + (y / 60) ** 2 < 1, touched: () => null },
  pos: null!, nor: null!, marks: null!, names: [], rollers: [], spot: new Map(),
};
const texture = (gl: GL, w: number, h: number, inner: number, format: number, data: Float32Array | null, soft: boolean): WebGLTexture => {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, format, gl.FLOAT, data);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, soft ? gl.LINEAR : gl.NEAREST);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  return t;
};
export class Mould {
  private known = new Map<Shape, Form>();
  private waits = new Map<string, { shape: Shape; then: ((f: Form) => void)[] }>();
  private worker: Worker | null = null;
  readonly net: { vao: WebGLVertexArrayObject; n: number };
  constructor(private gl: GL) {
    // One net for all of them.
    const index = new Uint32Array(AROUND * (RINGS - 1) * 6);
    let n = 0;
    for (let j = 0; j < RINGS - 1; j++)
      for (let i = 0; i < AROUND; i++) {
        const [a, b] = [j * AROUND + i, j * AROUND + ((i + 1) % AROUND)];
        (index[n++] = a), (index[n++] = a + AROUND), (index[n++] = b), (index[n++] = b), (index[n++] = a + AROUND), (index[n++] = b + AROUND);
      }
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.net = { vao, n: index.length };
    // In a film nobody waits.
    if (FILM) return;
    try {
      this.worker = new Caster();
      this.worker.onmessage = (e: MessageEvent<{ key: string; cast: Cast }>) => this.came(e.data.key, e.data.cast);
      this.worker.onerror = () => this.alone();
    } catch {
      this.worker = null;
    }
  }
  /** There is nobody who helps, so it is done here. */
  private alone() {
    this.worker = null;
    for (const [key, w] of [...this.waits]) this.came(key, cast(w.shape));
  }
  private came(key: string, c: Cast) {
    const w = this.waits.get(key);
    if (!w) return;
    this.waits.delete(key);
    const f = this.made(w.shape, c);
    w.then.forEach((g) => g(f));
  }
  /** It, if it is there already. */
  has(shape: Shape): Form | undefined {
    if (!this.known.has(shape) && !this.worker) this.made(shape, cast(shape));
    return this.known.get(shape);
  }
  /** It, as soon as it is there. */
  open(shape: Shape): Promise<Form> {
    const had = this.has(shape);
    if (had) return Promise.resolve(had);
    return new Promise((then) => {
      const key = shape.key!;
      const w = this.waits.get(key);
      if (w) return void w.then.push(then);
      this.waits.set(key, { shape, then: [then] });
      this.worker!.postMessage(key);
    });
  }
  private made(shape: Shape, c: Cast): Form {
    const { gl } = this;
    const b = bodyOf(shape, c);
    const spot = new Map<string, V3>();
    const rollers: Roller[] = [];
    const nose = Math.max(...shape.back.map((p) => p[0]));
    const wheelX = b.middle.get('wheel')?.x ?? 0;
    for (const p of shape.parts) {
      const m = b.middle.get(p.id);
      if (!m) continue;
      let [x, y] = [m.x, m.y];
      if (p.id === 'wheel' || p.id === 'thumb') {
        const [r, half, out] = p.id === 'wheel' ? [11.6, 3.7, 4.4] : [9.4, 2.6, 3.4];
        rollers.push({ id: p.id, at: [x, y, b.at(x, y) + out - r], half, r, ribs: p.id === 'wheel' ? 30 : 36 });
      }
      if (p.hinge !== undefined) (x = (p.id === 'left' ? -1 : 1) * 15 + wheelX * 0.8), (y = nose - 27);
      else if (['back', 'forward', 'gesture'].includes(p.id) && Math.abs(m.x) > 20 && !shape.parts.some((q) => q.id === 'ball')) x = m.x + Math.sign(m.x) * 1.4;
      spot.set(p.id, [x, y, b.at(x, y)]);
    }
    const form: Form = {
      shape, body: b, names: ['', 'body', ...shape.parts.map((p) => p.id)], spot, rollers,
      pos: texture(gl, AROUND, RINGS, gl.RGBA32F, gl.RGBA, c.pos, false),
      nor: texture(gl, AROUND, RINGS, gl.RGBA32F, gl.RGBA, c.nor, false),
      marks: texture(gl, COLS, ROWS, gl.RGBA16F, gl.RGBA, c.marks, true),
    };
    this.known.set(shape, form);
    return form;
  }
}
/** A wheel, 1 round and 2 wide, its axle along x; its back is round too. */
export function rollerNet(gl: GL): { vao: WebGLVertexArrayObject; n: number } {
  const [N, M] = [160, 14];
  const data: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= M; j++)
    for (let i = 0; i < N; i++) {
      const [a, t] = [(i / N) * Math.PI * 2, (j / M) * 2 - 1];
      // A round edge on both sides, nearly flat between them
      const p = Math.sign(t) * Math.abs(t) ** 0.8;
      const [x, r] = [Math.sin((p * Math.PI) / 2), 0.8 + 0.2 * Math.cos((p * Math.PI) / 2) ** 0.55];
      data.push(x, r, a, t);
    }
  for (let j = 0; j < M; j++)
    for (let i = 0; i < N; i++) {
      const [a, b, c, d] = [j * N + i, j * N + ((i + 1) % N), (j + 1) * N + i, (j + 1) * N + ((i + 1) % N)];
      index.push(a, b, c, b, d, c);
    }
  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0), gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(index), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, n: index.length };
}
