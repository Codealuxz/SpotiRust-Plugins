// Deux fonds au choix : des bulles floues aux couleurs de la pochette, ou la pochette elle-même, floutée et en mouvement.
const SHAPES = 4;
const DEFAULTS = { mode: 'bulles', intensity: 0.35, speed: 1, blur: 90 };
const MODES = [['bulles', 'Bulles'], ['pochette', 'Pochette']];

export function activate(spotirust) {
  const { storage, ui, player } = spotirust;
  const prefs = { ...DEFAULTS, ...storage.get('prefs', {}) };
  const bubbles = ui.el('div', { class: 'fond-bulles' }, Array.from({ length: SHAPES }, (_, index) => ui.el('i', { class: `fond-shape fond-${index}` })));
  const covers = [ui.el('img', { class: 'fond-cover', attrs: { alt: '', decoding: 'async' } }), ui.el('img', { class: 'fond-cover', attrs: { alt: '', decoding: 'async' } })];
  const sleeve = ui.el('div', { class: 'fond-pochette' }, covers);
  const layer = ui.el('div', { class: 'fond', attrs: { 'aria-hidden': 'true' } }, [bubbles, sleeve]);
  let front = 0;

  // Fondu entre deux images : la nouvelle pochette n'apparaît qu'une fois chargée.
  function showCover(state) {
    const url = state?.track?.album?.images?.[0]?.url ?? '';
    if (!url || covers[front].dataset.url === url) return;
    const next = covers[1 - front];
    next.onload = () => {
      next.classList.add('is-shown');
      covers[front].classList.remove('is-shown');
      front = 1 - front;
    };
    next.dataset.url = url;
    next.src = url;
  }

  const apply = () => {
    layer.dataset.mode = prefs.mode;
    layer.style.setProperty('--fond-opacity', String(prefs.intensity));
    layer.style.setProperty('--fond-speed', String(1 / Math.max(0.2, prefs.speed)));
    layer.style.setProperty('--fond-blur', `${prefs.blur}px`);
    storage.set('prefs', prefs);
  };
  apply();
  ui.inject('shell', layer, { position: 'prepend' });
  player.onTrack(() => showCover(player.state()));
  showCover(player.state());

  ui.style(`
    .fond { position: fixed; inset: 0; z-index: -1; overflow: hidden; pointer-events: none; opacity: var(--fond-opacity); transition: opacity 600ms var(--ease); }
    .fond-bulles, .fond-pochette { position: absolute; inset: 0; transition: opacity 700ms var(--ease); }
    .fond[data-mode="bulles"] .fond-pochette, .fond[data-mode="pochette"] .fond-bulles { opacity: 0; }
    .fond-bulles { filter: blur(var(--fond-blur)); }
    .fond-shape { position: absolute; border-radius: 50%; transition: background-color 1.6s var(--ease); will-change: transform; }
    .fond-0 { width: 56vmax; height: 52vmax; left: -12vmax; top: -16vmax; background: var(--accent); animation: fond-a calc(38s * var(--fond-speed)) ease-in-out infinite alternate; }
    .fond-1 { width: 44vmax; height: 46vmax; right: -10vmax; top: 8vmax; background: color-mix(in srgb, var(--accent) 55%, #000000); animation: fond-b calc(46s * var(--fond-speed)) ease-in-out infinite alternate; }
    .fond-2 { width: 38vmax; height: 34vmax; left: 20vmax; bottom: -18vmax; background: color-mix(in srgb, var(--accent) 65%, #ffffff); animation: fond-c calc(52s * var(--fond-speed)) ease-in-out infinite alternate; }
    .fond-3 { width: 26vmax; height: 28vmax; right: 16vmax; bottom: 2vmax; background: color-mix(in srgb, var(--accent) 40%, var(--bg)); animation: fond-a calc(30s * var(--fond-speed)) ease-in-out infinite alternate-reverse; }
    .fond-cover { position: absolute; left: 50%; top: 50%; width: 130vmax; height: 130vmax; margin: -65vmax 0 0 -65vmax; object-fit: cover; opacity: 0; filter: blur(var(--fond-blur)) saturate(1.3); transition: opacity 1.4s var(--ease); animation: fond-tourne calc(120s * var(--fond-speed)) linear infinite; }
    .fond-cover.is-shown { opacity: 1; }
    @keyframes fond-a { to { transform: translate(18vmax, 10vmax) scale(1.15); } }
    @keyframes fond-b { to { transform: translate(-16vmax, 14vmax) scale(0.88); } }
    @keyframes fond-c { to { transform: translate(10vmax, -16vmax) scale(1.2); } }
    @keyframes fond-tourne { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .fond-shape, .fond-cover { animation: none; } }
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
