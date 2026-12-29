// Deux fonds au choix : la pochette elle-même, plus ou moins floutée et en mouvement, ou des bulles aux couleurs du titre.
const DEFAULTS = { mode: 'pochette', intensity: 0.35, speed: 1, blur: 40 };
const MODES = [['pochette', 'Pochette'], ['bulles', 'Bulles']];
// Change quand un réglage enregistré doit être repris : jusqu'à la 1.2, « Bulles » était enregistré sans avoir été choisi.
const PREFS_VERSION = 2;
// Taille des pochettes de Spotify. Elle est peinte une fois par titre, puis seulement tournée par la carte graphique.
const COVER_PIXELS = 640;
// Une image floue n'a plus de détail à montrer : la moitié suffit, pour quatre fois moins de calcul.
const COVER_PIXELS_BLURRED = 320;
const BLURRED_FROM_RADIUS = 3;
const COVER_SCREEN_SHARE = 1.3;
const COVER_SATURATION = 1.3;
// Écran de référence pour convertir le flou réglé (en pixels d'écran) en pixels de la petite toile des bulles.
const SCREEN_REFERENCE = 2000;
// Les bulles : une toile de 96 × 60 agrandie par l'écran, repeinte 10 fois par seconde au plus.
const BUBBLES_WIDTH = 96;
const BUBBLES_HEIGHT = 60;
const BUBBLES_FRAME_MS = 100;
const BLUR_PASSES = 3;
// Chaque bulle : centre, rayons et course (en part de la toile), période en secondes, teinte (mélange avec le blanc, le noir ou le fond).
const SHAPES = [
  { x: 0.16, y: 0.1, rx: 0.32, ry: 0.42, dx: 0.18, dy: 0.16, period: 38, tint: ['accent', 1] },
  { x: 0.82, y: 0.45, rx: 0.25, ry: 0.37, dx: -0.16, dy: 0.22, period: 46, tint: ['black', 0.55] },
  { x: 0.42, y: 0.92, rx: 0.22, ry: 0.27, dx: 0.1, dy: -0.26, period: 52, tint: ['white', 0.65] },
  { x: 0.72, y: 0.78, rx: 0.15, ry: 0.22, dx: 0.18, dy: 0.16, period: 30, tint: ['bg', 0.4], reverse: true },
];

// Le flou est calculé ici : WebKit ignore `context.filter`, et un filtre CSS sur une image tournante coûte cher à chaque image.
// Trois moyennes glissantes de suite donnent un flou gaussien, au même prix quel que soit son rayon.
function blurPixels(image, radius) {
  const { data, width, height } = image;
  const size = Math.round(Math.sqrt((12 * radius * radius) / BLUR_PASSES + 1));
  const reach = Math.max(0, Math.floor(size / 2));
  if (!reach) return;
  const count = width * height * 4;
  let from = new Float32Array(count);
  let to = new Float32Array(count);
  // Couleurs pondérées par l'opacité, sinon le vide autour des bulles les noircit.
  for (let at = 0; at < count; at += 4) {
    const alpha = data[at + 3] / 255;
    from[at] = data[at] * alpha;
    from[at + 1] = data[at + 1] * alpha;
    from[at + 2] = data[at + 2] * alpha;
    from[at + 3] = data[at + 3];
  }
  const slide = (lines, length, lineStep, step) => {
    const last = length - 1;
    const share = 1 / (reach * 2 + 1);
    for (let line = 0; line < lines; line += 1) {
      for (let channel = 0; channel < 4; channel += 1) {
        const start = line * lineStep + channel;
        let sum = 0;
        for (let offset = -reach; offset <= reach; offset += 1) sum += from[start + Math.min(last, Math.max(0, offset)) * step];
        for (let index = 0; index < length; index += 1) {
          to[start + index * step] = sum * share;
          sum += from[start + Math.min(last, index + reach + 1) * step] - from[start + Math.max(0, index - reach) * step];
        }
      }
    }
    [from, to] = [to, from];
  };
  for (let pass = 0; pass < BLUR_PASSES; pass += 1) {
    slide(height, width, width * 4, 4);
    slide(width, height, 4, width * 4);
  }
  for (let at = 0; at < count; at += 4) {
    const alpha = from[at + 3] / 255;
    data[at] = alpha ? from[at] / alpha : 0;
    data[at + 1] = alpha ? from[at + 1] / alpha : 0;
    data[at + 2] = alpha ? from[at + 2] / alpha : 0;
    data[at + 3] = from[at + 3];
  }
}

function saturate({ data }, amount) {
  for (let at = 0; at < data.length; at += 4) {
    const grey = data[at] * 0.213 + data[at + 1] * 0.715 + data[at + 2] * 0.072;
    for (let channel = 0; channel < 3; channel += 1) data[at + channel] = grey + (data[at + channel] - grey) * amount;
  }
}

