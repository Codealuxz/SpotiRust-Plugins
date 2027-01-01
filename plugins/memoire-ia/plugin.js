// Tient à jour, sur l'ordinateur, les fichiers que le serveur MCP (serveur.mjs) donne à lire à une IA.
const COMPTEUR_APP = 'spotirust.history';
const WRAPPED_APP = 'spotirust.wrapped';
const FICHIER = 'memoire-ia';
const PAS_MS = 5000;
// Un minuteur ralenti en arrière-plan ne doit pas faire perdre d'écoute ; au-delà, l'ordinateur dormait.
const PAS_MAX_MS = 60000;
const ECOUTE_GARDEE_MS = 5000;
const SAUVEGARDE_MS = 60000;
const PROFIL_MS = 5 * 60 * 1000;
const RECENTS_MS = 60 * 60 * 1000;
const TOPS_MS = 12 * 60 * 60 * 1000;
const DEPART_MS = 8000;
const COPIE_MS = 1800;
const REPRISE_FIN = 0.8;
const PERIODES = ['short_term', 'medium_term', 'long_term'];
const PAGES_SUIVIS = 20;

const deux = (nombre) => String(nombre).padStart(2, '0');
const jourDe = (instant) => {
  const le = new Date(instant);
  return `${le.getFullYear()}-${deux(le.getMonth() + 1)}-${deux(le.getDate())}`;
};
const noms = (artistes) => (artistes ?? []).map((artiste) => artiste?.name).filter(Boolean);

function decrire(track) {
  return { uri: track.uri ?? null, titre: track.name ?? '', artistes: noms(track.artists), album: track.album?.name ?? '', duree: track.duration_ms ?? 0 };
}

function lireApp(cle) {
  try {
    return JSON.parse(localStorage.getItem(cle));
  } catch {
    return null;
  }
}

// Compteur de l'app, sans les pochettes : l'IA n'en a pas l'usage.
function lireCompteur() {
  const compteur = lireApp(COMPTEUR_APP);
  if (!compteur?.tracks) return null;
  const titres = {};
  for (const [uri, ecoute] of Object.entries(compteur.tracks)) titres[uri] = { titre: ecoute.name, artistes: ecoute.artist, n: ecoute.n, ms: ecoute.ms, derniere: ecoute.last };
  return { depuis: compteur.since, titres, jours: compteur.days ?? {} };
}

const MAC = /Mac/i.test(navigator.userAgent);
const DOSSIER = `SpotiRust/plugins/${FICHIER}/serveur.mjs`;
// Claude Code passe par un terminal, qui connaît le dossier personnel ; les autres apps lisent un JSON, où c'est Node qui le cherche.
const COMMANDE = MAC
  ? `claude mcp add --scope user spotirust -- node "$HOME/Library/Application Support/${DOSSIER}"`
  : `claude mcp add --scope user spotirust -- node "$env:APPDATA\\${DOSSIER.replaceAll('/', '\\')}"`;
const RACINE = MAC ? "require('node:os').homedir()+'/Library/Application Support/" : "process.env.APPDATA+'/";
const ARGUMENTS = JSON.stringify(['-e', `import(require('node:url').pathToFileURL(${RACINE}${DOSSIER}'))`]);
const CONFIGURATION = `{\n  "mcpServers": {\n    "spotirust": { "command": "node", "args": ${ARGUMENTS} }\n  }\n}`;

