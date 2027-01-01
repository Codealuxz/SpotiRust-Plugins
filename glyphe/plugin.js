// L'effet mesure le son, moteur.js dessine la mosaïque. Ni lecture des mesures ni dessin tant que Glyphe est fermé.
const ICON = '<svg viewBox="0 0 24 24"><circle cx="6.5" cy="6.5" r="4"/><rect x="13.5" y="2.5" width="8" height="8" rx="1"/><path d="M2.5 13.5h4a4 4 0 0 1 0 8h-4Z"/><circle cx="15.5" cy="15.5" r="2"/><circle cx="19.5" cy="15.5" r="2"/><circle cx="15.5" cy="19.5" r="2"/><circle cx="19.5" cy="19.5" r="2"/></svg>';
const FRESH_MS = 500;
const SILENT_HINT_MS = 4000;
// Le panneau latéral s'ouvre en glissant : la grille n'est refaite qu'une fois la taille stable.
const RESIZE_SETTLE_MS = 140;

// Même révision que ce script : sans elle, une mise à jour garderait l'ancien moteur jusqu'au redémarrage de l'app.
const loadEngine = () => import(`./moteur.js${new URL(import.meta.url).search}`);
const loadScene = () => import(`./scene.js${new URL(import.meta.url).search}`);

export async function activate(spotirust) {
  const { effect, player, ui } = spotirust;
  const { createScene, onPhone } = await loadScene();
  const phone = onPhone(ui);

  function run({ Analysis, Visualizer, BAND_COUNT }, canvas, caption) {
    const analysis = new Analysis();
    const visualizer = new Visualizer(canvas, analysis, { reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches });
    let uri = null;
    let name = '';
    let lastTick = -1;
    let heardAt = performance.now();

    const describe = (silent) => {
      const text = !uri ? 'Lance un titre pour réveiller les glyphes.' : silent ? 'Aucun son reçu : la lecture doit passer par SpotiRust sur cet appareil.' : phone ? '' : name;
      if (caption.textContent !== text) caption.textContent = text;
    };

    function sync(state) {
      visualizer.setPaused(state.paused || !state.track);
      const track = state.track;
      if (!track || track.uri === uri) return;
      uri = track.uri;
      const artists = (track.artists ?? []).map((artist) => artist.name).join(', ');
      name = [track.name, artists].filter(Boolean).join(' · ');
      heardAt = performance.now();
      visualizer.showTrack(track.name ?? '', artists);
      visualizer.setCover(track.album?.images?.[0]?.url ?? track.images?.[0]?.url ?? null);
      describe(false);
    }

    const stopState = player.onChange(sync);
    sync(player.state());
    describe(false);

    effect.set('listen', 1);
    const stopWatch = effect.watch((byId, values) => {
      const now = performance.now();
      const playing = Boolean(uri) && !player.state().paused;
      const tick = values[BAND_COUNT + 1] ?? -1;
      if (tick !== lastTick || !playing) heardAt = now;
      lastTick = tick;
      analysis.ingest(values.slice(0, BAND_COUNT), values[BAND_COUNT] ?? 0, playing && now - heardAt < FRESH_MS);
      describe(playing && now - heardAt > SILENT_HINT_MS);
    }, { fps: 30 });

    let settling = 0;
    const observer = new ResizeObserver(() => {
      clearTimeout(settling);
      settling = setTimeout(() => visualizer.resize(), RESIZE_SETTLE_MS);
    });
    observer.observe(canvas);
    visualizer.start();

    return () => {
      clearTimeout(settling);
      observer.disconnect();
      stopWatch();
      effect.set('listen', 0);
      stopState();
      visualizer.dispose();
    };
  }

  // L'app a pu être quittée avec l'onglet ouvert : le réglage enregistré repart éteint.
  effect.set('listen', 0);
  let close = null;
  spotirust.onDispose(() => close?.());

  function mount(view) {
    const canvas = ui.el('canvas', { attrs: { role: 'img', 'aria-label': 'Mosaïque de glyphes animée par la musique' } });
    const caption = ui.el('p', { class: 'glyphe-caption' });
    view.append(ui.el('div', { class: 'glyphe' }, [canvas, caption]));

    let left = false;
    let stop = null;
    loadEngine()
      .then((engine) => {
        if (!left) stop = run(engine, canvas, caption);
      })
      .catch((error) => {
        spotirust.log('moteur indisponible :', error?.message ?? String(error));
        caption.textContent = 'Glyphe n’a pas pu démarrer sur cet appareil.';
      });

    close = () => {
      left = true;
      stop?.();
      stop = null;
    };
    return close;
  }

  if (phone) {
    createScene(spotirust, { title: 'Glyphe', svg: ICON, mount });
    return;
  }

  // L'écoute suit l'onglet : son interrupteur n'a pas à s'afficher.
  ui.addSettingsPage({
    title: 'Glyphe',
    replacesControls: true,
    render(page) {
      page.append(ui.el('p', { class: 'settings-hint', text: 'Ouvre l’onglet Glyphe dans le menu de gauche. Le son n’est analysé que pendant qu’il est ouvert.' }));
    },
  });
  ui.addTab({ title: 'Glyphe', svg: ICON, render: mount });
}
