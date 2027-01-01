// Formes : un seul objet mathématique, fait de grains de lumière. Formules publiées, code écrit ici.
export default function shapes({ POINTS, GRAIN, darkroom }) {
  const cloud = (kit, vertex) => kit.program(GRAIN, POINTS + vertex);

  // Scène en points sans mémoire : l'image ne dépend que du temps.
  const drift = ({ vertex, count, lens, look, values = {}, room = {} }) => (kit) => {
    const grains = cloud(kit, vertex);
    const stage = darkroom(kit, room);
    return {
      resize: stage.resize,
      frame(t) {
        stage.clear();
        stage.points(grains, count, { u_t: t, u_n: Math.round(count * kit.detail), u_lens: lens, u_look: look(t), ...values });
        stage.develop(t);
      },
    };
  };

  /* Phyllotaxie (modèle de H. Vogel, 1979) : l'angle d'or des tournesols, légèrement désaccordé. */
  function sunflower(kit) {
    const back = kit.program('void main() { show(u_c[0]); }');
    const dots = kit.program(`in vec3 v_c; in float v_r; void main() { float d = length(gl_PointCoord - .5) * 2. * v_r; o = vec4(v_c, smoothstep(v_r, v_r - 1.6, d)); }`, `uniform float u_n; out vec3 v_c; out float v_r;
  void main() { float i = float(gl_VertexID), k = i / u_n, grow = smoothstep(0., 1., u_t * .35 - k * 1.6);
    float wave = sin(sqrt(i) * .55 - u_t * .8) * .5 + .5, slow = u_t * .06;
    float a = i * (2.39996323 + .0011 * sin(u_t * .045)) + slow; float r = .97 * sqrt(k) * mix(.6, 1., grow);
    r *= 1. + .035 * sin(a * 5. - slow * 7. + u_t * .4) * k;
    vec2 p = r * vec2(cos(a), sin(a)); p *= min(1., u_res.x / u_res.y * 1.05); p.x *= u_res.y / u_res.x; gl_Position = vec4(p, 0, 1);
    v_r = min(u_res.y, u_res.x * 1.05) * .0098 * mix(.3, 1.12, wave * wave) * mix(.55, 1.15, sqrt(k)) * grow; gl_PointSize = v_r * 2. + 2.;
    float tone = fract(i / 34.) < .5 ? .25 : .0; vec3 c = mix(u_c[2], u_c[3], clamp(wave + tone, 0., 1.)); v_c = mix(c, u_c[4], smoothstep(.86, 1., wave) * .85); }`);
    return {
      frame(t) {
        kit.draw(back, { u_t: t });
        kit.points(dots, 1500, { u_t: t, u_n: 1500 }, null, false);
      },
    };
  }

  /* Orbe : sphère de Fibonacci, plissée par un bruit replié sur lui-même. */
  const orb = drift({
    count: 210000,
    lens: [3.3, 2.75, 2.75, 0.16],
    look: (t) => [t * 0.05, 0.32 + 0.1 * Math.sin(t * 0.09)],
    room: { exposure: 1.1, bloom: 0.16 },
    vertex: `uniform float u_n; void main() { int i = gl_VertexID; float y = 1. - 2. * (float(i) + .5) / u_n, a = TAU * float(uint(i) * 2654435769u) / 4294967296., t = u_t * .06;
  vec3 d = vec3(sqrt(1. - y * y) * cos(a), y, sqrt(1. - y * y) * sin(a));
  vec3 w = vec3(n3(d * 1.7 + t), n3(d * 1.7 + 19. - t), n3(d * 1.7 + 47. + t * .7)) - .5;
  float f = n3(d * 1.9 + w * 3.4 + vec3(0, t, 9)), crest = pow(1. - abs(2. * f - 1.), 3.);
  vec3 p = d * (.7 + .34 * f), n = d; n.xz = rot(u_look.x) * n.xz; n.yz = rot(u_look.y) * n.yz;
  float face = -n.z, rim = pow(1. - abs(face), 2.2), lit = clamp(dot(n, normalize(vec3(-.7, .75, -.25))) * .5 + .5, 0., 1.);
  vec3 c = mix(u_c[2], u_c[3], smoothstep(.2, .8, f)); c = mix(c, u_c[4], crest * .8);
  splat(seen(p), .0021 + .002 * crest, c, (.07 + .9 * rim + 1.1 * crest) * mix(.14, 1.3, lit * lit) * (face < 0. ? .3 : 1.)); }`,
  });

  /* Fibration de Hopf : chaque point d'une sphère devient un cercle ; projetés, les cercles s'emboîtent en tores. */
  const HOPF = { rings: 7, fibers: 40, beads: 1050 };
  const hopf = drift({
    count: HOPF.rings * HOPF.fibers * HOPF.beads,
    lens: [4.6, 3.3, 4.1, 0.14],
    look: (t) => [t * 0.05, 0.62 + 0.3 * Math.sin(t * 0.06)],
    room: { exposure: 1.15, bloom: 0.13 },
    vertex: `uniform float u_n; void main() { int i = gl_VertexID, fiber = i % ${HOPF.rings * HOPF.fibers}, ring = fiber % ${HOPF.rings}, turn = fiber / ${HOPF.rings}; float s = TAU * (float(i / ${HOPF.rings * HOPF.fibers}) + rnd(fiber, 3)) / floor(u_n / ${HOPF.rings * HOPF.fibers}.);
  float lat = (float(ring) + .5) / ${HOPF.rings}., eta = mix(.22, 1.18, lat), phi = TAU * (float(turn) + .5 * float(ring & 1)) / ${HOPF.fibers}. + u_t * .02 * (lat - .5);
  vec4 q = vec4(cos(eta) * cos(s + phi), cos(eta) * sin(s + phi), sin(eta) * cos(s), sin(eta) * sin(s));
  q.xw = rot(.24 * sin(u_t * .07)) * q.xw;
  vec3 p = q.xzy / (1.02 - q.w) * .5; float far = dot(p, p);
  float pulse = pow(.5 + .5 * sin(s * 2. - u_t * .5 + phi * 2.), 6.);
  vec3 c = mix(mix(u_c[2], u_c[3], smoothstep(.1, .75, lat)), u_c[4], smoothstep(.7, 1., lat) * .6 + pulse * .5);
  splat(seen(p), .0032, c, (.2 + 1.5 * pulse) * exp(-far * .3) * smoothstep(.0, .22, far)); }`,
  });

  /* Soie : un ruban de cent vingt fils, vrillé par trois ondes lentes. La lumière naît là où les fils se serrent. */
  const SILK = { threads: 120, beads: 1900 };
  const silk = drift({
    count: SILK.threads * SILK.beads,
    lens: [3.2, 2.4, 2.9, 0.1],
    look: (t) => [0.22 * Math.sin(t * 0.05), 0.2 * Math.sin(t * 0.037) - 0.1],
    values: { u_fit: 1 },
    room: { exposure: 1.2, bloom: 0.12 },
    vertex: `uniform float u_n; void main() { int i = gl_VertexID, line = i % ${SILK.threads}; float u = (float(i / ${SILK.threads}) + rnd(line, 5)) / floor(u_n / ${SILK.threads}.), v = float(line) / ${SILK.threads - 1}. * 2. - 1., t = u_t;
  float x = (u - .5) * 6.4, twist = 1.5 * sin(x * .62 + t * .19) + x * .55 + t * .08, wide = .66 + .24 * sin(x * .8 - t * .13), off = v * wide;
  vec3 p = vec3(x, .3 * sin(x * .95 + t * .21) + .13 * sin(x * 2.1 - t * .16), .45 * cos(x * .7 + t * .14));
  float fold = .09 * sin(v * 4.2 + x * 1.6 - t * .3);
  p += vec3(off * .3 * sin(x * .5 + t * .1), off * cos(twist) - fold * sin(twist), off * sin(twist) + fold * cos(twist));
  float shine = pow(.5 + .5 * sin(x * 1.15 - t * .33 + v * 1.3), 5.);
  vec3 c = mix(u_c[2], u_c[3], smoothstep(-.8, .9, v + .6 * sin(x * .7 + t * .1))); c = mix(c, u_c[4], shine * .75);
  splat(seen(p), .0024, c, (.62 + 2.1 * shine) * (.45 + .55 * v * v) * smoothstep(3.2, 1.4, abs(x))); }`,
  });

  /* Sable : figures de Chladni. Les grains fuient les zones qui vibrent et s'arrêtent sur les lignes immobiles. */
  const MODES = [[5, 12, 1], [4, 9, 1], [8, 13, 1], [3, 14, -1], [7, 10, 1], [9, 11, 1], [6, 15, -1], [2, 11, 1]];
  const MODE_SECONDS = 13;
  const PLATE = `float wave(vec2 p, vec3 m) { p = (p * .5 + .5) * 3.14159265; return (cos(m.x * p.x) * cos(m.y * p.y) + m.z * cos(m.y * p.x) * cos(m.x * p.y)) * .5; }`;
  function sand(kit) {
    const side = Math.round(520 * Math.sqrt(kit.detail));
    const push = kit.program(`uniform sampler2D u_s; uniform vec3 u_m; uniform float u_dt, u_kick; ${PLATE}
void main() { vec4 s = texelFetch(u_s, ivec2(gl_FragCoord.xy), 0); vec2 p = s.xy;
  vec2 seed = gl_FragCoord.xy + fract(u_t * 7.13) * 613.; if (s.w < .5) { o = vec4(vec2(hash(seed), hash(seed + 71.)) * 2. - 1., 1., 1.); return; }
  float f = wave(p, u_m); vec2 e = vec2(.004, 0), g = vec2(wave(p + e, u_m) - wave(p - e, u_m), wave(p + e.yx, u_m) - wave(p - e.yx, u_m)) / .008;
  float a = hash(seed) * 6.2831853, b = hash(seed + 37.); float stray = step(.94, hash(gl_FragCoord.xy + 7.)); vec2 hop = vec2(cos(a), sin(a)) * b * (.26 * abs(f) + .02 + .09 * stray + u_kick * .6) * sqrt(u_dt);
  p += -f * g * u_dt * .045 * (1. - .985 * stray) / (1. + dot(g, g) * .006) + hop; p = mix(p, sign(p) * 2. - p, vec2(greaterThan(abs(p), vec2(1.))));
  o = vec4(p, mix(s.z, min(1., abs(f) * 1.6 + u_kick), .12), 1.); }`);
    const grains = cloud(kit, `uniform sampler2D u_s; uniform int u_side; void main() { int i = gl_VertexID; vec4 s = texelFetch(u_s, ivec2(i % u_side, i / u_side), 0);
  float up = s.z * s.z * .16 * rnd(i, 1) * (.5 + .5 * sin(u_t * 9. + float(i))); vec3 p = vec3(s.x, up - .02, s.y);
  vec3 c = mix(mix(u_c[3], u_c[4], .55 + .45 * rnd(i, 2)), u_c[2], smoothstep(.05, .5, s.z));
  float round_ = smoothstep(1.02, .98, length(p.xz)); splat(seen(p), .0019 * (.6 + .8 * rnd(i, 4)), c, mix(.62, .16, smoothstep(.0, .5, s.z)) * (.45 + rnd(i, 6)) * round_); }`);
    const stage = darkroom(kit, { exposure: 1.15, bloom: 0.1 });
    const state = kit.pair(side, side, { full: true, linear: false });
    let told = false;
    return {
      resize: stage.resize,
      frame(t, dt) {
        const mode = Math.floor(t / MODE_SECONDS);
        const since = t - mode * MODE_SECONDS;
        const steps = told ? 2 : 60;
        told = true;
        for (let step = 0; step < steps; step++) state.step(push, { u_s: state.texture, u_t: t + step * 0.37, u_m: MODES[mode % MODES.length], u_dt: Math.max(dt, 1 / 60) * 0.9, u_kick: mode ? Math.max(0, 1 - since / 0.9) * 0.35 : 0 });
        stage.clear();
        kit.points(grains, side * side, { u_fit: 1, u_gain: 1 / kit.detail, u_s: state.texture, u_side: side, u_t: t, u_lens: [3.4, 3.05, 3.3, 0.12], u_look: [0.4 + t * 0.025, -1.08 - 0.12 * Math.sin(t * 0.07)] }, stage.sheet);
        stage.develop(t);
      },
    };
  }

  /* Attracteurs étranges : la trajectoire d'un seul point, suivie très longtemps. Une figure se défait dans la suivante. */
  // `view` : quels axes de l'équation deviennent la largeur, la hauteur et la profondeur, pour montrer la figure de face.
  const FLOWS = [
    { start: [0.1, 0, 0], step: 0.004, view: [0, 2, 1], flow: (x, y, z) => [(z - 0.7) * x - 3.5 * y, 3.5 * x + (z - 0.7) * y, 0.6 + 0.95 * z - z ** 3 / 3 - (x * x + y * y) * (1 + 0.25 * z) + 0.1 * z * x ** 3] },
    { start: [1.1, 2.1, -2], step: 0.0022, view: [0, 1, 2], flow: (x, y, z) => [y - 3 * x + 2.7 * y * z, 1.7 * y - x * z + z, 2 * x * y - 9 * z] },
    { start: [-1.5, -1.5, 0.3], step: 0.0012, view: [0, 2, 1], flow: (x, y, z) => [-1.4 * x - 4 * y - 4 * z - y * y, -1.4 * y - 4 * z - 4 * x - z * z, -1.4 * z - 4 * x - 4 * y - x * x] },
    { start: [1.3, -0.18, 0.01], step: 0.02, view: [0, 1, 2], flow: (x, y, z) => [0.2 * x + y * z, 0.01 * x - 0.4 * y - x * z, -z - x * y] },
    { start: [0.1, 0, 20], step: 0.0011, view: [0, 2, 1], flow: (x, y, z) => [10 * (y - x), x * (28 - z) - y, x * y - 8 / 3 * z] },
  ];
  const FLOW_SECONDS = 38;
  const MORPH_SECONDS = 7;
  const THREAD_MS = 3;

  // Un grain tous les SPACING le long du fil, quelle que soit la vitesse : le trait reste continu.
  // Le calcul rend la main régulièrement : il s'étale sur plusieurs images au lieu d'en bloquer une.
  function* thread({ start, step, view, flow }, count) {
    let p = start;
    const go = () => {
      const a = flow(...p);
      const b = flow(p[0] + a[0] * step / 2, p[1] + a[1] * step / 2, p[2] + a[2] * step / 2);
      p = [0, 1, 2].map((axis) => p[axis] + b[axis] * step);
    };
    for (let warm = 0; warm < 9000; warm++) go();
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    const kept = p;
    for (let probe = 0; probe < 40000; probe++) {
      go();
      if (probe % 2000 === 0) yield null;
      p.forEach((value, axis) => { low[axis] = Math.min(low[axis], value); high[axis] = Math.max(high[axis], value); });
    }
    p = kept;
    const middle = low.map((value, axis) => (value + high[axis]) / 2);
    const size = Math.hypot(...high.map((value, axis) => value - low[axis])) / 2 / 1.32;
    const spots = new Float32Array(count * 4);
    let last = p;
    let left = 0;
    let turns = 0;
    for (let index = 0; index < count;) {
      go();
      if (++turns % 2000 === 0) yield null;
      const reach = Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) / size;
      let at = left;
      for (; at < reach && index < count; at += SPACING, index++) spots.set(view.map((axis) => (last[axis] + (p[axis] - last[axis]) * at / reach - middle[axis]) / size).concat(reach / step), index * 4);
      left = at - reach;
      last = p;
    }
    return spots;
  }
  const SPACING = 0.0042;

  function attractor(kit) {
    const side = Math.round(500 * Math.sqrt(kit.detail));
    const count = side * side;
    const tables = [];
    const drafts = [];
    function spin(index, budget) {
      const end = performance.now() + budget;
      drafts[index] ??= thread(FLOWS[index], count);
      while (!tables[index] && performance.now() < end) {
        const { done, value } = drafts[index].next();
        if (done) tables[index] = kit.texture(side, side, { full: true, linear: false, data: value });
      }
      return tables[index];
    }
    const table = (index) => tables[index] ?? spin(index, Infinity);
    const grains = cloud(kit, `uniform sampler2D u_from, u_to; uniform int u_side; uniform float u_mix, u_n; void main() { int i = gl_VertexID; ivec2 at = ivec2(i % u_side, i / u_side); float k = float(i) / u_n;
  float go = smoothstep(0., 1., clamp(u_mix * 1.7 - .7 * rnd(i / 90, 1), 0., 1.)); vec3 a = texelFetch(u_from, at, 0).xyz, b = texelFetch(u_to, at, 0).xyz, p = mix(a, b, go); float away = go * (1. - go) * 4.; p += normalize(p + .001) * away * .16 * (rnd(i / 90, 2) - .3);
  float beat = fract(k * 26. - u_t * .085 + rnd(i / 9600, 4) * .2), spark = exp(-beat * 9.), glow = .5 + .5 * sin(k * 900. + u_t * .2);
  vec3 c = mix(u_c[2], u_c[3], smoothstep(-1., 1., p.y + .5 * p.x)); c = mix(c, u_c[4], spark);
  splat(seen(p), .0017 + .0012 * spark, c, (.13 + .07 * glow + 1.7 * spark) * (1. - .55 * away)); }`);
    const stage = darkroom(kit, { exposure: 1.15, bloom: 0.14 });
    return {
      resize: stage.resize,
      frame(t) {
        const now = Math.floor(t / FLOW_SECONDS);
        const since = t - now * FLOW_SECONDS;
        const mix = Math.max(0, (since - FLOW_SECONDS + MORPH_SECONDS) / MORPH_SECONDS);
        const from = table(now % FLOWS.length);
        const coming = (now + 1) % FLOWS.length;
        const next = tables[coming] ?? (mix > 0 ? table(coming) : (since > 1 && spin(coming, THREAD_MS)) || from);
        stage.clear();
        kit.points(grains, count, { u_fit: 1, u_gain: 1 / kit.detail, u_n: count, u_from: from, u_to: next, u_mix: mix, u_side: side, u_t: t, u_lens: [4, 3.35, 3.7, 0.12], u_look: [0.8 * Math.sin(t * 0.11), 0.24 * Math.sin(t * 0.07) - 0.12] }, stage.sheet);
        stage.develop(t);
      },
    };
  }

  /* Dérive : des milliers d'aiguilles couchées par un courant invisible. */
  function needles(kit) {
    const shader = kit.program(`in vec2 v_p; in vec2 v_size; in vec3 v_c; in float v_a; void main() { float x = clamp(v_p.x, 0., v_size.x), d = length(v_p - vec2(x, 0)) - v_size.y * mix(.35, 1., x / max(v_size.x, 1.)), k = x / max(v_size.x, 1.);
  float tip = smoothstep(v_size.y * 1.9, 0., length(v_p - vec2(v_size.x, 0))); o = vec4(v_c * (.2 + k * k * 1.05 + tip * .9) * v_a * smoothstep(.8, -.8, d), 1.); }`, `${POINTS}
uniform vec2 u_grid; out vec2 v_p; out vec2 v_size; out float v_a;
void main() { int cell = gl_VertexID / 6, corner = gl_VertexID % 6; vec2 k = vec2(corner == 1 || corner == 2 || corner == 4, corner >= 2 && corner != 3);
  float unit = min(u_res.x, u_res.y); vec2 at = vec2(cell % int(u_grid.x), cell / int(u_grid.x)); at.x += .5 * mod(at.y, 2.); vec2 p = (at + .5) / u_grid * 1.06 - .03, w = p * u_res / unit; float t = u_t * .045;
  float a = n3(vec3(w * .85, t)), b = n3(vec3(w * .85 + 31., t)); vec2 pull = vec2(n3(vec3(w * 1.25 + a * 1.6, t * 1.4 + 5.)), n3(vec3(w * 1.25 + 57. + b * 1.6, t * 1.4))) - .5;
  float force = clamp(length(pull) * 2.7, 0., 1.), tide = smoothstep(.3, .74, n3(vec3(w * 1.05 + 11., t * 1.3))); vec2 dir = normalize(pull + 1e-5);
  float len = unit * (.004 + .105 * force * mix(.25, 1., tide)), r = unit * .0011 * (1. + .7 * tide * force);
  v_size = vec2(len, r); vec2 q = vec2(mix(-r * 2. - 1.5, len + r * 2. + 1.5, k.x), mix(-r * 2. - 1.5, r * 2. + 1.5, k.y)); v_p = q;
  vec2 px = p * u_res + dir * q.x + vec2(-dir.y, dir.x) * q.y; gl_Position = vec4(px / u_res * 2. - 1., 0, 1);
  float heat = tide * (.45 + .75 * force); v_c = mix(mix(u_c[1], u_c[2], smoothstep(.0, .4, heat + .2 * force)), u_c[3], smoothstep(.4, .95, heat)); v_c = lamp(mix(v_c, u_c[4], smoothstep(1.02, 1.3, heat)));
  v_a = .35 + .85 * smoothstep(.0, .9, heat); v_soft = 0.; }`);
    const stage = darkroom(kit, { exposure: 1.05, bloom: 0.08 });
    let grid = [60, 34];
    return {
      resize(width, height) {
        const rows = 40 * Math.max(1, height / width);
        grid = [Math.round(rows * width / height), Math.round(rows * 1.12)];
        stage.resize(width, height);
      },
      frame(t) {
        stage.clear();
        kit.quads(shader, grid[0] * grid[1], { u_t: t + 60, u_grid: grid }, stage.sheet);
        stage.develop(t);
      },
    };
  }

  /* Limite : pavage du plan hyperbolique vu dans le disque de Poincaré, comme les « Limites circulaires » d'Escher. Chaque pixel est replié par réflexions dans un seul triangle. */
  const TILINGS = [[7, 3], [5, 4], [8, 3], [6, 4]];
  const TILING_SECONDS = 40;
  function limit(kit) {
    const tile = kit.program(`uniform vec2 u_pq, u_a; uniform float u_turn, u_show;
vec2 mul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
float line(float d, float w) { return smoothstep(w + .75, w - .75, d); }
vec3 lamp(vec3 c) { return pow(c, vec3(1.8)); }
void main() { float unit = min(u_res.x, u_res.y) * .5 * .92; vec2 z = (gl_FragCoord.xy - u_res * .5) / unit; float rr = dot(z, z), rim = abs(sqrt(rr) - 1.) * unit; vec3 c = lamp(u_c[3]) * line(rim, .5) * .5 * u_show;
  if (rr >= 1.) { o = vec4(c, 1.); return; }
  float px = (1. - rr) * unit, far = 2. * atanh(min(sqrt(rr), .9999)); z = mul(z, vec2(cos(u_turn), sin(u_turn)));
  vec2 low = vec2(1, 0) + mul(vec2(u_a.x, -u_a.y), z); float k = (1. - dot(u_a, u_a)) / dot(low, low); z = mul(z + u_a, vec2(low.x, -low.y)) / dot(low, low);
  float ap = 3.14159265 / u_pq.x, aq = 3.14159265 / u_pq.y, lean = cos(aq) / sin(ap), r = 1. / sqrt(lean * lean - 1.), at = r * lean; vec2 n = vec2(-sin(ap), cos(ap)), e = vec2(cos(ap), sin(ap)); vec2 heart = vec2(at, 0);
  for (int i = 0; i < 60; i++) { bool still = true; if (z.y < 0.) { z.y = -z.y; still = false; } float s = dot(z, n); if (s > 0.) { z -= 2. * s * n; still = false; } vec2 d = z - heart; float l = dot(d, d); if (l < r * r) { z = heart + d * r * r / l; k *= r * r / l; still = false; } if (still) break; }
  float scale = unit / k, side = (length(z - heart) - r) * scale, spoke = min(z.y, -dot(z, n)) * scale, corner = length(z - e * (at * e.x - sqrt(at * at * e.x * e.x - 1.))) * scale, core = length(z) * scale;
  float wide = px * .0042, w = clamp(wide, .5, 2.4), thin = min(1., wide / .5), open = smoothstep(3., 26., px), pulse = pow(.5 + .5 * sin(far * 1.35 - u_t * .42), 7.);
  vec3 tint = mix(lamp(u_c[4]), lamp(u_c[3]), smoothstep(.2, 2.2, far)); tint = mix(tint, lamp(u_c[2]), smoothstep(2., 5., far));
  float light = line(side, w) * thin * (.85 + 2.4 * pulse) + line(spoke, .35) * thin * (.13 + .4 * pulse) * open;
  float bead = px * .014; light += exp(-corner * corner / (bead * bead)) * (.7 + 2.6 * pulse) * open + exp(-core * core / (bead * bead * .5)) * (.25 + 1.4 * pulse) * open;
  o = vec4(c + tint * light * u_show * mix(.55, 1., open), 1.); }`);
    const stage = darkroom(kit, { exposure: 1.2, bloom: 0.16 });
    return {
      resize: stage.resize,
      frame(t) {
        const now = Math.floor(t / TILING_SECONDS);
        const since = t - now * TILING_SECONDS;
        const reach = 0.42 + 0.16 * Math.sin(t * 0.05);
        const show = Math.min(1, now ? since / 1.6 : 1, (TILING_SECONDS - since) / 1.2);
        kit.draw(tile, { u_t: t, u_pq: TILINGS[now % TILINGS.length], u_a: [reach * Math.cos(t * 0.071), reach * Math.sin(t * 0.053)], u_turn: t * 0.02, u_show: show }, stage.sheet);
        stage.develop(t);
      },
    };
  }

  return [
    { id: 'tournesol', name: 'Tournesol', palette: 'braise', scale: 1, build: sunflower },
    { id: 'orbe', name: 'Orbe', palette: 'glacier', scale: 1, build: orb },
    { id: 'hopf', name: 'Anneaux de Hopf', palette: 'braise', scale: 1, build: hopf },
    { id: 'soie', name: 'Soie', palette: 'aube', scale: 1, build: silk },
    { id: 'sable', name: 'Sable', palette: 'lune', scale: 1, build: sand },
    { id: 'attracteur', name: 'Attracteur', palette: 'lagon', scale: 1, build: attractor },
    { id: 'derive', name: 'Dérive', palette: 'lagon', scale: 1, build: needles },
    { id: 'limite', name: 'Limite', palette: 'lune', scale: 1, build: limit },
  ];
}