export function activate(spotirust) {
  const { storage, ui, player } = spotirust;
  const saved = storage.get('prefs', {});
  const prefs = { ...DEFAULTS, ...saved, ...(saved.version === PREFS_VERSION ? {} : { mode: DEFAULTS.mode, blur: DEFAULTS.blur }), version: PREFS_VERSION };
  const bubbles = ui.el('canvas', { class: 'fond-bulles', attrs: { width: String(BUBBLES_WIDTH), height: String(BUBBLES_HEIGHT) } });
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let lastFrame = 0;
  let colors = null;
  let colorsAt = 0;
  let drawing = false;
  // La couleur d'accent suit la pochette et change un peu après le titre : elle est relue toutes les deux secondes.
  const COLORS_EVERY_MS = 2000;

  function startBubbles() {
    if (drawing) return;
    drawing = true;
    requestAnimationFrame(drawBubbles);
  }

  function rgb(color, context) {
    context.fillStyle = '#000000';
    context.fillStyle = color;
    const hex = /^#([0-9a-f]{6})$/i.exec(context.fillStyle)?.[1];
    if (hex) return [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
    return (context.fillStyle.match(/\d+(\.\d+)?/g) ?? [0, 0, 0]).slice(0, 3).map(Number);
  }

  function readColors(context) {
    const style = getComputedStyle(document.documentElement);
    const accent = rgb(style.getPropertyValue('--accent').trim() || '#1db954', context);
    const bg = rgb(style.getPropertyValue('--bg').trim() || '#000000', context);
    const others = { white: [255, 255, 255], black: [0, 0, 0], bg, accent };
    return SHAPES.map(({ tint: [with_, share] }) => {
      const mixed = accent.map((value, index) => Math.round(value * share + others[with_][index] * (1 - share)));
      return `rgb(${mixed.join(' ')})`;
    });
  }

  function drawBubbles(now) {
    if (prefs.mode !== 'bulles' || !bubbles.isConnected) {
      drawing = false;
      return;
    }
    requestAnimationFrame(drawBubbles);
    if (now - lastFrame < BUBBLES_FRAME_MS) return;
    lastFrame = now;
    const context = bubbles.getContext('2d', { willReadFrequently: true });
    if (!colors || now - colorsAt > COLORS_EVERY_MS) {
      colors = readColors(context);
      colorsAt = now;
    }
    const scale = 1 / Math.max(0.2, prefs.speed);
    context.clearRect(0, 0, BUBBLES_WIDTH, BUBBLES_HEIGHT);
    SHAPES.forEach((shape, index) => {
      const phase = reducedMotion.matches ? 0 : (now / 1000 / (shape.period * scale)) * Math.PI;
      const swing = (1 - Math.cos(phase)) / 2;
      const travel = shape.reverse ? 1 - swing : swing;
      const grow = 1 + 0.15 * travel;
      context.fillStyle = colors[index];
      context.beginPath();
      context.ellipse((shape.x + shape.dx * travel) * BUBBLES_WIDTH, (shape.y + shape.dy * travel) * BUBBLES_HEIGHT, shape.rx * grow * BUBBLES_WIDTH, shape.ry * grow * BUBBLES_HEIGHT, 0, 0, Math.PI * 2);
      context.fill();
    });
    const pixels = context.getImageData(0, 0, BUBBLES_WIDTH, BUBBLES_HEIGHT);
    blurPixels(pixels, Math.max(1, (prefs.blur * BUBBLES_WIDTH) / SCREEN_REFERENCE));
    context.putImageData(pixels, 0, 0);
  }
  const covers = [0, 1].map(() => ui.el('canvas', { class: 'fond-cover', attrs: { width: String(COVER_PIXELS), height: String(COVER_PIXELS) } }));
  const sleeve = ui.el('div', { class: 'fond-pochette' }, covers);
  const layer = ui.el('div', { class: 'fond', attrs: { 'aria-hidden': 'true' } }, [bubbles, sleeve]);
  let front = 0;

  // Fondu entre deux images : la nouvelle pochette n'apparaît qu'une fois chargée.
  function showCover(state) {
    const url = state?.track?.album?.images?.[0]?.url ?? '';
    if (!url || covers[front].dataset.url === url) return;
    const next = covers[1 - front];
    next.dataset.url = url;
    loadCover(url)
      .then((image) => {
        if (next.dataset.url !== url) return;
        paint(next, image);
        next.classList.add('is-shown');
        covers[front].classList.remove('is-shown');
        front = 1 - front;
      })
      .catch((error) => {
        // L'ancienne pochette reste ; l'adresse est oubliée pour réessayer plus tard.
        if (next.dataset.url === url) delete next.dataset.url;
        console.warn('[fond-anime] pochette illisible', error);
      });
  }

  // WebKit peut resservir une pochette déjà affichée sans son autorisation de lecture : `fetch` d'abord, l'image en repli.
  async function loadCover(url) {
    try {
      const response = await fetch(url, { mode: 'cors' });
      if (!response.ok) throw new Error(`statut ${response.status}`);
      return await createImageBitmap(await response.blob());
    } catch {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = url;
      await image.decode();
      return image;
    }
  }

  // Le cadrage ne bouge jamais : seul le flou change, mesuré en vrais pixels d'écran.
  function paint(canvas, image) {
    canvas.image = image;
    const shown = COVER_SCREEN_SHARE * Math.max(innerWidth, innerHeight, 1);
    const size = (prefs.blur * COVER_PIXELS_BLURRED) / shown >= BLURRED_FROM_RADIUS ? COVER_PIXELS_BLURRED : COVER_PIXELS;
    if (canvas.width !== size) canvas.width = canvas.height = size;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, size, size);
    const pixels = context.getImageData(0, 0, size, size);
    blurPixels(pixels, prefs.blur * (size / shown));
    saturate(pixels, COVER_SATURATION);
    context.putImageData(pixels, 0, 0);
  }

  // Un seul calcul par image affichée, même quand le curseur glisse vite. L'autre toile est cachée : elle sera repeinte.
  let repaintPending = false;
  function repaint() {
    if (repaintPending) return;
    repaintPending = true;
    requestAnimationFrame(() => {
      repaintPending = false;
      if (prefs.mode === 'pochette' && covers[front].image) paint(covers[front], covers[front].image);
    });
  }

  const apply = () => {
    layer.dataset.mode = prefs.mode;
    layer.style.setProperty('--fond-opacity', String(prefs.intensity));
    layer.style.setProperty('--fond-speed', String(1 / Math.max(0.2, prefs.speed)));
    lastFrame = 0;
    startBubbles();
    storage.set('prefs', prefs);
  };
  apply();
  ui.inject('shell', layer, { position: 'prepend' });
  startBubbles();
  player.onTrack(() => showCover(player.state()));
  showCover(player.state());

  ui.style(`
    .fond { position: fixed; inset: 0; z-index: -1; overflow: hidden; pointer-events: none; }
    .fond-bulles, .fond-pochette { position: absolute; inset: 0; }
    .fond[data-mode="bulles"] .fond-pochette, .fond[data-mode="pochette"] .fond-bulles { display: none; }
    .fond-bulles { width: 100%; height: 100%; opacity: var(--fond-opacity); }
    .fond-cover { position: absolute; left: 50%; top: 50%; width: 130vmax; height: 130vmax; will-change: transform; margin: -65vmax 0 0 -65vmax; opacity: 0; transition: opacity 1.4s var(--ease); animation: fond-tourne calc(120s * var(--fond-speed)) linear infinite; }
    .fond-cover.is-shown { opacity: var(--fond-opacity); }
    @keyframes fond-tourne { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .fond-cover { animation: none; } }
  `);

  ui.addSettingsPage({
    title: 'Fond animé',
    render(page) {
      const slider = (label, key, min, max, step, format) => {
        const value = ui.el('span', { class: 'dial-value', text: format(prefs[key]) });
        const input = ui.el('input', { attrs: { type: 'range', min: String(min), max: String(max), step: String(step), value: String(prefs[key]), 'aria-label': label } });
        input.style.width = '100%';
        input.style.accentColor = 'var(--accent)';
        input.addEventListener('input', () => {
          prefs[key] = Number(input.value);
          value.textContent = format(prefs[key]);
          apply();
          if (key === 'blur') repaint();
        });
        return ui.el('div', { class: 'dial' }, [ui.el('div', { class: 'dial-head' }, [ui.el('span', { class: 'dial-label', text: label }), value]), input]);
      };
      const chips = MODES.map(([value, label]) => ui.el('button', {
        class: 'fx-chip',
        text: label,
        attrs: { type: 'button', 'aria-pressed': String(prefs.mode === value) },
        on: { click: (event) => {
          prefs.mode = value;
          apply();
          repaint();
          for (const chip of chips) chip.setAttribute('aria-pressed', String(chip === event.currentTarget));
        } },
      }));
      page.append(
        ui.el('div', { class: 'fx-chips' }, chips),
        slider('Présence', 'intensity', 0.05, 0.8, 0.01, (v) => `${Math.round(v * 100)} %`),
        slider('Flou', 'blur', 0, 160, 2, (v) => (v ? `${v} px` : 'Net')),
        slider('Vitesse', 'speed', 0.25, 3, 0.05, (v) => `× ${v.toLocaleString('fr-FR')}`),
      );
    },
  });
}
