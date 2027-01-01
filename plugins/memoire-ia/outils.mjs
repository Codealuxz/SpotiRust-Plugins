// Les outils proposés à l'IA. Chacun répond en texte court : la source, la période, puis les lignes.
import { charger, cleArtiste, cleTitre, estActive, simplifier } from './donnees.mjs';

const JOUR_MS = 24 * 60 * 60 * 1000;
const HEURE_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const ECOUTE_MIN_MS = 30 * 1000;
const LIMITE_MAX = 200;
const CONNUS_MAX = 50;
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const SEMAINE = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const PERIODES_SPOTIFY = { '4_semaines': ['short_term', 'les 4 dernières semaines'], '6_mois': ['medium_term', 'les 6 derniers mois'], '1_an': ['long_term', 'environ un an'] };
const SANS_PROFIL = 'Compteur d’écoutes absent : le plugin « Mémoire pour IA » doit être activé une première fois dans SpotiRust (Paramètres › Plugins).';
const COUPE = 'Accès fermé : le plugin « Mémoire pour IA » n’est pas activé dans SpotiRust (Paramètres › Plugins). Demande à la personne de l’activer.';
const sansTops = ({ refus }) => ('classements' in refus ? `Spotify a refusé de donner ses classements (erreur ${refus.classements}). SpotiRust redemande toutes les heures.` : 'Classements Spotify pas encore relevés : ils arrivent quelques secondes après l’ouverture de SpotiRust avec le plugin activé.');

const entier = (description, defaut, maximum) => ({ type: 'integer', minimum: 1, maximum, default: defaut, description });
const texte = (description) => ({ type: 'string', maxLength: 200, description });
const date = (description) => ({ type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description });
const choix = (valeurs, defaut, description) => ({ type: 'string', enum: valeurs, ...(defaut ? { default: defaut } : {}), description });

