// Light and glass. The pointer is a lamp above the desk; what its light does on its way through the mouse is worked out
// anew for every picture: where it bends, where it gathers, and what comes out in which colour.
import { CELL, COLS, ROWS } from './shape';
import { AROUND, LOW, UP } from './form';
const N = (v: number) => (Number.isInteger(v) ? `${v}.` : `${v}`);
/** Half of what is seen from above, in mm; and how fine. */
export const SPAN = [74, 88] as const;
export const TOP = [592, 704] as const;
/** The lamp's light on the desk: half of how far it is told, how fine, and how many rays to a side. */
export const FIELD = 190;
export const FINE = 768;
export const RAYS = 300;
/** The rays of the light that lives in the glass, so many to a side too. */
export const SPARKS = 200;

export const WHITE = 'const vec3 WHITE = vec3(1., .985, .96), COOL = vec3(.95, .985, 1.);';
export const EYE = `
uniform vec4 pane;    // width and height in px, points to the px, seconds
uniform vec4 eye;     // where the middle is in px, px to the mm, how far away in mm
uniform vec4 look;    // how far the eye has gone round (angle), nothing, what is in the middle in mm; how high it stands (angle)
vec4 seen(vec3 w) {
  float sE = sin(look.w), cE = cos(look.w), a = cos(look.x), b = sin(look.x);
  vec3 r = vec3(w.x * a - w.y * b, w.x * b + w.y * a, w.z - look.z);
  float d = eye.w + r.y * cE - r.z * sE;
  vec2 px = vec2(eye.x + eye.z * eye.w * r.x / d, eye.y - eye.z * eye.w * (r.y * sE + r.z * cE) / d);
  return vec4((px.x / pane.x * 2. - 1.) * d, (1. - px.y / pane.y * 2.) * d, (d / eye.w - 1.) * d * .5, d);
}
vec3 from() { float y = -cos(look.w); return vec3(0., 0., look.z) + eye.w * vec3(y * sin(look.x), y * cos(look.x), sin(look.w)); }`;

