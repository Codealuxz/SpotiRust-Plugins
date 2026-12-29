// Les paroles défilent mot par mot sur un rouleau en relief : un onglet sur PC, le plein écran du lecteur sur téléphone.
const ICON = '<svg viewBox="0 0 24 24"><rect x="8" y="2" width="8" height="2" rx="1"/><rect x="5.5" y="5.75" width="13" height="2.75" rx="1.2"/><rect x="2" y="10" width="20" height="4.5" rx="1.6"/><rect x="5.5" y="16" width="13" height="2.75" rx="1.2"/><rect x="8" y="20.25" width="8" height="2" rx="1"/></svg>';
const MODES = [['courbe', 'Courbé'], ['incline', 'Incliné'], ['doux', 'Doux']];
const RELIEFS = [1, 1.25, 1.5];
// Auto : mot à mot quand les paroles portent un vrai rythme par mot, par groupes sinon.
const SPLITS = [['auto', 'Découpe auto'], ['mots', 'Mot à mot'], ['groupes', 'Par groupes']];
const LOADING_GRACE_MS = 400;

// Même révision que ce script : sinon une mise à jour garderait les anciens modules jusqu'au redémarrage de l'app.
const loadModules = () => Promise.all([
  import(`./scene.js${new URL(import.meta.url).search}`),
  import(`./rouleau.js${new URL(import.meta.url).search}`),
  import(`./paroles.js${new URL(import.meta.url).search}`),
  import(`./symboles.js${new URL(import.meta.url).search}`),
  import(`./couleur.js${new URL(import.meta.url).search}`),
]);

export async function activate(spotirust) {
  const { player, storage, ui } = spotirust;
  const { el } = ui;
  const [{ createScene, onPhone }, { Rouleau }, { openLyrics }, { symbolFor }, { coverColor }] = await loadModules();
  const phone = onPhone(ui);

  const known = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
  const settings = {
    mode: known(storage.get('mode'), MODES.map(([id]) => id), 'courbe'),
    relief: known(storage.get('relief'), RELIEFS, 1),
    split: known(storage.get('decoupe'), SPLITS.map(([id]) => id), 'auto'),
    symbols: storage.get('symboles', true) !== false,
  };
  let rouleau = null;
  let close = null;
  spotirust.onDispose(() => close?.());

  function tools() {
    const chip = (label, title, onClick) => el('button', { class: 'p3d-choix', attrs: { type: 'button', title }, on: { click: onClick } }, [el('span', { text: label })]);
    const save = (key, name, value) => {
      settings[key] = value;
      storage.set(name, value);
      paint();
      rouleau?.refresh();
    };
    const modes = MODES.map(([id, label]) => [id, chip(label, `Rouleau ${label.toLowerCase()}`, () => save('mode', 'mode', id))]);
    const symbols = chip('Symboles', 'Un pictogramme à côté des mots qui s’y prêtent', () => save('symbols', 'symboles', !settings.symbols));
    const relief = chip('', 'Force du relief', () => save('relief', 'relief', RELIEFS[(RELIEFS.indexOf(settings.relief) + 1) % RELIEFS.length]));
    const split = chip('', 'Un mot à la fois, ou quelques mots ensemble', () => save('split', 'decoupe', SPLITS[(SPLITS.findIndex(([id]) => id === settings.split) + 1) % SPLITS.length][0]));
    function paint() {
      modes.forEach(([id, node]) => node.setAttribute('aria-pressed', String(id === settings.mode)));
      symbols.setAttribute('aria-pressed', String(settings.symbols));
      split.firstChild.textContent = SPLITS.find(([id]) => id === settings.split)[1];
      relief.firstChild.textContent = `Relief ${String(settings.relief).replace('.', ',')}×`;
    }
    paint();
    return el('div', { class: 'p3d-reglages' }, [...modes.map(([, node]) => node), split, symbols, relief]);
  }

  function mount(view) {
    const stage = el('div', { class: 'p3d-scene', attrs: { 'aria-hidden': 'true' } });
    const cover = el('img', { class: 'p3d-pochette', attrs: { alt: '' } });
    const title = el('h2', { class: 'p3d-titre' });
    const artists = el('p', { class: 'p3d-artistes' });
    const note = el('p', { class: 'p3d-note' });
    const empty = el('div', { class: 'p3d-vide' }, [cover, title, artists, note]);
    const root = el('div', { class: 'p3d' }, [stage, empty, phone ? null : tools()]);
    view.append(root);
    empty.hidden = true;

    let uri;
    let stopped = false;
    let lyrics = null;
    let emptySince = 0;
    let failed = '';

    function sync({ track }) {
      if ((track?.uri ?? null) === uri) return;
      uri = track?.uri ?? null;
      title.textContent = track?.name ?? 'Rien en lecture';
      artists.textContent = (track?.artists ?? []).map((artist) => artist.name).join(', ');
      const url = track?.album?.images?.[0]?.url ?? null;
      cover.hidden = !url;
      if (url) cover.src = url;
      else cover.removeAttribute('src');
      emptySince = 0;
      const mine = uri;
      coverColor(url).then(({ hue, saturation }) => {
        if (stopped || mine !== uri) return;
        root.style.setProperty('--teinte', String(hue));
        root.style.setProperty('--vif', `${saturation}%`);
      });
    }
    const stopState = player.onChange(sync);
    sync(player.state());

    // Entre deux titres, la pochette n'apparaît que si les paroles se font attendre.
    function onEmpty(isEmpty, loading) {
      if (isEmpty) emptySince ||= performance.now();
      else emptySince = 0;
      const show = isEmpty && (!uri || performance.now() - emptySince > LOADING_GRACE_MS);
      if (empty.hidden === show) empty.hidden = !show;
      const text = failed || (!uri ? 'Lance un titre pour voir ses paroles.' : loading ? 'Recherche des paroles…' : 'Pas de paroles synchronisées pour ce titre.');
      if (note.textContent !== text) note.textContent = text;
    }

    const observer = new ResizeObserver(() => rouleau?.resize());
    openLyrics(spotirust, phone).then((source) => {
      if (stopped) return source.stop();
      lyrics = source;
      rouleau = new Rouleau(stage, {
        el, symbolFor, settings, onEmpty,
        read: source.read,
        position: () => player.position(),
        isPaused: () => player.state().paused,
        // Au doigt, toucher la scène montre les commandes : seul le PC saute au mot cliqué.
        onWord: phone ? null : (word) => word.seek(),
      });
      observer.observe(stage);
      return undefined;
    }).catch((error) => {
      spotirust.log('paroles inaccessibles :', error?.message ?? String(error));
      failed = 'Cette version de SpotiRust ne donne pas accès aux paroles.';
      emptySince = 1;
      onEmpty(true, false);
    });

    close = () => {
      if (stopped) return;
      stopped = true;
      observer.disconnect();
      stopState();
      rouleau?.stop();
      rouleau = null;
      lyrics?.stop();
    };
    return close;
  }

  if (phone) createScene(spotirust, { title: 'Paroles 3D', svg: ICON, mount, tools });
  else ui.addTab({ title: 'Paroles 3D', svg: ICON, render: mount });
}
