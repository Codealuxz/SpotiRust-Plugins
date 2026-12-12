// Seules tes propres playlists sont analysées : Spotify refuse de modifier celles des autres.
const PAGE = 50;
const CONCURRENCY = 2;
const ICON = '<svg viewBox="0 0 24 24"><path d="M8 3h9a3 3 0 0 1 3 3v9a1 1 0 1 1-2 0V6a1 1 0 0 0-1-1H8a1 1 0 0 1 0-2Zm-3 4h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm0 2v10h9V9Z"/></svg>';

const normalise = (text) => String(text ?? '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[̀-ͯ]/g, '')
  .replace(/\s*[([].*?(remaster|version|edit|mix|live|mono|stereo|deluxe).*?[)\]]/g, '')
  .replace(/\s+-\s+.*(remaster|version|edit|live).*$/g, '')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

export function activate(spotirust) {
  const { spotify, ui, player } = spotirust;
  let report = null;
  let scanning = false;
  const listeners = new Set();
  const changed = () => listeners.forEach((listener) => listener());

  async function pages(path, onPage) {
    for (let offset = 0; ; offset += PAGE) {
      const page = await spotify.get(path, { limit: PAGE, offset });
      onPage(page?.items ?? []);
      if (!page?.next || offset + PAGE >= (page.total ?? 0)) return;
    }
  }

  async function scanPlaylist(playlist) {
    const tracks = [];
    await pages(`/playlists/${playlist.id}/items`, (items) => {
      for (const entry of items) {
        const track = entry?.item ?? entry?.track;
        if (track?.uri?.startsWith('spotify:track:')) tracks.push({ uri: track.uri, name: track.name, artist: track.artists?.[0]?.name ?? '', position: tracks.length });
      }
    });
    const groups = new Map();
    for (const track of tracks) {
      const key = `${normalise(track.name)}|${normalise(track.artist)}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(track);
    }
    return [...groups.values()].filter((group) => group.length > 1).map((group) => ({
      playlist,
      tracks: group,
      exact: group.every((track) => track.uri === group[0].uri),
    }));
  }

  async function scan() {
    if (scanning) return;
    scanning = true;
    report = { done: 0, total: 0, groups: [], failed: 0 };
    changed();
    try {
      const me = await spotify.get('/me');
      const playlists = [];
      await pages('/me/playlists', (items) => playlists.push(...items.filter((playlist) => playlist?.owner?.id === me.id)));
      report.total = playlists.length;
      changed();
      const queue = [...playlists];
      await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
        while (queue.length) {
          const playlist = queue.shift();
          try {
            report.groups.push(...(await scanPlaylist(playlist)));
          } catch (error) {
            report.failed += 1;
            spotirust.log(`${playlist.name} illisible`, error?.message ?? error);
          }
          report.done += 1;
          changed();
        }
      }));
    } catch (error) {
      ui.toast('Analyse impossible pour l’instant');
      spotirust.log('analyse impossible', error?.message ?? error);
    } finally {
      scanning = false;
      changed();
    }
  }

  // Spotify retire toutes les occurrences d'un titre : pour un doublon exact, on remet aussitôt une seule copie à sa première place.
  async function fix(group, keep) {
    const playlistPath = `/playlists/${group.playlist.id}/items`;
    if (group.exact) {
      await spotify.del(playlistPath, { body: { items: [{ uri: keep.uri }] } });
      await spotify.post(playlistPath, { body: { uris: [keep.uri], position: keep.position } });
    } else {
      const extra = [...new Set(group.tracks.filter((track) => track.uri !== keep.uri).map((track) => track.uri))];
      await spotify.del(playlistPath, { body: { items: extra.map((uri) => ({ uri })) } });
    }
    report.groups = report.groups.filter((other) => other !== group);
    changed();
  }

  ui.addTab({
    title: 'Doublons',
    svg: ICON,
    render(view) {
      const body = ui.el('div', { class: 'dbl-body' });
      const start = ui.el('button', { class: 'button dbl-start', attrs: { type: 'button' }, on: { click: scan } });

      const paint = () => {
        start.textContent = scanning ? 'Analyse en cours…' : report ? 'Relancer l’analyse' : 'Analyser mes playlists';
        start.disabled = scanning;
        if (!report) {
          body.replaceChildren(ui.el('p', { class: 'settings-hint', text: 'L’analyse lit chacune de tes playlists. Compte une à deux minutes si tu en as beaucoup.' }));
          return;
        }
        const progress = report.total ? Math.round((report.done / report.total) * 100) : 0;
        const head = ui.el('p', { class: 'settings-hint', text: scanning
          ? `${report.done} playlists lues sur ${report.total} (${progress} %)`
          : `${report.groups.length} doublons dans ${report.total} playlists${report.failed ? `, ${report.failed} illisibles` : ''}.` });
        const cards = report.groups.slice(0, 200).map((group, index) => {
          const rows = group.tracks.map((track, position) => {
            const keep = ui.el('button', { class: 'fx-ghost', text: group.exact ? 'Garder une seule copie' : 'Garder celle-ci', attrs: { type: 'button' }, on: { click: async (event) => {
              event.currentTarget.disabled = true;
              try {
                await fix(group, track);
                ui.toast(`« ${track.name} » : doublon retiré de ${group.playlist.name}`);
              } catch (error) {
                event.currentTarget.disabled = false;
                ui.toast('Spotify a refusé la modification');
                spotirust.log('retrait refusé', error?.message ?? error);
              }
            } } });
            const label = ui.el('button', { class: 'dbl-track', attrs: { type: 'button', title: 'Écouter' }, on: { click: () => player.play({ uris: [track.uri] }) } }, [
              ui.el('span', { class: 'dbl-name', text: track.name }),
              ui.el('span', { class: 'dbl-meta', text: `${track.artist} · position ${track.position + 1}` }),
            ]);
            return ui.el('div', { class: 'dbl-row' }, [label, group.exact && position > 0 ? null : keep]);
          });
          const card = ui.el('article', { class: 'dbl-card' }, [
            ui.el('div', { class: 'dbl-card-head' }, [
              ui.el('strong', { text: group.playlist.name }),
              ui.el('span', { class: 'plugin-tag', text: group.exact ? 'Même titre ajouté deux fois' : 'Plusieurs versions' }),
            ]),
            ...rows,
          ]);
          card.style.animationDelay = `${Math.min(index, 10) * 40}ms`;
          return card;
        });
        body.replaceChildren(head, ...cards);
      };

      view.append(ui.el('div', { class: 'dbl' }, [
        ui.el('div', { class: 'dbl-head' }, [ui.el('h1', { text: 'Doublons' }), start]),
        body,
      ]));
      paint();
      listeners.add(paint);
      return () => listeners.delete(paint);
    },
  });

  ui.style(`
    .dbl { display: grid; gap: 14px; padding: 28px 32px; max-width: 900px; }
    .dbl-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
    .dbl-head h1 { margin: 0; font-size: 30px; }
    .dbl-start:active { transform: scale(0.97); }
    .dbl-body { display: grid; gap: 12px; }
    .dbl-card { display: grid; gap: 6px; padding: 16px 18px; border-radius: 20px; background: var(--raised); animation: dbl-in 360ms var(--ease) backwards; }
    .dbl-card-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; color: var(--text); }
    .dbl-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .dbl-track { display: grid; gap: 2px; min-width: 0; text-align: left; color: var(--text); }
    .dbl-name { font-weight: 600; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .dbl-meta { font-size: 12.5px; color: var(--muted); }
    @keyframes dbl-in { from { opacity: 0; transform: translateY(6px); } }
    @media (prefers-reduced-motion: reduce) { .dbl-card { animation: none; } }
  `);
}
