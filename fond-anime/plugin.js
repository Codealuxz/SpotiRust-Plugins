// Deux fonds au choix : des bulles floues aux couleurs de la pochette, ou la pochette elle-même, floutée et en mouvement.
const DEFAULTS = { mode: 'bulles', intensity: 0.35, speed: 1, blur: 90 };
const MODES = [['bulles', 'Bulles'], ['pochette', 'Pochette']];
// La pochette floue est peinte dans une toute petite toile que l'écran agrandit : un flou de cette taille n'a pas
// besoin de détails, et une image de 130 % de l'écran floutée en direct pesait plus de 100 Mo de mémoire graphique.
const COVER_PIXELS = 64;
// Écran de référence pour convertir le flou réglé (en pixels d'écran) en pixels de la petite toile.
const SCREEN_REFERENCE = 2000;
// Les bulles aussi : une toile de 96 × 60 agrandie par l'écran, repeinte 20 fois par seconde au plus.
const BUBBLES_WIDTH = 96;
const BUBBLES_HEIGHT = 60;
const BUBBLES_FRAME_MS = 50;
// Chaque bulle : centre, rayons et course (en part de la toile), période en secondes, teinte (mélange avec le blanc, le noir ou le fond).
const SHAPES = [
  { x: 0.16, y: 0.1, rx: 0.32, ry: 0.42, dx: 0.18, dy: 0.16, period: 38, tint: ['accent', 1] },
  { x: 0.82, y: 0.45, rx: 0.25, ry: 0.37, dx: -0.16, dy: 0.22, period: 46, tint: ['black', 0.55] },
  { x: 0.42, y: 0.92, rx: 0.22, ry: 0.27, dx: 0.1, dy: -0.26, period: 52, tint: ['white', 0.65] },
  { x: 0.72, y: 0.78, rx: 0.15, ry: 0.22, dx: 0.18, dy: 0.16, period: 30, tint: ['bg', 0.4], reverse: true },
];

export function activate(spotirust) {
  const { storage, ui, player } = spotirust;
  const prefs = { ...DEFAULTS, ...storage.get('prefs', {}) };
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
    const context = bubbles.getContext('2d');
    if (!colors || now - colorsAt > COLORS_EVERY_MS) {
      colors = readColors(context);
      colorsAt = now;
    }
    const scale = 1 / Math.max(0.2, prefs.speed);
    context.clearRect(0, 0, BUBBLES_WIDTH, BUBBLES_HEIGHT);
    context.filter = `blur(${Math.max(1, (prefs.blur * BUBBLES_WIDTH) / SCREEN_REFERENCE)}px)`;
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
    const image = new Image();
    image.onload = () => {
      if (next.dataset.url !== url) return;
      paint(next, image);
      next.classList.add('is-shown');
      covers[front].classList.remove('is-shown');
      front = 1 - front;
    };
    image.src = url;
  }

  function paint(canvas, image) {
    const context = canvas.getContext('2d');
    const blur = Math.max(1, (prefs.blur * COVER_PIXELS) / SCREEN_REFERENCE);
    context.clearRect(0, 0, COVER_PIXELS, COVER_PIXELS);
    context.filter = `blur(${blur}px) saturate(1.3)`;
    // Bords débordants : le flou ne fait pas apparaître de cadre transparent.
    const bleed = blur * 2;
    context.drawImage(image, -bleed, -bleed, COVER_PIXELS + bleed * 2, COVER_PIXELS + bleed * 2);
    canvas.image = image;
  }

  const repaint = () => covers.forEach((canvas) => canvas.image && paint(canvas, canvas.image));

  const apply = () => {
    layer.dataset.mode = prefs.mode;
    layer.style.setProperty('--fond-opacity', String(prefs.intensity));
    layer.style.setProperty('--fond-speed', String(1 / Math.max(0.2, prefs.speed)));
    layer.style.setProperty('--fond-blur', `${prefs.blur}px`);
    repaint();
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
    .fond-cover { position: absolute; left: 50%; top: 50%; width: 130vmax; height: 130vmax; margin: -65vmax 0 0 -65vmax; opacity: 0; transition: opacity 1.4s var(--ease); animation: fond-tourne calc(120s * var(--fond-speed)) linear infinite; }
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
          for (const chip of chips) chip.setAttribute('aria-pressed', String(chip === event.currentTarget));
        } },
      }));
      page.append(
        ui.el('div', { class: 'fx-chips' }, chips),
        slider('Présence', 'intensity', 0.05, 0.8, 0.01, (v) => `${Math.round(v * 100)} %`),
        slider('Flou', 'blur', 20, 160, 2, (v) => `${v} px`),
        slider('Vitesse', 'speed', 0.25, 3, 0.05, (v) => `× ${v.toLocaleString('fr-FR')}`),
      );
    },
  });
}
