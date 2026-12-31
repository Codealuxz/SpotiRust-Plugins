// Écran de veille : ouvert à la main par le bouton de la barre de lecture, ou tout seul après un moment sans rien toucher.
const ICON = '<svg viewBox="0 0 24 24"><path d="M5 3h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-6v2h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-2H5a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Zm0 2a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1Zm8.6 1.6a4 4 0 1 0 2.9 6.2a4.6 4.6 0 0 1-2.9-6.2Z"/></svg>';
const DEFAULTS = { scene: 'trou-noir', colors: {}, every: 60, idle: 5, infos: true };
const ORDER = ['trou-noir', 'orbe', 'arbre', 'galaxie', 'limite', 'hopf', 'saturne', 'attracteur', 'tournesol', 'mer', 'soie', 'derive', 'sable'];
const EVERY = [[0, 'Jamais'], [30, '30 s'], [60, '1 min'], [180, '3 min'], [600, '10 min']];
const IDLE = [[0, 'Jamais'], [2, '2 min'], [5, '5 min'], [10, '10 min'], [20, '20 min']];
const IDLE_CHECK_MS = 5000;
const ACTIVITY = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'];
// Ce qu'on regarde sans rien toucher : l'écran de veille ne doit pas passer par-dessus.
const WATCHED = '.lyrics-stage, .story, .scene, .plugin-view, dialog[open]';

// Même révision que ce script : sans elle, une mise à jour garderait les anciens fichiers jusqu'au redémarrage de l'app.
const load = (file) => import(`./${file}${new URL(import.meta.url).search}`);

export async function activate(spotirust) {
  const { storage, ui } = spotirust;
  const phone = !ui.slots.includes('titlebar');
  const [{ createSaver }, { createKit }, light, shapes, nights] = await Promise.all(['veille.js', 'gl.js', 'lumiere.js', 'scenes-formes.js', 'scenes-nuit.js'].map(load));
  const all = [...shapes.default(light), ...nights.default(light)];
  const scenes = ORDER.map((id) => all.find((scene) => scene.id === id));
  const prefs = { ...DEFAULTS, ...storage.get('prefs', {}) };
  prefs.colors = { ...prefs.colors };
  const save = () => storage.set('prefs', prefs);
  let saver = null;
  let touchedAt = Date.now();

  function open() {
    if (saver) return;
    // Posé avant la création : une ouverture ratée se referme avant d'avoir rendu la main.
    let ended = false;
    const made = createSaver(spotirust, { scenes, createKit, prefs, save, phone, onClose: () => { ended = true; saver = null; touchedAt = Date.now(); } });
    if (!ended) saver = made;
  }

  ui.addButton({ label: phone ? 'Écran de veille' : 'Écran de veille (Alt+E)', svg: ICON, onClick: open });

  if (!phone) {
    const touched = () => { touchedAt = Date.now(); };
    const shortcut = (event) => {
      if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || event.code !== 'KeyE' || event.repeat) return;
      event.preventDefault();
      event.stopPropagation();
      if (saver) saver.close();
      else open();
    };
    ACTIVITY.forEach((type) => addEventListener(type, touched, { capture: true, passive: true }));
    addEventListener('keydown', shortcut, true);
    const timer = setInterval(() => {
      // Sans le focus, on travaille dans une autre app : la veille ne doit pas prendre l'écran.
      if (!prefs.idle || saver || document.hidden || !document.hasFocus() || Date.now() - touchedAt < prefs.idle * 60000 || document.querySelector(WATCHED)) return;
      open();
    }, IDLE_CHECK_MS);
    spotirust.onDispose(() => {
      ACTIVITY.forEach((type) => removeEventListener(type, touched, { capture: true }));
      removeEventListener('keydown', shortcut, true);
      clearInterval(timer);
    });
  }
  spotirust.onDispose(() => saver?.close({ sudden: true }));

  function choices(label, key, options) {
    const chips = options.map(([value, text]) => ui.el('button', {
      class: 'veille-choix', text, attrs: { type: 'button', 'aria-pressed': String(prefs[key] === value) },
      on: { click: () => {
        prefs[key] = value;
        save();
        chips.forEach((chip, at) => chip.setAttribute('aria-pressed', String(options[at][0] === value)));
      } },
    }));
    return ui.el('div', { class: 'veille-reglage', attrs: { role: 'group', 'aria-label': label } }, [ui.el('span', { text: label }), ui.el('div', {}, chips)]);
  }

  ui.addSettingsPage({
    title: 'Écran de veille',
    render(page) {
      page.append(
        ui.el('button', { class: 'veille-ouvrir', text: 'Ouvrir l’écran de veille', attrs: { type: 'button' }, on: { click: open } }),
        ...(phone ? [] : [choices('S’ouvrir sans activité', 'idle', IDLE)]),
        choices('Changer de scène', 'every', EVERY),
        choices('Heure et titre en cours', 'infos', [[true, 'Affichés'], [false, 'Cachés']]),
        ui.el('p', { class: 'settings-hint', text: phone ? 'Glisse à gauche ou à droite pour changer de scène.' : 'Flèches gauche et droite : changer de scène. Haut et bas : changer les couleurs. Bouge la souris ou appuie sur une autre touche pour revenir à l’app.' }),
      );
    },
  });
}
