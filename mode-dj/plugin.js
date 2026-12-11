// Notation Camelot : deux tonalités voisines sur la roue s'enchaînent sans fausse note.
const NOTES = ['Do', 'Do♯', 'Ré', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];
const CAMELOT_MAJOR = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];
const CAMELOT_MINOR = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10];
const SAVE_AFTER_SECONDS = 30;
const MIN_CONFIDENCE = 0.25;
const TEMPO_TOLERANCE = 0.06;
const KEEP = 2000;
const DISC = '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 1 0 20a10 10 0 0 1 0-20Zm0 2a8 8 0 1 0 0 16a8 8 0 0 0 0-16Zm0 5a3 3 0 1 1 0 6a3 3 0 0 1 0-6Zm0 2a1 1 0 1 0 0 2a1 1 0 0 0 0-2Z"/></svg>';

const keyName = (key) => (key < 0 ? '—' : `${NOTES[key % 12]} ${key < 12 ? 'majeur' : 'mineur'}`);
const camelot = (key) => (key < 0 ? null : { number: key < 12 ? CAMELOT_MAJOR[key] : CAMELOT_MINOR[key % 12], letter: key < 12 ? 'B' : 'A' });
const camelotText = (key) => {
  const code = camelot(key);
  return code ? `${code.number}${code.letter}` : '—';
};

function keysMatch(a, b) {
  const [x, y] = [camelot(a), camelot(b)];
  if (!x || !y) return false;
  const distance = Math.min((x.number - y.number + 12) % 12, (y.number - x.number + 12) % 12);
  return (x.letter === y.letter && distance <= 1) || (x.number === y.number);
}

function tempoMatch(a, b) {
  return [1, 2, 0.5].some((ratio) => Math.abs(a / (b * ratio) - 1) <= TEMPO_TOLERANCE);
}

