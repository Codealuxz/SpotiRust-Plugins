// Crossfade en secours : quand Spotify refuse de lancer un titre, le même titre est cherché et lu sur Crossfade.
const DASHBOARD = 'dev.cf-music.fr';
// Même préfixe que l'ancienne version intégrée : les correspondances déjà trouvées restent valables.
const MATCH_PREFIX = 'spotirust.sbm.match.';
// Un titre introuvable est recherché de nouveau au bout d'une semaine : le catalogue grandit.
const MATCH_RETRY_MS = 7 * 24 * 3600 * 1000;
const DURATION_TOLERANCE_S = 3;
const MIN_TITLE_OVERLAP = 0.6;
const SEARCH_LIMIT = 10;
const KNOWN_LIMIT = 2000;
const WALK_DEPTH = 6;
const SKIP_LIMIT = 8;
const CLIENT_ID_LENGTH = 32;
const POLL_MS = 2000;
const POLL_LIMIT_MS = 180000;
const TRACK_URI = /^spotify:track:[0-9A-Za-z]{22}$/;

function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\s[-–]\s.*(remaster|version|edit|mix|live|mono|stereo).*$/i, '')
    .replace(/[([].*?(feat|ft\.|with|remaster|version|edit).*?[)\]]/gi, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const tokens = (text) => new Set(normalize(text).split(' ').filter(Boolean));

function overlap(first, second) {
  const a = tokens(first);
  const b = tokens(second);
  if (!a.size || !b.size) return 0;
  let common = 0;
  for (const token of a) if (b.has(token)) common += 1;
  return common / Math.min(a.size, b.size);
}

// Même règle que l'app iPhone : durée à 3 s près, titre qui se recoupe, artiste en départage.
function pickMatch(track, candidates) {
  const target = track.durationMs / 1000;
  const artists = track.artists.map((artist) => artist.name).join(' ');
  return candidates
    .filter((candidate) => Math.abs(candidate.duration - target) <= DURATION_TOLERANCE_S && overlap(track.name, candidate.title) >= MIN_TITLE_OVERLAP)
    .map((candidate) => ({ candidate, score: overlap(track.name, candidate.title) * 2 + overlap(artists, `${candidate.artist} ${candidate.title}`) - Math.abs(candidate.duration - target) / 10 }))
    .sort((first, second) => second.score - first.score)[0]?.candidate ?? null;
}

function slim(track) {
  return {
    uri: track.uri,
    name: track.name,
    artists: (track.artists ?? []).map((artist) => ({ name: artist?.name ?? '', uri: artist?.uri ?? null })),
    // Une seule pochette, la plus petite : le registre suit des milliers de titres.
    album: track.album ? { name: track.album.name ?? '', images: Array.isArray(track.album.images) ? track.album.images.slice(-1) : [] } : null,
    durationMs: track.duration_ms ?? 0,
  };
}

export function activate(spotirust) {
  const { ui, player, spotify, log } = spotirust;
  const sbm = spotirust.sbm;
  if (!sbm) {
    log('pont Crossfade indisponible : mets SpotiRust à jour');
    return;
  }

  let cachedState = null;
  async function sbmState(fresh = false) {
    if (!cachedState || fresh) cachedState = await sbm.request('sbm_state');
    return cachedState;
  }
  async function change(type, fields = {}) {
    const reply = await sbm.request(type, fields);
    if (!reply?.error) cachedState = reply;
    return reply;
  }

  // Titres vus passer dans les réponses de Spotify : de quoi les chercher sur Crossfade sans redemander à Spotify.
  const known = new Map();
  function walk(value, depth) {
    if (!value || typeof value !== 'object' || depth > WALK_DEPTH) return;
    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1);
      return;
    }
    if (value.type === 'track' && typeof value.uri === 'string' && TRACK_URI.test(value.uri) && typeof value.name === 'string') {
      if (known.size >= KNOWN_LIMIT) known.delete(known.keys().next().value);
      known.set(value.uri, slim(value));
      return;
    }
    for (const child of Object.values(value)) walk(child, depth + 1);
  }
  spotify.onResponse((path, body) => walk(body, 0));

  async function resolve(track) {
    const key = MATCH_PREFIX + track.uri;
    try {
      const stored = JSON.parse(localStorage.getItem(key));
      if (stored && (stored.id || Date.now() - stored.at < MATCH_RETRY_MS)) return stored.id ?? null;
    } catch {
      localStorage.removeItem(key);
    }
    const query = `${normalize(track.name)} ${track.artists[0]?.name ?? ''}`.trim();
    const reply = await sbm.request('sbm_search', { query, limit: SEARCH_LIMIT });
    if (reply?.error) throw new Error(reply.error);
    const match = pickMatch(track, Array.isArray(reply?.tracks) ? reply.tracks : []);
    const id = match?.id != null ? String(match.id) : null;
    localStorage.setItem(key, JSON.stringify({ id, at: Date.now() }));
    return id;
  }

  const audio = new Audio();
  audio.preload = 'auto';
  const backup = { active: false, uris: [], index: 0, turn: 0, track: null, listener: null, warned: false };

  function report() {
    backup.listener?.({
      track: backup.track,
      paused: audio.paused,
      position: Math.round((audio.currentTime || 0) * 1000),
      duration: Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) : backup.track?.durationMs ?? 0,
    });
  }

  for (const event of ['play', 'pause', 'loadedmetadata', 'seeked']) audio.addEventListener(event, report);
  audio.addEventListener('ended', () => {
    if (backup.active) playFrom(backup.index + 1).catch((error) => log(`suite impossible (${error.message})`));
  });
  audio.addEventListener('error', () => {
    if (backup.active) log(`flux illisible (${audio.error?.code ?? '?'})`);
  });

  // Lance la liste à partir de `index` ; les titres absents de Crossfade sont sautés. Faux si rien n'a pu être lu.
  async function playFrom(index, positionMs = 0, step = 1) {
    const turn = ++backup.turn;
    const state = await sbmState();
    for (let skipped = 0; skipped < SKIP_LIMIT && index >= 0 && index < backup.uris.length; skipped += 1, index += step) {
      const track = known.get(backup.uris[index]);
      if (!track) continue;
      let id = null;
      try {
        id = await resolve(track);
      } catch (error) {
        log(`recherche refusée (${error.message})`);
        return false;
      }
      if (turn !== backup.turn) return true;
      if (!id) continue;
      backup.index = index;
      backup.track = track;
      backup.active = true;
      audio.src = `${location.origin}/sbm/stream/${encodeURIComponent(id)}?k=${encodeURIComponent(state.streamKey)}`;
      if (positionMs > 0) audio.addEventListener('loadedmetadata', () => { audio.currentTime = positionMs / 1000; }, { once: true });
      report();
      try {
        await audio.play();
      } catch (error) {
        log(`lecture refusée (${error.name})`);
        return false;
      }
      if (!backup.warned) {
        backup.warned = true;
        ui.toast('Spotify ne répond pas : lecture via Crossfade');
      }
      return true;
    }
    return false;
  }

  function stop() {
    if (!backup.active) return;
    backup.active = false;
    backup.turn += 1;
    backup.warned = false;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }

  player.registerFallback({
    async available() {
      const state = await sbmState().catch(() => null);
      return Boolean(state?.connected && state?.backup);
    },
    play(uris, index, positionMs = 0) {
      backup.uris = uris.filter((uri) => TRACK_URI.test(uri));
      if (!backup.uris.length) return false;
      return playFrom(Math.max(0, Math.min(index, backup.uris.length - 1)), positionMs);
    },
    stop,
    async toggle() {
      if (audio.paused) await audio.play();
      else audio.pause();
    },
    next: () => playFrom(backup.index + 1),
    async previous() {
      if (audio.currentTime > 3 || backup.index === 0) {
        audio.currentTime = 0;
        return true;
      }
      return playFrom(backup.index - 1, 0, -1);
    },
    seek(milliseconds) {
      audio.currentTime = milliseconds / 1000;
    },
    setVolume(gain) {
      audio.volume = Math.min(1, Math.max(0, gain));
    },
    onState(listener) {
      backup.listener = listener;
    },
  });
  spotirust.onDispose(stop);

  const button = (label, iconName, onPress, extra = '') => {
    const node = ui.el('button', { class: `fx-ghost ${extra}`.trim(), attrs: { type: 'button' } }, [ui.icon(iconName, 16), ui.el('span', { text: label })]);
    node.addEventListener('click', () => Promise.resolve(onPress()).catch((error) => ui.toast(error.message)));
    return node;
  };

  ui.addSettingsPage({
    title: 'Crossfade',
    render(page) {
      const status = ui.el('p', { class: 'settings-hint', text: 'Chargement…' });
      const body = ui.el('div', { class: 'sbm-body' });
      let polling = null;
      spotirust.onDispose(() => clearInterval(polling));

      async function render(fresh = true) {
        const state = await sbmState(fresh).catch(() => null);
        if (!state) {
          status.textContent = 'État de Crossfade illisible.';
          return;
        }
        // Sans app fournie par SpotiRust (anciennes versions), il faut encore relier la sienne.
        if (!state.clientId && !state.bundledApp) {
          status.textContent = `Mets SpotiRust à jour pour te connecter directement, ou relie ta propre app : crée-la sur ${DASHBOARD}, ajoute l’adresse de retour ci-dessous, puis colle son Client ID.`;
          body.replaceChildren(
            button(state.redirectUri, 'copy', () => ui.copy(state.redirectUri).then(() => ui.toast('Adresse de retour copiée'))),
            button('Renseigner l’app Crossfade', 'link', () => askApp(state)),
          );
          return;
        }
        if (!state.connected) {
          status.textContent = 'Connecte ton compte Crossfade : la page s’ouvre dans ton navigateur.';
          body.replaceChildren(...[
            button('Se connecter à Crossfade', 'link', connect),
            button(state.clientId ? 'Changer d’app' : 'Utiliser ma propre app', 'edit', () => askApp(state)),
            state.clientId && state.bundledApp ? button('Revenir à l’app de SpotiRust', 'reset', useBundledApp) : null,
          ].filter(Boolean));
          return;
        }
        status.textContent = 'Connecté. Quand Spotify bloque l’app ou ne joint plus son lecteur, le titre lancé est cherché et lu sur Crossfade.';
        const toggle = ui.el('button', { class: 'fx-switch', attrs: { type: 'button', role: 'switch', 'aria-checked': String(state.backup) } }, [
          ui.el('span', { class: 'fx-switch-track' }, [ui.el('span', { class: 'fx-switch-thumb' })]),
          ui.el('span', { class: 'fx-switch-label', text: 'Prendre le relais quand Spotify ne répond plus' }),
        ]);
        toggle.addEventListener('click', async () => {
          const reply = await change('sbm_backup', { enabled: !state.backup });
          if (reply?.error) ui.toast(reply.error);
          render(false);
        });
        body.replaceChildren(
          toggle,
          button('Copier vers le téléphone', 'copy', copyToPhone),
          button('Déconnecter Crossfade', 'logout', async () => {
            await change('sbm_logout');
            render(false);
          }, 'is-danger'),
        );
      }

      async function useBundledApp() {
        const reply = await change('sbm_set_app', { client_id: '', secret: null });
        if (reply?.error) ui.toast(reply.error);
        render(false);
      }

      async function askApp(state) {
        const values = await ui.dialog({
          title: 'App Crossfade',
          message: `Dans le tableau de bord de ${DASHBOARD}, l’adresse de retour ${state.redirectUri} doit être ajoutée à l’app. Une app publique n’a pas de secret ; s’il y en a un, il reste dans le coffre à mots de passe de cet appareil.`,
          confirmLabel: 'Enregistrer',
          fields: [
            { name: 'clientId', label: 'Client ID', value: state.clientId ?? '', maxLength: CLIENT_ID_LENGTH, required: true },
            { name: 'secret', label: state.hasSecret ? 'Client secret (vide : garder l’actuel)' : 'Client secret, si ton app en a un', value: '', maxLength: 200, secret: true },
          ],
        });
        if (!values) return;
        const reply = await change('sbm_set_app', { client_id: values.clientId, secret: values.secret || null });
        if (reply?.error) ui.toast(reply.error);
        render(false);
      }

      async function connect() {
        const reply = await sbm.request('sbm_login');
        if (reply?.error) {
          ui.toast(reply.error);
          return;
        }
        status.textContent = 'Termine la connexion dans ton navigateur…';
        clearInterval(polling);
        const startedAt = Date.now();
        polling = setInterval(async () => {
          const state = await sbmState(true).catch(() => null);
          if (state?.connected || Date.now() - startedAt > POLL_LIMIT_MS || !status.isConnected) {
            clearInterval(polling);
            if (status.isConnected) render(false);
            if (state?.connected) ui.toast('Crossfade connecté');
          }
        }, POLL_MS);
      }

      async function copyToPhone() {
        const confirmed = await ui.dialog({
          title: 'Copier Crossfade vers le téléphone ?',
          message: 'Le texte copié donne accès à ton compte Crossfade : ne le colle que dans SpotiRust sur ton téléphone, à la connexion.',
          confirmLabel: 'Copier',
        });
        if (!confirmed) return;
        const reply = await sbm.request('sbm_export');
        if (reply?.error || !reply?.sbm?.refreshToken) {
          ui.toast(reply?.error ?? 'Export impossible');
          return;
        }
        await ui.copy(JSON.stringify(reply));
        ui.toast('Crossfade copié : colle-le dans SpotiRust sur ton téléphone');
      }

      page.append(status, body);
      render(false);
    },
  });
}