/** The net, wherever the glass is on its way. */
export const NET = `
uniform sampler2D netP, netN; // where each place of it is now, and which way it looks
uniform sampler2D marks; // its buttons, seen from above
uniform float shut;   // how far their joints are closed: while the glass flows there are none
uniform float down[32]; // how far each button is pressed, in mm
uniform vec4 rings[6]; // waves in the glass: where, how far they are, how high
const vec2 GRID = vec2(${N(COLS * CELL)}, ${N(ROWS * CELL)});
/** How high a wave is here, and how steep. */
vec3 swell(vec2 m) {
  vec3 s = vec3(0.);
  for (int i = 0; i < 6; i++) { vec4 r = rings[i]; if (abs(r.w) < .002) continue; vec2 q = m - r.xy; float d = max(length(q), .01), x = (d - r.z) / 7.5, e = exp(-x * x); s.x += r.w * e * cos(x * 2.6); s.yz += (q / d) * r.w * e * (-2. * x * cos(x * 2.6) - 2.6 * sin(x * 2.6)) / 7.5; }
  return s;
}
/** Of the button here: how far it is pressed, soft towards its edge. */
float dent(vec2 m) {
  vec2 uv = m / GRID + .5; int i = int(texelFetch(marks, ivec2(uv * vec2(textureSize(marks, 0))), 0).b + .5); if (i < 2) return 0.;
  vec2 s = texture(marks, uv).rg; return down[i] * smoothstep(.2, -4.5, s.r < .0 ? s.r : s.g) * (1. - shut);
}`;
/** How the glass flows. Every place of the net is held where it belongs by a spring of its own, so it can be sent somewhere else at any moment, and never jumps. */
export const FLOW_F = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D oldP, oldV, oldN, oldW; // where each place is and how fast it goes; which way it looks and how fast that turns
uniform sampler2D posB, norB; // where it belongs
uniform vec4 flow; // seconds since the last picture, how much of a drop it is just now, how quick it is, whether it is there at once
uniform vec2 pours; // from here it goes on to the rest
layout(location = 0) out vec4 P; layout(location = 1) out vec4 V; layout(location = 2) out vec4 N; layout(location = 3) out vec4 W;
void spring(inout vec3 x, inout vec3 v, vec3 to, float f, float z) {
  vec3 d = x - to; float g = f * sqrt(1. - z * z), e = exp(-z * f * flow.x), c = cos(g * flow.x), s = sin(g * flow.x); vec3 b = (v + z * f * d) / g;
  x = to + e * (d * c + b * s); v = e * (v * c - (z * f * b + g * d) * s);
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy); vec4 b = texelFetch(posB, at, 0), nb = texelFetch(norB, at, 0); P = b; N = nb; V = W = vec4(0.); if (flow.w > .5) return;
  vec3 p = texelFetch(oldP, at, 0).xyz, v = texelFetch(oldV, at, 0).xyz, n = texelFetch(oldN, at, 0).xyz, w = texelFetch(oldW, at, 0).xyz, to = b.xyz, look = nb.xyz;
  // What is on its way is round.
  if (flow.y > .001) {
    float ring = float(at.y), R = 36., s = min(1., ring / ${N(UP)}), t = max(0., ring - ${N(UP)}) / ${N(LOW)}, i = pow(cos(t * 1.5707), .62); vec2 d = normalize(b.xy + vec2(1e-4));
    vec3 q = vec3(d * R * (t > 0. ? i : s), t > 0. ? 13. * (1. - sqrt(max(0., 1. - pow(i, 3.4)))) : 13. + 20. * sqrt(max(0., 1. - s * s)));
    to = mix(to, q, flow.y); look = normalize(mix(look, normalize(vec3(q.xy / 36., (q.z - 13.) / 20.) + vec3(0., 0., .001)), flow.y));
  }
  // It begins in one place, and the rest comes after.
  float late = smoothstep(0., 118., distance(b.xy, pours)), f = mix(24., 12.5, late) * flow.z;
  spring(p, v, to, f, mix(.6, .74, late)); spring(n, w, look, f, .8);
  P.xyz = p; V.xyz = v; N.xyz = n; W.xyz = w;
}`;
/** Where the glass goes to the picture, or to what is seen from above and from below. */
const GOES = `
uniform mat4 model; uniform float flat_; uniform float mirror;
void goes(vec3 p) {
  w = (model * vec4(p, 1.)).xyz;
  if (flat_ > .5) gl_Position = vec4((p.xy + n.xy * .45) / vec2(${N(SPAN[0])}, ${N(SPAN[1])}), flat_ > 1.5 ? p.z / 70. * 2. - 1. : 1. - p.z / 70. * 2., 1.);
  else { if (mirror > .5) w.z = -w.z; gl_Position = seen(w); }
}`;
export const BODY_V = `#version 300 es
precision highp float; precision highp sampler2D;
out vec3 m, n, w; out vec2 e; out vec2 rib;
${EYE}
${NET}
${GOES}
void main() {
  rib = vec2(0.); ivec2 at = ivec2(gl_VertexID % ${AROUND}, gl_VertexID / ${AROUND});
  vec4 a = texelFetch(netP, at, 0), b = texelFetch(netN, at, 0); vec3 p = a.xyz; n = normalize(b.xyz + vec3(0., 0., 1e-5)); e = vec2(a.w, b.w);
  vec3 s = swell(p.xy); float hit = dent(p.xy);
  p += n * s.x * max(0., n.z); p.z -= hit * smoothstep(2., 10., p.z);
  m = p; goes(p);
}`;
/** What turns in it. */
export const ROLL_V = `#version 300 es
precision highp float;
layout(location = 0) in vec4 a; // along its axle, how far out, how far round
uniform vec4 at; uniform vec4 size; // where it is, how far it has turned; half of its width, how far it is round, ribs, how much of it there is
out vec3 m, n, w; out vec2 e; out vec2 rib;
${EYE}
${GOES}
void main() {
  e = vec2(2., 9.); float r = a.y * size.y, c = cos(a.z + at.w), s = sin(a.z + at.w); rib = vec2(a.z * size.z, a.w);
  vec3 p = at.xyz + vec3(a.x * size.x, c * r, s * r - (1. - size.w) * 14.); float t = a.w; vec2 q = normalize(vec2(sign(t) * pow(abs(t), 5.) * 1.4, 1.)); n = normalize(vec3(q.x, c * q.y, s * q.y));
  m = p; goes(p);
}`;
/** What the glass looks like close up: joints and waves. */
const GRAIN = `
/** To the closest joint of a small button and of a large one (mm), as it is now. */
vec2 joint(vec2 m, vec2 e) {
  if (e.x > 1.5) return vec2(9.); vec2 a = e.x > .5 ? vec2(e.y, 9.) : texture(marks, m / GRID + .5).rg; return a + sign(a) * shut * 4.;
}
vec4 slopes(vec2 m) {
  vec2 h = vec2(.6, 0.), u = m / GRID + .5, s = 1. / GRID; vec4 d;
  d.xz = texture(marks, u + h.xy * s).rg - texture(marks, u - h.xy * s).rg; d.yw = texture(marks, u + h.yx * s).rg - texture(marks, u - h.yx * s).rg;
  return clamp(d / 1.2, -1.2, 1.2);
}
vec3 bent(vec3 N, vec3 m, vec2 e, vec2 j, vec2 rib, float fine) {
  if (e.x > 1.5) { float a = fract(rib.x / 6.2832) - .5; N.yz = N.yz + vec2(-N.z, N.y) * sin(a * 6.2832) * .5 * smoothstep(1., .72, abs(rib.y)) * fine; return normalize(N); }
  vec3 s = swell(m.xy); N.xy -= s.yz * max(0., N.z) * (fine < .8 ? .5 : 1.);
  if (e.x < .5 && (abs(j.x) < 3. || abs(j.y) < 3.)) {
    // A small button is a little cushion, a large one ends in a groove.
    vec4 d = slopes(m.xy); float a = j.x + .7, b = (j.y + .35) / .75; N.xy += d.xy * exp(-a * a * 1.6) * .62 * fine + d.zw * b * exp(-b * b) * .5 * fine;
  }
  return normalize(N);
}`;
/** From above and from below: how high it is, that it is there at all, and which way it looks. */
export const TOP_F = `#version 300 es
precision highp float; precision highp sampler2D;
in vec3 m, n, w; in vec2 e; in vec2 rib; layout(location = 0) out vec4 o; layout(location = 1) out vec4 p;
${NET}
${GRAIN}
void main() { vec3 N = bent(normalize(n), m, e, joint(m.xy, e), rib, .6); o = vec4(m.z, 1., m.z, 1.); p = N.xyxy; }`;

const GLASS = `
uniform sampler2D high, looks; uniform mat4 model, back;
vec2 plan(vec2 m) { return m / vec2(${N(SPAN[0] * 2)}, ${N(SPAN[1] * 2)}) + .5; }
bool within(vec3 p) { vec4 h = textureLod(high, plan(p.xy), 0.); return h.g > .5 && p.z < h.r && p.z > h.b; }
/** Which way its skin looks where \`q\` is on it, or as good as on it. */
vec3 skin(vec3 q, vec2 inwards) {
  vec2 u = plan(q.xy + inwards); vec4 h = textureLod(high, u, 0.), s = textureLod(looks, u, 0.); if (h.g < .5) { u = plan(q.xy + inwards * 4.); h = textureLod(high, u, 0.), s = textureLod(looks, u, 0.); }
  float t = smoothstep(-1.6, 1.6, (h.r - q.z) - (q.z - h.b)); vec3 a = vec3(s.xy, sqrt(max(.003, 1. - dot(s.xy, s.xy)))), b = vec3(s.zw, -sqrt(max(.003, 1. - dot(s.zw, s.zw)))); return normalize(mix(a, b, t));
}
/** Straight through it, from \`p\` along \`t\`: where it comes out. */
vec3 leaves(vec3 p, vec3 t) {
  float b = min(150., t.z < -.001 ? p.z / -t.z : t.z > .001 ? (62. - p.z) / t.z : 150.), a = 0.;
  for (int i = 0; i < 9; i++) { float c = (a + b) * .5; if (within(p + t * c)) a = c; else b = c; }
  return p + t * (a + b) * .5;
}
float fresnel(float c, float ior) { float r = (ior - 1.) / (ior + 1.); r *= r; return r + (1. - r) * pow(1. - clamp(c, 0., 1.), 5.); }`;

/** Every ray of the lamp, one place of the net each: through the glass if that is on its way, and on to the desk. */
export const RAY_V = `#version 300 es
precision highp float; precision highp sampler2D;
uniform vec3 lamp; uniform vec4 field; // the middle of what is lit, half of its size, how far below the desk it gathers
out vec2 old; flat out vec3 tint;
${GLASS}
const vec3 HUE[5] = vec3[5](vec3(1.25, .02, .0), vec3(1.05, .55, .0), vec3(.42, 1.35, .12), vec3(.0, .75, 1.25), vec3(.28, .0, 1.63));
void main() {
  const float R = ${N(RAYS)}; vec2 u = vec2(gl_VertexID % ${RAYS}, gl_VertexID / ${RAYS}) / (R - 1.) * 2. - 1.; u = u * (.42 + .58 * u * u);
  vec2 g = field.xy + u * field.z; old = g; float c = float(gl_InstanceID); float ior = 1.465 + .02 * c; tint = HUE[gl_InstanceID] / vec3(3., 2.67, 3.);
  vec3 a = (back * vec4(lamp, 1.)).xyz, d = (back * vec4(g, 0., 1.)).xyz - a; float t0 = clamp((a.z - 60.) / max(1., -d.z), 0., 1.), dt = (1. - t0) / 28., t = t0; bool hit = false; vec3 p;
  for (int i = 0; i < 29; i++) { p = a + d * t; if (within(p)) { hit = true; break; } t += dt; }
  vec2 land = g;
  if (hit) {
    float x = t - dt, y = t; for (int i = 0; i < 7; i++) { float z = (x + y) * .5; if (within(a + d * z)) y = z; else x = z; }
    p = a + d * y; vec3 l = normalize(d), n = skin(p, l.xy * .5); if (dot(n, l) > -.02) n = normalize(n - l * (dot(n, l) + .05));
    vec3 r = refract(l, n, 1. / ior), q = leaves(p - n * .8 + r * .3, r), n2 = skin(q, -r.xy * .7); if (dot(n2, r) < .02) n2 = normalize(n2 + r * (.05 - dot(n2, r)));
    float f = (1. - fresnel(-dot(l, n), ior)); vec3 o = refract(r, -n2, ior); if (dot(o, o) < .5) f = 0.; else f *= 1. - fresnel(dot(o, n2), ior);
    vec3 W = (model * vec4(q, 1.)).xyz, O = mat3(model) * o; if (O.z > -.03) f = 0.;
    land = W.xy + O.xy * ((W.z + field.w) / max(.03, -O.z)); tint *= f; if (f < .01) land = field.xy + 9. * field.z;
  }
  gl_Position = vec4((land - field.xy) / field.z, 0., 1.);
}`;
/** Every ray of the light that lives in the glass: out through its skin, and down to the desk. */
export const SPARK_V = `#version 300 es
precision highp float; precision highp sampler2D;
uniform vec4 spark, field; out vec2 old; flat out vec3 tint;
${GLASS}
const vec3 HUE[5] = vec3[5](vec3(1.25, .02, .0), vec3(1.05, .55, .0), vec3(.42, 1.35, .12), vec3(.0, .75, 1.25), vec3(.28, .0, 1.63));
void main() {
  // A square laid round the lower part of a ball, so that every ray stands for as much light as the next one.
  vec2 u = vec2(gl_VertexID % ${SPARKS}, gl_VertexID / ${SPARKS}) / ${N((SPARKS - 1) / 2)} - 1.; old = u * 92.; bool wide = abs(u.x) > abs(u.y); float rho = wide ? u.x : u.y; tint = HUE[gl_InstanceID] / vec3(3., 2.67, 3.);
  float a = wide ? .7853982 * u.y / (abs(u.x) < 1e-5 ? 1e-5 : u.x) : 1.5707963 - .7853982 * u.x / (abs(u.y) < 1e-5 ? 1e-5 : u.y); if (rho < 0.) a += 3.1415927; float z = -1. + 1.34 * rho * rho, s = sqrt(max(0., 1. - z * z)), ior = 1.472 + .013 * float(gl_InstanceID), f = 1.;
  vec3 r = mat3(back) * vec3(s * cos(a), s * sin(a), z), q = leaves(spark.xyz, r), n = skin(q, -r.xy * .7), o = refract(r, -n, ior);
  if (dot(o, o) < .5) { r = reflect(r, n); q = leaves(q + r * .8, r); n = skin(q, -r.xy * .7); o = refract(r, -n, ior); f = dot(o, o) < .5 ? 0. : .7; }
  f *= 1. - fresnel(dot(o, n), ior); vec3 W = (model * vec4(q, 1.)).xyz, O = mat3(model) * o; if (O.z > -.03) f = 0.;
  vec2 land = f < .01 ? field.xy + 9. * field.z : W.xy + O.xy * (W.z / max(.03, -O.z)); tint *= f;
  gl_Position = vec4((land - field.xy) / field.z, 0., 1.);
}`;
export const RAY_F = `#version 300 es
precision highp float; in vec2 old; flat in vec3 tint; out vec4 o;
void main() { vec2 x = dFdx(old), y = dFdy(old); const float mm = ${N((FIELD * 2) / FINE)}; o = vec4(tint * min(24., abs(x.x * y.y - x.y * y.x) / (mm * mm)), 1.); }`;

const LIGHT = `
${WHITE}
uniform sampler2D caust, caust2; uniform vec4 spark; uniform vec4 field; uniform vec3 lamp; uniform vec4 glow; // how strong the lamp is, how much the room, how bright the desk, and what is painted on it
/** What is around it: a dark room with a few soft lights. \`hard\`: what a mirror sees of them. */
float strip(float a, float b, float s, float v) { return smoothstep(a - s, a + s, v) * smoothstep(b + s, b - s, v); }
vec3 room(vec3 r, float hard) {
  float az = atan(r.x, r.y), up = asin(clamp(r.z, -1., 1.)); // 0: behind it, less: to the left
  float key = strip(-.85, .62, .1, az) * strip(.5, .98, .05, up) * (.45 + .55 * smoothstep(.45, 1., up));
  float side = strip(-2.3, -1.25, .22, az) * strip(.12, .5, .08, up), other = strip(1.2, 2.2, .2, az) * strip(.1, .24, .05, up);
  float low = exp(-pow((up - .1) / .16, 2.)) * (.5 + .5 * cos(az + .5));
  return WHITE * (.002 + key * mix(1.2, 7., hard) + side * mix(1.1, 4.5, hard) + other * mix(.8, 3., hard) + low * mix(.34, .5, hard)) * glow.y;
}
uniform sampler2D page; uniform vec4 atPage; // what is painted on the desk: its middle, how wide and how long one of it is
uniform vec2 ends; // above the one there is none, and below the other
uniform vec4 onPage;  // how much of it there is, how far it has gone, how far it goes in one picture (it is seen as it moves), whether it is everywhere
uniform sampler2D ink; uniform vec4 box; uniform float inked; // the words of light, for whoever sees them through the glass
uniform vec4 wave;    // a wave that goes over the desk: from where, how far it is, how strong
uniform vec3 hueA, hueB; // the colour of the light, before the wave and behind it
vec3 tone(vec2 g) { return mix(hueA, hueB, smoothstep(6., -6., distance(g, wave.xy) - wave.z)); }
/** How much paint there is here. */
float paint(vec2 g, float lod) {
  if (onPage.x < .004) return 0.;
  vec2 a = (g - atPage.xy) / atPage.zw + .5; if (onPage.w < .5 && abs(a.x - .5) > .5) return 0.;
  a.y += onPage.y; float p = 0.; for (int i = 0; i < 4; i++) p += textureLod(page, a + vec2(0., onPage.z * (float(i) - 1.5) * .25), lod).r * .25;
  return p * onPage.x * smoothstep(ends.x, ends.x - 34., g.y) * smoothstep(ends.y, ends.y + 30., g.y);
}
/** What of the lamp comes back from the desk there. */
vec3 desk(vec2 g, float lod) {
  vec2 r = g - wave.xy; float rd = max(length(r), .01), x = (rd - wave.z) / 12., e = wave.w * exp(-x * x); vec2 g2 = g + r / rd * e * 9. * sin(x * 2.4 + 1.1);
  vec2 q = (g2 - field.xy) / (field.z * 2.) + .5; vec3 c = vec3(1.); vec2 k = abs(q - .5); if (max(k.x, k.y) < .495) c = texture(caust, q).rgb;
  float d2 = dot(g - lamp.xy, g - lamp.xy), h2 = lamp.z * lamp.z, l = h2 / (h2 + d2); l *= sqrt(l); float p = paint(g2, lod);
  vec3 light = c * sqrt(c + .0001); // what gathers is seen, what is spread is lost
  vec3 o = WHITE * tone(g) * (min(light, 14.) * glow.x * l * (glow.z + glow.w * p) + p * .085 * glow.y + e * l * glow.x * .3 * max(0., sin(x * 5.)));
  if (spark.w > .004) { vec3 c2 = max(k.x, k.y) < .495 ? texture(caust2, q).rgb : vec3(0.); o += WHITE * tone(g) * min(c2 * sqrt(c2 + .0001), 16.) * spark.w * (glow.z * 1.5 + glow.w * p); }
  if (inked > .5) { vec2 u = (g - box.xy) / box.zw * .5 + .5; if (max(abs(u.x - .5), abs(u.y - .5)) < .5) o += texture(ink, u).rgb; }
  return o;
}`;
export const DESK_F = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 uv; out vec4 o;
${EYE}
${LIGHT}
void main() {
  float sE = sin(look.w), cE = cos(look.w); vec2 px = vec2(uv.x * pane.x, (1. - uv.y) * pane.y);
  float z = -look.z, v = (eye.y - px.y) / eye.z, y = (v * (eye.w - z * sE) - eye.w * z * cE) / (eye.w * sE - v * cE);
  float d = eye.w + y * cE - z * sE; vec2 g = vec2((px.x - eye.x) * d / (eye.z * eye.w), y); g = vec2(g.x * cos(look.x) + g.y * sin(look.x), -g.x * sin(look.x) + g.y * cos(look.x));
  o = vec4(desk(g, .5), 1.);
}`;

