// Les paroles viennent de SpotiRust, qui les a déjà cherchées et calées : ce module lit les lignes affichées et le mot allumé.
const DESKTOP = { list: '.lyrics-lines', line: '.lyrics-line', word: '.lyrics-word', loading: '.lyrics-skeleton' };
const PHONE = { list: '.np-lines', line: '.np-line', word: '.np-word', loading: '.np-lyrics-loading' };
const LYRICS_TAB = 1;
// Le téléphone ne dit pas quand un mot finit : sa durée est estimée comme le fait l'app, au prorata des lettres.
const MS_PER_LETTER = 85;
const LETTER_PADDING = 2;
const LAST_WORD_SLACK = 1.6;
const MIN_WORDS_TO_JUDGE = 4;
const ESTIMATE_TOLERANCE_MS = 90;
const MAX_READ_GAP_MS = 60;

const weightOf = (word) => word.text.length + LETTER_PADDING;

// Sans horodatage par mot, SpotiRust étale les mots d'une ligne selon leur longueur : un rythme aussi régulier trahit l'estimation.
export function looksEstimated(words, onsets) {
  const before = words.map((_, index) => words.slice(0, index).reduce((sum, word) => sum + weightOf(word), 0));
  const scale = (onsets.at(-1) - onsets[0]) / before.at(-1);
  return onsets.every((onset, index) => Math.abs(onset - onsets[0] - before[index] * scale) <= ESTIMATE_TOLERANCE_MS);
}

function reader(root, selectors, { hasProgress, position }) {
  let list = null;
  let lines = [];
  let words = [];
  let held = null;
  let heldAt = 0;
  let onsets = [];
  let lastRead = 0;
  let timed = null;

  function scan() {
    const found = root.querySelector(selectors.list);
    if (found === list) return;
    list = found;
    held = null;
    onsets = [];
    timed = null;
    words = [];
    lines = [...(list?.querySelectorAll(selectors.line) ?? [])].map((node, index) => {
      const own = [...node.querySelectorAll(selectors.word)].map((word) => ({ node: word, text: word.textContent.trim(), line: index, seek: () => node.click() })).filter((word) => word.text);
      const first = words.length;
      own.forEach((word) => { word.index = words.length; words.push(word); });
      return { node, first, count: own.length };
    });
  }

  // Juge sur une ligne entendue en entier, sans saut ni image manquée ; un seul vrai décalage suffit.
  function judge(line, word, now, smooth) {
    if (word.index === line.first) onsets = [now];
    else if (smooth && onsets.length === word.index - line.first) onsets.push(now);
    else onsets = [];
    if (timed || line.count < MIN_WORDS_TO_JUDGE || onsets.length !== line.count) return;
    timed = !looksEstimated(words.slice(line.first, line.first + line.count), onsets);
  }

  // `current` : le mot chanté. Sinon `next` : le premier mot à venir (words.length après le dernier).
  return function read() {
    scan();
    const clock = performance.now();
    const smooth = clock - lastRead <= MAX_READ_GAP_MS;
    lastRead = clock;
    const base = { words, timed, progress: 0, loading: !list && Boolean(root.querySelector(selectors.loading)) };
    const line = lines.find(({ node }) => node.classList.contains('is-active'));
    if (!line) return { ...base, current: null, next: 0 };
    const end = line.first + line.count;
    const lit = line.node.querySelector(`${selectors.word}.is-singing`);
    const word = lit && words.slice(line.first, end).find(({ node }) => node === lit);
    if (!word) return { ...base, current: null, next: line.count ? line.first : end };
    const now = position();
    if (word !== held) {
      held = word;
      heldAt = now;
      judge(line, word, now, smooth);
    }
    const length = weightOf(word) * MS_PER_LETTER;
    const elapsed = (now - heldAt) / length;
    const progress = Math.min(1, Math.max(0, hasProgress ? Number(lit.style.getPropertyValue('--p')) : elapsed));
    const sung = hasProgress ? progress >= 1 : elapsed > LAST_WORD_SLACK;
    return word.index === end - 1 && sung ? { ...base, current: null, next: end } : { ...base, progress, current: word, next: word.index + 1 };
  };
}

async function desktopLyrics({ player }) {
  const { createLyricsPane } = await import('/js/lyrics.js');
  const pane = createLyricsPane({ getScroller: () => null });
  const holder = document.createElement('div');
  holder.hidden = true;
  holder.append(pane.node);
  document.body.append(holder);
  const show = (state) => pane.show(state.track, state.duration || state.track?.duration_ms || 0);
  const stop = player.onChange(show);
  show(player.state());
  const read = reader(holder, DESKTOP, { hasProgress: true, position: () => player.position() });
  return {
    read: () => {
      pane.tick();
      return read();
    },
    stop() {
      stop();
      holder.remove();
    },
  };
}

function phoneLyrics({ player }) {
  const root = document.querySelector('.np');
  // À la verticale, l'app ne suit les paroles que si leur onglet est choisi.
  const tabs = [...root.querySelectorAll('.np-tab')];
  const before = tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
  if (before !== LYRICS_TAB) tabs[LYRICS_TAB]?.click();
  return {
    read: reader(root, PHONE, { hasProgress: false, position: () => player.position() }),
    stop() {
      if (before !== LYRICS_TAB) tabs[before]?.click();
    },
  };
}

export const openLyrics = async (spotirust, phone) => (phone ? phoneLyrics(spotirust) : desktopLyrics(spotirust));
