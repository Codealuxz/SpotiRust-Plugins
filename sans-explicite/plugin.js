export function activate(spotirust) {
  const { player, storage, ui } = spotirust;
  let skipped = storage.get('skipped', 0);
  let lastSkipped = null;

  player.onTrack((track) => {
    if (!track?.explicit || track.uri === lastSkipped) return;
    lastSkipped = track.uri;
    skipped += 1;
    storage.set('skipped', skipped);
    ui.toast(`Titre explicite passé : ${track.name}`);
    player.next();
  });

  ui.addSettingsPage({
    title: 'Sans explicite',
    intro: 'Les titres explicites sont passés dès qu’ils commencent.',
    render(page) {
      page.append(ui.el('section', { class: 'settings-section' }, [
        ui.el('h2', { class: 'section-title', text: `${skipped} titres passés depuis l’installation` }),
        ui.el('p', { class: 'settings-hint', text: 'Le marquage vient de Spotify : un titre mal étiqueté ne sera pas reconnu. Coupe le plugin pour tout réentendre.' }),
      ]));
    },
  });
}