function outil(name, title, description, properties = {}, required = []) {
  return {
    name,
    title,
    description,
    inputSchema: { type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false },
    annotations: { title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  };
}

export const OUTILS = [
  outil('gouts', 'Goûts musicaux', 'Portrait musical complet : artistes et titres du moment, genres, époques, habitudes d’écoute, derniers coups de cœur. À appeler en premier.'),
  outil('classement', 'Classement', 'Titres, artistes ou genres les plus écoutés. « 4_semaines », « 6_mois » et « 1_an » viennent de Spotify (tous les appareils, sans nombre d’écoutes). « compteur » vient de SpotiRust (ordinateur seulement, avec durées et nombre d’écoutes).', {
    quoi: choix(['titres', 'artistes', 'genres'], 'titres', 'Ce qui est classé.'),
    periode: choix([...Object.keys(PERIODES_SPOTIFY), 'compteur'], '4_semaines', 'Période et source.'),
    limite: entier('Nombre de lignes.', 25, LIMITE_MAX),
  }),
  outil('historique', 'Historique d’écoute', 'Écoutes une par une, de la plus récente à la plus ancienne, avec l’heure, la durée écoutée et les titres passés. Sans date : les dernières écoutes.', {
    depuis: date('Premier jour inclus, AAAA-MM-JJ.'),
    jusqu_a: date('Dernier jour inclus, AAAA-MM-JJ.'),
    recherche: texte('Mots à trouver dans le titre, l’artiste ou l’album.'),
    limite: entier('Nombre de lignes.', 50, LIMITE_MAX),
    page: entier('Page de résultats.', 1, 10000),
  }),
  outil('wrapped', 'Wrapped', 'Rétrospective d’une année : temps d’écoute, mois et jours forts, titres et artistes de l’année, likes ajoutés. Sans année : la dernière année complète si on est en janvier, sinon l’année en cours.', {
    annee: { type: 'integer', minimum: 2006, maximum: 2100, description: 'Année voulue.' },
  }),
  outil('likes', 'Titres likés', 'Titres likés sur Spotify, filtrés et triés.', {
    recherche: texte('Mots à trouver dans le titre, l’artiste ou l’album.'),
    genre: texte('Genre de l’artiste, par exemple « electronic » ou « rap ».'),
    depuis: date('Liké à partir de ce jour, AAAA-MM-JJ.'),
    jusqu_a: date('Liké jusqu’à ce jour, AAAA-MM-JJ.'),
    sortie_de: { type: 'integer', minimum: 1900, maximum: 2100, description: 'Sorti à partir de cette année.' },
    sortie_a: { type: 'integer', minimum: 1900, maximum: 2100, description: 'Sorti jusqu’à cette année.' },
    tri: choix(['recents', 'anciens', 'plus_ecoutes', 'oublies'], 'recents', '« oublies » : les likes que SpotiRust n’a jamais vus écoutés, ou pas depuis le plus longtemps.'),
    limite: entier('Nombre de lignes.', 50, LIMITE_MAX),
    page: entier('Page de résultats.', 1, 10000),
  }),
  outil('playlists', 'Playlists', 'Sans nom : la liste des playlists de la personne. Avec un nom : les titres de cette playlist.', {
    nom: texte('Nom de la playlist, en entier ou en partie.'),
    limite: entier('Nombre de lignes.', 100, LIMITE_MAX),
    page: entier('Page de résultats.', 1, 10000),
  }),
  outil('deja_connu', 'Déjà connu ?', 'Dit pour chaque titre ou artiste s’il est déjà liké, écouté ou rangé dans une playlist. À utiliser avant de recommander de la musique.', {
    elements: {
      type: 'array',
      minItems: 1,
      maxItems: CONNUS_MAX,
      description: 'Titres (titre et artiste) ou artistes seuls.',
      items: { type: 'object', properties: { titre: texte('Titre du morceau.'), artiste: texte('Nom de l’artiste.') }, additionalProperties: false },
    },
  }, ['elements']),
];

class Refus extends Error {}

// Contrôle des arguments d'après le schéma annoncé : l'IA reçoit une phrase qui lui dit quoi corriger.
function controler(schema, valeur, nom) {
  const refuser = (raison) => {
    throw new Refus(`Argument « ${nom} » : ${raison}.`);
  };
  if (schema.type === 'object') {
    if (!valeur || typeof valeur !== 'object' || Array.isArray(valeur)) refuser('un objet est attendu');
    const propre = {};
    for (const cle of Object.keys(valeur)) if (!Object.hasOwn(schema.properties, cle)) throw new Refus(`Argument « ${cle} » inconnu. Possibles : ${Object.keys(schema.properties).join(', ') || 'aucun'}.`);
    for (const [cle, attendu] of Object.entries(schema.properties)) {
      const donnee = valeur[cle] ?? attendu.default;
      if (donnee !== undefined) propre[cle] = controler(attendu, donnee, cle);
      else if (schema.required?.includes(cle)) throw new Refus(`Argument « ${cle} » manquant.`);
    }
    return propre;
  }
  if (schema.type === 'array') {
    if (!Array.isArray(valeur)) refuser('une liste est attendue');
    if (valeur.length < schema.minItems || valeur.length > schema.maxItems) refuser(`entre ${schema.minItems} et ${schema.maxItems} éléments`);
    return valeur.map((element) => controler(schema.items, element, nom));
  }
  if (schema.type === 'integer') {
    if (!Number.isInteger(valeur) || valeur < schema.minimum || valeur > schema.maximum) refuser(`un nombre entier de ${schema.minimum} à ${schema.maximum} est attendu`);
    return valeur;
  }
  if (typeof valeur !== 'string') refuser('un texte est attendu');
  if (schema.enum && !schema.enum.includes(valeur)) refuser(`valeurs possibles : ${schema.enum.join(', ')}`);
  if (schema.maxLength && valeur.length > schema.maxLength) refuser(`${schema.maxLength} caractères au plus`);
  if (schema.pattern && (!new RegExp(schema.pattern).test(valeur) || jourDe(debutDuJour(valeur)) !== valeur)) refuser('une date AAAA-MM-JJ est attendue');
  return valeur;
}

const deux = (nombre) => String(nombre).padStart(2, '0');
const jourDe = (instant) => {
  const le = new Date(instant);
  return `${le.getFullYear()}-${deux(le.getMonth() + 1)}-${deux(le.getDate())}`;
};
const heureDe = (instant) => `${deux(new Date(instant).getHours())}:${deux(new Date(instant).getMinutes())}`;
function debutDuJour(jour) {
  const [annee, mois, quantieme] = jour.split('-').map(Number);
  return new Date(annee, mois - 1, quantieme).getTime();
}
// Le lendemain par le calendrier : un jour de changement d'heure ne dure pas 24 h.
function finDuJour(jour) {
  const [annee, mois, quantieme] = jour.split('-').map(Number);
  return new Date(annee, mois - 1, quantieme + 1).getTime();
}

const nombre = (valeur) => Math.round(valeur).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ');
const pluriel = (valeur, mots) => `${nombre(valeur)} ${valeur >= 2 ? mots.replace(/[^s](?= |$)/g, '$&s') : mots}`;
function duree(ms) {
  const minutes = Math.round(ms / MINUTE_MS);
  if (minutes < 1) return `${Math.round(ms / 1000)} s`;
  return minutes < 60 ? `${minutes} min` : `${nombre(Math.floor(minutes / 60))} h ${deux(minutes % 60)}`;
}
const pourcent = (part) => (part > 0 && part < 0.01 ? '< 1 %' : `${Math.round(part * 100)} %`);
const nommer = (titre) => `${titre.titre} — ${titre.artistes.join(', ') || 'artiste inconnu'}`;
const numeroter = (lignes, depart = 0) => lignes.map((ligne, rang) => `${depart + rang + 1}. ${ligne}`);
const bloc = (titre, lignes) => (lignes.length ? `## ${titre}\n${lignes.join('\n')}` : '');
const assembler = (...morceaux) => morceaux.flat().filter(Boolean).join('\n\n');

function ajouter(table, cle, valeur) {
  table.set(cle, (table.get(cle) ?? 0) + valeur);
}
const decroissant = (table) => [...table].sort((a, b) => b[1] - a[1]);

function paginer(elements, { limite, page }) {
  const debut = (page - 1) * limite;
  const pages = Math.max(1, Math.ceil(elements.length / limite));
  return { debut, lignes: elements.slice(debut, debut + limite), suite: page > pages ? `Page vide : il n’y en a que ${pages}.` : pages > 1 ? `Page ${page} sur ${pages}.` : '' };
}

function filtreMots(recherche) {
  const mots = simplifier(recherche).split(' ').filter(Boolean);
  return (titre) => {
    const foin = simplifier(`${titre.titre} ${titre.artistes.join(' ')} ${titre.album ?? ''}`);
    return mots.every((mot) => foin.includes(mot));
  };
}

// Regroupe par premier artiste : un titre à plusieurs ne compte qu'une fois.
function parArtiste(titres, poids) {
  const artistes = new Map();
  for (const titre of titres) {
    const nom = titre.artistes[0];
    if (!nom) continue;
    const cle = cleArtiste(nom);
    const ligne = artistes.get(cle) ?? { nom, poids: 0, n: 0, titres: 0 };
    ligne.poids += poids(titre);
    ligne.n += titre.n ?? 0;
    ligne.titres += 1;
    artistes.set(cle, ligne);
  }
  return [...artistes.values()].sort((a, b) => b.poids - a.poids);
}

// Part de chaque genre. Un titre compte dans tous les genres de son artiste : le total dépasse 100 %.
function parGenre(titres, poids, genresDe) {
  const genres = new Map();
  let connu = 0;
  let total = 0;
  for (const titre of titres) {
    const valeur = poids(titre);
    total += valeur;
    const noms = new Set(genresDe(titre.artistes[0]));
    if (noms.size) connu += valeur;
    for (const genre of noms) ajouter(genres, genre, valeur);
  }
  return { rangs: decroissant(genres).map(([genre, valeur]) => ({ genre, part: connu ? valeur / connu : 0 })), couverture: total ? connu / total : 0 };
}
const lignesGenres = ({ rangs }, limite) => rangs.slice(0, limite).map(({ genre, part }) => `${genre} : ${pourcent(part)}`);

const ecoutes = (donnees) => [...donnees.titres.values()].filter((titre) => titre.ms > 0);
const topSpotify = (donnees, periode, quoi) => {
  const releve = donnees.tops[PERIODES_SPOTIFY[periode][0]]?.[quoi];
  return Array.isArray(releve) ? releve : [];
};
const estPasse = (ecoute) => ecoute.ms !== null && ecoute.ms < ECOUTE_MIN_MS && ecoute.ms < (ecoute.duree || Infinity) / 2 && !ecoute.enCours;
const ligneEcoutee = (titre) => `${nommer(titre)} (${duree(titre.ms)}, ${pluriel(titre.n, 'écoute')})`;

function gouts(donnees) {
  const joues = ecoutes(donnees).sort((a, b) => b.ms - a.ms);
  const total = joues.reduce((somme, titre) => somme + titre.ms, 0);
  const depuis = donnees.depuis ? jourDe(donnees.depuis) : null;
  const jours = Object.entries(donnees.jours).filter(([, ms]) => ms > 0);

  const resume = [
    `${pluriel(donnees.likes.length, 'titre liké')}, ${pluriel(donnees.playlists.length, 'playlist')}${donnees.suivis.length ? `, ${pluriel(donnees.suivis.length, 'artiste suivi')}` : ''}.`,
    total ? `${duree(total)} d’écoute sur l’ordinateur depuis le ${depuis}, ${donnees.compteurPlein ? 'plus de ' : ''}${pluriel(joues.length, 'titre différent')}, environ ${duree(total / Math.max(1, jours.length))} par jour d’écoute.` : SANS_PROFIL,
  ];

  const moments = Object.entries(PERIODES_SPOTIFY).flatMap(([periode, [, nom]]) => [
    bloc(`Artistes, ${nom} (Spotify)`, [topSpotify(donnees, periode, 'artistes').slice(0, 15).map((artiste) => artiste.nom).join(', ')].filter(Boolean)),
    bloc(`Titres, ${nom} (Spotify)`, numeroter(topSpotify(donnees, periode, 'titres').slice(0, 10).map(nommer))),
  ]);

  const artistesJoues = parArtiste(joues, (titre) => titre.ms).slice(0, 20).map((ligne) => `${ligne.nom} (${duree(ligne.poids)}, ${pluriel(ligne.n, 'écoute')})`);
  const artistesLikes = parArtiste(donnees.likes, () => 1).slice(0, 20).map((ligne) => `${ligne.nom} (${ligne.titres})`);
  const genresJoues = parGenre(joues, (titre) => titre.ms, donnees.genresDe);
  const genresLikes = parGenre(donnees.likes, () => 1, donnees.genresDe);

  const decennies = new Map();
  for (const titre of donnees.likes) if (titre.annee) ajouter(decennies, `${Math.floor(titre.annee / 10) * 10}`, 1);
  const dates = [...decennies.values()].reduce((somme, valeur) => somme + valeur, 0);

  const semaine = new Map();
  for (const [jour, ms] of jours) ajouter(semaine, SEMAINE[new Date(debutDuJour(jour)).getDay()], ms);
  const heures = new Map();
  for (const ecoute of donnees.journal) if (!ecoute.ailleurs) ajouter(heures, new Date(ecoute.debut).getHours(), ecoute.ms);
  const passes = new Map();
  for (const ecoute of donnees.journal) if (estPasse(ecoute)) ajouter(passes, ecoute.fiche, 1);

  const recents = [...donnees.likes].sort((a, b) => b.like - a.like);
  const habitudes = [
    semaine.size ? `Jours : ${decroissant(semaine).map(([nom, ms]) => `${nom} ${duree(ms)}`).join(', ')}.` : '',
    heures.size ? `Heures les plus musicales : ${decroissant(heures).slice(0, 5).map(([heure, ms]) => `${heure} h (${duree(ms)})`).join(', ')}.` : '',
    donnees.likes.length ? `Titres marqués explicites parmi les likes : ${pourcent(donnees.likes.filter((titre) => titre.explicite).length / donnees.likes.length)}.` : '',
  ].filter(Boolean);

  return assembler(
    bloc('En bref', resume),
    donnees.majProfil && !Object.keys(donnees.tops).length ? sansTops(donnees) : '',
    moments,
    bloc(`Artistes les plus écoutés sur l’ordinateur depuis le ${depuis}`, numeroter(artistesJoues)),
    bloc('Artistes les plus likés (nombre de likes)', artistesLikes.length ? [artistesLikes.join(', ')] : []),
    bloc(`Genres écoutés (genre connu pour ${pourcent(genresJoues.couverture)} du temps, un titre peut avoir plusieurs genres)`, lignesGenres(genresJoues, 12)),
    bloc(`Genres des likes (genre connu pour ${pourcent(genresLikes.couverture)} des likes)`, lignesGenres(genresLikes, 12)),
    bloc('Époques des likes, par date de sortie de l’album', [...decennies].sort((a, b) => b[0] - a[0]).map(([decennie, compte]) => `années ${decennie} : ${pourcent(compte / dates)}`)),
    bloc('Habitudes', habitudes),
    bloc('Derniers likes', recents.slice(0, 15).map((titre) => `${jourDe(titre.like)} : ${nommer(titre)}`)),
    bloc('Titres souvent passés', decroissant(passes).filter(([, fois]) => fois > 1).slice(0, 10).map(([titre, fois]) => `${nommer(titre)} (${fois} fois)`)),
  );
}

function classement(donnees, { quoi, periode, limite }) {
  if (periode === 'compteur') {
    const joues = ecoutes(donnees).sort((a, b) => b.ms - a.ms);
    if (!joues.length) return SANS_PROFIL;
    const source = `Compteur de SpotiRust, sur l’ordinateur, du ${jourDe(donnees.depuis)} à aujourd’hui, par temps d’écoute.`;
    if (quoi === 'titres') return assembler(source, numeroter(joues.slice(0, limite).map(ligneEcoutee)).join('\n'));
    if (quoi === 'artistes') return assembler(source, numeroter(parArtiste(joues, (titre) => titre.ms).slice(0, limite).map((ligne) => `${ligne.nom} (${duree(ligne.poids)}, ${pluriel(ligne.n, 'écoute')}, ${pluriel(ligne.titres, 'titre')})`)).join('\n'));
    const genres = parGenre(joues, (titre) => titre.ms, donnees.genresDe);
    return assembler(`${source} Genre connu pour ${pourcent(genres.couverture)} du temps ; un titre peut avoir plusieurs genres.`, numeroter(lignesGenres(genres, limite)).join('\n'));
  }
  const nom = PERIODES_SPOTIFY[periode][1];
  const source = `Classement de Spotify sur ${nom}, tous appareils. Spotify donne l’ordre, jamais le nombre d’écoutes, et 50 lignes au plus.`;
  const releve = topSpotify(donnees, periode, quoi === 'artistes' ? 'artistes' : 'titres');
  if (!releve.length) return donnees.majProfil ? sansTops(donnees) : SANS_PROFIL;
  if (quoi === 'titres') return assembler(source, numeroter(releve.slice(0, limite).map(nommer)).join('\n'));
  if (quoi === 'artistes') return assembler(source, numeroter(releve.slice(0, limite).map((artiste) => artiste.nom)).join('\n'));
  // Le premier du classement pèse plus que le cinquantième.
  const poids = new Map(releve.map((titre, rang) => [titre, releve.length - rang]));
  const genres = parGenre(releve, (titre) => poids.get(titre), donnees.genresDe);
  return assembler(`${source} Genres déduits des ${releve.length} premiers titres, pondérés par leur rang.`, numeroter(lignesGenres(genres, limite)).join('\n'));
}

function historique(donnees, { depuis, jusqu_a: jusque, recherche, limite, page }) {
  const debut = depuis ? debutDuJour(depuis) : 0;
  const fin = jusque ? finDuJour(jusque) : Infinity;
  if (debut >= fin) throw new Refus('« depuis » doit être avant « jusqu_a ».');
  const convient = filtreMots(recherche);
  const debutJournal = donnees.journal[0]?.debut ?? Infinity;

  const lignes = donnees.journal
    .filter((ecoute) => ecoute.debut >= debut && ecoute.debut < fin && convient(ecoute))
    .map((ecoute) => ({ le: ecoute.debut, texte: `${nommer(ecoute)}${ecoute.ailleurs ? ' (vu par Spotify)' : ` (${duree(ecoute.ms)}${estPasse(ecoute) ? ', passé' : ''})`}` }));
  // Avant le journal, le compteur ne garde qu'une date par titre : sa dernière écoute.
  for (const titre of ecoutes(donnees)) {
    if (titre.derniere && titre.derniere < debutJournal && titre.derniere >= debut && titre.derniere < fin && convient(titre)) lignes.push({ le: titre.derniere, texte: `${nommer(titre)} (${titre.n ? `dernière écoute connue, ${pluriel(titre.n, 'écoute')} en tout` : 'lancé, jamais écouté 30 s'})` });
  }
  lignes.sort((a, b) => b.le - a.le);

  const jours = Object.entries(donnees.jours).filter(([jour, ms]) => ms > 0 && debutDuJour(jour) >= debut && debutDuJour(jour) < fin);
  const temps = jours.reduce((somme, [, ms]) => somme + ms, 0);
  const entete = [
    `Aujourd’hui : ${jourDe(Date.now())}, ${heureDe(Date.now())}.`,
    donnees.journal.length ? `Journal détaillé depuis le ${jourDe(debutJournal)} ; avant, une seule date par titre.` : 'Pas encore de journal détaillé : une seule date par titre, sa dernière écoute.',
    donnees.journal.some((ecoute) => ecoute.ailleurs) ? '« Vu par Spotify » : écouté sur un autre appareil, ou avant le journal.' : '',
    !recherche && temps ? `Temps d’écoute sur la période, sur l’ordinateur : ${duree(temps)} en ${pluriel(jours.length, 'jour')}.` : '',
  ].filter(Boolean).join(' ');
  if (!lignes.length) return assembler(entete, donnees.depuis ? `Aucune écoute trouvée. SpotiRust compte depuis le ${jourDe(donnees.depuis)}.` : SANS_PROFIL);

  const { lignes: montrees, suite } = paginer(lignes, { limite, page });
  const groupes = new Map();
  for (const ligne of montrees) {
    const jour = jourDe(ligne.le);
    groupes.set(jour, [...(groupes.get(jour) ?? []), `${heureDe(ligne.le)} ${ligne.texte}`]);
  }
  return assembler(entete, [...groupes].map(([jour, textes]) => bloc(`${SEMAINE[new Date(debutDuJour(jour)).getDay()]} ${jour}`, textes)), suite);
}

// Le compteur additionne tout depuis son début : les écoutes que le journal date d'une autre année en sont retirées.
function compteurDeLAnnee(donnees, annee) {
  const retire = new Map();
  for (const ecoute of donnees.journal) {
    if (ecoute.ailleurs || new Date(ecoute.debut).getFullYear() === annee) continue;
    const moins = retire.get(ecoute.fiche) ?? { ms: 0, n: 0 };
    moins.ms += ecoute.ms;
    moins.n += ecoute.ms >= ECOUTE_MIN_MS ? 1 : 0;
    retire.set(ecoute.fiche, moins);
  }
  return ecoutes(donnees)
    .map((titre) => ({ ...titre, ms: titre.ms - (retire.get(titre)?.ms ?? 0), n: titre.n - (retire.get(titre)?.n ?? 0) }))
    .filter((titre) => titre.ms > 0 && titre.n > 0)
    .sort((a, b) => b.ms - a.ms);
}

function wrapped(donnees, { annee: demandee }) {
  const maintenant = new Date();
  const annee = demandee ?? (maintenant.getMonth() === 0 ? maintenant.getFullYear() - 1 : maintenant.getFullYear());
  const importee = donnees.wrapped[annee];
  const aimes = donnees.likes.filter((titre) => new Date(titre.like).getFullYear() === annee);
  const jours = Object.entries(donnees.jours).filter(([jour, ms]) => ms > 0 && jour.startsWith(`${annee}-`));
  const debutCompteur = donnees.depuis ? new Date(donnees.depuis).getFullYear() : Infinity;
  const morceaux = [`# Wrapped ${annee}`];

  if (importee) {
    morceaux.push(
      `Source : l’historique complet demandé à Spotify et importé dans SpotiRust (tous appareils).`,
      bloc('En bref', [`${duree(importee.ms)} d’écoute, ${pluriel(importee.plays, 'écoute')}, ${pluriel(importee.trackCount, 'titre')}, ${pluriel(importee.artistCount, 'artiste')}.`]),
      bloc('Mois par mois', importee.months.map((ms, mois) => `${MOIS[mois]} : ${duree(ms)}`)),
      bloc('Artistes', numeroter(importee.artists.slice(0, 20).map((ligne) => `${ligne.name} (${duree(ligne.ms)}, ${pluriel(ligne.n, 'écoute')})`))),
      bloc('Titres', numeroter(importee.tracks.slice(0, 20).map((ligne) => `${ligne.name} — ${ligne.artist} (${duree(ligne.ms)}, ${pluriel(ligne.n, 'écoute')})`))),
    );
  } else if (jours.length) {
    const total = jours.reduce((somme, [, ms]) => somme + ms, 0);
    const mois = new Map();
    for (const [jour, ms] of jours) ajouter(mois, Number(jour.slice(5, 7)) - 1, ms);
    const [meilleur, record] = jours.reduce((a, b) => (b[1] > a[1] ? b : a));
    morceaux.push(
      `Source : compteur de SpotiRust, sur l’ordinateur seulement, du ${jours.map(([jour]) => jour).sort()[0]} au ${jours.map(([jour]) => jour).sort().at(-1)}.${debutCompteur === annee && donnees.depuis > new Date(annee, 0, 31).getTime() ? ' Le début de l’année n’est pas compté : SpotiRust n’était pas encore utilisé.' : ''}`,
      bloc('En bref', [`${duree(total)} d’écoute en ${pluriel(jours.length, 'jour')}, soit ${duree(total / jours.length)} par jour d’écoute.`, `Plus grosse journée : ${meilleur} (${duree(record)}).`]),
      bloc('Mois par mois', [...mois].sort((a, b) => a[0] - b[0]).map(([numero, ms]) => `${MOIS[numero]} : ${duree(ms)}`)),
    );
    // Un compteur parti avant ou arrêté après l'année n'isole pas ses titres : mieux vaut ne rien affirmer.
    if (debutCompteur === annee) {
      const titres = compteurDeLAnnee(donnees, annee);
      morceaux.push(
        bloc('Artistes', numeroter(parArtiste(titres, (titre) => titre.ms).slice(0, 20).map((ligne) => `${ligne.nom} (${duree(ligne.poids)}, ${pluriel(ligne.n, 'écoute')})`))),
        bloc('Titres', numeroter(titres.slice(0, 20).map(ligneEcoutee))),
      );
    } else {
      const notees = donnees.journal.filter((ecoute) => !ecoute.ailleurs && new Date(ecoute.debut).getFullYear() === annee);
      const titres = new Map();
      for (const ecoute of notees) {
        const ligne = titres.get(ecoute.fiche) ?? { ...ecoute.fiche, ms: 0, n: 0 };
        ligne.ms += ecoute.ms;
        ligne.n += ecoute.ms >= ECOUTE_MIN_MS ? 1 : 0;
        titres.set(ecoute.fiche, ligne);
      }
      const classes = [...titres.values()].sort((a, b) => b.ms - a.ms);
      morceaux.push(
        notees.length ? `Titres et artistes d’après le journal détaillé, tenu depuis le ${jourDe(notees[0].debut)}.` : '',
        bloc('Artistes', numeroter(parArtiste(classes, (titre) => titre.ms).slice(0, 20).map((ligne) => `${ligne.nom} (${duree(ligne.poids)}, ${pluriel(ligne.n, 'écoute')})`))),
        bloc('Titres', numeroter(classes.slice(0, 20).map(ligneEcoutee))),
      );
    }
  } else {
    morceaux.push(`Aucune écoute connue pour ${annee}.${donnees.depuis ? ` SpotiRust compte depuis le ${jourDe(donnees.depuis)}.` : ` ${SANS_PROFIL}`} Pour les années d’avant : demander « l’historique d’écoute étendu » à Spotify, puis l’importer dans la Rétrospective de SpotiRust.`);
  }

  // Le classement « un an » glisse chaque jour : il ne décrit l'année demandée que juste après sa fin ou pendant qu'elle court.
  const recente = annee === maintenant.getFullYear() || (annee === maintenant.getFullYear() - 1 && maintenant.getMonth() < 2);
  if (!importee && recente) {
    morceaux.push(
      bloc('Artistes sur environ un an, tous appareils (Spotify)', numeroter(topSpotify(donnees, '1_an', 'artistes').slice(0, 20).map((artiste) => artiste.nom))),
      bloc('Titres sur environ un an, tous appareils (Spotify)', numeroter(topSpotify(donnees, '1_an', 'titres').slice(0, 20).map(nommer))),
    );
  }

  if (aimes.length) {
    const mois = new Map();
    for (const titre of aimes) ajouter(mois, new Date(titre.like).getMonth(), 1);
    const tries = [...aimes].sort((a, b) => a.like - b.like);
    const genres = parGenre(aimes, () => 1, donnees.genresDe);
    morceaux.push(bloc(`Likes de ${annee}`, [
      `${pluriel(aimes.length, 'titre liké')}, surtout en ${decroissant(mois).slice(0, 3).map(([numero, compte]) => `${MOIS[numero]} (${compte})`).join(', ')}.`,
      `Artistes les plus likés : ${parArtiste(aimes, () => 1).slice(0, 10).map((ligne) => `${ligne.nom} (${ligne.titres})`).join(', ')}.`,
      genres.rangs.length ? `Genres : ${lignesGenres(genres, 8).join(', ')}.` : '',
      `Premier de l’année : ${nommer(tries[0])}. Dernier : ${nommer(tries.at(-1))}.`,
    ].filter(Boolean)));
  }
  return assembler(morceaux);
}

function likes(donnees, { recherche, genre, depuis, jusqu_a: jusque, sortie_de: sortieDe, sortie_a: sortieA, tri, limite, page }) {
  if (!donnees.likes.length) return 'Aucun titre liké connu : ouvre les titres likés une fois dans SpotiRust pour qu’il les lise.';
  const convient = filtreMots(recherche);
  const genreVoulu = genre ? simplifier(genre) : null;
  const debut = depuis ? debutDuJour(depuis) : 0;
  const fin = jusque ? finDuJour(jusque) : Infinity;
  const trouves = donnees.likes.filter((titre) => titre.like >= debut && titre.like < fin && convient(titre)
    && (!genreVoulu || titre.artistes.some((artiste) => donnees.genresDe(artiste).some((nom) => simplifier(nom).includes(genreVoulu))))
    && (!sortieDe || titre.annee >= sortieDe)
    && (!sortieA || (titre.annee && titre.annee <= sortieA)));
  const ordres = {
    recents: (a, b) => b.like - a.like,
    anciens: (a, b) => a.like - b.like,
    plus_ecoutes: (a, b) => b.ms - a.ms || b.like - a.like,
    oublies: (a, b) => a.derniere - b.derniere || a.like - b.like,
  };
  trouves.sort(ordres[tri]);
  const entete = `${pluriel(trouves.length, 'titre')} sur ${pluriel(donnees.likes.length, 'like')}.${tri === 'oublies' && donnees.depuis ? ` « Jamais écouté » veut dire : pas sur l’ordinateur depuis le ${jourDe(donnees.depuis)}.` : ''}`;
  const { debut: depart, lignes, suite } = paginer(trouves, { limite, page });
  return assembler(entete, numeroter(lignes.map((titre) => `${nommer(titre)} [${[titre.annee, `liké le ${jourDe(titre.like)}`, titre.n ? pluriel(titre.n, 'écoute') : 'jamais écouté ici'].filter(Boolean).join(', ')}]`), depart).join('\n'), suite);
}

function playlists(donnees, { nom, limite, page }) {
  if (!donnees.playlists.length) return 'Aucune playlist connue : SpotiRust les lit quelques secondes après son ouverture.';
  if (!nom) {
    const triees = [...donnees.playlists].sort((a, b) => b.contenu.length - a.contenu.length);
    const { debut, lignes, suite } = paginer(triees, { limite, page });
    return assembler(`${pluriel(triees.length, 'playlist modifiable')} par la personne, de la plus longue à la plus courte.`, numeroter(lignes.map((playlist) => {
      const genres = parGenre(playlist.contenu.map((ligne) => ligne.titre), () => 1, donnees.genresDe).rangs.slice(0, 3).map((rang) => rang.genre);
      return `${playlist.nom} (${pluriel(playlist.contenu.length, 'titre')}${genres.length ? `, ${genres.join(', ')}` : ''})`;
    }), debut).join('\n'), suite);
  }
  const voulu = simplifier(nom);
  const memes = donnees.playlists.filter((playlist) => playlist.nom === nom || (voulu && simplifier(playlist.nom) === voulu));
  const proches = memes.length ? memes : donnees.playlists.filter((playlist) => voulu && simplifier(playlist.nom).includes(voulu));
  if (!proches.length) return `Aucune playlist ne s’appelle « ${nom} ». Appelle « playlists » sans nom pour voir la liste.`;
  if (proches.length > 1 && !memes.length) return assembler(`Plusieurs playlists correspondent à « ${nom} » :`, proches.map((playlist) => `- ${playlist.nom} (${pluriel(playlist.contenu.length, 'titre')})`).join('\n'));
  return assembler(proches.map((playlist) => {
    const { debut, lignes, suite } = paginer(playlist.contenu, { limite, page });
    return assembler(bloc(`${playlist.nom} (${pluriel(playlist.contenu.length, 'titre')})`, numeroter(lignes.map(({ titre, ajout }) => `${nommer(titre)}${ajout ? ` [ajouté le ${ajout}]` : ''}`), debut)), suite);
  }));
}

function etatDuTitre(titre) {
  return [
    titre.like ? `liké le ${jourDe(titre.like)}` : 'pas liké',
    titre.n ? `${pluriel(titre.n, 'écoute')} ici` : titre.derniere ? 'déjà lancé' : 'jamais écouté ici',
    titre.playlists.length ? `dans ${[...new Set(titre.playlists)].slice(0, 4).map((nom) => `« ${nom} »`).join(', ')}` : '',
  ].filter(Boolean).join(', ');
}

function dejaConnu(donnees, { elements }) {
  const tous = [...donnees.titres.values()];
  const suivis = new Set(donnees.suivis.map(cleArtiste));
  const lignes = elements.map(({ titre, artiste }) => {
    if (!titre && !artiste) throw new Refus('Chaque élément a besoin d’un titre ou d’un artiste.');
    const cle = artiste ? cleArtiste(artiste) : null;
    if (!titre) {
      const siens = tous.filter((connu) => connu.artistes.some((nom) => cleArtiste(nom) === cle));
      if (!siens.length && !suivis.has(cle)) return `NOUVEAU : ${artiste}`;
      const aimes = siens.filter((connu) => connu.like).length;
      const meilleurs = [...siens].sort((a, b) => b.ms - a.ms || (b.like ?? 0) - (a.like ?? 0)).slice(0, 5).map((connu) => connu.titre);
      return `CONNU : ${artiste} (${suivis.has(cle) ? 'suivi, ' : ''}${pluriel(aimes, 'like')}, ${pluriel(siens.reduce((somme, connu) => somme + connu.n, 0), 'écoute')} ici${meilleurs.length ? `, surtout ${meilleurs.join(' ; ')}` : ''})`;
    }
    const direct = artiste ? donnees.titres.get(cleTitre(artiste, titre)) : null;
    const seul = cleTitre('', titre).slice(1);
    const trouves = direct ? [direct] : tous.filter((connu) => connu.cle.endsWith(`|${seul}`) && (!cle || connu.artistes.some((nom) => cleArtiste(nom) === cle)));
    if (!trouves.length) return `NOUVEAU : ${titre}${artiste ? ` — ${artiste}` : ''}${artiste && tous.some((connu) => connu.artistes.some((nom) => cleArtiste(nom) === cle)) ? ' (artiste connu)' : ''}`;
    return trouves.slice(0, 3).map((connu) => `CONNU : ${nommer(connu)} (${etatDuTitre(connu)})`).join('\n');
  });
  const oubli = donnees.compteurPlein ? ' SpotiRust retient les 1 500 titres les plus écoutés : un titre peu joué peut passer pour nouveau.' : '';
  return assembler(`« Nouveau » veut dire : ni liké, ni dans une playlist, ni écouté sur l’ordinateur depuis que SpotiRust compte.${oubli}`, donnees.depuis ? '' : SANS_PROFIL, lignes.join('\n'));
}

const ACTIONS = { gouts, classement, historique, wrapped, likes, playlists, deja_connu: dejaConnu };

export function appeler(nom, valeurs) {
  const repondre = (contenu, isError = false) => ({ content: [{ type: 'text', text: contenu }], isError });
  try {
    if (!estActive()) return repondre(COUPE, true);
    const { inputSchema } = OUTILS.find((entree) => entree.name === nom);
    const propres = controler(inputSchema, valeurs, 'arguments');
    return repondre(ACTIONS[nom](charger(), propres));
  } catch (erreur) {
    if (erreur instanceof Refus) return repondre(erreur.message, true);
    console.error('[memoire-ia]', erreur);
    return repondre('Lecture impossible : un fichier de SpotiRust a un format inattendu. Mets l’app et le plugin à jour.', true);
  }
}
