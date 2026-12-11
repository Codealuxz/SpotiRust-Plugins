const DIE = '<svg viewBox="0 0 24 24"><path d="M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Zm0 2a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1Zm2.5 1.5a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3Zm7 0a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3Zm-3.5 4a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3Zm-3.5 4a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3Zm7 0a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3Z"/></svg>';

export function activate(spotirust) {
  const { player, spotify, ui } = spotirust;
  let busy = false;

  ui.addButton({
    label: 'Coup de dé dans tes likés',
    svg: DIE,
    async onClick(event) {
      if (busy) return;
      busy = true;
      const button = event.currentTarget;
      button.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(360deg)' }], { duration: 500, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      try {
        const { total } = await spotify.get('/me/tracks', { limit: 1 });
        if (!total) {
          ui.toast('Aucun titre liké');
          return;
        }
        const offset = Math.floor(Math.random() * total);
        const { items } = await spotify.get('/me/tracks', { limit: 1, offset });
        const track = items?.[0]?.track ?? items?.[0]?.item;
        if (!track) return;
        await player.play({ uris: [track.uri] });
        ui.toast(`Au hasard : ${track.name}`);
      } catch (error) {
        spotirust.log('tirage impossible', error?.message ?? error);
        ui.toast('Tirage impossible pour l’instant');
      } finally {
        busy = false;
      }
    },
  });
}
