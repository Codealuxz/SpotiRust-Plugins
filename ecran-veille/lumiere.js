// La chambre noire commune : tout est dessiné en lumière qui s'additionne, puis développé en une image.

// Bibliothèque des scènes en points : hasard stable, caméra et mise au point.
export const POINTS = `
#define TAU 6.28318531
uniform vec2 u_look; uniform vec4 u_lens; uniform float u_fit, u_gain;
out vec3 v_c; out float v_soft;
uint stir(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float rnd(int i, int k) { return float(stir(uint(i) * 1664525u + uint(k) * 1013904223u + 1u) >> 8) / 16777216.; }
float bell(int i, int k) { return sqrt(-2. * log(1. - rnd(i, k) * .9999)) * cos(TAU * rnd(i, k + 977)); }
mat2 rot(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }
float h3(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + 1.), f.x), f.y), f.z); }
// Une couleur d'écran convertie en lumière : les faibles restent colorées, seules les fortes montent au blanc.
vec3 lamp(vec3 c) { return pow(c, vec3(1.8)); }
vec3 seen(vec3 p) { p.xz = rot(u_look.x) * p.xz; p.yz = rot(u_look.y) * p.yz; p.z += u_lens.x; return p; }
void hide() { gl_Position = vec4(9, 9, 9, 1); gl_PointSize = 1.; v_c = vec3(0); v_soft = 0.; }
// p : position vue de la caméra ; size : rayon réel du grain. u_lens = distance, focale, netteté à, ouverture.
void splat(vec3 p, float size, vec3 color, float energy) {
  if (p.z < .08) { hide(); return; }
  float unit = min(u_res.y, u_res.x * u_fit) * .5;
  gl_Position = vec4(p.xy * u_lens.y / p.z * unit * 2. / u_res, 0, 1);
  float s = size * u_lens.y / p.z * unit, blur = abs(1. / p.z - 1. / u_lens.z) * u_lens.w * unit;
  float d = clamp(sqrt(s * s + blur * blur), .85, unit * .09);
  gl_PointSize = d * 2. + 1.; v_soft = smoothstep(1.2, 3., d / max(s, .3)) * smoothstep(2., 5., d);
  v_c = lamp(color) * energy * u_gain * min(1., s * s / (d * d));
}
`;

// Un grain net est une petite gaussienne ; un grain flou devient un disque, comme à travers un objectif.
export const GRAIN = `in vec3 v_c; in float v_soft; void main() { float d = length(gl_PointCoord - .5) * 2.;
  o = vec4(v_c * mix(exp(-d * d * 4.), smoothstep(1., .82, d) * (.34 + .16 * d * d), v_soft), 1.); }`;

const LEVELS = 6;

export function darkroom(kit, { exposure = 1, bloom = 0.1, back = 0.7, finish = '' } = {}) {
  const shrink = kit.program(`uniform sampler2D u_s; uniform vec2 u_px; uniform float u_first; void main() { vec2 p = gl_FragCoord.xy / u_res; vec3 c = vec3(0); float all = 0.;
  for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++) { vec2 d = vec2(x, y) - .5; vec3 s = texture(u_s, p + d * u_px).rgb; float w = exp(-dot(d, d) * .55); if (u_first > .5) w /= 1. + max(s.r, max(s.g, s.b)); c += s * w; all += w; }
  o = vec4(c / all, 1); }`);
  const grow = kit.program(`uniform sampler2D u_s; uniform vec2 u_px; void main() { vec2 p = gl_FragCoord.xy / u_res; vec3 c = vec3(0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture(u_s, p + vec2(x, y) * u_px).rgb * float((2 - abs(x)) * (2 - abs(y))); o = vec4(c / 16., 1); }`);
  const develop = kit.program(`uniform sampler2D u_s, u_glow; uniform float u_fade; void main() { vec2 p = gl_FragCoord.xy / u_res; vec3 s = texture(u_s, p).rgb + texture(u_glow, p).rgb * ${(bloom / (LEVELS - 1)).toFixed(4)};
  s = 1. - exp(-s * ${exposure.toFixed(3)}); vec3 c = u_c[0] * ${back.toFixed(2)} * (1. - s) + s; ${finish} show(c * u_fade); }`);
  let sheet = null;
  let chain = [];
  return {
    get sheet() { return sheet; },
    resize(width, height) {
      if (sheet) [sheet, ...chain].forEach(kit.release);
      sheet = kit.target(width, height);
      chain = Array.from({ length: LEVELS }, (_, level) => kit.target(Math.max(2, width >> (level + 1)), Math.max(2, height >> (level + 1))));
    },
    clear: () => kit.clear(sheet),
    points(shader, count, values) {
      kit.points(shader, Math.round(count * kit.detail), { u_fit: 1, u_gain: 1 / kit.detail, ...values }, sheet);
    },
    develop(t, fade = 1) {
      let from = sheet;
      chain.forEach((to, level) => {
        kit.draw(shrink, { u_s: from.texture, u_px: [1 / from.width, 1 / from.height], u_first: level ? 0 : 1 }, to);
        from = to;
      });
      for (let level = LEVELS - 1; level > 0; level--) kit.draw(grow, { u_s: chain[level].texture, u_px: [1 / chain[level].width, 1 / chain[level].height] }, chain[level - 1], true);
      kit.draw(develop, { u_s: sheet.texture, u_glow: chain[0].texture, u_t: t, u_fade: fade });
    },
  };
}
