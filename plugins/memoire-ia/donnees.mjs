// Lit les fichiers que SpotiRust garde sur l'ordinateur et les réunit par titre. Lecture seule, aucun réseau.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ICI = dirname(fileURLToPath(import.meta.url));
// Le plugin est installé dans <données>/plugins/memoire-ia : les données sont deux dossiers plus haut.
const DONNEES = process.env.SPOTIRUST_DATA || join(ICI, '..', '..');
const PROFIL = 'memoire-ia-profil.json';
const JOURNAL = /^memoire-ia-journal-\d{4}-\d{2}-\d{2}\.json$/;
const AILLEURS = /^memoire-ia-ailleurs-\d{4}-\d{2}-\d{2}\.json$/;
const COMPTE = /^[0-9a-f]{8,64}$/;
// Au-delà, le compteur de l'app oublie les titres les moins écoutés.
const COMPTEUR_MAX = 1500;
// Un même titre est vu par le lecteur et par Spotify à quelques secondes près.
const MARGE_DOUBLON_MS = 2 * 60 * 1000;

const gardes = new Map();

// Un fichier n'est relu que s'il a changé. Absent ou abîmé : null, et le reste continue de marcher.
function lire(chemin) {
  let etat;
  try {
    etat = statSync(chemin);
  } catch {
    return null;
  }
  const garde = gardes.get(chemin);
  if (garde && garde.date === etat.mtimeMs && garde.taille === etat.size) return garde.contenu;
  try {
    const contenu = JSON.parse(readFileSync(chemin, 'utf8'));
    gardes.set(chemin, { date: etat.mtimeMs, taille: etat.size, contenu });
    return contenu;
  } catch (erreur) {
    console.error(`[memoire-ia] ${chemin} illisible : ${erreur.message}`);
    return garde?.contenu ?? null;
  }
}

function lister(dossier) {
  try {
    return readdirSync(dossier);
  } catch {
    return [];
  }
}

const objet = (valeur) => (valeur && typeof valeur === 'object' && !Array.isArray(valeur) ? valeur : {});
const liste = (valeur) => (Array.isArray(valeur) ? valeur : []);

// Un nom tient sur une ligne : il ne peut pas se faire passer pour une nouvelle ligne de la réponse.
const surUneLigne = (texte) => String(texte ?? '').replace(/\s+/g, ' ').trim();

export function simplifier(texte) {
  return String(texte ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// « Titre (feat. X) - Remastered 2013 » et « Titre » sont le même morceau ; un remix ou un live reste à part.
function titreNu(titre) {
  const nu = String(titre ?? '')
    .replace(/\s*[([](?:feat|ft|with|avec)\b[^)\]]*[)\]]/gi, '')
    .replace(/\s+[-–]\s+[^-–]*\bremaster(?:ed|isé)?\b.*$/i, '')
    .replace(/\s*[([][^)\]]*\bremaster(?:ed|isé)?\b[^)\]]*[)\]]/gi, '');
  return simplifier(nu) || simplifier(titre) || String(titre ?? '');
}

export const cleArtiste = (nom) => simplifier(nom) || String(nom ?? '').trim();
export const cleTitre = (artiste, titre) => `${cleArtiste(artiste)}|${titreNu(titre)}`;

function dossierCompte() {
  const comptes = lister(join(DONNEES, 'accounts')).filter((nom) => COMPTE.test(nom));
  const actif = lire(join(DONNEES, 'account.json'))?.key;
  return comptes.includes(actif) ? actif : comptes[0] ?? null;
}

// Un fichier par jour : toutes ses lignes, à la suite.
const lireJours = (modele) => lister(join(DONNEES, 'store')).filter((nom) => modele.test(nom)).sort().flatMap((nom) => liste(lire(join(DONNEES, 'store', nom))));

function lireJournal() {
  return lireJours(JOURNAL).filter((ecoute) => Number.isFinite(ecoute?.debut) && ecoute.titre).map((ecoute) => ({
    debut: ecoute.debut, fin: ecoute.fin ?? ecoute.debut, ms: ecoute.ms ?? 0, duree: ecoute.duree ?? 0, uri: ecoute.uri ?? null, titre: surUneLigne(ecoute.titre), artistes: liste(ecoute.artistes).map(surUneLigne), album: surUneLigne(ecoute.album), enCours: Boolean(ecoute.enCours), ailleurs: false,
  }));
}

