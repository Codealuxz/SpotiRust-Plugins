// Moteur de Glyphe : couleurs, police de points, images, dessin des glyphes, écoute, puis la mosaïque elle-même.
// Tout tient dans un fichier : l'app ne renouvelle, à une mise à jour, que l'adresse du script qu'elle charge.

function hex(value) {
  const n = Number.parseInt(value.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// Une case ne garde que l'indice de sa couleur dans cette table.
const COLORS = [
  hex('#f4f1ea'), // 0 paper
  hex('#c9c6c0'), // 1 fog
  hex('#8d8a86'), // 2 stone
  hex('#55524f'), // 3 slate
  hex('#e3262f'), // 4 red
  hex('#a8141c'), // 5 crimson
  hex('#f2786b'), // 6 salmon
  hex('#e46a1f'), // 7 orange
  hex('#f6cf3c'), // 8 yellow
  hex('#f2b233'), // 9 gold
  hex('#c9821f'), // 10 amber
  hex('#2f4fe0'), // 11 blue
  hex('#18238f'), // 12 navy
  hex('#3d47d6'), // 13 cobalt
  hex('#8f97ee'), // 14 sky
  hex('#1f9c97'), // 15 teal
  hex('#9fe3cf'), // 16 mint
  hex('#5fc8dc'), // 17 cyan
  hex('#f4a7b9'), // 18 pink
  hex('#2fae5a'), // 19 green
];

const C = {
  paper: 0,
  fog: 1,
  stone: 2,
  slate: 3,
  red: 4,
  crimson: 5,
  salmon: 6,
  orange: 7,
  yellow: 8,
  gold: 9,
  amber: 10,
  blue: 11,
  navy: 12,
  cobalt: 13,
  sky: 14,
  teal: 15,
  mint: 16,
  cyan: 17,
  pink: 18,
  green: 19,
};

const PALETTES = [
  {
    id: 'prism',
    set: [
      C.paper,
      C.fog,
      C.stone,
      C.red,
      C.crimson,
      C.salmon,
      C.orange,
      C.yellow,
      C.gold,
      C.blue,
      C.navy,
      C.cobalt,
      C.sky,
      C.teal,
      C.mint,
      C.cyan,
      C.pink,
      C.green,
    ],
    ramp: [C.navy, C.blue, C.teal, C.red, C.orange, C.salmon, C.yellow, C.fog, C.paper],
  },
  {
    id: 'ink',
    set: [C.navy, C.cobalt, C.blue, C.teal, C.cyan, C.sky, C.mint, C.fog, C.paper],
    ramp: [C.navy, C.cobalt, C.blue, C.teal, C.cyan, C.sky, C.paper],
  },
  {
    id: 'tricolore',
    set: [C.navy, C.blue, C.sky, C.crimson, C.red, C.salmon, C.fog, C.paper],
    ramp: [C.navy, C.blue, C.crimson, C.red, C.salmon, C.fog, C.paper],
  },
  {
    id: 'amber',
    set: [C.navy, C.amber, C.orange, C.gold, C.yellow, C.salmon, C.fog, C.paper],
    ramp: [C.navy, C.amber, C.orange, C.gold, C.yellow, C.paper],
  },
  {
    id: 'coral',
    set: [C.crimson, C.red, C.orange, C.salmon, C.pink, C.teal, C.fog, C.paper],
    ramp: [C.crimson, C.red, C.orange, C.salmon, C.pink, C.fog, C.paper],
  },
  {
    id: 'ash',
    set: [C.slate, C.stone, C.fog, C.paper, C.red],
    ramp: [C.slate, C.stone, C.fog, C.paper],
  },
];

function paletteById(id) {
  return PALETTES.find((p) => p.id === id) ?? PALETTES[0];
}

const LUT_BITS = 5;
const LUT_SIZE = 1 << LUT_BITS;
const SATURATION_BOOST = 1.4;
const luts = new Map();

function opponent(r, g, b) {
  return [0.2126 * r + 0.7152 * g + 0.0722 * b, r - g, 0.5 * (r + g) - b];
}

// Table 32 × 32 × 32 : de n'importe quel pixel à la couleur la plus proche de la palette, calculée une fois.
function paletteLut(palette) {
  const cached = luts.get(palette.id);
  if (cached) return cached;
  const targets = palette.set.map((idx) => opponent(...COLORS[idx]));
  const lut = new Uint8Array(LUT_SIZE * LUT_SIZE * LUT_SIZE);
  for (let ri = 0; ri < LUT_SIZE; ri++) {
    for (let gi = 0; gi < LUT_SIZE; gi++) {
      for (let bi = 0; bi < LUT_SIZE; bi++) {
        let r = (ri + 0.5) / LUT_SIZE;
        let g = (gi + 0.5) / LUT_SIZE;
        let b = (bi + 0.5) / LUT_SIZE;
        const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = y + (r - y) * SATURATION_BOOST;
        g = y + (g - y) * SATURATION_BOOST;
        b = y + (b - y) * SATURATION_BOOST;
        const [ly, la, lb] = opponent(r, g, b);
        let best = 0;
        let bestD = Infinity;
        for (let k = 0; k < targets.length; k++) {
          const t = targets[k];
          const d = 2 * (ly - t[0]) ** 2 + (la - t[1]) ** 2 + (lb - t[2]) ** 2;
          if (d < bestD) {
            bestD = d;
            best = k;
          }
        }
        lut[(ri << (LUT_BITS * 2)) | (gi << LUT_BITS) | bi] = palette.set[best];
      }
    }
  }
  luts.set(palette.id, lut);
  return lut;
}

function lutIndex(r255, g255, b255) {
  return ((r255 >> 3) << 10) | ((g255 >> 3) << 5) | (b255 >> 3);
}

const GLYPH_W = 5;
const GLYPH_H = 7;

const FONT = {
  A: '01110 10001 10001 11111 10001 10001 10001',
  B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01110 10001 10000 10000 10000 10001 01110',
  D: '11110 10001 10001 10001 10001 10001 11110',
  E: '11111 10000 10000 11110 10000 10000 11111',
  F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01110 10001 10000 10111 10001 10001 01111',
  H: '10001 10001 10001 11111 10001 10001 10001',
  I: '01110 00100 00100 00100 00100 00100 01110',
  J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001',
  L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001',
  N: '10001 10001 11001 10101 10011 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110',
  P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101',
  R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110',
  T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110',
  V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 10101 01010',
  X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 10001 01010 00100 00100 00100',
  Z: '11111 00001 00010 00100 01000 10000 11111',
  0: '01110 10001 10011 10101 11001 10001 01110',
  1: '00100 01100 00100 00100 00100 00100 01110',
  2: '01110 10001 00001 00010 00100 01000 11111',
  3: '11111 00010 00100 00010 00001 10001 01110',
  4: '00010 00110 01010 10010 11111 00010 00010',
  5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110',
  7: '11111 00001 00010 00100 01000 01000 01000',
  8: '01110 10001 10001 01110 10001 10001 01110',
  9: '01110 10001 10001 01111 00001 00010 01100',
  '-': '00000 00000 00000 11111 00000 00000 00000',
  '.': '00000 00000 00000 00000 00000 01100 01100',
  ',': '00000 00000 00000 00000 01100 00100 01000',
  "'": '00100 00100 01000 00000 00000 00000 00000',
  '"': '01010 01010 01010 00000 00000 00000 00000',
  '!': '00100 00100 00100 00100 00100 00000 00100',
  '?': '01110 10001 00001 00010 00100 00000 00100',
  '&': '01100 10010 10100 01000 10101 10010 01101',
  '(': '00010 00100 01000 01000 01000 00100 00010',
  ')': '01000 00100 00010 00010 00010 00100 01000',
  '/': '00000 00001 00010 00100 01000 10000 00000',
  ':': '00000 01100 01100 00000 01100 01100 00000',
  '+': '00000 00100 00100 11111 00100 00100 00000',
  '#': '01010 01010 11111 01010 11111 01010 01010',
  _: '00000 00000 00000 00000 00000 00000 11111',
  '*': '00000 10101 01110 11111 01110 10101 00000',
  '~': '00000 00000 01000 10101 00010 00000 00000',
};

const UNKNOWN = '00000 00000 01110 01110 01110 00000 00000';

const BITMAPS = new Map();

function bitmap(char) {
  const cached = BITMAPS.get(char);
  if (cached) return cached;
  const source = FONT[char] ?? UNKNOWN;
  const bits = Uint8Array.from(source.replace(/ /g, ''), (b) => (b === '1' ? 1 : 0));
  BITMAPS.set(char, bits);
  return bits;
}

function normalizeForFont(text) {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[œŒ]/g, 'OE')
    .replace(/[æÆ]/g, 'AE')
    .replace(/ß/g, 'SS')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function wrapLine(text, maxChars) {
  const lines = [];
  let current = '';
  const words = text.split(' ').flatMap((w) => (w.length > maxChars ? w.split(/(?<=-)/) : [w]));
  for (const word of words) {
    if (!word) continue;
    let rest = word;
    while (rest.length > maxChars) {
      if (current) {
        lines.push(current);
        current = '';
      }
      lines.push(rest.slice(0, maxChars));
      rest = rest.slice(maxChars);
    }
    const candidate = current ? (current.endsWith('-') ? current + rest : `${current} ${rest}`) : rest;
    if (candidate.length > maxChars) {
      lines.push(current);
      current = rest;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

// Pose le texte sur la grille : chaque point allumé de la police 5 × 7 est une case.
function layoutTextGrid(blocks, cols, rows) {
  const lineGap = 2;
  const blockGap = 1;
  const maxChars = Math.max(1, Math.floor((cols * 0.88 + 1) / (GLYPH_W + 1)));
  const maxLines = Math.max(1, Math.min(6, Math.floor((rows * 0.8 + lineGap) / (GLYPH_H + lineGap))));
  let lines = [];
  const blockStarts = new Set();
  for (const block of blocks) {
    const normalized = normalizeForFont(block);
    if (!normalized) continue;
    if (lines.length) blockStarts.add(lines.length);
    lines.push(...wrapLine(normalized, maxChars));
  }
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = `${last.slice(0, Math.max(0, maxChars - 3))}...`;
  }
  if (!lines.length) return [];

  const gaps = [...blockStarts].filter((b) => b < lines.length).length;
  const height = lines.length * GLYPH_H + (lines.length - 1) * lineGap + gaps * blockGap;
  let r0 = Math.max(0, Math.floor((rows - height) / 2));
  const cells = [];
  lines.forEach((line, li) => {
    if (li > 0) r0 += GLYPH_H + lineGap + (blockStarts.has(li) ? blockGap : 0);
    const width = line.length * (GLYPH_W + 1) - 1;
    const c0 = Math.max(0, Math.floor((cols - width) / 2));
    [...line].forEach((ch, ci) => {
      if (ch === ' ') return;
      const bits = bitmap(ch);
      for (let gy = 0; gy < GLYPH_H; gy++) {
        for (let gx = 0; gx < GLYPH_W; gx++) {
          if (!bits[gy * GLYPH_W + gx]) continue;
          const c = c0 + ci * (GLYPH_W + 1) + gx;
          const r = r0 + gy;
          if (c < cols && r < rows) cells.push({ c, r });
        }
      }
    });
  });
  return cells;
}

/*
 * createNoise2D vient de simplex-noise (https://github.com/jwagner/simplex-noise.js), réduit à la 2D.
 * Copyright (c) 2024 Jonas Wagner, licence MIT :
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;
const fastFloor = (x) => Math.floor(x) | 0;
const grad2 = new Float64Array([1, 1, -1, 1, 1, -1, -1, -1, 1, 0, -1, 0, 1, 0, -1, 0, 0, 1, 0, -1, 0, 1, 0, -1]);

function buildPermutationTable(random) {
  const tableSize = 512;
  const p = new Uint8Array(tableSize);
  for (let i = 0; i < tableSize / 2; i++) {
    p[i] = i;
  }
  for (let i = 0; i < tableSize / 2 - 1; i++) {
    const r = i + ~~(random() * (256 - i));
    const aux = p[i];
    p[i] = p[r];
    p[r] = aux;
  }
  for (let i = 256; i < tableSize; i++) {
    p[i] = p[i - 256];
  }
  return p;
}

function createNoise2D(random = Math.random) {
  const perm = buildPermutationTable(random);
  const permGrad2x = new Float64Array(perm).map((v) => grad2[(v % 12) * 2]);
  const permGrad2y = new Float64Array(perm).map((v) => grad2[(v % 12) * 2 + 1]);
  return function noise2D(x, y) {
    let n0 = 0;
    let n1 = 0;
    let n2 = 0;
    const s = (x + y) * F2;
    const i = fastFloor(x + s);
    const j = fastFloor(y + s);
    const t = (i + j) * G2;
    const X0 = i - t;
    const Y0 = j - t;
    const x0 = x - X0;
    const y0 = y - Y0;
    let i1, j1;
    if (x0 > y0) {
      i1 = 1;
      j1 = 0;
    } else {
      i1 = 0;
      j1 = 1;
    }
    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1.0 + 2.0 * G2;
    const y2 = y0 - 1.0 + 2.0 * G2;
    const ii = i & 255;
    const jj = j & 255;
    let t0 = 0.5 - x0 * x0 - y0 * y0;
    if (t0 >= 0) {
      const gi0 = ii + perm[jj];
      const g0x = permGrad2x[gi0];
      const g0y = permGrad2y[gi0];
      t0 *= t0;
      n0 = t0 * t0 * (g0x * x0 + g0y * y0);
    }
    let t1 = 0.5 - x1 * x1 - y1 * y1;
    if (t1 >= 0) {
      const gi1 = ii + i1 + perm[jj + j1];
      const g1x = permGrad2x[gi1];
      const g1y = permGrad2y[gi1];
      t1 *= t1;
      n1 = t1 * t1 * (g1x * x1 + g1y * y1);
    }
    let t2 = 0.5 - x2 * x2 - y2 * y2;
    if (t2 >= 0) {
      const gi2 = ii + 1 + perm[jj + 1];
      const g2x = permGrad2x[gi2];
      const g2y = permGrad2y[gi2];
      t2 *= t2;
      n2 = t2 * t2 * (g2x * x2 + g2y * y2);
    }
    return 70.0 * (n0 + n1 + n2);
  };
}

const PICTURE_KINDS = ['dusk', 'city', 'ridges', 'planet'];

const PICTURE_MAX = 640;
const BRIGHT_BORDER = 0.62;

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function css(index) {
  const [r, g, b] = COLORS[index];
  return `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function borderLuminance(ctx, w, h) {
  const data = ctx.getImageData(0, 0, w, h).data;
  let sum = 0;
  let n = 0;
  const add = (x, y) => {
    const o = (y * w + x) * 4;
    sum += (0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2]) / 255;
    n++;
  };
  for (let x = 0; x < w; x += 4) {
    add(x, 0);
    add(x, h - 1);
  }
  for (let y = 0; y < h; y += 4) {
    add(0, y);
    add(w - 1, y);
  }
  return n ? sum / n : 0;
}

async function loadPicture(url) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  img.src = url;
  try {
    await img.decode();
  } catch (error) {
    console.warn('[glyphe] pochette illisible', error);
    return null;
  }
  const scale = Math.min(1, PICTURE_MAX / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  try {
    return { source: canvas, width: w, height: h, invert: borderLuminance(ctx, w, h) > BRIGHT_BORDER };
  } catch (error) {
    console.warn('[glyphe] pochette protégée', error);
    return null;
  }
}

const W = 640;
const H = 360;

function drawDusk(ctx, rand) {
  const noise = createNoise2D(rand);
  const horizon = H * (0.56 + rand() * 0.08);
  const bands = [C.navy, C.cobalt, C.blue, C.sky, C.pink, C.salmon, C.orange, C.gold];
  ctx.fillStyle = css(C.navy);
  ctx.fillRect(0, 0, W, H);
  for (let k = 1; k < bands.length; k++) {
    const t = Math.pow(k / bands.length, 0.7);
    ctx.fillStyle = css(bands[k]);
    ctx.beginPath();
    ctx.moveTo(0, horizon);
    for (let x = 0; x <= W; x += 8) ctx.lineTo(x, t * horizon + noise(x * 0.006, k) * 10);
    ctx.lineTo(W, horizon);
    ctx.closePath();
    ctx.fill();
  }
  const sunX = W * (0.22 + rand() * 0.56);
  const sunR = H * (0.13 + rand() * 0.06);
  ctx.fillStyle = css(C.yellow);
  ctx.beginPath();
  ctx.arc(sunX, horizon, sunR, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = css(C.paper);
  ctx.beginPath();
  ctx.arc(sunX, horizon, sunR * 0.55, Math.PI, 0);
  ctx.fill();

  ctx.fillStyle = css(C.navy);
  ctx.fillRect(0, horizon, W, H - horizon);
  for (let y = horizon + 3; y < H; y += 5) {
    const depth = (y - horizon) / (H - horizon);
    const width = sunR * (2.2 - depth * 1.2) * (0.6 + rand() * 0.6);
    ctx.fillStyle = css(depth < 0.35 ? C.yellow : depth < 0.7 ? C.orange : C.salmon);
    ctx.fillRect(sunX - width / 2 + (rand() - 0.5) * 30, y, width, 2);
  }
  ctx.fillStyle = '#000';
  for (const side of [0, 1]) {
    ctx.beginPath();
    ctx.moveTo(side ? W : 0, H);
    const start = side ? W : 0;
    const span = W * (0.3 + rand() * 0.25);
    for (let i = 0; i <= 40; i++) {
      const x = start + (side ? -1 : 1) * span * (i / 40);
      const fall = 1 - i / 40;
      ctx.lineTo(x, H - (H * 0.42 * fall + noise(x * 0.02, side * 9) * 14 * fall) - 4);
    }
    ctx.lineTo(start + (side ? -span : span), H);
    ctx.closePath();
    ctx.fill();
  }
}

function drawCity(ctx, rand) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = css(rand() < 0.8 ? C.paper : C.fog);
    ctx.fillRect(rand() * W, rand() * H * 0.55, 2.5, 2.5);
  }
  const moonX = W * (0.15 + rand() * 0.7);
  ctx.fillStyle = css(C.paper);
  ctx.beginPath();
  ctx.arc(moonX, H * 0.18, 24, 0, Math.PI * 2);
  ctx.fill();
  const facades = [C.navy, C.slate, C.crimson, C.teal, C.cobalt];
  const lights = [C.yellow, C.gold, C.paper, C.orange, C.cyan, C.salmon];
  let x = -10;
  while (x < W) {
    const bw = 22 + rand() * 46;
    const bh = H * (0.25 + Math.pow(rand(), 1.4) * 0.6);
    const top = H - bh;
    ctx.fillStyle = rand() < 0.35 ? css(facades[Math.floor(rand() * facades.length)]) : '#050505';
    ctx.fillRect(x, top, bw - 3, bh);
    const lightDensity = 0.25 + rand() * 0.45;
    const tone = lights[Math.floor(rand() * lights.length)];
    for (let wy = top + 6; wy < H - 4; wy += 9) {
      for (let wx = x + 4; wx < x + bw - 8; wx += 8) {
        if (rand() > lightDensity) continue;
        ctx.fillStyle = css(rand() < 0.75 ? tone : lights[Math.floor(rand() * lights.length)]);
        ctx.fillRect(wx, wy, 4, 5);
      }
    }
    x += bw;
  }
}

function drawRidges(ctx, rand) {
  const noise = createNoise2D(rand);
  ctx.fillStyle = css(C.navy);
  ctx.fillRect(0, 0, W, H);
  const moonX = W * (0.2 + rand() * 0.6);
  ctx.fillStyle = css(C.paper);
  ctx.beginPath();
  ctx.arc(moonX, H * 0.22, 30, 0, Math.PI * 2);
  ctx.fill();
  const layers = [C.sky, C.blue, C.cobalt, C.teal, C.navy, -1];
  layers.forEach((color, k) => {
    const base = H * (0.38 + k * 0.1);
    const amp = 26 + k * 10;
    ctx.fillStyle = color < 0 ? '#000' : css(color);
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 6) {
      const v = noise(x * (0.004 + k * 0.0015), k * 3.7) + 0.4 * noise(x * 0.02, k * 11);
      ctx.lineTo(x, base - v * amp);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
    if (k < 3) {
      ctx.fillStyle = css(C.fog);
      for (let i = 0; i < 6; i++) ctx.fillRect(rand() * W, base + 6 + rand() * 20, 30 + rand() * 90, 2);
    }
  });
}

function drawPlanet(ctx, rand) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = css(rand() < 0.85 ? C.paper : C.cyan);
    ctx.fillRect(rand() * W, rand() * H, 2, 2);
  }
  const cx = W * (0.35 + rand() * 0.3);
  const cy = H * (0.45 + rand() * 0.15);
  const r = H * 0.3;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  const stripes = [C.crimson, C.red, C.orange, C.salmon, C.gold, C.pink, C.orange, C.red];
  const tilt = (rand() - 0.5) * 0.5;
  for (let k = 0; k < 18; k++) {
    ctx.fillStyle = css(stripes[k % stripes.length]);
    const y = cy - r + (k / 18) * r * 2;
    ctx.beginPath();
    ctx.moveTo(cx - r, y + tilt * -r);
    ctx.lineTo(cx + r, y + tilt * r);
    ctx.lineTo(cx + r, y + tilt * r + (r * 2) / 18 + 1);
    ctx.lineTo(cx - r, y + tilt * -r + (r * 2) / 18 + 1);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(0,0,0,0.85)';
  ctx.beginPath();
  ctx.arc(cx + r * 0.45, cy + r * 0.1, r * 1.02, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = css(C.fog);
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.ellipse(cx, cy, r * 1.75, r * 0.32, tilt, 0, Math.PI * 2);
  ctx.stroke();
}

const DRAWERS = {
  dusk: drawDusk,
  city: drawCity,
  ridges: drawRidges,
  planet: drawPlanet,
};

function proceduralPicture(kind, seed) {
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  if (ctx) DRAWERS[kind](ctx, mulberry32(seed));
  return { source: canvas, width: W, height: H, invert: false };
}

// Réduit la partie visible d'une image à la taille de la grille : un pixel par case.
class PictureSampler {
  canvas = makeCanvas(1, 1);
  ctx = this.canvas.getContext('2d', { willReadFrequently: true });

  sample(picture, camera, cols, rows) {
    const ctx = this.ctx;
    if (!ctx) return null;
    if (this.canvas.width !== cols || this.canvas.height !== rows) {
      this.canvas.width = cols;
      this.canvas.height = rows;
    }
    const aspect = cols / rows;
    let rw = Math.min(picture.width, picture.height * aspect) / Math.max(1, camera.zoom);
    let rh = rw / aspect;
    if (rh > picture.height) {
      rh = picture.height;
      rw = rh * aspect;
    }
    const sx = Math.min(Math.max(0, camera.cx * picture.width - rw / 2), picture.width - rw);
    const sy = Math.min(Math.max(0, camera.cy * picture.height - rh / 2), picture.height - rh);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, cols, rows);
    ctx.drawImage(picture.source, sx, sy, rw, rh, 0, 0, cols, rows);
    return ctx.getImageData(0, 0, cols, rows).data;
  }
}

// Par glyphe : x, y, taille, forme, r, v, b, a (en pixels CSS).
const FLOATS_PER_GLYPH = 8;

const SHAPE = {
  circle: 1,
  square: 2,
  dRight: 3,
  dLeft: 4,
  quatrefoil: 5,
  chevrons: 6,
  dot: 7,
};

const VERTEX = `#version 300 es
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_glyph;
layout(location = 2) in vec4 a_color;
uniform vec2 u_view;
uniform float u_px;
out vec2 v_uv;
flat out int v_shape;
out vec4 v_color;
void main() {
  float half_size = max(a_glyph.z * 0.5, 1e-3);
  float padded = half_size + u_px * 1.5;
  vec2 p = a_glyph.xy + a_corner * padded;
  v_uv = a_corner * (padded / half_size);
  v_shape = int(a_glyph.w + 0.5);
  v_color = a_color;
  vec2 clip = p / u_view * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
flat in int v_shape;
in vec4 v_color;
out vec4 outColor;

float sdBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float sdArrow(vec2 p) {
  float left = -p.x - 1.0;
  float top = dot(p - vec2(1.0, 0.0), normalize(vec2(1.0, 2.0)));
  float bottom = dot(p - vec2(1.0, 0.0), normalize(vec2(1.0, -2.0)));
  return max(left, max(top, bottom));
}

void main() {
  vec2 p = v_uv;
  float d;
  if (v_shape == 1) {
    d = length(p) - 0.9;
  } else if (v_shape == 2) {
    d = sdBox(p, vec2(0.84), 0.07);
  } else if (v_shape == 3) {
    d = min(sdBox(p - vec2(-0.43, 0.0), vec2(0.43, 0.88), 0.0), length(p) - 0.88);
  } else if (v_shape == 4) {
    d = min(sdBox(p - vec2(0.43, 0.0), vec2(0.43, 0.88), 0.0), length(p) - 0.88);
  } else if (v_shape == 5) {
    d = length(abs(p) - vec2(0.46)) - 0.4;
  } else if (v_shape == 6) {
    vec2 s = vec2(0.45, 0.78);
    float a = sdArrow(vec2((p.x + 0.45) / s.x, p.y / s.y));
    float b = sdArrow(vec2((p.x - 0.45) / s.x, p.y / s.y));
    d = min(a, b) * s.x;
  } else {
    d = length(p) - 0.42;
  }
  float aa = max(fwidth(d), 1e-4);
  float cover = clamp(0.5 - d / aa, 0.0, 1.0) * v_color.a;
  if (cover <= 0.0) discard;
  outColor = vec4(v_color.rgb * cover, cover);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Shader creation failed');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${log}`);
  }
  return shader;
}

class WebGLGlyphRenderer {
  canvas;
  gl;
  program;
  vao;
  instanceBuffer;
  quadBuffer;
  uView;
  uPx;
  cssW = 1;
  cssH = 1;
  dpr = 1;
  capacityBytes = 0;

  constructor(canvas, gl) {
    this.canvas = canvas;
    this.gl = gl;
    const program = gl.createProgram();
    if (!program) throw new Error('Program creation failed');
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`Program link error: ${gl.getProgramInfoLog(program)}`);
    }
    this.program = program;
    this.uView = gl.getUniformLocation(program, 'u_view');
    this.uPx = gl.getUniformLocation(program, 'u_px');

    const vao = gl.createVertexArray();
    const quad = gl.createBuffer();
    const inst = gl.createBuffer();
    if (!vao || !quad || !inst) throw new Error('Buffer creation failed');
    this.vao = vao;
    this.quadBuffer = quad;
    this.instanceBuffer = inst;

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const stride = FLOATS_PER_GLYPH * 4;
    gl.bindBuffer(gl.ARRAY_BUFFER, inst);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 1);
  }

  resize(cssW, cssH, dpr) {
    this.cssW = cssW;
    this.cssH = cssH;
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(cssW * dpr));
    this.canvas.height = Math.max(1, Math.round(cssH * dpr));
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  draw(data, count) {
    const gl = this.gl;
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (count === 0) return;
    gl.useProgram(this.program);
    gl.uniform2f(this.uView, this.cssW, this.cssH);
    gl.uniform1f(this.uPx, 1 / this.dpr);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuffer);
    const bytes = count * FLOATS_PER_GLYPH * 4;
    if (bytes > this.capacityBytes) {
      this.capacityBytes = Math.ceil(bytes * 1.5);
      gl.bufferData(gl.ARRAY_BUFFER, this.capacityBytes, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, count * FLOATS_PER_GLYPH);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    gl.bindVertexArray(null);
  }

  dispose() {
    const gl = this.gl;
    gl.deleteBuffer(this.instanceBuffer);
    gl.deleteBuffer(this.quadBuffer);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program);
    // Rendu tout de suite : le navigateur limite le nombre de contextes ouverts, et chaque visite de l'onglet en crée un.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

// Secours sans WebGL2 : les mêmes formes en Path2D, plus lent mais identique à l'œil.
class CanvasGlyphRenderer {
  canvas;
  ctx;
  dpr = 1;
  paths = [];
  styles = new Map();

  constructor(canvas, ctx) {
    this.canvas = canvas;
    this.ctx = ctx;
    this.paths = this.buildPaths();
  }

  buildPaths() {
    const circle = new Path2D();
    circle.arc(0, 0, 0.9, 0, Math.PI * 2);
    const square = new Path2D();
    square.roundRect(-0.84, -0.84, 1.68, 1.68, 0.07);
    const dRight = new Path2D();
    dRight.moveTo(-0.86, -0.88);
    dRight.lineTo(0, -0.88);
    dRight.arc(0, 0, 0.88, -Math.PI / 2, Math.PI / 2);
    dRight.lineTo(-0.86, 0.88);
    dRight.closePath();
    const dLeft = new Path2D();
    dLeft.moveTo(0.86, -0.88);
    dLeft.lineTo(0, -0.88);
    dLeft.arc(0, 0, 0.88, -Math.PI / 2, Math.PI / 2, true);
    dLeft.lineTo(0.86, 0.88);
    dLeft.closePath();
    const quatrefoil = new Path2D();
    for (const [x, y] of [
      [-0.46, -0.46],
      [0.46, -0.46],
      [-0.46, 0.46],
      [0.46, 0.46],
    ]) {
      quatrefoil.moveTo(x + 0.4, y);
      quatrefoil.arc(x, y, 0.4, 0, Math.PI * 2);
    }
    const chevrons = new Path2D();
    for (const cx of [-0.45, 0.45]) {
      chevrons.moveTo(cx - 0.45, -0.78);
      chevrons.lineTo(cx + 0.45, 0);
      chevrons.lineTo(cx - 0.45, 0.78);
      chevrons.closePath();
    }
    const dot = new Path2D();
    dot.arc(0, 0, 0.42, 0, Math.PI * 2);
    return [dot, circle, square, dRight, dLeft, quatrefoil, chevrons, dot];
  }

  resize(cssW, cssH, dpr) {
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(cssW * dpr));
    this.canvas.height = Math.max(1, Math.round(cssH * dpr));
  }

  draw(data, count) {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    for (let i = 0; i < count; i++) {
      const o = i * FLOATS_PER_GLYPH;
      const a = data[o + 7];
      if (a <= 0.01) continue;
      const half = data[o + 2] * 0.5 * this.dpr;
      if (half <= 0) continue;
      ctx.setTransform(half, 0, 0, half, data[o] * this.dpr, data[o + 1] * this.dpr);
      ctx.globalAlpha = a;
      const key = (((data[o + 4] * 255) | 0) << 16) | (((data[o + 5] * 255) | 0) << 8) | ((data[o + 6] * 255) | 0);
      let style = this.styles.get(key);
      if (!style) {
        style = `#${key.toString(16).padStart(6, '0')}`;
        this.styles.set(key, style);
      }
      ctx.fillStyle = style;
      ctx.fill(this.paths[data[o + 3] | 0] ?? this.paths[1]);
    }
    ctx.globalAlpha = 1;
  }

  dispose() {}
}

function createGlyphRenderer(canvas) {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    premultipliedAlpha: true,
    powerPreference: 'high-performance',
  });
  if (gl) {
    try {
      return new WebGLGlyphRenderer(canvas, gl);
    } catch (error) {
      console.warn('[glyphe] WebGL2 indisponible, dessin en 2D', error);
    }
  }
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Aucun contexte de rendu disponible');
  return new CanvasGlyphRenderer(canvas, ctx);
}

export const BAND_COUNT = 64;

const SILENCE = 0.04;

// Groupes de bandes : 32-85 Hz, 85-400 Hz, 400 Hz-2,3 kHz, 2,3-16 kHz.
const LOW = [0, 10];
const LOW_MID = [10, 26];
const MID = [26, 44];
const HIGH = [44, 64];
const NOTE = [14, 44];

// Saut minimal au-dessus du passé récent d'une bande pour compter comme une attaque.
const FLOOR = { kick: 0.07, snare: 0.05, hat: 0.06, note: 0.16 };
const GAP = { kick: 0.2, snare: 0.12, hat: 0.07, note: 0.1 };
const WEIGHT = { kick: 1, snare: 0.8, hat: 0.3, note: 0.5 };
const ACTIVITY_TAU = 3;
const ACTIVITY_FULL = 3.5;

// Les bandes viennent de l'effet, qui entend le son. Ici : enveloppes, attaques (grosse caisse, caisse claire,
// charleston, note) et niveau d'agitation du morceau.
export class Analysis {
  incoming = new Float32Array(BAND_COUNT);
  loudness = 0;
  running = false;
  recent = new Float32Array(BAND_COUNT);
  novelty = new Float32Array(BAND_COUNT);
  bandMax = new Float32Array(BAND_COUNT).fill(0.4);
  levelMax = 0.3;
  noiseFloor = { kick: 0, snare: 0, hat: 0, note: 0 };
  last = { kick: -1, snare: -1, hat: -1, note: -1 };
  armed = { kick: true, snare: true, hat: true, note: true };
  activityRaw = 0;

  features = { active: false, level: 0, activity: 0, bands: new Float32Array(BAND_COUNT), events: [], onset: false, kick: false };

  ingest(bands, rms, running) {
    this.running = running;
    if (!running) return;
    this.incoming.set(bands);
    this.loudness = Math.min(1, Math.max(0, (20 * Math.log10(rms + 1e-7) + 52) / 46));
  }

  groupMean(range) {
    let sum = 0;
    for (let b = range[0]; b < range[1]; b++) sum += this.novelty[b];
    return sum / (range[1] - range[0]);
  }

  // Une seule fois par attaque : la valeur doit redescendre avant de pouvoir redéclencher.
  detect(kind, value, now, dt) {
    const floor = this.noiseFloor;
    const threshold = Math.max(FLOOR[kind], floor[kind] * 2.2);
    floor[kind] += (value - floor[kind]) * (1 - decay(dt, 1));
    if (value < threshold * 0.6) this.armed[kind] = true;
    if (!this.armed[kind] || value < threshold || now - this.last[kind] < GAP[kind]) return 0;
    this.armed[kind] = false;
    this.last[kind] = now;
    return Math.min(1, (value - threshold) / 0.15 + 0.15);
  }

  update(dt, now) {
    const f = this.features;
    f.events.length = 0;
    f.onset = false;
    f.kick = false;
    this.activityRaw *= decay(dt, ACTIVITY_TAU);

    f.active = this.running;
    if (!f.active) {
      f.level *= decay(dt, 0.4);
      f.activity = Math.min(1, this.activityRaw / ACTIVITY_FULL);
      return f;
    }

    const loud = this.loudness;
    this.levelMax = Math.max(loud, this.levelMax * decay(dt, 25), 0.18);
    const level = Math.min(1, loud / this.levelMax);
    f.level += (level - f.level) * (1 - decay(dt, 0.08));

    const follow = 1 - decay(dt, 0.07);
    for (let b = 0; b < BAND_COUNT; b++) {
      const value = this.incoming[b];
      this.novelty[b] = Math.max(0, value - this.recent[b]);
      this.recent[b] += (value - this.recent[b]) * follow;

      this.bandMax[b] = Math.max(value, this.bandMax[b] * decay(dt, 9), 0.25);
      const rel = value / this.bandMax[b];
      const shaped = Math.pow(Math.min(1, Math.max(0, (rel - 0.42) / 0.58)), 1.25) * (0.35 + 0.65 * level);
      f.bands[b] += (shaped - f.bands[b]) * (1 - decay(dt, shaped > f.bands[b] ? 0.03 : 0.12));
    }

    if (loud > SILENCE) {
      const low = this.groupMean(LOW);
      const lowMid = this.groupMean(LOW_MID);
      const mid = this.groupMean(MID);
      const high = this.groupMean(HIGH);
      let noteValue = 0;
      let noteBand = NOTE[0];
      for (let b = NOTE[0]; b < NOTE[1]; b++) {
        if (this.novelty[b] > noteValue) {
          noteValue = this.novelty[b];
          noteBand = b;
        }
      }

      const push = (kind, strength, band) => {
        if (strength <= 0) return;
        f.events.push({ kind, strength, band });
        this.activityRaw += (WEIGHT[kind] * strength) / ACTIVITY_TAU;
        f.onset = true;
        if (kind === 'kick') f.kick = true;
      };

      const kick = this.detect('kick', low, now, dt);
      push('kick', kick, 4);
      // Une caisse claire frappe bas-médiums, médiums et aigus à la fois ; le claquement d'une grosse caisse ne compte pas.
      const broad = Math.min(lowMid, mid, high * 1.2);
      const snare = this.detect('snare', kick && mid < low * 0.6 ? 0 : broad, now, dt);
      push('snare', snare, 30);
      if (!snare) {
        push('hat', this.detect('hat', high, now, dt), 54);
        push('note', this.detect('note', noteValue, now, dt), noteBand);
      }
    }
    f.activity = Math.min(1, this.activityRaw / ACTIVITY_FULL);
    return f;
  }
}

// Chaque ligne est une bande coupée en tronçons. Un tronçon qui change glisse d'un bloc : l'ancien contenu sort d'un
// côté, le nouveau entre de l'autre. Les glyphes restent à une case d'écart : rien ne se chevauche, ne fond ni ne grossit.

const S = SHAPE;
const BAG_BRIGHT = [S.circle, S.square, S.circle, S.square, S.dRight, S.quatrefoil, S.circle, S.square];
const BAG_MID = [S.circle, S.square, S.dRight, S.dLeft, S.quatrefoil, S.chevrons, S.square, S.circle];
const BAG_LOW = [S.circle, S.square, S.chevrons, S.dot, S.dRight, S.circle];
const BAG_CALM = [S.dot];
const BAG_STAR = [S.dot];
const BAG_SKYLINE = [S.square, S.square, S.square, S.square, S.circle, S.circle, S.dRight, S.quatrefoil, S.dot];
const BAG_TITLE = [S.circle, S.square, S.dRight, S.dLeft, S.quatrefoil, S.chevrons, S.circle, S.square];
const TITLE_ACCENTS = [C.red, C.blue, C.salmon, C.yellow, C.teal, C.orange, C.mint];

const NO_COLOR = 255;
const GLYPH_FILL = 0.78;
const MAX_SEG = 6;
const MIN_SEG_WIDTH = 4;
const MIN_SCENE_TIME = 7;
const MAX_SCENE_TIME = 22;
const TITLE_HOLD = 3.1;
const OUTRO_HOLD = 6;
const DPR_CAP = 1.5;
const MAX_BACKING_PIXELS = 3840 * 2160;
const SAMPLE_INTERVAL = 1 / 30;
const DITHER = 90;
const HOLE_RATE = 0.07;
const EDGE_DITHER = 0.16;
const SLIDE_TIME = [0.32, 0.011];
const KICK_TIME = [0.22, 0.006];
const SNARE_TIME = [0.2, 0.006];
const HAT_TIME = [0.16, 0.004];
const NOTE_TIME = [0.4, 0.012];
// Hors lecture, tronçons par seconde qui rejoignent leur contenu.
const IDLE_RATE = 4;
const TITLE_RATE = 3;
const SKYLINE_RATE = 2;
// Un tronçon arrêté à mi-course attend le prochain coup, ou repart seul après ce délai (secondes).
const STALL_MAX = 8;
// Part des lignes qu'une grosse caisse met en mouvement, de la plus douce à la plus forte.
const KICK_ROWS = [0.2, 0.65];

const COLOR_FLAT = new Float32Array(COLORS.flatMap((c) => [c[0], c[1], c[2]]));

const SCENE_CHOICES = [
  [
    ['calm', 1],
    ['image', 0.35],
  ],
  [
    ['image', 1],
    ['calm', 0.25],
    ['skyline', 0.2],
  ],
  [
    ['image', 1],
    ['skyline', 0.3],
  ],
  [
    ['image', 1],
    ['skyline', 0.35],
  ],
];

function easeOutQuart(x) {
  return x >= 1 ? 1 : 1 - Math.pow(1 - x, 4);
}

function decay(dt, tau) {
  return Math.exp(-dt / tau);
}

function clampByte(x) {
  return x < 0 ? 0 : x > 255 ? 255 : x | 0;
}

function pick(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function weighted(entries) {
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let roll = Math.random() * total;
  for (const [item, w] of entries) {
    roll -= w;
    if (roll <= 0) return item;
  }
  return entries[entries.length - 1][0];
}

function bagPick(bag, h) {
  return bag[Math.floor(h * bag.length) % bag.length];
}

export class Visualizer {
  canvas;
  audio;
  options;
  renderer;
  sampler = new PictureSampler();
  raf = 0;
  lastFrame = 0;
  frameCount = 0;
  needsDraw = true;
  time = 0;
  wall = 0;
  disposed = false;

  cols = 0;
  rows = 0;
  cell = 14;
  ox = 0;
  oy = 0;
  N = 0;

  // Par case : ce qui est affiché, ce qui arrive, ce que l'image demande.
  curColor = new Uint8Array(0);
  curShape = new Uint8Array(0);
  nextColor = new Uint8Array(0);
  nextShape = new Uint8Array(0);
  target = new Uint8Array(0);
  lumClass = new Uint8Array(0);
  hashA = new Float32Array(0);
  hashB = new Float32Array(0);
  hashC = new Float32Array(0);
  titleMask = new Uint8Array(0);

  // Par tronçon.
  segCount = new Uint8Array(0);
  segEdge = new Int16Array(0);
  segOff = new Float32Array(0);
  segGoal = new Float32Array(0);
  segDir = new Int8Array(0);
  segArmed = new Uint8Array(0);
  segStart = new Float32Array(0);
  segDur = new Float32Array(0);
  segFrom = new Float32Array(0);
  segStill = new Float32Array(0);
  segK = new Uint8Array(0);
  rowRest = new Float32Array(0);
  rowHeat = new Float32Array(0);

  buildingOf = new Int16Array(0);
  buildingBand = [];
  buildingTone = [];
  buildingHeight = new Float32Array(0);

  data = new Float32Array(0);

  mode = 'idle';
  scene = 'calm';
  sceneClass = 0;
  sceneSince = 0;
  transitionUntil = 0;
  palette = paletteById('prism');
  lut = paletteLut(this.palette);
  intensity = 0;
  levelSmooth = 0;
  energy = 0;
  threshold = 0.4;
  paused = true;
  titleBlocks = [];
  titlePlayed = 0;
  titleLeaving = false;
  litFraction = 1;
  emptyFor = 0;

  cover = null;
  coverToken = 0;
  coverFresh = false;
  seed = 1;
  procedural = new Map();
  view = null;
  viewCount = 0;
  sampleAt = -1;

  constructor(canvas, audio, options) {
    this.canvas = canvas;
    this.audio = audio;
    this.options = options;
    this.renderer = createGlyphRenderer(canvas);
    this.resize();
  }

  start() {
    const loop = (now) => {
      if (this.disposed) return;
      if (!document.hidden && now - this.lastFrame >= 32) this.frame(now);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.renderer.dispose();
  }

  setPaused(paused) {
    this.paused = paused;
    this.needsDraw = true;
  }

  async setCover(url) {
    const token = ++this.coverToken;
    this.cover = null;
    this.coverFresh = false;
    if (!url) return;
    const picture = await loadPicture(url);
    if (token !== this.coverToken || !picture) return;
    this.cover = picture;
    this.coverFresh = true;
  }

  showTrack(title, artist) {
    this.seed = hashString(`${artist ?? ''}|${title}`);
    this.view = null;
    this.mode = 'title';
    this.titleBlocks = artist ? [artist, title] : [title];
    this.titlePlayed = 0;
    this.titleLeaving = false;
    this.buildTitleMask();
    this.updateTargets(0, null);
    this.slideEverything(-1);
  }

  resize() {
    const W = Math.max(1, this.canvas.clientWidth);
    const H = Math.max(1, this.canvas.clientHeight);
    const dpr = Math.max(0.75, Math.min(window.devicePixelRatio || 1, DPR_CAP, Math.sqrt(MAX_BACKING_PIXELS / (W * H))));
    this.renderer.resize(W, H, dpr);
    this.needsDraw = true;

    const cell = Math.min(18, Math.max(9, W / 104));
    const cols = Math.max(8, Math.floor(W / cell));
    const rows = Math.max(6, Math.floor(H / cell));
    this.cell = cell;
    this.ox = (W - cols * cell) / 2;
    this.oy = (H - rows * cell) / 2;

    if (cols !== this.cols || rows !== this.rows) {
      this.cols = cols;
      this.rows = rows;
      this.allocate();
      this.sampleAt = -1;
      if (this.mode === 'title') this.buildTitleMask();
      this.settle();
    }
  }

  // Après un changement de taille, la grille neuve est remplie d'un coup : sinon elle reste noire jusqu'au prochain son.
  settle() {
    this.updateTargets(0, null);
    for (let i = 0; i < this.N; i++) {
      this.curColor[i] = this.target[i];
      this.curShape[i] = this.target[i] === NO_COLOR ? 0 : this.shapeFor(i);
    }
  }

  allocate() {
    const { cols, rows } = this;
    const N = cols * rows;
    this.N = N;
    this.curColor = new Uint8Array(N).fill(NO_COLOR);
    this.curShape = new Uint8Array(N);
    this.nextColor = new Uint8Array(N).fill(NO_COLOR);
    this.nextShape = new Uint8Array(N);
    this.target = new Uint8Array(N).fill(NO_COLOR);
    this.lumClass = new Uint8Array(N);
    this.hashA = Float32Array.from({ length: N }, () => Math.random());
    this.hashB = Float32Array.from({ length: N }, () => Math.random());
    this.hashC = Float32Array.from({ length: N }, () => Math.random());
    this.titleMask = new Uint8Array(N);

    const slots = rows * MAX_SEG;
    this.segCount = new Uint8Array(rows);
    this.segEdge = new Int16Array(slots);
    this.segOff = new Float32Array(slots);
    this.segGoal = new Float32Array(slots);
    this.segDir = new Int8Array(slots).fill(-1);
    this.segArmed = new Uint8Array(slots);
    this.segStart = new Float32Array(slots);
    this.segDur = new Float32Array(slots).fill(0.4);
    this.segFrom = new Float32Array(slots);
    this.segStill = new Float32Array(slots);
    this.segK = new Uint8Array(slots).fill(1);
    this.rowRest = new Float32Array(rows);
    this.rowHeat = new Float32Array(rows);
    for (let r = 0; r < rows; r++) this.splitRow(r);

    this.buildingOf = new Int16Array(cols).fill(-1);
    this.buildingBand = [];
    this.buildingTone = [];
    let c = 0;
    while (c < cols) {
      const width = 2 + Math.floor(Math.random() * 4);
      const id = this.buildingBand.length;
      for (let k = 0; k < width && c + k < cols; k++) this.buildingOf[c + k] = id;
      const center = (c + width / 2) / cols;
      this.buildingBand.push(Math.min(BAND_COUNT - 1, Math.floor(Math.pow(center, 1.15) * BAND_COUNT * 0.92)));
      this.buildingTone.push(Math.random());
      c += width + (Math.random() < 0.55 ? 1 : 0);
    }
    this.buildingHeight = new Float32Array(this.buildingBand.length);

    this.data = new Float32Array((N + rows * MAX_SEG * 3 + 64) * FLOATS_PER_GLYPH);
  }

  buildTitleMask() {
    this.titleMask.fill(0);
    for (const { c, r } of layoutTextGrid(this.titleBlocks, this.cols, this.rows)) this.titleMask[r * this.cols + c] = 1;
  }

  splitRow(r) {
    const cols = this.cols;
    const maxSegs = Math.min(MAX_SEG, Math.max(1, Math.floor(cols / (MIN_SEG_WIDTH * 2))));
    const count = 1 + Math.floor(Math.random() * maxSegs);
    const cuts = new Set();
    for (let tries = 0; cuts.size < count - 1 && tries < 40; tries++) {
      const cut = MIN_SEG_WIDTH + Math.floor(Math.random() * (cols - MIN_SEG_WIDTH * 2));
      let ok = true;
      for (const other of cuts) if (Math.abs(other - cut) < MIN_SEG_WIDTH) ok = false;
      if (ok) cuts.add(cut);
    }
    const edges = [0, ...[...cuts].sort((a, b) => a - b)];
    const base = r * MAX_SEG;
    this.segCount[r] = edges.length;
    for (let s = 0; s < edges.length; s++) {
      const j = base + s;
      this.segEdge[j] = edges[s];
      this.segOff[j] = 0;
      this.segGoal[j] = 0;
      this.segArmed[j] = 0;
      this.segStill[j] = 0;
      this.segK[j] = 1;
    }
    this.rowRest[r] = 0;
  }

  segWidth(r, s) {
    const base = r * MAX_SEG;
    const end = s + 1 < this.segCount[r] ? this.segEdge[base + s + 1] : this.cols;
    return end - this.segEdge[base + s];
  }

  shapeFor(i) {
    const h = this.hashB[i];
    if (this.mode === 'title') return bagPick(BAG_TITLE, (h * 5.3) % 1);
    if (this.scene === 'image') {
      const cls = this.lumClass[i];
      return bagPick(cls === 2 ? BAG_BRIGHT : cls === 1 ? BAG_MID : BAG_LOW, h);
    }
    if (this.scene === 'skyline') return bagPick(this.lumClass[i] === 3 ? BAG_STAR : BAG_SKYLINE, h);
    return bagPick(this.lumClass[i] === 1 ? BAG_MID : BAG_CALM, (h * 7.13) % 1);
  }

  // Lance un tronçon vers son contenu demandé. dir -1 : vers la gauche, 1 : vers la droite. `portion` < 1 l'arrête à mi-course.
  slide(r, s, dir, timing, delay = 0, portion = 1) {
    const j = r * MAX_SEG + s;
    const w = this.segWidth(r, s);
    if (w <= 0) return;
    const reduced = this.options.reducedMotion;
    if (this.segArmed[j]) {
      const goal = Math.min(w, Math.max(this.segGoal[j], Math.round(this.segOff[j] + Math.max(1, portion * w))));
      if (goal === this.segGoal[j] && this.time < this.segStart[j] + this.segDur[j]) return;
      this.segFrom[j] = this.segOff[j];
      this.segGoal[j] = goal;
      this.segStart[j] = Math.max(this.time, this.segStart[j]);
      this.segDur[j] = reduced ? 0.001 : timing[0] + timing[1] * (goal - this.segOff[j]);
      return;
    }
    const row = r * this.cols;
    const from = this.segEdge[j];
    for (let c = from; c < from + w; c++) {
      const i = row + c;
      const t = this.target[i];
      this.nextColor[i] = t;
      this.nextShape[i] = t === NO_COLOR ? 0 : this.shapeFor(i);
    }
    this.segArmed[j] = 1;
    this.segDir[j] = dir;
    this.segOff[j] = 0;
    this.segFrom[j] = 0;
    this.segGoal[j] = portion >= 1 ? w : Math.max(1, Math.round(portion * w));
    this.segStart[j] = this.time + (reduced ? 0 : delay);
    this.segDur[j] = reduced ? 0.001 : timing[0] + timing[1] * this.segGoal[j];
    this.segStill[j] = 0;
  }

  commit(r, s) {
    const j = r * MAX_SEG + s;
    const w = this.segWidth(r, s);
    const row = r * this.cols;
    const from = this.segEdge[j];
    for (let c = from; c < from + w; c++) {
      this.curColor[row + c] = this.nextColor[row + c];
      this.curShape[row + c] = this.nextShape[row + c];
    }
    this.segArmed[j] = 0;
    this.segOff[j] = 0;
    this.segGoal[j] = 0;
    this.segK[j] = 1;
  }

  slideEverything(dir) {
    for (let r = 0; r < this.rows; r++) {
      for (let s = 0; s < this.segCount[r]; s++) {
        this.slide(r, s, dir, SLIDE_TIME, Math.random() * 0.45, 1);
      }
    }
    this.transitionUntil = this.time + 1.6;
  }

  setPalette(palette) {
    if (palette === this.palette) return;
    this.palette = palette;
    this.lut = paletteLut(palette);
  }

  enterScene(scene, cls, palette) {
    this.scene = scene;
    this.sceneClass = cls;
    this.sceneSince = this.time;
    if (palette) this.setPalette(palette);
    this.sampleAt = -1;
    this.threshold = 0.4;
    this.updateTargets(0, null);
    this.slideEverything(-1);
  }

  classOf(intensity) {
    return intensity < 0.2 ? 0 : intensity < 0.44 ? 1 : intensity < 0.68 ? 2 : 3;
  }

  nextSection(force = false, preferCover = false) {
    const cls = this.classOf(this.intensity);
    const options = SCENE_CHOICES[cls].filter(([id]) => force || id === 'image' || id !== this.scene);
    const scene = preferCover ? 'image' : weighted(options.length ? options : SCENE_CHOICES[cls]);
    let palette;
    if (scene === 'image') {
      this.view = this.nextView(preferCover);
      palette = Math.random() < 0.55 ? paletteById('prism') : pick(PALETTES.filter((p) => p.id !== 'ash' && p !== this.palette));
    } else if (scene === 'calm') {
      palette = Math.random() < 0.5 ? paletteById('ash') : paletteById('prism');
    } else {
      palette = pick(PALETTES.filter((p) => p.id !== 'ash' && p !== this.palette));
    }
    this.enterScene(scene, cls, palette);
  }

  proceduralPicture(kind) {
    const key = `${kind}-${this.seed}`;
    let picture = this.procedural.get(key);
    if (!picture) {
      picture = proceduralPicture(kind, this.seed + PICTURE_KINDS.indexOf(kind) * 7919);
      if (this.procedural.size > 12) this.procedural.clear();
      this.procedural.set(key, picture);
    }
    return picture;
  }

  nextView(preferCover) {
    this.viewCount++;
    const useCover = this.cover && (preferCover || Math.random() < 0.72);
    const picture = useCover && this.cover ? this.cover : this.proceduralPicture(PICTURE_KINDS[(this.seed + this.viewCount) % PICTURE_KINDS.length]);
    const zoom = useCover
      ? weighted([
          [1, 4],
          [1.25, 2],
          [1.5, 1],
        ])
      : weighted([
          [1, 3],
          [1.2, 2],
          [1.4, 1],
        ]);
    const spread = 1 - 1 / zoom;
    return {
      picture,
      camera: {
        cx: 0.5 + (Math.random() - 0.5) * spread * 0.6,
        cy: 0.5 + (Math.random() - 0.5) * spread * 0.6,
        zoom,
      },
      drift: {
        x: (Math.random() < 0.5 ? -1 : 1) * (0.008 + Math.random() * 0.014),
        y: (Math.random() - 0.5) * 0.012,
        zoom: (Math.random() < 0.5 ? -1 : 1) * (0.01 + Math.random() * 0.015),
      },
    };
  }

  frame(now) {
    this.frameCount++;
    const quietIdle = this.mode === 'idle';
    if (quietIdle && (this.frameCount & 1) === 1 && !this.needsDraw) return;

    const dt = this.lastFrame ? Math.min(0.05, Math.max(0, (now - this.lastFrame) / 1000)) : 1 / 60;
    this.lastFrame = now;
    this.wall += dt;

    const f = this.audio.update(dt, this.wall);
    const frozen = this.paused && this.mode === 'play';

    // En pause, la dernière image reste à l'écran.
    if (frozen && !this.needsDraw) return;
    this.needsDraw = false;

    if (!frozen) {
      this.time += dt;
      this.updateDirector(dt, f);
      this.updateTitle(dt);
      this.updateTargets(dt, f);
      this.updateTriggers(dt, f);
      this.updateSegments(dt);
    }
    this.emit();
  }

  updateDirector(dt, f) {
    this.energy = f.activity;
    const drive = 0.35 * f.level + 0.65 * f.activity;
    this.intensity += (drive - this.intensity) * (1 - decay(dt, 1.6));
    this.levelSmooth += (f.level - this.levelSmooth) * (1 - decay(dt, 0.5));

    if (this.mode !== 'play' || !f.active) return;
    const beat = f.kick || f.onset;

    if (this.coverFresh && beat) {
      this.coverFresh = false;
      this.nextSection(true, true);
      return;
    }

    const settling = this.time < this.transitionUntil;
    this.emptyFor = this.scene !== 'calm' && !settling && this.litFraction < 0.01 ? this.emptyFor + dt : 0;
    if (this.emptyFor > 1.5) {
      this.emptyFor = 0;
      this.nextSection(true);
      return;
    }

    const age = this.time - this.sceneSince;
    const cls = this.classOf(this.intensity);
    // Une musique calme garde la même image plus longtemps.
    const maxAge = MAX_SCENE_TIME * (1.8 - 0.8 * this.energy);
    const wantsChange = (age > MIN_SCENE_TIME && cls !== this.sceneClass) || age > maxAge;
    if (wantsChange && (beat || age > maxAge + 6)) this.nextSection();
  }

  updateTitle(dt) {
    if (this.mode === 'title') {
      if (!this.paused) this.titlePlayed += dt;
      if (this.titlePlayed > TITLE_HOLD && !this.titleLeaving) {
        this.titleLeaving = true;
        this.mode = 'play';
        this.intensity = Math.max(this.intensity, this.levelSmooth);
        this.coverFresh = false;
        this.nextSection(true, Boolean(this.cover));
      }
    }
  }

  updateTargets(dt, f) {
    if (this.mode === 'title') this.targetsTitle();
    else if (this.scene === 'image') this.targetsImage();
    else if (this.scene === 'skyline') this.targetsSkyline(dt, f);
    else this.targetsCalm();
  }

  targetsTitle() {
    const { N, target, titleMask, hashB } = this;
    let lit = 0;
    for (let i = 0; i < N; i++) {
      if (titleMask[i]) {
        target[i] = hashB[i] < 0.18 ? TITLE_ACCENTS[Math.floor(hashB[i] * 100) % TITLE_ACCENTS.length] : C.paper;
        lit++;
      } else {
        target[i] = NO_COLOR;
      }
    }
    this.litFraction = lit / Math.max(1, N);
  }

  targetsImage() {
    const view = this.view ?? (this.view = this.nextView(false));
    if (this.sampleAt >= 0 && this.time - this.sampleAt < SAMPLE_INTERVAL) return;
    const elapsed = this.sampleAt < 0 ? 0 : this.time - this.sampleAt;
    this.sampleAt = this.time;

    const cam = view.camera;
    const driftScale = (0.15 + 0.85 * this.energy) * elapsed;
    cam.cx += view.drift.x * driftScale;
    cam.cy += view.drift.y * driftScale;
    cam.zoom = Math.max(1, cam.zoom + view.drift.zoom * driftScale);
    // La dérive reste près du centre pour que le sujet ne sorte pas du cadre.
    const span = 0.18 / cam.zoom;
    if ((cam.cx < 0.5 - span && view.drift.x < 0) || (cam.cx > 0.5 + span && view.drift.x > 0)) view.drift.x = -view.drift.x;
    if ((cam.cy < 0.5 - span && view.drift.y < 0) || (cam.cy > 0.5 + span && view.drift.y > 0)) view.drift.y = -view.drift.y;
    if ((cam.zoom > 1.7 && view.drift.zoom > 0) || (cam.zoom <= 1 && view.drift.zoom < 0)) view.drift.zoom = -view.drift.zoom;

    const pixels = this.sampler.sample(view.picture, cam, this.cols, this.rows);
    if (!pixels) return;

    const { N, target, lumClass, hashA, hashB, hashC, lut } = this;
    const invert = view.picture.invert;
    const ramp = this.palette.ramp;
    const thr = this.threshold;
    let lit = 0;
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      const r = pixels[o];
      const g = pixels[o + 1];
      const b = pixels[o + 2];
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      const key = invert ? 1 - lum : lum;
      if (key > thr + (hashA[i] - 0.5) * EDGE_DITHER && (hashC[i] * 13.7) % 1 > HOLE_RATE) {
        const rel = (key - thr) / Math.max(0.05, 1 - thr);
        lumClass[i] = rel > 0.5 ? 2 : rel > 0.18 ? 1 : 0;
        if (invert) {
          target[i] = ramp[Math.min(ramp.length - 1, Math.floor(rel * ramp.length))];
        } else {
          // Tramage : les aplats se brisent en couleurs voisines de la palette.
          const jr = (hashB[i] - 0.5) * DITHER;
          const jg = (((hashB[i] * 7.31) % 1) - 0.5) * DITHER;
          const jb = (((hashC[i] * 3.17) % 1) - 0.5) * DITHER;
          target[i] = lut[lutIndex(clampByte(r + jr), clampByte(g + jg), clampByte(b + jb))];
        }
        lit++;
      } else {
        target[i] = NO_COLOR;
      }
    }
    this.litFraction = lit / Math.max(1, N);
    const density = 0.12 + 0.36 * this.levelSmooth;
    this.threshold = Math.min(0.92, Math.max(0.06, thr + (this.litFraction - density) * Math.min(1, elapsed * 2.5)));
  }

  targetsSkyline(dt, f) {
    const { cols, rows, target, lumClass, hashA, hashC } = this;
    const ramp = this.palette.ramp;
    if (f) {
      for (let b = 0; b < this.buildingHeight.length; b++) {
        const goal = Math.pow(f.bands[this.buildingBand[b]], 1.2) * rows * 0.72 + 1;
        const h = this.buildingHeight[b];
        this.buildingHeight[b] = h + (goal - h) * (1 - decay(dt, goal > h ? 0.05 : 0.35));
      }
    }
    let lit = 0;
    for (let r = 0; r < rows; r++) {
      const fromBottom = rows - 1 - r;
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const b = this.buildingOf[c];
        lumClass[i] = 0;
        let t = NO_COLOR;
        if (b >= 0 && fromBottom < this.buildingHeight[b]) {
          if (hashC[i] > 0.12) {
            const tone = Math.floor(this.buildingTone[b] * ramp.length);
            t = ramp[Math.min(ramp.length - 1, (r + b) % 3 === 0 ? tone + 2 : tone)];
          }
        } else if (hashA[i] < 0.012) {
          t = C.paper;
          lumClass[i] = 3;
        }
        target[i] = t;
        if (t !== NO_COLOR) lit++;
      }
    }
    this.litFraction = lit / Math.max(1, this.N);
  }

  targetsCalm() {
    const { cols, rows, target, lumClass, hashA, hashB, hashC } = this;
    const ramp = this.palette.ramp;
    const quiet = this.mode !== 'play';
    const light = quiet ? C.stone : ramp[ramp.length - 1];
    const softLight = quiet ? C.slate : (ramp[ramp.length - 2] ?? light);
    let lit = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const h = hashB[i];
        let t = NO_COLOR;
        if ((c & 1) === 0 && (r & 1) === 0 && hashA[i] < 0.92) {
          if (h < 0.62 || (quiet && h < 0.9)) t = hashC[i] < 0.45 ? light : softLight;
          else t = ramp[Math.floor(((h - 0.62) / 0.38) * ramp.length) % ramp.length];
        }
        target[i] = t;
        lumClass[i] = 0;
        if (t !== NO_COLOR) lit++;
      }
    }
    this.litFraction = lit / Math.max(1, this.N);
  }

  segmentDiffers(r, s) {
    const j = r * MAX_SEG + s;
    const row = r * this.cols;
    const from = this.segEdge[j];
    const to = from + this.segWidth(r, s);
    for (let c = from; c < to; c++) if (this.target[row + c] !== this.curColor[row + c]) return true;
    return false;
  }

  pickRow(preferHot) {
    if (preferHot && Math.random() < 0.6) {
      for (let tries = 0; tries < 12; tries++) {
        const r = Math.floor(Math.random() * this.rows);
        if (this.rowHeat[r] > 0.2) return r;
      }
    }
    return Math.floor(Math.random() * this.rows);
  }

  paced(timing) {
    const pace = 1.6 - 0.8 * this.energy;
    return [timing[0] * pace, timing[1] * pace];
  }

  isStalled(j) {
    return this.segArmed[j] === 1 && this.segOff[j] === this.segGoal[j] && this.time >= this.segStart[j];
  }

  // Fait glisser jusqu'à `count` tronçons d'une ligne, d'abord ceux dont l'image a changé.
  slideRow(r, count, dir, timing, portion = 1) {
    const base = r * MAX_SEG;
    const segs = this.segCount[r];
    const order = Array.from({ length: segs }, (_, s) => s).sort(() => Math.random() - 0.5);
    order.sort((a, b) => Number(this.segmentDiffers(r, b)) - Number(this.segmentDiffers(r, a)));
    let done = 0;
    for (const s of order) {
      if (done >= count) break;
      const j = base + s;
      if (this.segArmed[j] && !this.isStalled(j)) continue;
      this.slide(r, s, this.segArmed[j] ? this.segDir[j] : dir, timing, 0, portion);
      done++;
    }
    if (done) this.rowHeat[r] = 1;
  }

  slideBlock(r0, h, c0, c1, dir, timing, portion) {
    for (let r = r0; r < Math.min(this.rows, r0 + h); r++) {
      const base = r * MAX_SEG;
      for (let s = 0; s < this.segCount[r]; s++) {
        const j = base + s;
        const from = this.segEdge[j];
        const to = from + this.segWidth(r, s);
        if (to < c0 || from > c1) continue;
        if (this.segArmed[j] && !this.isStalled(j)) continue;
        this.slide(r, s, this.segArmed[j] ? this.segDir[j] : dir, timing, 0, portion);
      }
      this.rowHeat[r] = 1;
    }
  }

  resumeStalled(count, timing) {
    for (let k = 0, tries = 0; k < count && tries < count * 20; tries++) {
      const r = Math.floor(Math.random() * this.rows);
      const s = Math.floor(Math.random() * this.segCount[r]);
      const j = r * MAX_SEG + s;
      if (!this.isStalled(j)) continue;
      this.slide(r, s, this.segDir[j], timing, 0, 1);
      k++;
    }
  }

  react(event) {
    const { rows, cols } = this;
    const strength = event.strength;
    const dir = Math.random() < 0.5 ? -1 : 1;
    if (this.scene === 'calm') {
      if (event.kind === 'note' || event.kind === 'hat') this.slideRow(this.pickRow(false), 1, -1, this.paced(NOTE_TIME));
      return;
    }
    switch (event.kind) {
      case 'kick': {
        const share = KICK_ROWS[0] + (KICK_ROWS[1] - KICK_ROWS[0]) * strength;
        const base = this.paced(KICK_TIME);
        const rowDir = Math.random() < 0.8 ? -1 : 1;
        for (let r = 0; r < rows; r++) {
          if (Math.random() > share) continue;
          const speed = 0.6 + Math.random() * 1.1;
          const portion = strength > 0.55 || Math.random() < 0.6 ? 1 : 0.35 + Math.random() * 0.4;
          this.slideRow(r, 1 + Math.floor(Math.random() * 2), Math.random() < 0.85 ? rowDir : -rowDir, [base[0] * speed, base[1] * speed], portion);
        }
        this.resumeStalled(2 + Math.round(4 * strength), base);
        break;
      }
      case 'snare': {
        const h = 1 + Math.floor(Math.random() * (2 + 4 * strength));
        const c0 = Math.floor(Math.random() * cols);
        this.slideBlock(this.pickRow(true), h, c0, c0 + 15 + Math.floor(Math.random() * 35), dir, this.paced(SNARE_TIME), 1);
        this.resumeStalled(1 + Math.round(2 * strength), this.paced(SNARE_TIME));
        break;
      }
      case 'hat':
        for (let k = 0; k < 1 + Math.floor(this.energy * 2.5); k++) this.slideRow(this.pickRow(true), 1, dir, this.paced(HAT_TIME));
        break;
      case 'note': {
        // La hauteur de la note choisit la ligne : les aigus bougent le haut de l'image.
        const t = (event.band - NOTE[0]) / (NOTE[1] - NOTE[0]);
        const center = Math.round((1 - Math.min(1, Math.max(0, t))) * (rows - 1));
        const h = 1 + Math.round(strength * 2);
        for (let r = Math.max(0, center - h); r <= Math.min(rows - 1, center + h); r++) {
          this.slideRow(r, 1, -1, this.paced(NOTE_TIME));
        }
        break;
      }
    }
  }

  updateTriggers(dt, f) {
    const { rows } = this;
    const playing = this.mode === 'play' && f.active;
    const idle = this.mode === 'idle';
    const titled = this.mode === 'title';
    // Pendant la lecture, seul le son fait bouger les tronçons.
    const followRate = idle ? IDLE_RATE : titled ? TITLE_RATE : this.scene === 'skyline' && playing ? SKYLINE_RATE : 0;
    const followChance = 1 - Math.exp(-followRate * dt);
    const loopChance = idle ? 1 - Math.exp(-0.015 * dt) : 0;
    const heatDecay = decay(dt, 3);

    for (let r = 0; r < rows; r++) {
      this.rowHeat[r] *= heatDecay;
      const base = r * MAX_SEG;
      let rowAtRest = true;
      for (let s = 0; s < this.segCount[r]; s++) {
        const j = base + s;
        if (this.segArmed[j]) {
          rowAtRest = false;
          if (this.isStalled(j)) {
            this.segStill[j] += dt;
            if (this.segStill[j] > STALL_MAX) this.slide(r, s, this.segDir[j], this.paced(SLIDE_TIME), 0, 1);
          }
          continue;
        }
        if (followRate === 0 && loopChance === 0) continue;
        const roll = Math.random();
        const dir = Math.random() < 0.8 ? -1 : 1;
        if (roll < followChance && this.segmentDiffers(r, s)) this.slide(r, s, dir, SLIDE_TIME);
        else if (roll > 1 - loopChance) this.slide(r, s, dir, SLIDE_TIME);
      }
      this.rowRest[r] = rowAtRest ? this.rowRest[r] + dt : 0;
      // Une ligne au repos est redécoupée : les tronçons ne se répètent pas.
      if (rowAtRest && this.rowRest[r] > 3 && Math.random() < dt * 0.2) this.splitRow(r);
    }

    if (playing && !this.options.reducedMotion) for (const event of f.events) this.react(event);
  }

  updateSegments(dt) {
    const { rows } = this;
    for (let r = 0; r < rows; r++) {
      const base = r * MAX_SEG;
      for (let s = 0; s < this.segCount[r]; s++) {
        const j = base + s;
        if (!this.segArmed[j] || this.time < this.segStart[j]) {
          this.segK[j] = 1;
          continue;
        }
        const before = this.segOff[j];
        const p = (this.time - this.segStart[j]) / this.segDur[j];
        const off = p >= 1 ? this.segGoal[j] : this.segFrom[j] + (this.segGoal[j] - this.segFrom[j]) * easeOutQuart(p);
        this.segOff[j] = off;
        const speed = Math.abs(off - before) / Math.max(dt, 1e-3);
        this.segK[j] = speed > 2 ? 1 + Math.min(7, Math.floor(speed * 0.06)) : 1;
        if (off !== before) this.segStill[j] = 0;
        if (off >= this.segWidth(r, s)) {
          this.commit(r, s);
          if (this.time < this.transitionUntil && this.segmentDiffers(r, s)) {
            this.slide(r, s, -1, SLIDE_TIME);
          }
        }
      }
    }
  }

  emit() {
    const { cols, rows, cell, ox, oy, data, curColor, curShape, nextColor, nextShape } = this;
    // Taille et opacité ne varient jamais.
    const size = cell * GLYPH_FILL;
    const capacity = data.length / FLOATS_PER_GLYPH;
    let n = 0;

    const push = (x, y, color, shape) => {
      if (n >= capacity) return;
      const o = n * FLOATS_PER_GLYPH;
      const ci = color * 3;
      data[o] = ox + (x + 0.5) * cell;
      data[o + 1] = y;
      data[o + 2] = size;
      data[o + 3] = shape;
      data[o + 4] = COLOR_FLAT[ci];
      data[o + 5] = COLOR_FLAT[ci + 1];
      data[o + 6] = COLOR_FLAT[ci + 2];
      data[o + 7] = 1;
      n++;
    };

    for (let r = 0; r < rows; r++) {
      const y = oy + (r + 0.5) * cell;
      const row = r * cols;
      const base = r * MAX_SEG;
      const segs = this.segCount[r];
      for (let sg = 0; sg < segs; sg++) {
        const j = base + sg;
        const a = this.segEdge[j];
        const w = (sg + 1 < segs ? this.segEdge[j + 1] : cols) - a;
        const s = this.segOff[j];
        if (!this.segArmed[j] || s === 0) {
          for (let c = a; c < a + w; c++) {
            const color = curColor[row + c];
            if (color !== NO_COLOR) push(c, y, color, curShape[row + c]);
          }
          continue;
        }
        // Un glyphe n'est dessiné qu'à une case au moins des tronçons voisins ; aux bords de l'écran il peut sortir.
        const lo = a === 0 ? -0.999 : a;
        const hi = a + w === cols ? cols - 0.001 : a + w - 1;
        const k = this.segK[j];
        const leftward = this.segDir[j] < 0;
        const shift = leftward ? -s : s - w;
        const uStart = Math.max(0, Math.ceil(lo - a - shift - 1e-6));
        const uEnd = Math.min(2 * w - 1, Math.floor(hi - a - shift + 1e-6));
        for (let u = uStart; u <= uEnd; u++) {
          // Traînée : quand un tronçon file, des groupes de k cases répètent leur glyphe de tête.
          let su = u;
          if (k > 1) {
            const q = leftward ? u - (u % k) : Math.min(2 * w - 1, u - (u % k) + k - 1);
            if (q < w === u < w) su = q;
          }
          const firstHalf = su < w;
          const fromCurrent = leftward ? firstHalf : !firstHalf;
          const i = row + a + (firstHalf ? su : su - w);
          const color = fromCurrent ? curColor[i] : nextColor[i];
          if (color === NO_COLOR) continue;
          push(a + u + shift, y, color, fromCurrent ? curShape[i] : nextShape[i]);
        }
      }
    }

    this.renderer.draw(data, n);
  }
}
