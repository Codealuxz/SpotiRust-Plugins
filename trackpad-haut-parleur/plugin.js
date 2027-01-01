// L'effet repère les notes de la musique, SpotiRust les joue sur le moteur du trackpad.
// L'app remplit ses icônes : le cadre et les barres sont donc des formes pleines, pas des traits.
const ICON = '<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="M6 3h12a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Zm0 2a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Z"/><rect x="7" y="10" width="2" height="4" rx="1"/><rect x="11" y="7.5" width="2" height="9" rx="1"/><rect x="15" y="10" width="2" height="4" rx="1"/></svg>';
const LABEL_ON = 'Jouer par le trackpad';
const LABEL_OFF = 'Revenir aux haut-parleurs';
const NO_TRACKPAD = 'Aucun trackpad Force Touch trouvé : il faut un MacBook (2015 ou plus) ou un Magic Trackpad 2.';
const TOO_OLD = 'Mets SpotiRust à jour : cette version ne sait pas encore jouer par le trackpad.';
const NOT_HEARD = 'Le trackpad n’entend pas la musique : active le traitement audio dans Réglages, Son.';
const HEARD_WITHIN_MS = 2500;
// Do, mi, sol, do : de quoi vérifier le trackpad sans musique.
const TEST_NOTES = [523, 659, 784, 1047];
const TEST_NOTE_MS = 170;

const wait = (milliseconds) => new Promise((resolve) => { setTimeout(resolve, milliseconds); });

export function activate(spotirust) {
  const { ui, effect, player, trackpad } = spotirust;
  let on = false;
  let busy = false;
  let disposed = false;
  let button = null;
  const listeners = new Set();

  // Au lancement, le son sort toujours des haut-parleurs : une app muette passerait pour une panne.
  effect.set('on', 0);
  spotirust.onDispose(() => {
    disposed = true;
    effect.set('on', 0);
  });

  function show() {
    const label = on ? LABEL_OFF : LABEL_ON;
    if (button?.isConnected) {
      button.setAttribute('aria-pressed', String(on));
      button.setAttribute('aria-label', label);
      button.title = label;
    }
    for (const listener of listeners) listener();
  }

  async function heard() {
    const before = (await effect.outputs()).byId.tick;
    await wait(HEARD_WITHIN_MS);
    return (await effect.outputs()).byId.tick !== before;
  }

  async function turn(next) {
    if (busy) return;
    busy = true;
    try {
      if (next && (!trackpad || !(await trackpad.follow(true)))) {
        effect.set('on', 0);
        return ui.toast(trackpad ? NO_TRACKPAD : TOO_OLD);
      }
      if (!next) await trackpad.follow(false);
      if (disposed) return;
      on = next;
      effect.set('on', on ? 1 : 0);
      show();
    } finally {
      busy = false;
    }
    if (!on || player.state().paused) return;
    if (!(await heard()) && on && !disposed && !player.state().paused) {
      ui.toast(NOT_HEARD);
      await turn(false);
    }
  }

  // La page Effets montre aussi l'interrupteur de l'effet : seul, il couperait le son sans lancer le trackpad.
  player.onTick(() => {
    const wanted = Number(effect.get('on')) >= 0.5;
    if (!busy && wanted !== on) turn(wanted);
  });

  async function test() {
    if (!trackpad) return ui.toast(TOO_OLD);
    for (const hz of TEST_NOTES) {
      if (!(await trackpad.play({ tones: [[hz, 1]], ms: TEST_NOTE_MS, level: 1 }))) return ui.toast(NO_TRACKPAD);
      await wait(TEST_NOTE_MS);
    }
  }

  ui.addButton({ label: LABEL_ON, svg: ICON, onClick: (event) => {
    button = event.currentTarget ?? button;
    return turn(!on);
  } });
  button = document.querySelector(`.plugin-button[data-plugin="${spotirust.id}"]`);
  ui.style(`
    .plugin-button[data-plugin="${spotirust.id}"] { transition: color 180ms var(--ease), transform 180ms var(--ease); }
    .plugin-button[data-plugin="${spotirust.id}"][aria-pressed="true"] { color: var(--accent); }
    .trackpad-range { width: 100%; accent-color: var(--accent); }
    .trackpad-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  `);

  ui.addSettingsPage({
    title: 'Trackpad haut-parleur',
    replacesControls: true,
    render(page) {
      const toggle = ui.el('button', { class: 'fx-chip', attrs: { type: 'button' }, on: { click: () => turn(!on) } });
      const refresh = () => {
        if (!toggle.isConnected && toggle.dataset.shown) return listeners.delete(refresh);
        toggle.dataset.shown = '1';
        toggle.textContent = on ? LABEL_OFF : LABEL_ON;
        toggle.setAttribute('aria-pressed', String(on));
      };
      const slider = (id, label) => {
        const param = effect.params().find((entry) => entry.id === id);
        const percent = (value) => `${Math.round(value * 100)} %`;
        const value = ui.el('span', { class: 'dial-value', text: percent(effect.get(id)) });
        const input = ui.el('input', { class: 'trackpad-range', attrs: { type: 'range', min: String(param.min), max: String(param.max), step: '0.01', value: String(effect.get(id)), 'aria-label': label } });
        input.addEventListener('input', () => {
          effect.set(id, Number(input.value));
          value.textContent = percent(Number(input.value));
        });
        return ui.el('div', { class: 'dial' }, [ui.el('div', { class: 'dial-head' }, [ui.el('span', { class: 'dial-label', text: label }), value]), input]);
      };
      const drums = ui.el('button', { class: 'fx-chip', text: 'Batterie', attrs: { type: 'button', 'aria-pressed': String(effect.get('drums') >= 0.5) }, on: { click: () => {
        const next = effect.get('drums') < 0.5;
        effect.set('drums', next ? 1 : 0);
        drums.setAttribute('aria-pressed', String(next));
      } } });
      page.append(
        ui.el('div', { class: 'trackpad-actions' }, [toggle, drums, ui.el('button', { class: 'fx-chip', text: 'Tester le trackpad', attrs: { type: 'button' }, on: { click: test } })]),
        slider('strength', 'Force du trackpad'),
        slider('speakers', 'Haut-parleurs pendant ce temps'),
        ui.el('p', { class: 'settings-hint', text: 'Pose le Mac sur une table, elle amplifie le son, et n’appuie pas sur le trackpad pendant qu’il joue. C’est un petit moteur, pas une enceinte : le résultat est discret et robotique.' }),
      );
      listeners.add(refresh);
      refresh();
    },
  });
}
