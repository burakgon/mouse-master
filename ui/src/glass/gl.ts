// The little of WebGL that is needed here.
export type GL = WebGL2RenderingContext;

/** Where there is no WebGL somebody has to take the orders all the same, or everything else would stand still too. */
export const nobody = (): GL => new Proxy({}, { get: (_, k) => (typeof k === 'string' && /^[A-Z]/.test(k) ? +(k === 'LINK_STATUS') : k === 'getProgramParameter' ? (_id: unknown, what: number) => what : () => ({})) }) as GL;

/** A net of triangles between so many places in a row and so many rows. */
export function net(gl: GL, a: number, b: number): { vao: WebGLVertexArrayObject; n: number } {
  const index = new Uint32Array((a - 1) * (b - 1) * 6);
  for (let j = 0, n = 0; j < b - 1; j++)
    for (let k = j * a; k < j * a + a - 1; k++) (index[n++] = k), (index[n++] = k + 1), (index[n++] = k + a), (index[n++] = k + a), (index[n++] = k + 1), (index[n++] = k + a + 1);
  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, n: index.length };
}

export interface Program {
  /** The system begins to get it ready, beside everything else. Whoever uses it before it is `done` waits for it. */
  begin(): void;
  done(): boolean;
  use(): void;
  /** Sets what is known by this name. Names the picture doesn't need are passed over. */
  set(name: string, v: number | readonly number[] | Float32Array): void;
  tex(name: string, unit: number, t: WebGLTexture | null): void;
}
export function program(gl: GL, vert: string, frag: string): Program {
  const make = (kind: number, src: string) => {
    const s = gl.createShader(kind)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const aside = gl.getExtension('KHR_parallel_shader_compile');
  let it: { id: WebGLProgram; parts: WebGLShader[] } | null = null;
  const made = () => {
    if (it) return it;
    const [id, parts] = [gl.createProgram(), [make(gl.VERTEX_SHADER, vert), make(gl.FRAGMENT_SHADER, frag)]];
    parts.forEach((s) => gl.attachShader(id, s));
    gl.linkProgram(id);
    return (it = { id, parts });
  };
  let known: Map<string, { at: WebGLUniformLocation; type: number }> | null = null;
  // Nothing is asked about it before it is needed: that is what takes long.
  const names = () => {
    if (known) return known;
    const { id, parts } = made();
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error([...parts.map((s) => gl.getShaderInfoLog(s)), gl.getProgramInfoLog(id)].filter(Boolean).join('\n'));
    known = new Map();
    for (let i = 0; i < gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i++) {
      const u = gl.getActiveUniform(id, i)!;
      known.set(u.name.replace(/\[0\]$/, ''), { at: gl.getUniformLocation(id, u.name)!, type: u.type });
    }
    return known;
  };
  return {
    begin: () => void made(),
    done: () => !aside || !!gl.getProgramParameter(made().id, aside.COMPLETION_STATUS_KHR),
    use: () => gl.useProgram(made().id),
    set(name, v) {
      const u = names().get(name);
      if (!u) return;
      if (typeof v === 'number') return u.type === gl.FLOAT ? gl.uniform1f(u.at, v) : gl.uniform1i(u.at, v);
      const a = v as Float32Array;
      if (u.type === gl.FLOAT) gl.uniform1fv(u.at, a);
      else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.at, a);
      else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.at, a);
      else if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.at, a);
      else if (u.type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(u.at, false, a);
    },
    tex(name, unit, t) {
      const u = names().get(name);
      if (!u) return;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(u.at, unit);
    },
  };
}
