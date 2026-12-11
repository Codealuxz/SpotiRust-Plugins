// Un titre est « zappé » s'il change avant la moitié et avant 30 secondes de la fin.
const SKIP_RATIO = 0.5;
const KEEP = 300;

export function activate(spotirust) {
  const { player, storage, ui } = spotirust;
  const skips = storage.get('skips', {});
  let current = player.state().track ?? null;
  let lastPosition = 0;

  player.onTick(() => {
    lastPosition = player.position();
  });

  player.onTrack((track) => {
    const previous = current;
    current = track;
    if (!previous?.uri || !previous.duration_ms) return;
    if (lastPosition > 0 && lastPosition < previous.duration_ms * SKIP_RATIO) {
      const entry = skips[previous.uri] ?? { name: previous.name, artist: previous.artists?.map((artist) => artist.name).join(', ') ?? '', count: 0 };
      entry.count += 1;
      entry.at = Date.now();
      skips[previous.uri] = entry;
      const sorted = Object.entries(skips).sort((a, b) => b[1].count - a[1].count).slice(0, KEEP);
      storage.set('skips', Object.fromEntries(sorted));
    }
    lastPosition = 0;
  });

  ui.addTab({
    title: 'Zappés',
    svg: '<svg viewBox="0 0 24 24"><path d="M5 5.6v12.8a1 1 0 0 0 1.5.9l9-6.4a1 1 0 0 0 0-1.8l-9-6.4A1 1 0 0 0 5 5.6ZM18 5a1 1 0 0 1 1 1v12a1 1 0 1 1-2 0V6a1 1 0 0 1 1-1Z"/></svg>',
    render(view) {
      const rows = Object.entries(storage.get('skips', {})).sort((a, b) => b[1].count - a[1].count);
      const list = rows.length
        ? rows.map(([uri, entry]) => ui.el('button', { class: 'zappes-row', attrs: { type: 'button', title: 'Lancer ce titre' }, on: { click: () => player.play({ uris: [uri] }) } }, [
            ui.el('span', { class: 'zappes-count', text: String(entry.count) }),
            ui.el('span', { class: 'zappes-name', text: entry.name }),
            ui.el('span', { class: 'zappes-artist', text: entry.artist }),
          ]))
        : [ui.el('p', { class: 'settings-hint', text: 'Rien de zappé pour l’instant. Passe des titres et reviens voir.' })];
      const clear = ui.el('button', { class: 'fx-ghost', text: 'Tout oublier', attrs: { type: 'button' }, on: { click: () => {
        storage.set('skips', {});
        for (const key of Object.keys(skips)) delete skips[key];
        ui.navigate({ name: 'home' });
      } } });
      view.append(ui.el('div', { class: 'zappes' }, [
        ui.el('div', { class: 'zappes-head' }, [ui.el('h1', { text: 'Titres zappés' }), rows.length ? clear : null]),
        ui.el('p', { class: 'settings-hint', text: 'Les titres que tu passes le plus souvent avant leur moitié.' }),
        ...list,
      ]));
    },
  });

  ui.style(`
    .zappes { display: grid; gap: 6px; padding: 28px 32px; }
    .zappes-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
    .zappes-head h1 { margin: 0; font-size: 30px; }
    .zappes-row { display: grid; grid-template-columns: 44px 1fr 1fr; align-items: center; gap: 12px; padding: 10px 14px; border-radius: 14px; text-align: left; color: var(--text); transition: background-color 160ms var(--ease); animation: zappes-in 360ms var(--ease) backwards; }
    .zappes-row:hover { background: var(--raised); }
    .zappes-count { font-weight: 800; color: var(--accent); font-variant-numeric: tabular-nums; }
    .zappes-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .zappes-artist { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    @keyframes zappes-in { from { opacity: 0; transform: translateY(6px); } }
    @media (prefers-reduced-motion: reduce) { .zappes-row { animation: none; } }
  `);
}