export function activate(spotirust) {
  const { player, spotify, storage, ui, log } = spotirust;
  // L'app range ses petites données par ce canal. Il n'existe pas sous Linux, où l'interface tourne dans Chrome.
  const canal = window.ipc;
  let page = null;
  const peindre = () => page?.isConnected && afficher(page);

  function ecrire(nom, valeur) {
    canal.postMessage(JSON.stringify({ type: 'store_put', key: `${FICHIER}-${nom}`, value: valeur }));
  }

  // Jours dont un fichier existe : de quoi tout effacer plus tard.
  const jours = new Set(storage.get('jours', []));
  function ecrireJour(genre, jour, contenu) {
    ecrire(`${genre}-${jour}`, contenu);
    const nom = `${genre}-${jour}`;
    if (jours.has(nom)) return;
    jours.add(nom);
    storage.set('jours', [...jours]);
  }

  /* Journal : une ligne par écoute, rangée au jour où elle commence. */
  let journal = storage.get('journal', { jour: jourDe(Date.now()), ecoutes: [] });
  let enCours = null;
  let jouait = false;
  let dernierPas = performance.now();
  let derniereSauvegarde = 0;
  let dernierePosition = 0;

  function sauver() {
    derniereSauvegarde = performance.now();
    const ligne = enCours?.ms >= ECOUTE_GARDEE_MS ? [{ ...enCours, ms: Math.round(enCours.ms), enCours: true }] : [];
    const ecoutes = [...journal.ecoutes, ...ligne];
    if (!ecoutes.length) return;
    ecrireJour('journal', journal.jour, ecoutes);
    storage.set('journal', { jour: journal.jour, ecoutes });
  }

  function clore() {
    if (enCours?.ms >= ECOUTE_GARDEE_MS) {
      journal.ecoutes.push({ ...enCours, ms: Math.round(enCours.ms) });
      enCours = null;
      sauver();
    }
    enCours = null;
  }

  function ouvrir(track) {
    const jour = jourDe(Date.now());
    if (journal.jour !== jour) journal = { jour, ecoutes: [] };
    enCours = { ...decrire(track), debut: Date.now(), fin: Date.now(), ms: 0 };
  }

  function mesurer() {
    const maintenant = performance.now();
    const ecoule = Math.min(maintenant - dernierPas, PAS_MAX_MS);
    dernierPas = maintenant;
    const etat = player.state();
    const position = player.position();
    if (jouait && enCours) {
      enCours.ms += ecoule;
      enCours.fin = Date.now();
    }
    // Même règle que le compteur de l'app : ni un titre pas encore lancé, ni la lecture d'un autre appareil (Spotify la donnera).
    const compte = Boolean(etat.track?.uri) && !etat.pending && !etat.remote;
    const reprise = enCours && position < dernierePosition && dernierePosition > enCours.duree * REPRISE_FIN && position < PAS_MS * 2;
    if (enCours && (!compte || etat.track.uri !== enCours.uri || reprise)) clore();
    jouait = compte && !etat.paused;
    if (jouait && !enCours) ouvrir(etat.track);
    dernierePosition = position;
    if (jouait && maintenant - derniereSauvegarde > SAUVEGARDE_MS) sauver();
  }

  /* Écoutes des autres appareils : Spotify ne donne que les 50 dernières, relevées chaque heure. */
  async function releverRecents() {
    const suite = storage.get('ailleurs', { vu: '', jour: '', ecoutes: [] });
    const reponse = await spotify.get('/me/player/recently-played', { limit: 50 });
    const neuves = (reponse?.items ?? []).filter((item) => item?.track?.name && item.played_at > suite.vu).sort((a, b) => (a.played_at < b.played_at ? -1 : 1));
    if (!neuves.length) return;
    const parJour = new Map([[suite.jour, suite.ecoutes]]);
    for (const item of neuves) {
      const jour = jourDe(Date.parse(item.played_at));
      parJour.set(jour, [...(parJour.get(jour) ?? []), { ...decrire(item.track), le: item.played_at }]);
    }
    for (const [jour, ecoutes] of parJour) if (jour) ecrireJour('ailleurs', jour, ecoutes);
    const dernier = jourDe(Date.parse(neuves.at(-1).played_at));
    storage.set('ailleurs', { vu: neuves.at(-1).played_at, jour: dernier, ecoutes: parJour.get(dernier) });
  }

  const perime = (garde) => !garde || Date.now() - garde.le > TOPS_MS;

  async function releverSuivis() {
    if (!perime(storage.get('suivis', null))) return;
    const suivis = [];
    let apres = null;
    for (let numero = 0; numero < PAGES_SUIVIS; numero += 1) {
      const reponse = await spotify.get('/me/following', { type: 'artist', limit: 50, ...(apres ? { after: apres } : {}) });
      suivis.push(...noms(reponse?.artists?.items));
      apres = reponse?.artists?.next ? reponse.artists.cursors?.after : null;
      if (!apres) break;
    }
    storage.set('suivis', { le: Date.now(), noms: suivis });
  }

  async function releverTops() {
    if (!perime(storage.get('tops', null))) return;
    const tops = {};
    for (const periode of PERIODES) {
      const [titres, artistes] = await Promise.all(['tracks', 'artists'].map((genre) => spotify.get(`/me/top/${genre}`, { limit: 50, time_range: periode })));
      tops[periode] = {
        titres: (titres?.items ?? []).filter(Boolean).map((track) => decrire(track)),
        artistes: (artistes?.items ?? []).filter(Boolean).map((artiste) => ({ nom: artiste.name })),
      };
    }
    storage.set('tops', { le: Date.now(), tops });
  }

  // Relevés que Spotify refuse, avec son code d'erreur : l'IA peut dire pourquoi il manque quelque chose.
  const refus = {};
  let dernierProfil = '';
  function ecrireProfil() {
    const profil = { compteur: lireCompteur(), wrapped: lireApp(WRAPPED_APP), tops: storage.get('tops', null)?.tops ?? {}, suivis: storage.get('suivis', null)?.noms ?? null, refus };
    const contenu = JSON.stringify(profil);
    if (contenu === dernierProfil) return;
    dernierProfil = contenu;
    ecrire('profil', { ...profil, maj: Date.now() });
    storage.set('maj', Date.now());
    peindre();
  }

  // Un refus de Spotify n'arrête rien : chaque relevé est gardé à part, et l'essai suivant est dans une heure.
  async function relever() {
    for (const [nom, tache] of [['écoutes récentes', releverRecents], ['classements', releverTops], ['artistes suivis', releverSuivis]]) {
      try {
        await tache();
        delete refus[nom];
      } catch (erreur) {
        refus[nom] = erreur?.status ?? 0;
        log(`${nom} non relevés (${erreur?.status ?? erreur?.message ?? erreur})`);
      }
    }
    ecrireProfil();
  }

  async function effacer() {
    const accord = await ui.dialog({ title: 'Effacer la mémoire ?', message: 'Le journal d’écoute et les relevés donnés à l’IA sont supprimés de cet ordinateur. Tes likes, tes playlists et la Rétrospective ne bougent pas. Tant que le plugin est activé, un nouveau journal commence.', confirmLabel: 'Effacer', danger: true });
    if (!accord) return;
    for (const nom of jours) ecrire(nom, null);
    ecrire('profil', null);
    jours.clear();
    for (const cle of ['jours', 'journal', 'ailleurs', 'tops', 'suivis', 'maj']) storage.remove(cle);
    journal = { jour: jourDe(Date.now()), ecoutes: [] };
    enCours = null;
    dernierProfil = '';
    ui.toast('Mémoire effacée');
    peindre();
  }

  /* Réglages */
  function branchement(nom, aide, contenu) {
    const libelle = ui.el('span', { text: 'Copier' });
    const bouton = ui.el('button', { class: 'fx-ghost', attrs: { type: 'button', 'aria-label': `Copier le branchement pour ${nom}` } }, [libelle]);
    let retour = null;
    bouton.addEventListener('click', async () => {
      try {
        await ui.copy(contenu);
        libelle.textContent = 'Copié';
      } catch {
        libelle.textContent = 'Copie refusée';
      }
      clearTimeout(retour);
      retour = setTimeout(() => {
        libelle.textContent = 'Copier';
      }, COPIE_MS);
    });
    return ui.el('div', { class: 'memoire-ia-ligne' }, [
      ui.el('div', { class: 'memoire-ia-texte' }, [ui.el('strong', { text: nom }), ui.el('span', { class: 'settings-hint', text: aide })]),
      bouton,
      ui.el('pre', { class: 'memoire-ia-code', text: contenu, attrs: { tabindex: '0' } }),
    ]);
  }

  function etat() {
    const maj = storage.get('maj', null);
    if (!maj) return 'Premier relevé dans quelques secondes.';
    const titres = Object.keys(lireApp(COMPTEUR_APP)?.tracks ?? {}).length.toLocaleString('fr-FR');
    const quand = new Date(maj).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    return `${titres} titres écoutés, relevés le ${quand}.`;
  }

  function afficher(conteneur) {
    if (!canal) {
      conteneur.replaceChildren(ui.el('p', { class: 'settings-hint', text: 'Pas encore disponible sous Linux : SpotiRust n’y laisse pas un plugin écrire de fichier.' }));
      return;
    }
    conteneur.classList.add('memoire-ia');
    conteneur.replaceChildren(
      ui.el('p', { class: 'settings-hint', text: etat() }),
      branchement('Claude Code', 'À coller dans un terminal, une seule fois.', COMMANDE),
      branchement('Claude, Cursor et les autres apps', 'À ajouter au fichier de configuration MCP de l’app, puis relance-la.', CONFIGURATION),
      ui.el('p', { class: 'settings-hint', text: 'Il faut Node 18 ou plus. L’IA branchée lit tes écoutes, tes goûts, tes likes et tes playlists, sans rien pouvoir changer. Ce qu’elle lit part chez son éditeur. Couper le plugin lui ferme l’accès.' }),
      ui.el('button', { class: 'fx-ghost memoire-ia-effacer', text: 'Effacer la mémoire', attrs: { type: 'button' }, on: { click: effacer } }),
    );
  }

  ui.addSettingsPage({
    title: 'Mémoire pour IA',
    render(conteneur) {
      page = conteneur;
      afficher(conteneur);
    },
  });
  if (!canal) return;

  // Ce qui n'avait pas pu être écrit à la dernière fermeture l'est maintenant.
  journal.ecoutes = journal.ecoutes.map(({ enCours: ignore, ...ecoute }) => ecoute);
  sauver();
  ecrireProfil();

  const minuteurs = [setInterval(mesurer, PAS_MS), setInterval(ecrireProfil, PROFIL_MS), setInterval(relever, RECENTS_MS)];
  const depart = setTimeout(relever, DEPART_MS);
  const quitter = () => {
    mesurer();
    clore();
  };
  player.onChange(mesurer);
  window.addEventListener('pagehide', quitter);
  spotirust.onDispose(() => {
    clearTimeout(depart);
    for (const minuteur of minuteurs) clearInterval(minuteur);
    window.removeEventListener('pagehide', quitter);
    quitter();
    page = null;
  });
}
