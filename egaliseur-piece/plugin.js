// Assistant à l'oreille. Le son de test n'est jamais laissé allumé : il repart sur la musique au lancement et à la coupure.
const BANDS = [['g31', '31 Hz'], ['g63', '63 Hz'], ['g125', '125 Hz'], ['g250', '250 Hz'], ['g500', '500 Hz'], ['g1k', '1 kHz'], ['g2k', '2 kHz'], ['g4k', '4 kHz'], ['g8k', '8 kHz'], ['g16k', '16 kHz']];
const REFERENCE = 5;
const ALTERNATE_MS = 900;

export function activate(spotirust) {
  const { effect, ui } = spotirust;
  let alternating = null;

  const stopTest = () => {
    clearInterval(alternating);
    alternating = null;
    effect.set('test', 0);
  };
  stopTest();
  spotirust.onDispose(stopTest);

  ui.addSettingsPage({
    title: 'Égaliseur de pièce',
    replacesControls: true,
    render(page) {
      let listening = -1;
      const rows = [];

      function paint() {
        rows.forEach(({ row, button }, index) => {
          const on = index === listening;
          row.classList.toggle('is-listening', on);
          button.textContent = on ? 'Arrêter' : 'Écouter';
        });
      }

      function listen(index) {
        clearInterval(alternating);
        alternating = null;
        if (index === listening) {
          listening = -1;
          stopTest();
          paint();
          return;
        }
        listening = index;
        effect.set('test', index + 1);
        if (compare.checked && index !== REFERENCE) {
          let onReference = false;
          alternating = setInterval(() => {
            onReference = !onReference;
            effect.set('test', (onReference ? REFERENCE : index) + 1);
          }, ALTERNATE_MS);
        }
        paint();
      }

      const compare = ui.el('input', { attrs: { type: 'checkbox', checked: '' } });
      BANDS.forEach(([id, label], index) => {
        const value = ui.el('span', { class: 'room-value' });
        const range = ui.el('input', { attrs: { type: 'range', min: '-12', max: '12', step: '0.5', 'aria-label': `Correction ${label}` } });
        const show = () => {
          const gain = Number(effect.get(id) ?? 0);
          range.value = String(gain);
          value.textContent = `${gain > 0 ? '+' : ''}${gain.toLocaleString('fr-FR')} dB`;
        };
        range.addEventListener('input', () => {
          effect.set(id, Number(range.value));
          value.textContent = `${Number(range.value) > 0 ? '+' : ''}${Number(range.value).toLocaleString('fr-FR')} dB`;
        });
        show();
        const button = ui.el('button', { class: 'fx-ghost room-listen', attrs: { type: 'button' }, on: { click: () => listen(index) } });
        const row = ui.el('div', { class: 'room-row' }, [ui.el('span', { class: 'room-band', text: label }), range, value, button]);
        row.style.animationDelay = `${index * 40}ms`;
        rows.push({ row, button });
      });
      paint();

      page.append(
        ui.el('ol', { class: 'room-steps' }, [
          ui.el('li', { text: 'Mets le volume à ton niveau d’écoute habituel, assieds-toi à ta place.' }),
          ui.el('li', { text: 'Pour chaque bande, clique Écouter : le son alterne avec la bande de 1 kHz, qui sert de repère.' }),
          ui.el('li', { text: 'Bouge le curseur jusqu’à ce que les deux sons paraissent aussi forts.' }),
        ]),
        ui.el('label', { class: 'room-compare' }, [compare, ui.el('span', { text: 'Alterner avec la bande de 1 kHz' })]),
        ui.el('div', { class: 'room-rows' }, rows.map(({ row }) => row)),
        ui.el('p', { class: 'settings-hint', text: 'Les très basses (31 Hz) et très hautes (16 kHz) bandes sont souvent inaudibles sur de petites enceintes : ne les pousse pas à fond pour rien.' }),
      );
      return stopTest;
    },
  });

  ui.style(`
    .room-steps { margin: 0; padding-left: 20px; display: grid; gap: 6px; color: var(--muted); font-size: 13.5px; line-height: 1.5; }
    .room-compare { display: flex; align-items: center; gap: 10px; font-size: 14px; color: var(--text); cursor: pointer; }
    .room-compare input { accent-color: var(--accent); width: 16px; height: 16px; }
    .room-rows { display: grid; gap: 4px; }
    .room-row { display: grid; grid-template-columns: 64px minmax(0, 1fr) 64px 96px; align-items: center; gap: 12px; padding: 8px 12px; border-radius: 14px; transition: background-color 180ms var(--ease); animation: room-in 340ms var(--ease) backwards; }
    .room-row.is-listening { background: var(--raised); }
    .room-row input[type="range"] { width: 100%; accent-color: var(--accent); }
    .room-band { font-weight: 700; color: var(--text); font-size: 13px; }
    .room-value { font-variant-numeric: tabular-nums; color: var(--muted); font-size: 13px; text-align: right; }
    .room-listen { justify-self: end; }
    .room-row.is-listening .room-listen { color: var(--accent); }
    @keyframes room-in { from { opacity: 0; transform: translateY(4px); } }
    @media (prefers-reduced-motion: reduce) { .room-row { animation: none; } }
  `);
}
