// Nuit : le ciel, la mer et l'arbre. Mêmes grains de lumière que les formes, avec une vraie scène autour.
export default function nights({ POINTS, GRAIN, darkroom }) {
  const cloud = (kit, vertex) => kit.program(GRAIN, POINTS + vertex);

  /* Galaxie spirale : cent trente mille étoiles sur deux bras, avec un vrai cœur dense. */
  function galaxy(kit) {
    const count = 130000;
    const stars = kit.program('in vec4 v_c; void main() { float d = length(gl_PointCoord - .5) * 2.; o = vec4(v_c.rgb * v_c.a * exp(-d * d * 3.5) * smoothstep(1., .7, d), 1.); }', `out vec4 v_c;
  float h(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
  float g(float n) { return h(n) + h(n + 1.7) + h(n + 3.1) - 1.5; }
  void main() { float i = float(gl_VertexID), k = h(i * .011), r = pow(k, 1.15) * 1.45 + .012, arm = floor(h(i * .37) * 2.) * 3.14159;
    float loose = mix(.95, .42, k), field = step(.8, h(i * .73));
    float a = arm + log(r + .08) * 2.7 + g(i * .19) * loose * (1. + field * 5.) - u_t * .045 / (r + .35);
    vec3 p = vec3(r * cos(a), g(i * .53) * .1 * exp(-r * 1.4) + g(i * .29) * .012, r * sin(a)) + vec3(g(i * .7), 0, g(i * .9)) * .03;
    float turn = u_t * .012, tilt = .62 + .16 * sin(u_t * .05); p.xz = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * p.xz; p.yz = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * p.yz;
    float z = 2.1 + p.z; vec2 q = p.xy / z * 2.; q.x *= u_res.y / u_res.x; gl_Position = vec4(q, 0, 1);
    float big = pow(h(i * .91), 22.), blink = .8 + .2 * sin(u_t * (1. + h(i) * 2.) + i);
    gl_PointSize = u_res.y * (.0022 + .011 * big) * 2. / z; vec3 c = mix(u_c[4], u_c[3], smoothstep(.0, .5, r)); c = mix(c, u_c[2], smoothstep(.35, 1.2, r + g(i * .47) * .3));
    v_c = vec4(c, (.42 + 1.5 * big) * blink * mix(1., .55, field)); }`);
    const develop = kit.program(`uniform sampler2D u_s; void main() { vec2 p = gl_FragCoord.xy / u_res; vec3 s = texture(u_s, p).rgb; float far = step(.9985, hash(floor(gl_FragCoord.xy / u_res.y * 620.)));
    show(u_c[0] * .7 + (1. - exp(-s * 1.15)) + u_c[4] * far * .35); }`);
    let sheet = null;
    return {
      resize(width, height) {
        if (sheet) kit.release(sheet);
        sheet = kit.target(width, height);
      },
      frame(t) {
        const { gl } = kit;
        gl.bindFramebuffer(gl.FRAMEBUFFER, sheet.frame);
        gl.clear(gl.COLOR_BUFFER_BIT);
        kit.points(stars, count, { u_t: t + 40 }, sheet);
        kit.draw(develop, { u_s: sheet.texture, u_t: t });
      },
    };
  }

  /* Bruit et étoiles des deux scènes calculées pixel par pixel. */
  const SKY = `
float h3(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + 1.), f.x), f.y), f.z); }
vec3 stars(vec3 d) { vec3 c = vec3(0); for (int k = 0; k < 2; k++) { vec3 p = d * (k == 0 ? 70. : 150.), i = floor(p); float h = h3(i + float(k) * 57.); if (h > .965) { vec3 at = vec3(h3(i + 3.), h3(i + 9.), h3(i + 15.)) * .6 + .2;
  float r = length(p - i - at); c += mix(u_c[3], u_c[4], h3(i + 21.)) * smoothstep(.16, .0, r) * pow(h3(i + 33.), 5.) * (k == 0 ? 2.4 : 1.2); } } return c; }
mat2 rot(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }
`;

  /* Trou noir : chaque rayon est courbé par la métrique de Schwarzschild (accélération -3/2 h² r / r⁵, rayon de l'horizon = 1). */
  function hole(kit) {
    const trace = kit.program(`uniform sampler2D u_was; uniform float u_keep; uniform vec2 u_jit; ${SKY}
float streak(float r, float a, float seed) { float s = 0., amp = .5, f = 1.; for (int k = 0; k < 4; k++) { s += amp * n3(vec3(cos(a) * 1.3 * f, sin(a) * 1.3 * f + seed, r * 3.1 * f)); f *= 2.15; amp *= .52; } return s; }
vec4 disc(vec3 p, vec3 ray) { float r = length(p.xz); if (r < 2.7 || r > 13.) return vec4(0); float a = atan(p.z, p.x), w = 5.2 / pow(r, 1.5), life = 26.;
  float t1 = fract(u_t / life), t2 = fract(u_t / life + .5), n = mix(streak(r, a - w * t1 * life, floor(u_t / life) * 7.), streak(r, a - w * t2 * life, 40. + floor(u_t / life + .5) * 7.), abs(t1 * 2. - 1.));
  float body = smoothstep(2.7, 3.5, r) * pow(smoothstep(13., 4.2, r), 1.5), fine = smoothstep(.22, .74, n);
  vec3 way = normalize(vec3(p.z, 0, -p.x)); float beta = .62 / sqrt(r), shift = pow(1. / (1. + beta * dot(way, ray)), 3.2);
  float heat = body * (.16 + 1.7 * fine * fine) * shift * pow(3.4 / r, 1.15); vec3 c = mix(u_c[2], u_c[3], smoothstep(.05, .5, heat)); c = mix(c, u_c[4], smoothstep(.45, 1.5, heat));
  return vec4(c * heat * 2.1, clamp(body * (.25 + fine), 0., .96)); }
void main() { vec2 uv = ((gl_FragCoord.xy + u_jit) * 2. - u_res) / min(u_res.y, u_res.x * 1.25); uv = rot(.3 + .05 * sin(u_t * .05)) * uv + vec2(.0, .04);
  float tilt = .125 + .05 * sin(u_t * .043), turn = u_t * .01, far = 22.; vec3 eye = vec3(0, sin(tilt), -cos(tilt)) * far, f = normalize(-eye), s = normalize(cross(vec3(0, 1, 0), f)), up = cross(f, s);
  vec3 v = normalize(f * 2.75 + s * uv.x + up * uv.y), p = eye; float h2 = dot(cross(p, v), cross(p, v)), light = 1.; vec3 c = vec3(0); p += v * (far - 15.); bool gone = false; int seen = 0;
  for (int k = 0; k < 170; k++) { float r2 = dot(p, p), r = sqrt(r2); if (r < 1.) { gone = true; break; } if (r > 16. && dot(p, v) > 0.) break;
    float dt = clamp(.11 * (r - .75), .02, 1.1); dt = min(dt, max(.02, abs(p.y) * .6 + .03 * r)); v += -1.5 * h2 * p / (r2 * r2 * r) * dt; vec3 q = p + v * dt;
    // Au-delà de trois passages, l'image du disque fait moins d'un pixel et ne donnerait que des pointillés.
    if (p.y * q.y < 0. && seen++ < 3) { vec3 x = mix(p, q, p.y / (p.y - q.y)); x.xz = rot(turn) * x.xz; vec3 w = normalize(v); w.xz = rot(turn) * w.xz; vec4 d = disc(x, w); c += d.rgb * light; light *= 1. - d.a; if (light < .02) break; } p = q; }
  if (!gone) { vec3 d = normalize(v); d.xz = rot(turn) * d.xz; c += stars(d) * light * .8; }
  vec3 was = texelFetch(u_was, ivec2(gl_FragCoord.xy), 0).rgb; o = vec4(mix(min(c, vec3(12)), was, u_keep), 1.); }`);
    const copy = kit.program('uniform sampler2D u_s; void main() { o = texelFetch(u_s, ivec2(gl_FragCoord.xy), 0); }');
    const stage = darkroom(kit, { exposure: 1.05, bloom: 0.2, back: 0.35 });
    let film = null;
    let shot = 0;
    return {
      resize(width, height) {
        film?.free();
        film = kit.pair(width, height, { linear: false });
        shot = 0;
        stage.resize(width, height);
      },
      frame(t) {
        // Chaque image vise un quart de pixel à côté : l'accumulation lisse les bords sans tout calculer deux fois.
        const jitter = [((shot * 0.7548777) % 1) - 0.5, ((shot * 0.5698403) % 1) - 0.5];
        film.step(trace, { u_was: film.texture, u_t: t + 9, u_keep: shot++ ? 0.82 : 0, u_jit: jitter });
        kit.draw(copy, { u_s: film.texture }, stage.sheet);
        stage.develop(t);
      },
    };
  }

  /* Saturne à contre-jour. Rayons des anneaux relevés par Cassini : C, B, division de Cassini, A, lacune d'Encke. */
  function saturn(kit) {
    const view = `const float NEAR = 5.6; vec3 sun() { return normalize(vec3(.86, .34, -.2)); }`;
    const body = kit.program(`uniform vec2 u_look; ${SKY} ${view}
float rings(float r, float px) { float d = smoothstep(1.236, 1.25, r) * smoothstep(1.527, 1.52, r) * mix(.07, .2, smoothstep(1.24, 1.52, r)); d += smoothstep(1.522, 1.532, r) * smoothstep(1.952, 1.945, r) * .95; d += smoothstep(1.95, 1.96, r) * smoothstep(2.03, 2.02, r) * .09;
  d += smoothstep(2.024, 2.032, r) * smoothstep(2.27, 2.262, r) * .62 * (1. - .92 * smoothstep(.006, .003, abs(r - 2.214)));
  float n = 0., amp = .55, f = 26.; for (int k = 0; k < 6; k++) { float fade = smoothstep(.7, .25, f * px); n += amp * (noise(vec2(r * f, 3.7 * float(k))) - .5) * fade; f *= 2.3; amp *= .74; } return clamp(d * (1. + n * 2.1), 0., 1.); }
float shade(vec3 p, vec3 l) { float b = dot(p, l); if (b > 0.) return 1.; float d = length(p - l * b); return smoothstep(.97, 1.045, d); }
void main() { vec2 uv = (gl_FragCoord.xy * 2. - u_res) / min(u_res.y, u_res.x * 1.); uv = rot(-.36) * uv; vec3 eye = vec3(0, 0, -NEAR), v = normalize(vec3(uv * .4, 1)); vec3 l = sun();
  eye.yz = rot(u_look.y) * eye.yz; v.yz = rot(u_look.y) * v.yz; l.yz = l.yz; vec3 c = stars(normalize(v)) * .7;
  float b = dot(eye, v), q = b * b - dot(eye, eye) + 1., t0 = q > 0. ? -b - sqrt(q) : 1e9, tr = -eye.y / v.y; float px = 1.6 / min(u_res.x, u_res.y);
  float edge = length(eye - v * b) - 1.; if (tr < 0.) tr = 1e9; vec3 ring = vec3(0); float veil = 0.;
  if (tr < 1e8) { vec3 p = eye + v * tr; float r = length(p.xz), foot = px * 2.2 / max(.12, abs(v.y)); if (r > 1.2 && r < 2.3) { float d = rings(r, foot); veil = d * .96; float glow = pow(max(0., dot(v, l)), 5.);
    ring = pow(mix(u_c[2], mix(u_c[3], u_c[4], .55), smoothstep(.0, .75, d)), vec3(1.7)) * d * (1.15 + .25 * glow) * mix(.012, 1., shade(p, l)); } }
  vec3 planet = vec3(0); float solid = 0.; if (q > 0.) { vec3 p = eye + v * t0, n = p; float day = dot(n, l), rim = pow(1. - max(0., -dot(n, v)), 3.);
    float lat = asin(clamp(p.y, -1., 1.)), band = noise(vec2(lat * 9., 2.)) * .6 + noise(vec2(lat * 27., 8.)) * .4; vec3 tint = pow(mix(mix(u_c[2], u_c[3], .45), u_c[4], smoothstep(.25, .85, band) * .8), vec3(1.7));
    float up = -p.y / l.y, rr = length((p + l * up).xz), dark = up > 0. ? 1. - .85 * rings(rr, .02) : 1.;
    planet = tint * pow(smoothstep(-.1, 1., day), 1.5) * 1.55 * dark + mix(tint, u_c[4], .3) * rim * smoothstep(-.15, .6, day) * .35 + tint * .006; solid = smoothstep(0., -px * 1.2, edge); }
  if (tr < t0) { c = mix(c, planet, solid); c = c * (1. - veil) + ring; } else { c = c * (1. - veil) + ring; c = mix(c, planet, solid); }
  o = vec4(c, 1.); }`);
    // Les grains d'anneau tournent selon Kepler : l'intérieur va plus vite.
    const ice = cloud(kit, `${view}
void main() { int i = gl_VertexID; float k = rnd(i, 1), r = k < .68 ? mix(1.53, 1.945, rnd(i, 2)) : mix(2.035, 2.262, rnd(i, 2)), a = TAU * rnd(i, 3) + u_t * .13 / pow(r, 1.5); vec3 p = vec3(r * cos(a), .004 * bell(i, 4), r * sin(a)), l = sun();
  float b = dot(p, l); if (b < 0. && length(p - l * b) < 1.01) { hide(); return; } vec3 eye = vec3(0, 0, -NEAR); eye.yz = rot(u_look.y) * eye.yz;
  vec3 to = normalize(p - eye); float m = dot(eye, to), q = m * m - dot(eye, eye) + 1.; if (q > 0. && -m - sqrt(q) < length(p - eye)) { hide(); return; }
  vec3 s = p; s.yz = rot(-u_look.y) * s.yz; s.z += NEAR; s.xy = rot(.36) * s.xy; float big = pow(rnd(i, 5), 30.), wink = pow(.5 + .5 * sin(u_t * (.6 + rnd(i, 6)) + TAU * rnd(i, 7)), 8.);
  splat(s, .0016 + .0035 * big, mix(u_c[3], u_c[4], rnd(i, 8)), .1 + (.5 + 2.4 * big) * wink); }`);
    const stage = darkroom(kit, { exposure: 1.35, bloom: 0.1, back: 0.4 });
    return {
      resize: stage.resize,
      frame(t) {
        const look = [0, 0.2 + 0.09 * Math.sin(t * 0.045)];
        kit.draw(body, { u_t: t, u_look: look }, stage.sheet);
        stage.points(ice, 60000, { u_t: t + 30, u_look: look, u_lens: [0, 1 / 0.4, 5.6, 0] });
        stage.develop(t);
      },
    };
  }

  /* Mer de nuit : une houle de Gerstner posée sur une grille de points, et le chemin de lune qu'elle renvoie. */
  const SEA = [620, 330];
  function sea(kit) {
    const water = cloud(kit, `vec3 swell(vec2 at, out vec2 slope) { vec3 p = vec3(at.x, 0, at.y); slope = vec2(0); float a = .11, k = 1.05, s = .4;
  for (int n = 0; n < 7; n++) { vec2 d = vec2(cos(s), sin(s)); float w = k * dot(d, at) - sqrt(k) * u_t * .95 + float(n) * 1.7; p.y += a * sin(w); p.xz -= d * a * .7 * cos(w); slope += d * a * k * cos(w); a *= .62; k *= 1.63; s += 2.1; } return p; }
void main() { int i = gl_VertexID; vec2 g = vec2(i % ${SEA[0]}, i / ${SEA[0]}); float far = g.y / ${SEA[1]}.; vec2 at = vec2((g.x / ${SEA[0]}. - .5) * 21., 1.1 + far * 13.5 + .0);
  vec2 slope; vec3 p = swell(at, slope), n = normalize(vec3(-slope.x, 1, -slope.y)), eye = vec3(0, 1.02, 0), v = normalize(p - eye), l = normalize(vec3(.0, .2, 1.)), r = reflect(v, n);
  float moon = pow(max(0., dot(r, l)), 60.), sheen = pow(max(0., dot(r, l)), 8.), crest = smoothstep(.02, .32, p.y), dim = smoothstep(14.5, 6., at.y);
  vec3 c = mix(mix(u_c[1], u_c[2], .55 + crest * .4), u_c[3], clamp(crest * .7 + sheen, 0., 1.)); c = mix(c, u_c[4], clamp(moon * 1.5, 0., 1.));
  vec3 s = p - eye; s.yz = rot(.1) * s.yz; splat(s, .0052 + .003 * moon, c, (.3 + 1.1 * crest + 1.5 * sheen + 6. * moon) * dim * smoothstep(1.1, 2., at.y)); }`);
    const moon = kit.program(`${SKY} void main() { float fit = min(u_res.y, u_res.x * 1.5), px = 2. / fit; const float HORIZON = -.262; vec2 uv = (gl_FragCoord.xy * 2. - u_res) / fit, q = (uv - vec2(0, .2)) / .4; float r = length(q); vec3 n = vec3(q, sqrt(max(0., 1. - r * r)));
  vec3 c = stars(normalize(vec3(uv * .64 + vec2(0, .1), 1.))) * smoothstep(.0, .5, uv.y - HORIZON) * smoothstep(1., 1.25, r);
  float seas = 0., amp = .5, f = 1.5; for (int k = 0; k < 7; k++) { seas += amp * n3(n * f + 7.3 * float(k + 1)); f *= 2.17; amp *= .52; }
  float day = smoothstep(-.12, .75, dot(n, normalize(vec3(-.62, .5, .42)))), body = mix(.5, 1., smoothstep(.36, .64, seas)) * (.012 + day) * smoothstep(.0, .4, uv.y - HORIZON);
  c += pow(mix(u_c[3], u_c[4], .8), vec3(1.6)) * body * 1.25 * smoothstep(1. + px * 2.5, 1. - px * 2.5, r); o = vec4(c * step(HORIZON, uv.y), 1.); }`);
    const stage = darkroom(kit, { exposure: 1.15, bloom: 0.2, back: 0.6 });
    return {
      resize: stage.resize,
      frame(t) {
        kit.draw(moon, { u_t: t }, stage.sheet);
        kit.points(water, SEA[0] * SEA[1], { u_t: t + 20, u_fit: 1.5, u_gain: 1, u_lens: [0, 1.55, 3.6, 0.028], u_look: [0, 0] }, stage.sheet);
        stage.develop(t);
      },
    };
  }

  /* Arbre : ramification en trois dimensions (angle d'or, loi de Léonard pour l'épaisseur), relevée comme au scanner laser. */
  const WOOD = 90000;
  const LEAVES = 150000;
  const TREE_SECONDS = 150;
  const GOLDEN = 2.39996323;
  const plus = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const unit = (a) => { const size = Math.hypot(...a) || 1; return a.map((value) => value / size); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const bellCurve = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

  function growTree() {
    const limbs = [];
    const tips = [];
    const grow = (from, way, length, girth, depth, born, spin) => {
      const side = unit(cross(way, Math.abs(way[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
      const bow = plus(side.map((value) => value * (Math.random() - 0.5) * 0.34), [0, 0.1, 0]);
      const middle = plus(plus(from, way, length * 0.5), bow, length * 0.5);
      const to = plus(from, way, length);
      const last = depth >= 8 || girth < 0.0018;
      limbs.push({ from, middle, to, girth, thin: last ? girth * 0.4 : girth * 0.74, born, length });
      if (depth >= 5) tips.push({ at: to, born: born + length, weight: depth >= 7 ? 1 : 0.35 });
      if (last) return;
      const forks = depth < 1 ? 4 : Math.random() < 0.28 ? 3 : 2;
      const heading = unit(plus(to, middle, -1));
      const across = unit(cross(heading, Math.abs(heading[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
      const deep = cross(heading, across);
      for (let fork = 0; fork < forks; fork++) {
        const turn = spin + (depth < 1 ? fork * Math.PI * 2 / forks : fork * Math.PI * 2 / forks + (Math.random() - 0.5) * 0.9);
        const open = (depth < 1 ? 0.62 : 0.36 + Math.random() * 0.36) * (forks === 2 && fork === 0 ? 0.62 : 1);
        const aim = plus(heading.map((value) => value * Math.cos(open)), plus(across.map((value) => value * Math.cos(turn)), deep, Math.sin(turn)), Math.sin(open));
        const lifted = unit(plus(aim, [0, depth < 4 ? 0.16 : 0.02, 0]));
        grow(to, lifted, length * (depth < 1 ? 0.72 : 0.77 + Math.random() * 0.12), girth * (forks === 2 ? 0.72 : 0.62), depth + 1, born + length, turn + GOLDEN);
      }
    };
    grow([0, 0, 0], unit([0.05, 1, 0.03]), 0.4, 0.05, 0, 0, Math.random() * 6);
    return { limbs, tips };
  }

  function tree(kit) {
    const wood = Math.round(WOOD * kit.detail);
    const count = Math.round((WOOD + LEAVES) * kit.detail);
    const side = Math.ceil(Math.sqrt(count));
    const grains = cloud(kit, `uniform sampler2D u_at, u_as; uniform int u_side, u_wood; uniform float u_age, u_mirror; void main() { int i = gl_VertexID; ivec2 at = ivec2(i % u_side, i / u_side); vec4 a = texelFetch(u_at, at, 0), b = texelFetch(u_as, at, 0); vec3 p = a.xyz; bool leaf = i >= u_wood;
  float grown = u_age * .36, here = smoothstep(a.w, a.w + (leaf ? .5 : .06), grown - (leaf ? .5 : 0.)); if (here <= 0.) { hide(); return; }
  float wind = n3(vec3(p.xz * .7 + u_t * .16, u_t * .1)) - .5, h = p.y * p.y; p.x += wind * .07 * h; p.z += (n3(vec3(p.zx * .7 + 9., u_t * .13)) - .5) * .05 * h;
  float light = b.x, energy, size; vec3 c;
  if (leaf) { p += (vec3(rnd(i, 1), rnd(i, 2), rnd(i, 3)) - .5) * .012 * sin(u_t * (1. + rnd(i, 4)) + TAU * rnd(i, 5)); float fall = step(.955, rnd(i, 6)) * step(2.6, grown), life = fract(u_t / 17. + rnd(i, 7)), down = fall * life;
    if (fall > 0.) { float drop = p.y + .0; p.y -= life * 1.75; p.x += life * (.35 + .5 * rnd(i, 8)) + .05 * sin(life * 22. + float(i)); p.z += .06 * cos(life * 17. + float(i)); if (p.y < .004) { p.y = .004; } here *= smoothstep(1., .9, life) * smoothstep(0., .04, life); }
    c = mix(u_c[2], u_c[3], smoothstep(.12, .62, light)); c = mix(c, u_c[4], smoothstep(.62, 1., light)); energy = mix(.35, 3.4, light * light * light) * (.6 + .8 * rnd(i, 9)); size = .0034 * (.6 + .8 * b.y); }
  else { c = mix(u_c[2], u_c[4], .35 + .5 * light); energy = .3 + 2.6 * light * light * light; size = .0021; }
  if (u_mirror > 0.) { float wave = sin(p.y * 46. + p.x * 9. - u_t * 1.1) * .5 + sin(p.y * 23. - u_t * .7 + p.z * 14.) * .5; p.x += wave * .012 * (.3 + p.y); energy *= .34 * exp(-p.y * .8); size *= 1.5; p.y = -p.y; }
  p.y -= .66; splat(seen(p), size, c, energy * here); }`);
    const pool = cloud(kit, `void main() { int i = gl_VertexID; float r = 2.6 * pow(rnd(i, 1), .62), a = TAU * rnd(i, 2); vec3 p = vec3(r * cos(a), 0, r * sin(a)); float ring = sin(length(p.xz) * 26. - u_t * .8) * .5 + .5;
  p.y = -.66; splat(seen(p), .0024, mix(u_c[1], u_c[2], ring), (.5 + 1.8 * pow(ring, 6.)) * smoothstep(2.6, .3, r)); }`);
    const stage = darkroom(kit, { exposure: 1.2, bloom: 0.12 });
    const tables = [null, null];
    let season = -1;
    function plant() {
      const { limbs, tips } = growTree();
      const at = new Float32Array(side * side * 4);
      const as = new Float32Array(side * side * 4);
      const weights = limbs.map(({ girth, length }) => length * (girth + 0.006));
      const all = weights.reduce((sum, weight) => sum + weight, 0);
      let index = 0;
      limbs.forEach(({ from, middle, to, girth, thin, born, length }, limb) => {
        const share = Math.max(3, Math.round(weights[limb] / all * wood));
        const way = unit(plus(to, from, -1));
        const across = unit(cross(way, Math.abs(way[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
        const deep = cross(way, across);
        for (let grain = 0; grain < share && index < wood; grain++, index++) {
          const k = Math.random();
          const spin = Math.random() * Math.PI * 2;
          const round = plus(across.map((value) => value * Math.cos(spin)), deep, Math.sin(spin));
          const flare = born === 0 ? 1 + 1.1 * (1 - k) ** 6 : 1;
          const spine = [0, 1, 2].map((axis) => (1 - k) ** 2 * from[axis] + 2 * k * (1 - k) * middle[axis] + k * k * to[axis]);
          at.set([...plus(spine, round, (girth + (thin - girth) * k) * flare), born + length * k], index * 4);
          as.set([Math.max(0, Math.min(1, 0.42 + 0.5 * (round[0] * -0.7 + round[1] * 0.5 + round[2] * -0.5))), 0, 0, 0], index * 4);
        }
      });
      for (; index < wood; index++) at.set([0, -99, 0, 99], index * 4);
      const heart = tips.reduce((sum, tip) => plus(sum, tip.at, 1 / tips.length), [0, 0, 0]);
      const reach = Math.max(...tips.map((tip) => Math.hypot(...plus(tip.at, heart, -1))));
      for (; index < count; index++) {
        let tip = tips[Math.floor(Math.random() * tips.length)];
        if (Math.random() > tip.weight) tip = tips[Math.floor(Math.random() * tips.length)];
        const spread = 0.03;
        const spot = plus(tip.at, [bellCurve(), bellCurve() * 0.75, bellCurve()], spread);
        const out = plus(spot, heart, -1).map((value) => value / reach);
        const edge = Math.hypot(...out);
        const lit = 0.5 + 0.5 * (out[0] * -0.55 + out[1] * 0.85 + out[2] * -0.35) / Math.max(edge, 0.2);
        at.set([...spot, tip.born], index * 4);
        as.set([Math.max(0, Math.min(1, lit * (0.25 + 0.85 * edge) + (Math.random() - 0.5) * 0.12)), Math.random(), 0, 0], index * 4);
      }
      tables.forEach((table) => table && kit.gl.deleteTexture(table));
      [at, as].forEach((data, slot) => { tables[slot] = kit.texture(side, side, { full: true, linear: false, data }); });
    }
    return {
      resize: stage.resize,
      frame(t) {
        const now = Math.floor(t / TREE_SECONDS);
        if (now !== season) plant();
        season = now;
        const age = t - now * TREE_SECONDS;
        const values = { u_t: t, u_at: tables[0], u_as: tables[1], u_side: side, u_wood: wood, u_age: age, u_fit: 1, u_gain: 1 / kit.detail, u_lens: [4, 3.1, 3.7, 0.07], u_look: [t * 0.045, -0.09 - 0.03 * Math.sin(t * 0.06)] };
        stage.clear();
        kit.points(grains, count, { ...values, u_mirror: 0 }, stage.sheet);
        kit.points(grains, count, { ...values, u_mirror: 1 }, stage.sheet);
        stage.points(pool, 30000, values);
        stage.develop(t, Math.min(1, age / 1.2, (TREE_SECONDS - age) / 2));
      },
    };
  }

  return [
    { id: 'galaxie', name: 'Galaxie', palette: 'aube', scale: 1, build: galaxy },
    { id: 'trou-noir', name: 'Trou noir', palette: 'braise', scale: 0.62, build: hole },
    { id: 'saturne', name: 'Saturne', palette: 'aube', scale: 0.9, build: saturn },
    { id: 'mer', name: 'Mer de nuit', palette: 'glacier', scale: 1, build: sea },
    { id: 'arbre', name: 'Arbre', palette: 'braise', scale: 1, build: tree },
  ];
}