/** The glass itself. */
export const BODY_F = `#version 300 es
precision highp float; precision highp sampler2D;
in vec3 m, n, w; in vec2 e; in vec2 rib; out vec4 o;
uniform float mirror; uniform float there; uniform float lit[32]; // buttons with a light of their own
uniform vec4 fill; uniform vec3 fillHue; uniform float wet; // so far it is full of light (mm from its middle), how strong that is, how its surface leans, and how high its waves are; and its own seconds
${EYE}
${NET}
${GRAIN}
${GLASS}
${LIGHT}
/** How much of the light of a button there is here. */
float shines(vec2 m, vec2 e) {
  if (e.x > 1.5) return 0.;
  vec2 u = m / GRID + .5; vec4 s = texture(marks, u); int i = int(texelFetch(marks, ivec2(u * vec2(textureSize(marks, 0))), 0).b + .5); if (i < 2) return 0.;
  float d = e.x > .5 ? e.y : min(s.r, s.g); return lit[i] * (smoothstep(.4, -2.2, d) * .35 + .65 * exp(-d * d * .5)) * (1. - shut);
}
/** How close a way passes by the light that lives in the glass. */
float passes(vec3 a, vec3 b) { vec3 d = b - a, e = spark.xyz - a, c = e - d * clamp(dot(e, d) / max(.01, dot(d, d)), 0., 1.); float q = dot(c, c); return spark.w * (4.2 * exp(-q / 1.2) + .5 * exp(-q / 8.) + .12 / (1. + q / 22.) + .012 * exp(-q / 300.)); }
/** How far something is above what the glass is filled with. */
float above(vec3 a) { return a.y - fill.x - fill.z * a.x - fill.w * sin(a.x * .23 + wet * 6.); }
/** The light that a way gathers in there. It comes in through the surface, goes down in rays as in deep water, and is lost there. */
float gathers(vec3 a, vec3 b) {
  if (fill.y < .004) return 0.; float p = above(a), q = above(b); if (p > 0. && q > 0.) return 0.;
  float k = p / (p - q); vec3 s = p > 0. ? mix(a, b, k) : a, t = q > 0. ? mix(a, b, k) : b, c = (s + t) * .5, d = c - spark.xyz; float deep = max(0., -above(c)), T = wet;
  float x = c.x + c.z * .22 + sin(T * .31 + c.y * .021) * 3., rays = .5 + .5 * sin(x * .47 + T * .42 + 1.7 * sin(x * .19 - T * .27)); rays = mix(.32, rays * rays * 1.5, smoothstep(2., 20., deep));
  return fill.y * (distance(s, t) * (.0014 + .0125 * exp(-deep / 21.) * rays + .011 / (1. + dot(d, d) / 190.)) + (p * q < 0. ? .16 : 0.));
}
/** What is seen on the other side of the glass along \`t\`, in one colour. */
vec3 through(vec3 p, vec3 t, float ior, out float far) {
  vec3 q = leaves(p, t), n2 = skin(q, -t.xy * .7), O = refract(t, -n2, ior), got = vec3(0.); far = distance(p, q); float keep = 1.; got = COOL * tone(w.xy) * passes(p, q) + fillHue * gathers(p, q);
  vec3 r = reflect(t, n2), q2 = leaves(q + r * .8, r); got += COOL * tone(w.xy) * .7 * passes(q, q2) + fillHue * .55 * gathers(q, q2);
  if (dot(O, O) < .5) { // It can't get out here, so it goes on inside.
    vec3 n3 = skin(q2, -r.xy * .7); far += distance(q, q2); O = refract(r, -n3, ior); if (dot(O, O) < .5) { O = r; keep = .35; } q = q2;
  }
  vec3 W = (model * vec4(q, 1.)).xyz, D = mat3(model) * O;
  if (D.z < -.01) { vec2 g = W.xy + D.xy * (W.z / max(.05, -D.z)); return got + keep * desk(g, 1.2) * smoothstep(.0, .12, -D.z); }
  return got + keep * room(D, 0.);
}
void main() {
  vec2 j = joint(m.xy, e); vec3 N = bent(normalize(n), m, e, j, rib, 1.);
  vec3 E = (back * vec4(from(), 1.)).xyz, V = normalize(E - m); if (mirror > .5) V = normalize((back * vec4(from() * vec3(1., 1., -1.), 1.)).xyz - m);
  float c = dot(N, V); if (c < .03) { N = normalize(N + V * (.04 - c)); c = dot(N, V); }
  float f = fresnel(c, 1.5); vec3 R = mat3(model) * reflect(-V, N);
  vec3 L = lamp - w; float ld = length(L); vec3 l = L / ld;
  // What it mirrors: the room, the lamp, and the desk.
  vec3 back_ = R.z > 0. ? room(R, 1.) : desk(w.xy + R.xy * (w.z / max(.05, -R.z)), 2.);
  float s = max(0., dot(R, l)); back_ += WHITE * hueB * glow.x * (smoothstep(.9962, .9985, s) * 26. + pow(s, 60.) * .6);
  float near = 1. / (1. + dot(L.xy, L.xy) / 1100.), ds = distance(m, spark.xyz), inner = spark.w / (1. + ds * ds / 120.), rim = pow(1. - clamp(c, 0., 1.), 3.2);
  // On the desk it has no edge: that would be a hair of light, one pixel wide.
  if (mirror > .5) { o = vec4((min(back_, 4.) * f + WHITE * rim * .1) * .34 * exp(w.z * .05) * smoothstep(.12, .5, abs(dot(normalize(cross(dFdx(m), dFdy(m))), V))) * there, 0.); return; }
  // And what is behind it, each colour on its own way.
  float far, x; vec3 T; vec3 in_ = m - normalize(n) * 1.1; T.g = through(in_, refract(-V, N, 1. / 1.5), 1.5, far).g; T.r = through(in_, refract(-V, N, 1. / 1.489), 1.489, x).r; T.b = through(in_, refract(-V, N, 1. / 1.512), 1.512, x).b;
  T *= exp(-far * vec3(.0062, .0058, .0056));
  float a = min(abs(j.x), abs(j.y)), px = fwidth(a), line = smoothstep(.24 + px, .1, a) * step(a, 2.);
  vec3 col = T * (1. - f) + back_ * f + WHITE * line * (.11 * glow.y + (.8 * near * glow.x + 1.3 * inner) * hueB) + WHITE * rim * (.1 * glow.y + (.55 * near * glow.x + .8 * inner) * hueB);
  col += WHITE * hueB * shines(m.xy, e) * (.5 + .5 * c);
  if (fill.y > .004) { float s = above(m); col += fillHue * fill.y * (exp(-s * s * 3.2) * .95 + exp(-abs(s) * .5) * .1); }
  o = vec4(col * there, there);
}`;

