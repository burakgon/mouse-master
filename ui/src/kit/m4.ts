// The little of 4 by 4 that is needed here.
export type M4 = Float32Array;
export type V3 = readonly [number, number, number];
export const ident = (): M4 => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
export function mul(a: M4, b: M4): M4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
export const move = (x: number, y: number, z: number): M4 => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
export function turn(axis: 0 | 1 | 2, a: number): M4 {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const o = ident();
  const [i, j] = [(axis + 1) % 3, (axis + 2) % 3];
  o[i * 4 + i] = c, (o[i * 4 + j] = s), (o[j * 4 + i] = -s), (o[j * 4 + j] = c);
  return o;
}
export const put = (m: M4, [x, y, z]: V3): V3 => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