// Écoutes vues par Spotify (téléphone, enceinte) que le lecteur n'a pas notées lui-même. Leur durée écoutée est inconnue.
function ajouterAilleurs(ecoutes, recents) {
  const parTitre = new Map();
  for (const ecoute of ecoutes) {
    const cle = cleTitre(ecoute.artistes[0], ecoute.titre);
    if (!parTitre.has(cle)) parTitre.set(cle, []);
    parTitre.get(cle).push(ecoute);
  }
  for (const recent of recents) {
    const fin = Date.parse(recent?.le);
    if (!Number.isFinite(fin) || !recent.titre) continue;
    const artistes = liste(recent.artistes).map(surUneLigne);
    const memes = parTitre.get(cleTitre(artistes[0], recent.titre)) ?? [];
    if (memes.some((ecoute) => fin >= ecoute.debut - MARGE_DOUBLON_MS && fin <= ecoute.fin + MARGE_DOUBLON_MS)) continue;
    ecoutes.push({ debut: fin, fin, ms: null, duree: recent.duree ?? 0, uri: recent.uri ?? null, titre: surUneLigne(recent.titre), artistes, album: surUneLigne(recent.album), ailleurs: true });
  }
  return ecoutes.sort((a, b) => a.debut - b.debut);
}

// Couper le plugin dans SpotiRust ferme l'accès, même si le serveur tourne encore.
export const estActive = () => lire(join(DONNEES, 'plugins.json'))?.['memoire-ia']?.enabled === true;

// Tout ce qui est connu, réuni par titre quel que soit l'album ou l'édition.
export function charger() {
  const compte = dossierCompte();
  const likes = liste(compte && lire(join(DONNEES, 'accounts', compte, 'liked-index.json'))?.tracks);
  const playlists = Object.entries(objet(lire(join(DONNEES, 'store', 'playlist-index.json'))?.playlists));
  const genres = objet(lire(join(DONNEES, 'genres.json')));
  const profil = objet(lire(join(DONNEES, 'store', PROFIL)));
  const compteur = objet(profil.compteur);

  const titres = new Map();
  // Le compteur écrit les artistes à la suite, séparés par des virgules : l'adresse du titre évite de couper « Tyler, The Creator ».
  const parUri = new Map();
  function fiche(nom, artistes, infos = {}) {
    const titre = surUneLigne(nom);
    const noms = artistes.map(surUneLigne).filter(Boolean);
    const cle = cleTitre(noms[0], titre);
    let trouve = titres.get(cle) ?? parUri.get(infos.uri);
    if (infos.uri && trouve) parUri.set(infos.uri, trouve);
    if (!trouve) {
      trouve = { cle, titre, artistes: noms, album: '', annee: null, duree: 0, uri: null, explicite: null, like: null, playlists: [], n: 0, ms: 0, derniere: 0 };
      titres.set(cle, trouve);
      if (infos.uri) parUri.set(infos.uri, trouve);
    }
    for (const champ of ['album', 'annee', 'duree', 'uri', 'explicite']) trouve[champ] ||= infos[champ] ?? trouve[champ];
    return trouve;
  }

  for (const like of likes) {
    if (!like?.name) continue;
    const annee = Number(String(like.album?.release_date ?? '').slice(0, 4)) || null;
    const entree = fiche(like.name, liste(like.artists).map((artiste) => artiste?.name), { album: like.album?.name, annee, duree: like.duration_ms, uri: like.uri, explicite: like.explicit });
    const le = Date.parse(like.added_at) || 0;
    if (!entree.like || le < entree.like) entree.like = le;
  }

  const playlistsLues = playlists.map(([id, playlist]) => {
    const contenu = liste(playlist?.entries).filter((ligne) => Array.isArray(ligne) && ligne[2]).map(([uri, ajout, titre, duree, artistes, album]) => {
      const entree = fiche(titre, liste(artistes).map((artiste) => artiste?.[1]), { album: album?.[1], duree, uri });
      entree.playlists.push(surUneLigne(playlist.name));
      return { titre: entree, ajout };
    });
    return { id, nom: surUneLigne(playlist?.name) || 'sans nom', contenu };
  });

  for (const [uri, ecoute] of Object.entries(objet(compteur.titres))) {
    if (!ecoute?.titre) continue;
    const entree = fiche(ecoute.titre, String(ecoute.artistes ?? '').split(', '), { uri });
    entree.n += ecoute.n ?? 0;
    entree.ms += ecoute.ms ?? 0;
    entree.derniere = Math.max(entree.derniere, ecoute.derniere ?? 0);
  }

  const journal = ajouterAilleurs(lireJournal(), lireJours(AILLEURS));
  for (const ecoute of journal) {
    const entree = fiche(ecoute.titre, ecoute.artistes, ecoute);
    entree.derniere = Math.max(entree.derniere, ecoute.fin);
    ecoute.fiche = entree;
  }

  return {
    titres,
    likes: [...titres.values()].filter((titre) => titre.like),
    playlists: playlistsLues,
    journal,
    jours: objet(compteur.jours),
    compteurPlein: Object.keys(objet(compteur.titres)).length >= COMPTEUR_MAX,
    depuis: Number(compteur.depuis) || null,
    wrapped: objet(profil.wrapped),
    tops: objet(profil.tops),
    suivis: liste(profil.suivis).map(surUneLigne),
    refus: objet(profil.refus),
    majProfil: Number(profil.maj) || null,
    genresDe: (artiste) => liste(genres[String(artiste ?? '').trim().toLowerCase()]).filter((genre) => typeof genre === 'string'),
  };
}
