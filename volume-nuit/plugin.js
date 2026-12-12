const CHECK_MS = 60000;
const DEFAULTS = { start: 22, end: 7, cap: 0.35 };

function isNight({ start, end }, hour = new Date().getHours()) {
  return start > end ? hour >= start || hour < end : hour >= start && hour < end;
}

export function activate(spotirust) {
  const { player, storage, ui } = spotirust;
  const prefs = { ...DEFAULTS, ...storage.get('prefs', {}) };
  let capped = false;

  function check() {
    const volume = player.state().volume;
    if (!isNight(prefs)) {
      capped = false;
      return;
    }
    if (typeof volume === 'number' && volume > prefs.cap) {
      player.setVolume(prefs.cap);
      if (!capped) ui.toast('Volume de nuit : plafond appliqué');
      capped = true;
    }
  }

  check();
  const timer = setInterval(check, CHECK_MS);
  player.onChange(() => check());
  spotirust.onDispose(() => clearInterval(timer));

  ui.addSettingsPage({
    title: 'Volume de nuit',
    intro: 'Un plafond de volume pendant les heures que tu choisis.',
    render(page) {
      const field = (label, key, min, max, step, format) => {
        const value = ui.el('span', { class: 'dial-value', text: format(prefs[key]) });
        const input = ui.el('input', { attrs: { type: 'range', min: String(min), max: String(max), step: String(step), value: String(prefs[key]), 'aria-label': label } });
        input.style.accentColor = 'var(--accent)';
        input.style.width = '100%';
        input.addEventListener('input', () => {
          prefs[key] = Number(input.value);
          value.textContent = format(prefs[key]);
          storage.set('prefs', prefs);
          check();
        });
        return ui.el('div', { class: 'dial' }, [ui.el('div', { class: 'dial-head' }, [ui.el('span', { class: 'dial-label', text: label }), value]), input]);
      };
      const hour = (h) => `${h} h`;
      page.append(ui.el('section', { class: 'settings-section' }, [
        field('Début', 'start', 0, 23, 1, hour),
        field('Fin', 'end', 0, 23, 1, hour),
        field('Plafond', 'cap', 0.05, 1, 0.05, (v) => `${Math.round(v * 100)} %`),
      ]));
    },
  });
}