export function activate(spotirust) {
  const { effect, player, storage, ui } = spotirust;
  const library = storage.get('tracks', {});
  let current = player.state().track ?? null;
  let reading = { bpm: 0, bpm_confidence: 0, key: -1, key_confidence: 0, seconds: 0 };
  const listeners = new Set();

  function remember() {
    if (!current?.uri || reading.seconds < SAVE_AFTER_SECONDS) return;
    if (reading.bpm_confidence < MIN_CONFIDENCE || reading.key_confidence < MIN_CONFIDENCE) return;
    library[current.uri] = {
      name: current.name,
      artist: current.artists?.map((artist) => artist.name).join(', ') ?? '',
      bpm: Math.round(reading.bpm * 10) / 10,
      key: Math.round(reading.key),
      at: Date.now(),
    };
    const entries = Object.entries(library);
    if (entries.length > KEEP) {
      entries.sort((a, b) => a[1].at - b[1].at).slice(0, entries.length - KEEP).forEach(([uri]) => delete library[uri]);
    }
    storage.set('tracks', library);
  }

  effect.watch((values) => {
    reading = values;
    remember();
    for (const listener of listeners) listener();
  }, { fps: 4 });

  player.onTrack((track) => {
    if (track?.uri === current?.uri) return;
    current = track;
    effect.clear();
    reading = { bpm: 0, bpm_confidence: 0, key: -1, key_confidence: 0, seconds: 0 };
    for (const listener of listeners) listener();
  });

  function suggestions() {
    if (reading.key < 0 || reading.bpm <= 0) return [];
    const key = Math.round(reading.key);
    return Object.entries(library)
      .filter(([uri, entry]) => uri !== current?.uri && keysMatch(key, entry.key) && tempoMatch(reading.bpm, entry.bpm))
      .sort((a, b) => Math.abs(a[1].bpm - reading.bpm) - Math.abs(b[1].bpm - reading.bpm))
      .slice(0, 12);
  }

  ui.addTab({
    title: 'DJ',
    svg: DISC,
    render(view) {
      const bpm = ui.el('strong', { class: 'dj-big' });
      const bpmBar = ui.el('i');
      const key = ui.el('strong', { class: 'dj-big' });
      const keyText = ui.el('span', { class: 'dj-sub' });
      const keyBar = ui.el('i');
      const status = ui.el('p', { class: 'settings-hint' });
      const list = ui.el('div', { class: 'dj-list' });
      const count = ui.el('p', { class: 'settings-hint' });
      let lastSuggestions = '';

      const paint = () => {
        const listening = reading.seconds > 0.5;
        bpm.textContent = reading.bpm > 0 ? Math.round(reading.bpm).toString() : '—';
        key.textContent = camelotText(Math.round(reading.key));
        keyText.textContent = keyName(Math.round(reading.key));
        bpmBar.style.transform = `scaleX(${reading.bpm_confidence})`;
        keyBar.style.transform = `scaleX(${reading.key_confidence})`;
        status.textContent = !listening
          ? 'Lance un titre : l’analyse écoute ce qui sort de SpotiRust.'
          : reading.seconds < SAVE_AFTER_SECONDS
            ? `Analyse en cours : ${Math.round(reading.seconds)} s sur ${SAVE_AFTER_SECONDS}. Les valeurs se précisent.`
            : 'Titre analysé et retenu pour les suggestions.';
        const found = suggestions();
        const signature = found.map(([uri]) => uri).join();
        if (signature !== lastSuggestions) {
          lastSuggestions = signature;
          list.replaceChildren(...(found.length
            ? found.map(([uri, entry], index) => {
                const row = ui.el('button', { class: 'dj-row', attrs: { type: 'button', title: 'Lancer ce titre' }, on: { click: () => player.play({ uris: [uri] }) } }, [
                  ui.el('span', { class: 'dj-code', text: camelotText(entry.key) }),
                  ui.el('span', { class: 'dj-name', text: entry.name }),
                  ui.el('span', { class: 'dj-artist', text: entry.artist }),
                  ui.el('span', { class: 'dj-bpm', text: `${Math.round(entry.bpm)} BPM` }),
                ]);
                row.style.animationDelay = `${index * 50}ms`;
                return row;
              })
            : [ui.el('p', { class: 'settings-hint', text: 'Pas encore de titre compatible parmi ceux analysés. Plus tu écoutes, plus la liste se remplit.' })]));
        }
        count.textContent = `${Object.keys(library).length} titres analysés`;
      };

      view.append(ui.el('div', { class: 'dj' }, [
        ui.el('h1', { text: 'Mode DJ' }),
        ui.el('div', { class: 'dj-meters' }, [
          ui.el('div', { class: 'dj-meter' }, [ui.el('span', { class: 'dj-label', text: 'Tempo' }), bpm, ui.el('span', { class: 'dj-sub', text: 'BPM' }), ui.el('div', { class: 'dj-trust', attrs: { title: 'Fiabilité' } }, [bpmBar])]),
          ui.el('div', { class: 'dj-meter' }, [ui.el('span', { class: 'dj-label', text: 'Tonalité' }), key, keyText, ui.el('div', { class: 'dj-trust', attrs: { title: 'Fiabilité' } }, [keyBar])]),
        ]),
        status,
        ui.el('h2', { class: 'section-title', text: 'S’enchaînent bien' }),
        list,
        count,
      ]));
      paint();
      listeners.add(paint);
      return () => listeners.delete(paint);
    },
  });

  ui.style(`
    .dj { display: grid; gap: 14px; padding: 28px 32px; max-width: 880px; }
    .dj h1 { margin: 0; font-size: 30px; }
    .dj-meters { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; }
    .dj-meter { display: grid; gap: 4px; padding: 22px 24px; border-radius: 24px; background: var(--raised); animation: dj-in 420ms var(--ease) backwards; }
    .dj-meter:nth-child(2) { animation-delay: 60ms; }
    .dj-label { font-size: 12px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--faint); }
    .dj-big { font-size: 56px; line-height: 1; font-weight: 800; color: var(--text); font-variant-numeric: tabular-nums; }
    .dj-sub { font-size: 14px; color: var(--muted); }
    .dj-trust { height: 4px; margin-top: 10px; border-radius: 4px; background: var(--line); overflow: hidden; }
    .dj-trust i { display: block; height: 100%; background: var(--accent); transform-origin: left; transition: transform 400ms var(--ease); }
    .dj-list { display: grid; gap: 4px; }
    .dj-row { display: grid; grid-template-columns: 48px 1.3fr 1fr auto; align-items: center; gap: 12px; padding: 10px 14px; border-radius: 14px; color: var(--text); text-align: left; transition: background-color 160ms var(--ease), transform 160ms var(--ease); animation: dj-in 360ms var(--ease) backwards; }
    .dj-row:hover { background: var(--raised); }
    .dj-row:active { transform: scale(0.98); }
    .dj-code { font-weight: 800; color: var(--accent); }
    .dj-name { font-weight: 600; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .dj-artist { color: var(--muted); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .dj-bpm { color: var(--muted); font-variant-numeric: tabular-nums; }
    @keyframes dj-in { from { opacity: 0; transform: translateY(6px); } }
    @media (prefers-reduced-motion: reduce) { .dj-meter, .dj-row { animation: none; } }
  `);
}
