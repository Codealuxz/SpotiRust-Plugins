// Relit toutes les feuilles de style et multiplie chaque arrondi en pixels. Les cercles (50 %, 999px) restent ronds.
const PROPERTIES = ['border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius'];
const CIRCLE_PX = 500;
const PRESETS = [
  { label: 'Carré', value: 0 },
  { label: 'Net', value: 0.4 },
  { label: 'Normal', value: 1 },
  { label: 'Doux', value: 1.5 },
  { label: 'Bulle', value: 2.4 },
];

export function activate(spotirust) {
  const { storage, ui } = spotirust;
  const originals = new Map();
  let factor = storage.get('factor', 1);

  const scale = (value) => value.replace(/(-?\d*\.?\d+)px/g, (match, number) => {
    const pixels = Number(number);
    return pixels >= CIRCLE_PX ? match : `${+(pixels * factor).toFixed(2)}px`;
  });

  function visit(rules) {
    for (const rule of rules) {
      if (rule.cssRules?.length) visit(rule.cssRules);
      if (!rule.style) continue;
      // Les valeurs d'origine sont toutes relevées avant la moindre modification :
      // changer border-radius réécrit aussi les quatre coins, qui seraient sinon relevés déjà agrandis.
      let saved = originals.get(rule);
      if (!saved) {
        saved = {};
        for (const property of PROPERTIES) {
          const value = rule.style.getPropertyValue(property);
          if (value) saved[property] = { value, priority: rule.style.getPropertyPriority(property) };
        }
        if (!Object.keys(saved).length) continue;
        originals.set(rule, saved);
      }
      for (const [property, { value, priority }] of Object.entries(saved)) {
        if (value.includes('px')) rule.style.setProperty(property, scale(value), priority);
      }
    }
  }

  function apply() {
    for (const sheet of document.styleSheets) {
      if (sheet.ownerNode?.dataset?.plugin === spotirust.id) continue;
      try {
        visit(sheet.cssRules);
      } catch {
        // Feuille d'une autre origine : illisible, et pas à nous.
      }
    }
  }

  function restore() {
    for (const [rule, saved] of originals) {
      for (const [property, { value, priority }] of Object.entries(saved)) rule.style.setProperty(property, value, priority);
    }
  }

  function set(next) {
    factor = next;
    storage.set('factor', factor);
    apply();
  }

  apply();
  // Les feuilles chargées plus tard (autres plugins) sont arrondies elles aussi.
  const watcher = new MutationObserver(() => requestAnimationFrame(apply));
  watcher.observe(document.head, { childList: true });
  spotirust.onDispose(() => {
    watcher.disconnect();
    restore();
  });

  ui.addSettingsPage({
    title: 'Arrondis',
    intro: 'L’arrondi de tous les coins de SpotiRust.',
    render(page) {
      const value = ui.el('span', { class: 'dial-value' });
      const range = ui.el('input', { class: 'arrondis-range', attrs: { type: 'range', min: '0', max: '3', step: '0.05', 'aria-label': 'Arrondi' } });
      const paint = () => {
        range.value = String(factor);
        value.textContent = factor === 0 ? 'Carré' : `× ${factor.toLocaleString('fr-FR')}`;
        for (const chip of chips) chip.setAttribute('aria-pressed', String(Number(chip.dataset.value) === factor));
      };
      range.addEventListener('input', () => {
        set(Number(range.value));
        paint();
      });
      const chips = PRESETS.map((preset) => ui.el('button', {
        class: 'fx-chip',
        text: preset.label,
        attrs: { type: 'button', 'data-value': String(preset.value), 'aria-pressed': 'false' },
        on: { click: () => { set(preset.value); paint(); } },
      }));
      page.append(ui.el('section', { class: 'settings-section' }, [
        ui.el('div', { class: 'dial-head' }, [ui.el('span', { class: 'dial-label', text: 'Arrondi' }), value]),
        range,
        ui.el('div', { class: 'fx-chips' }, chips),
        ui.el('p', { class: 'settings-hint', text: 'Le changement s’applique en direct à toute l’interface, y compris aux autres plugins.' }),
      ]));
      paint();
    },
  });
  ui.style('.arrondis-range { width: 100%; accent-color: var(--accent); }');
}
