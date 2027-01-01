// L'effet publie 32 bandes ; le script les dessine. La lecture des sorties ne tourne que si un dessin est visible.
const BANDS = 32;
const MODES = [['barres', 'Barres'], ['onde', 'Onde'], ['cercle', 'Cercle']];
const EASE = 0.35;
const WAVE_ICON = '<svg viewBox="0 0 24 24"><path d="M4 10a1 1 0 0 1 1 1v2a1 1 0 1 1-2 0v-2a1 1 0 0 1 1-1Zm4-4a1 1 0 0 1 1 1v10a1 1 0 1 1-2 0V7a1 1 0 0 1 1-1Zm4-3a1 1 0 0 1 1 1v16a1 1 0 1 1-2 0V4a1 1 0 0 1 1-1Zm4 5a1 1 0 0 1 1 1v6a1 1 0 1 1-2 0V9a1 1 0 0 1 1-1Zm4 2a1 1 0 0 1 1 1v2a1 1 0 1 1-2 0v-2a1 1 0 0 1 1-1Z"/></svg>';

export function activate(spotirust) {
  const { effect, player, storage, ui } = spotirust;
  const target = new Float32Array(BANDS);
  const shown = new Float32Array(BANDS);
  const drawers = new Set();
  let stopWatch = null;
  let frame = 0;
  let mode = storage.get('mode', 'barres');
  let mini = storage.get('mini', true);

  const accent = () => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#7cc4ff';
  const faint = () => getComputedStyle(document.documentElement).getPropertyValue('--line').trim() || '#333';

  function loop() {
    for (let band = 0; band < BANDS; band += 1) shown[band] += (target[band] - shown[band]) * EASE;
    for (const draw of drawers) draw();
    frame = requestAnimationFrame(loop);
  }

  function use(draw) {
    drawers.add(draw);
    if (drawers.size === 1) {
      stopWatch = effect.watch((byId, values) => target.set(values.slice(0, BANDS)), { fps: 30 });
      frame = requestAnimationFrame(loop);
    }
    return () => {
      drawers.delete(draw);
      if (drawers.size) return;
      stopWatch?.();
      cancelAnimationFrame(frame);
      target.fill(0);
      shown.fill(0);
    };
  }

  function fit(canvas) {
    const ratio = window.devicePixelRatio || 1;
    const { width, height } = canvas.getBoundingClientRect();
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    const context = canvas.getContext('2d');
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    return { context, width, height };
  }

  function bars(context, width, height, color) {
    const step = width / BANDS;
    const gap = Math.min(Math.max(2, step / 5), step / 2);
    const barWidth = (width - gap * (BANDS - 1)) / BANDS;
    context.fillStyle = color;
    for (let band = 0; band < BANDS; band += 1) {
      const barHeight = Math.max(2, shown[band] * height);
      const x = band * (barWidth + gap);
      context.beginPath();
      context.roundRect(x, height - barHeight, barWidth, barHeight, Math.min(barWidth / 2, 6));
      context.fill();
    }
  }

  function wave(context, width, height, color) {
    const middle = height / 2;
    context.strokeStyle = color;
    context.lineWidth = 3;
    context.lineJoin = 'round';
    for (const side of [-1, 1]) {
      context.beginPath();
      for (let band = 0; band < BANDS; band += 1) {
        const x = (band / (BANDS - 1)) * width;
        const y = middle + side * shown[band] * middle * 0.92;
        if (band === 0) context.moveTo(x, y);
        else {
          const previousX = ((band - 1) / (BANDS - 1)) * width;
          const previousY = middle + side * shown[band - 1] * middle * 0.92;
          context.quadraticCurveTo(previousX, previousY, (previousX + x) / 2, (previousY + y) / 2);
        }
      }
      context.stroke();
    }
  }

  function circle(context, width, height, color, track) {
    const radius = Math.min(width, height) * 0.24;
    const centerX = width / 2;
    const centerY = height / 2;
    context.strokeStyle = color;
    context.lineCap = 'round';
    context.lineWidth = Math.max(3, radius / 14);
    const spokes = BANDS * 2;
    for (let index = 0; index < spokes; index += 1) {
      const band = index < BANDS ? index : spokes - 1 - index;
      const angle = (index / spokes) * Math.PI * 2 - Math.PI / 2;
      const length = 6 + shown[band] * radius * 0.9;
      context.beginPath();
      context.moveTo(centerX + Math.cos(angle) * (radius + 8), centerY + Math.sin(angle) * (radius + 8));
      context.lineTo(centerX + Math.cos(angle) * (radius + 8 + length), centerY + Math.sin(angle) * (radius + 8 + length));
      context.stroke();
    }
    if (track.complete && track.naturalWidth) {
      context.save();
      context.beginPath();
      context.arc(centerX, centerY, radius, 0, Math.PI * 2);
      context.clip();
      context.drawImage(track, centerX - radius, centerY - radius, radius * 2, radius * 2);
      context.restore();
    }
  }

  const cover = new Image();
  const syncCover = (state) => {
    const url = state?.track?.album?.images?.[0]?.url ?? '';
    if (cover.dataset.url !== url) {
      cover.dataset.url = url;
      cover.src = url;
    }
  };
  player.onTrack(() => syncCover(player.state()));
  syncCover(player.state());

  ui.addTab({
    title: 'Visualiseur',
    svg: WAVE_ICON,
    render(view) {
      const canvas = ui.el('canvas', { class: 'visu-canvas', attrs: { 'aria-hidden': 'true' } });
      const chips = MODES.map(([value, label]) => ui.el('button', {
        class: 'fx-chip',
        text: label,
        attrs: { type: 'button', 'aria-pressed': String(value === mode) },
        on: { click: (event) => {
          mode = value;
          storage.set('mode', mode);
          for (const chip of chips) chip.setAttribute('aria-pressed', String(chip === event.currentTarget));
        } },
      }));
      const hint = ui.el('p', { class: 'settings-hint visu-hint', text: 'Rien ne bouge ? Lance un titre : le visualiseur écoute ce qui sort de SpotiRust.' });
      view.append(ui.el('div', { class: 'visu' }, [ui.el('div', { class: 'fx-chips visu-modes' }, chips), canvas, hint]));
      return use(() => {
        const { context, width, height } = fit(canvas);
        context.clearRect(0, 0, width, height);
        const color = accent();
        if (mode === 'onde') wave(context, width, height, color);
        else if (mode === 'cercle') circle(context, width, height, color, cover);
        else bars(context, width, height, color);
        hint.hidden = shown.some((value) => value > 0.02);
      });
    },
  });

  let stopMini = null;
  let removeMini = null;
  function setMini(on) {
    mini = on;
    storage.set('mini', on);
    stopMini?.();
    removeMini?.();
    stopMini = removeMini = null;
    if (!on) return;
    const canvas = ui.el('canvas', { class: 'visu-mini', attrs: { 'aria-hidden': 'true' } });
    removeMini = ui.inject('player-now', canvas, { position: 'append' });
    stopMini = use(() => {
      const { context, width, height } = fit(canvas);
      context.clearRect(0, 0, width, height);
      bars(context, width, height, faint());
    });
  }
  setMini(mini);
  spotirust.onDispose(() => {
    stopMini?.();
    removeMini?.();
  });

  ui.addSettingsPage({
    title: 'Visualiseur',
    render(page) {
      const toggle = ui.el('label', { class: 'visu-option' }, [
        ui.el('input', { attrs: { type: 'checkbox', ...(mini ? { checked: '' } : {}) }, on: { change: (event) => setMini(event.currentTarget.checked) } }),
        ui.el('span', { text: 'Petites barres derrière le titre en cours' }),
      ]);
      page.append(toggle);
    },
  });

  ui.style(`
    .visu { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; gap: 16px; height: calc(100vh - 220px); min-height: 320px; padding: 24px 28px; }
    .visu-canvas { width: 100%; height: 100%; animation: visu-in 500ms var(--ease) backwards; }
    .visu-hint { text-align: center; }
    [data-slot="player-now"] { position: relative; }
    .visu-mini { position: absolute; inset: 8px 0; width: 100%; height: calc(100% - 16px); pointer-events: none; opacity: 0.55; z-index: 0; }
    [data-slot="player-now"] > :not(.visu-mini) { position: relative; z-index: 1; }
    .visu-option { display: flex; align-items: center; gap: 10px; font-size: 14px; color: var(--text); cursor: pointer; }
    .visu-option input { accent-color: var(--accent); width: 16px; height: 16px; }
    @keyframes visu-in { from { opacity: 0; transform: scale(0.98); } }
    @media (prefers-reduced-motion: reduce) { .visu-canvas { animation: none; } }
  `);
}