export const SCREEN_V = `#version 300 es
out vec2 uv; void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0., 1.); }`;
export const SMALL_F = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D all; uniform vec2 px;
void main() { o = vec4(0.); for (int j = -1; j < 2; j += 2) for (int i = -1; i < 2; i += 2) o += min(texture(all, uv + px * vec2(i, j)), vec4(8.)) * .25; }`;
export const BLUR_F = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D all; uniform vec2 way;
void main() { vec2 a = way * 1.4077, b = way * 3.2979, c = way * 5.2110; o = texture(all, uv) * .1964 + (texture(all, uv + a) + texture(all, uv - a)) * .2969 + (texture(all, uv + b) + texture(all, uv - b)) * .0945 + (texture(all, uv + c) + texture(all, uv - c)) * .0104; }`;
/** So many panes of glass may stand in front of the picture. */
export const PANES = 9;
/** So many drops can be on their way at once. */
export const DRIPS = 12;
export const LAST_F = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D all, near, wide; uniform vec4 night; uniform vec2 bloom; uniform vec4 pane;
uniform vec4 at[${PANES}];  // x, y, width, height in px
uniform vec4 is_[${PANES}]; // how round it is, how much of it there is, what it is (0: a slab, 1: a lens on that, 2: a drop on the desk, 3: a bar, which may open into a slab), how much light is in it
uniform vec4 hand;  // where the pointer is in px, how strong its light is, nothing
uniform vec4 knock; // a wave in the slab: from where, how far it is, how strong
uniform vec3 hue;
uniform int drips; uniform vec4 head[${DRIPS}], tail[${DRIPS}]; // drops on their way: where the front and the back are, how large, how much there is; and how bright the light in it is
uniform vec3 tint[${DRIPS}];
float hash(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float box(vec2 p, vec4 b, float r) { vec2 q = abs(p - b.xy - b.zw * .5) - b.zw * .5 + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
// Two circles and what is between them
float taper(vec2 p, vec3 a, vec3 b) {
  vec2 ba = b.xy - a.xy; float l2 = dot(ba, ba), rr = a.z - b.z, a2 = l2 - rr * rr; if (a2 < .01) return a.z > b.z ? distance(p, a.xy) - a.z : distance(p, b.xy) - b.z;
  vec2 pa = p - a.xy; float il = 1. / l2, y = dot(pa, ba), z = y - l2; vec2 q = pa * l2 - ba * y; float x2 = dot(q, q), y2 = y * y * l2, z2 = z * z * l2, k = sign(rr) * rr * rr * x2;
  if (sign(z) * a2 * z2 > k) return sqrt(x2 + z2) * il - b.z;
  if (sign(y) * a2 * y2 < k) return sqrt(x2 + y2) * il - a.z;
  return (sqrt(x2 * a2 * il) + y * rr) * il - a.z;
}
float join(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float drops(vec2 p) { float d = 999.; for (int i = 0; i < drips; i++) d = join(d, taper(p, head[i].xyz, tail[i].xyz) + (1. - head[i].w) * 8., 14.); return d; }
// The slab and every drop are of one glass: where they touch they run into each other.
float whole(vec2 p, vec4 b, float r, bool alone) { float d = alone ? 999. : box(p, b, r); return drips > 0 ? join(d, drops(p), 30.) : d; }
vec3 sharp(vec2 px) { vec2 u = vec2(px.x / pane.x, 1. - px.y / pane.y); return texture(all, u).rgb + texture(near, u).rgb * bloom.x + texture(wide, u).rgb * bloom.y; }
vec3 see(vec2 px, float blur) { vec2 u = vec2(px.x / pane.x, 1. - px.y / pane.y); vec3 w = texture(wide, u).rgb; if (blur > .98) return w; vec3 n = texture(near, u).rgb; return blur < .5 ? mix(sharp(px), n, blur * 2.) : mix(n, w, blur * 2. - 1.); }
vec3 glass(vec3 c, vec2 px, vec4 b, vec4 k) {
  float r = min(k.x, min(b.z, b.w) * .5), d = box(px, b, r); if (k.y < .004 || d > 60.) return c;
  bool lens = k.z > .5 && k.z < 1.5, drop = k.z > 1.5; float bar = step(2.5, k.z);
  if (!lens) c *= 1. - (drop ? .3 : .42) * k.y * exp(-max(d, 0.) / (drop ? 7. : 17.)) * step(0., d); if (d > .8) return c;
  vec2 n = normalize(vec2(box(px + vec2(.6, 0.), b, r) - box(px - vec2(.6, 0.), b, r), box(px + vec2(0., .6), b, r) - box(px - vec2(0., .6), b, r)) + 1e-5);
  float E = lens ? 9. : drop ? 15. : 22., t = clamp(1. + d / E, 0., 1.), t2 = t * t, bend = t2 * t;
  vec2 to = hand.xy - px; float far = length(to), l = 1. / (1. + far * far / 52000.), face = dot(n, to / max(far, 1.)); vec3 g = c;
  if (!lens) {
    vec2 s = px - n * bend * E * (drop ? 1.7 : 1.5); float f = drop ? .1 : mix(.94, .3, t2);
    f = mix(f, .62, bar * (1. - t2)); g = vec3(see(s - n * bend * 2.6, f).r, see(s, f).g, see(s + n * bend * 2.6, f).b) * (drop ? mix(1.05, .8, bar) : mix(.62, .95, t2)) + (drop ? .012 : .0075);
    g += hue * bend * (.022 + .16 * l * hand.z * max(0., -face)); // light that is caught in it
  }
  g += hue * k.w * (.55 + .45 * smoothstep(1., 0., t)) + hue * (lens ? .018 : 0.) * l * hand.z;
  float edge = smoothstep(1.5, .15, abs(d + .8)); g += hue * edge * ((lens ? .035 : .06) + (lens ? .16 : .42) * l * hand.z * (.22 + .78 * max(0., face)) + (lens ? .02 : .05) * max(0., -n.y));
  if (!lens && !drop && knock.w > .002) { float q = length(px - knock.xy), x = (q - knock.z) / 11.; g += hue * exp(-x * x) * knock.w * .05 * (1. - bend) * min(1., knock.z / 26.); }
  return mix(c, g, k.y * smoothstep(.8, -.3, d));
}
float away(vec2 p, vec4 b, vec4 k) { return k.y < .004 ? 999. : box(p, b, min(k.x, min(b.z, b.w) * .5)); }
// The slab, or the glass at the top that opens into one, and the drops that come to it or leave it
vec3 slab(vec3 c, vec2 px, vec4 b, vec4 k) {
  bool alone = k.y < .004; if (alone && drips < 1) return c;
  float r = min(k.x, min(b.z, b.w) * .5), d = whole(px, b, r, alone), thin = clamp(k.z / 3., 0., 1.); if (d > 60.) return c;
  // How much of it is a drop here, and not the slab
  float m = drips < 1 ? 0. : alone ? 1. : smoothstep(-6., 26., box(px, b, r) - drops(px)), there = mix(k.y, 1., m);
  c *= 1. - mix(.42, .3, max(m, thin)) * there * exp(-max(d, 0.) / mix(17., 7., max(m, thin))) * step(0., d);
  if (d < .8) {
    vec2 n = normalize(vec2(whole(px + vec2(.6, 0.), b, r, alone) - whole(px - vec2(.6, 0.), b, r, alone), whole(px + vec2(0., .6), b, r, alone) - whole(px - vec2(0., .6), b, r, alone)) + 1e-5);
    float E = mix(mix(22., 15., thin), 11., m), t = clamp(1. + d / E, 0., 1.), t2 = t * t, bend = t2 * t;
    vec2 to = hand.xy - px; float far = length(to), l = 1. / (1. + far * far / 52000.), face = dot(n, to / max(far, 1.));
    vec2 s = px - n * bend * E * mix(1.5, 2.6, m); float f = mix(mix(mix(.94, .3, t2), mix(.62, .1, t2), thin), .08, m);
    vec3 g = vec3(see(s - n * bend * 2.6, f).r, see(s, f).g, see(s + n * bend * 2.6, f).b) * mix(mix(mix(.62, .95, t2), .8, thin), 1.05, m) + mix(mix(.0075, .012, thin), .014, m);
    g += hue * bend * (.022 + .16 * l * hand.z * max(0., -face)) + hue * k.w * (.55 + .45 * smoothstep(1., 0., t));
    float edge = smoothstep(1.5, .15, abs(d + .8)); g += hue * edge * (mix(.06, .16, m) + .42 * l * hand.z * (.22 + .78 * max(0., face)) + mix(.05, .5, m) * max(0., -n.y));
    if (knock.w > .002) { float q = length(px - knock.xy), x = (q - knock.z) / 11.; g += hue * exp(-x * x) * knock.w * .05 * (1. - bend) * min(1., knock.z / 26.); }
    c = mix(c, g, there * smoothstep(.8, -.3, d));
  }
  return c;
}
void main() {
  vec2 px = vec2(uv.x * pane.x, (1. - uv.y) * pane.y); vec3 l = sharp(px);
  // A drop belongs to the one of the two that is closer.
  float low = away(px, at[0], is_[0]), top = away(px, at[3], is_[3]); if (low <= top || low < 0.) l = slab(l, px, at[0], is_[0]); if (top < low || top < 0.) l = slab(l, px, at[3], is_[3]);
  // Every drop carries a light. In the slab it is all one sees of it.
  for (int i = 0; i < drips; i++) { float q = distance(px, head[i].xy), w = head[i].z + 1.; l += tint[i] * tail[i].w * (1.5 * exp(-q * q / (w * w * .2)) + .3 * exp(-q / (w * 1.3))); }
  for (int i = 1; i < ${PANES}; i++) if (i != 3) l = glass(l, px, at[i], is_[i]);
  vec3 c = night.rgb + (1. - night.rgb) * (1. - exp(-l * 1.3)); c = pow(c, vec3(1. / 1.16));
  o = vec4(c + (hash(gl_FragCoord.xy) + hash(gl_FragCoord.yx + 71.) - 1.) / 255., 1.);
}`;
