// The little of WebGL that is needed here.
export type GL = WebGL2RenderingContext;

/** Where there is no WebGL somebody has to take the orders all the same, or everything else would stand still too. */
export const nobody = (): GL => new Proxy({}, { get: (_, k) => (typeof k === 'string' && /^[A-Z]/.test(k) ? +(k === 'LINK_STATUS') : k === 'getProgramParameter' ? (_id: unknown, what: number) => what : () => ({})) }) as GL;

export interface Program {
  use(): void;
  /** Sets what is known by this name. Names the picture doesn't need are passed over. */
  set(name: string, v: number | readonly number[] | Float32Array): void;
  tex(name: string, unit: number, t: WebGLTexture | null): void;
}
export function program(gl: GL, vert: string, frag: string, attribs: string[] = []): Program {
  const make = (kind: number, src: string) => {
    const s = gl.createShader(kind)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const [v, f] = [make(gl.VERTEX_SHADER, vert), make(gl.FRAGMENT_SHADER, frag)];
  const id = gl.createProgram();
  gl.attachShader(id, v);
  gl.attachShader(id, f);
  attribs.forEach((a, i) => gl.bindAttribLocation(id, i, a));
  gl.linkProgram(id);
  if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error([gl.getShaderInfoLog(v), gl.getShaderInfoLog(f), gl.getProgramInfoLog(id)].filter(Boolean).join('\n'));
  const known = new Map<string, { at: WebGLUniformLocation; type: number }>();
  for (let i = 0; i < gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i++) {
    const u = gl.getActiveUniform(id, i)!;
    known.set(u.name.replace(/\[0\]$/, ''), { at: gl.getUniformLocation(id, u.name)!, type: u.type });
  }
  return {
    use: () => gl.useProgram(id),
    set(name, v) {
      const u = known.get(name);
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
      const u = known.get(name);
      if (!u) return;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(u.at, unit);
    },
  };
}
