# SpotiRust Plugins

Le catalogue des plugins de [SpotiRust](https://github.com/Codealuxz/SpotiRust). Tout ce qui est ici apparaît dans **Paramètres › Plugins › Boutique** et s'installe en un clic.

## Le catalogue

| Plugin | Type | Ce qu'il fait |
|---|---|---|
| [Arrondis](plugins/arrondis) | Interface | Règle l'arrondi de tous les coins de l'interface d'un seul curseur : carré net, doux, ou tout en bulles. |
| [Bitcrusher](plugins/bitcrusher) | Effet | Le son d'une vieille console : moins de bits, moins d'échantillons, du grain à volonté. |
| [Chorus](plugins/chorus) | Effet | Double chaque voix d'un léger décalage qui ondule : le son s'épaissit et s'élargit, comme plusieurs guitares jouant ensemble. |
| [Compresseur](plugins/compresseur) | Effet | Rapproche les passages doux et les passages forts : tout s'entend au même niveau, idéal la nuit ou dans le bruit. |
| [Coup de dé](plugins/coup-de-de) | Interface | Un bouton qui lance un titre au hasard parmi tous tes titres likés, même ceux que tu as oubliés. |
| [Doublons](plugins/doublons) | Interface | Passe tes playlists au crible : le même titre ajouté deux fois, ou deux versions du même morceau. Un clic retire la copie en trop. |
| [Écho ping-pong](plugins/echo-ping-pong) | Effet | Un écho qui rebondit de gauche à droite, calé en millisecondes, avec un retour assombri à chaque passage. |
| [Écran de veille](plugins/ecran-veille) | Interface | Treize scènes calculées en direct : trou noir, galaxie, arbre de lumière, Saturne, mer de nuit… En plein écran, d'un bouton ou tout seul après un moment. Les flèches changent la scène et les couleurs, le moindre autre geste ramène à l'app. |
| [Égaliseur de pièce](plugins/egaliseur-piece) | Effet + Interface | Corrige le son de ta pièce et de tes enceintes à l'oreille : SpotiRust joue un son par bande, tu règles jusqu'à ce qu'elles sonnent toutes aussi fort. |
| [Élargisseur](plugins/elargisseur) | Effet | Écarte la stéréo sans toucher aux basses : la voix reste au centre, les guitares et les nappes s'ouvrent autour de toi. |
| [Mode focus](plugins/focus) | Interface | Un bouton (ou Alt+F) range le menu et le panneau latéral : il ne reste que la page et la barre de lecture. |
| [Fond animé](plugins/fond-anime) | Interface | Derrière la page, au choix : la pochette du titre, nette ou floutée, qui tourne lentement et change à chaque titre, ou des bulles floues à ses couleurs. |
| [Glyphe](plugins/glyphe) | Effet + Interface | La pochette devient une mosaïque de glyphes tramés qui glissent au rythme du titre : chaque grosse caisse, caisse claire ou note pousse ses lignes. Un onglet sur PC, le plein écran sur téléphone, idéal en paysage. Le son n'est pas modifié. |
| [Lo-fi](plugins/lofi) | Effet + Interface | Ta musique sur une vieille cassette : bande étroite, pleurage, saturation et souffle. Ajoute un bouton dans la barre de lecture pour l'allumer d'un clic. |
| [Mémoire pour IA](plugins/memoire-ia) | Interface | Un serveur MCP pour Claude, Cursor et les autres IA : elles lisent ton historique d'écoute, ton wrapped, tes goûts, tes likes et tes playlists, sans rien pouvoir changer. Mac et Windows, demande Node 18. |
| [Mode DJ](plugins/mode-dj) | Effet + Interface | Mesure en direct le tempo et la tonalité du titre en cours (notation Camelot), les retient, et propose parmi les titres déjà analysés ceux qui s'enchaînent bien. |
| [Paroles 3D](plugins/paroles-3d) | Interface | Les paroles tournent au fil du chant sur un rouleau en relief, aux couleurs de la pochette. Trois styles, relief réglable, pictogrammes au fil des mots. Un onglet sur PC, le plein écran sur téléphone, idéal en paysage. |
| [Pochette vinyle](plugins/pochette-vinyle) | Interface | La pochette de la barre de lecture devient un petit disque qui tourne pendant la lecture et s'arrête en douceur à la pause. |
| [Sans explicite](plugins/sans-explicite) | Interface | Passe tout seul les titres marqués explicites. Pratique en voiture avec des enfants ou au travail. |
| [Crossfade en secours](plugins/sb-music) | Interface | Quand Spotify bloque l'app ou ne joint plus son lecteur, le titre lancé est cherché et lu sur Crossfade. Demande un compte Crossfade. |
| [Session d'écoute](plugins/session) | Interface | Compte les titres et le temps écoutés depuis l'ouverture, avec une page dans les réglages. Exemple de plugin d'interface, sans effet audio. |
| [Thèmes](plugins/themes) | Interface | Six ambiances complètes pour l'interface, du papier clair au terminal vert, avec leurs propres couleurs de texte et de fond. |
| [Trémolo](plugins/tremolo) | Effet | Le volume ondule au rythme d'un oscillateur, avec un écart stéréo qui fait tourner le son. |
| [Visualiseur](plugins/visualiseur) | Effet + Interface | Le son en image : barres, onde ou cercle autour de la pochette, dans un onglet plein écran et dans la barre de lecture. Le son passe sans être modifié. |
| [Volume de nuit](plugins/volume-nuit) | Interface | Le soir venu, le volume ne dépasse plus le plafond que tu as choisi. Le matin, tu retrouves ton volume. |
| [Titres zappés](plugins/zappes) | Interface | Retient les titres que tu passes avant la moitié et ajoute un onglet qui les classe : de quoi faire le ménage dans tes playlists. |
| [Trackpad haut-parleur](plugins/trackpad-haut-parleur) | Effet + Interface | Joue la musique avec le moteur du trackpad Force Touch, sans haut-parleurs : mélodie, voix et batterie, un peu robotiques. Mac seulement. D'après NoSpeaker, de Cody Collier. |

## Installer

Dans SpotiRust : **Paramètres › Plugins › Boutique**, puis **Installer**. Les mises à jour s'y proposent aussi.

## Ajouter ton plugin

Le guide pas à pas, de zéro à la Boutique : **[Créer et publier ton plugin](docs/creer-un-plugin.md)**. En bref :

1. Fork ce dépôt.
2. Crée `plugins/<ton-id>/` avec ton `plugin.json` et tes sources (voir [CONTRIBUTING.md](CONTRIBUTING.md)).
3. Ouvre une pull request. La CI vérifie la fiche, compile l'effet et refuse ce qui n'est pas conforme.
4. Une fois fusionnée, la CI publie le catalogue : ton plugin est dans la Boutique de tout le monde quelques minutes plus tard.

La Boutique affiche le compte GitHub qui a ouvert la pull request, avec un lien vers son profil.

Toutes les fonctions disponibles sont dans [la documentation de SpotiRust](https://github.com/Codealuxz/SpotiRust/tree/main/docs/plugins).

## Comment c'est publié

À chaque fusion sur `main`, la CI compile chaque effet en WebAssembly depuis ses sources, calcule l'empreinte SHA-256 de chaque fichier et publie le tout sur la branche `dist` avec un `index.json`. SpotiRust lit cet index, télécharge les fichiers et refuse tout fichier dont l'empreinte ne correspond pas.

Aucun binaire n'est accepté dans une pull request : ce qui tourne chez les gens est toujours compilé depuis le code relu.

## Licence

MIT. Chaque plugin est publié sous la même licence, sauf mention contraire dans son dossier.
