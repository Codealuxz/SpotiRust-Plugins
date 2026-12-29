# Créer et publier ton plugin

De zéro jusqu'à la Boutique. Compte un quart d'heure pour un premier bouton, un peu plus pour un effet audio.

1. [Choisir ce que tu fais](#1-choisir-ce-que-tu-fais)
2. [Préparer ton ordinateur](#2-préparer-ton-ordinateur)
3. [Créer le plugin](#3-créer-le-plugin)
4. [Écrire l'interface](#4-écrire-linterface)
5. [Écrire un effet audio](#5-écrire-un-effet-audio)
6. [Ajouter une icône et une image](#6-ajouter-une-icône-et-une-image)
7. [Publier dans la Boutique](#7-publier-dans-la-boutique)
8. [Mettre à jour](#8-mettre-à-jour)

## 1. Choisir ce que tu fais

| Tu veux… | Il te faut | Exemple à lire |
|---|---|---|
| Un bouton, un onglet, une page de réglages, un thème | Un script JavaScript | [Coup de dé](../plugins/coup-de-de), [Thèmes](../plugins/themes) |
| Transformer le son | Un effet en Rust | [Trémolo](../plugins/tremolo), [Chorus](../plugins/chorus) |
| Les deux à la fois | Un effet et un script | [Lo-fi](../plugins/lofi), [Visualiseur](../plugins/visualiseur) |

Pour un premier plugin, commence par un script : pas besoin de Rust, et tu vois le résultat tout de suite.

## 2. Préparer ton ordinateur

Il te faut SpotiRust installé, Git et Python 3. Pour un effet audio, ajoute [Rust](https://rustup.rs). Sous Windows, lance les commandes depuis Git Bash.

Fork [SpotiRust-Plugins](https://github.com/Codealuxz/SpotiRust-Plugins/fork), puis récupère ton fork et le dépôt de SpotiRust, qui contient l'outil `plugin.sh`, côte à côte :

```bash
git clone https://github.com/<ton-compte>/SpotiRust-Plugins
git clone https://github.com/Codealuxz/SpotiRust
cd SpotiRust-Plugins/plugins
```

## 3. Créer le plugin

Depuis le dossier `plugins` de ton fork :

```bash
../../SpotiRust/plugins/plugin.sh new mon-plugin --sans-effet
```

| Option | Ce qui est créé |
|---|---|
| `--sans-effet` | Un script seul |
| aucune | Un effet audio seul |
| `--ui` | Un effet et un script |

L'identifiant (`mon-plugin`) ne contient que des minuscules, des chiffres, `-` et `_`. Choisis-le bien : il ne changera plus.

Lance ensuite la surveillance, et laisse-la tourner :

```bash
cd mon-plugin
../../../SpotiRust/plugins/plugin.sh watch
```

Dans SpotiRust, ouvre **Paramètres › Plugins › Installés** et active ton plugin. À chaque fichier enregistré, il se recharge tout seul.

## 4. Écrire l'interface

`plugin.js` exporte une fonction `activate`, appelée quand le plugin est activé :

```js
export function activate(spotirust) {
  spotirust.ui.addButton({
    label: 'Revenir au début',
    icon: 'reset',
    onClick: () => spotirust.player.seek(0),
  });

  spotirust.player.onTrack((track) => {
    if (track) spotirust.ui.toast(`En cours : ${track.name}`);
  });
}
```

Ce que tu ajoutes par `spotirust` est retiré tout seul quand le plugin est coupé. Pour le reste (un minuteur, un écouteur sur `document`), nettoie avec `spotirust.onDispose(() => …)`.

| Tu veux… | Utilise |
|---|---|
| Un bouton dans la barre de lecture | `ui.addButton({ label, icon, onClick })` |
| Un onglet dans le menu | `ui.addTab({ title, icon, render })` |
| Des réglages sous la carte du plugin | `ui.addSettingsPage({ title, render })` |
| Changer l'apparence | `ui.style(css)`, ou un fichier `style.css` déclaré dans `plugin.json` |
| Suivre ou piloter la lecture | `player.state()`, `player.onTrack(f)`, `player.next()`… |
| Lire ou modifier la bibliothèque Spotify | `spotify.get('/me/tracks')`, `spotify.put(…)`… |
| Garder des données entre deux lancements | `storage.get(clé, défaut)`, `storage.set(clé, valeur)` |

La liste complète est dans le [guide de l'interface](https://github.com/Codealuxz/SpotiRust/blob/main/docs/plugins/interface.md).

## 5. Écrire un effet audio

`src/lib.rs` reçoit le son et le rend transformé. Les curseurs sont créés à partir de `params` :

```rust
use spotirust_plugin::prelude::*;

#[derive(Default)]
struct Gain {
    gain: f32,
}

impl Effect for Gain {
    fn params() -> Vec<Param> {
        vec![Param::new("gain", "Gain").range(-24.0, 12.0).default(0.0).unit("dB")]
    }

    fn set(&mut self, id: &str, value: f32) {
        if id == "gain" {
            self.gain = db_to_gain(value);
        }
    }

    fn process(&mut self, [left, right]: [f32; 2]) -> [f32; 2] {
        [left * self.gain, right * self.gain]
    }
}

export_effect!(Gain);
```

Deux choses à savoir :

- L'effet s'entend seulement si **Son › Lecture › Traitement audio** est activé (macOS 14.2 et plus, Windows).
- `plugin.sh new` écrit dans `Cargo.toml` le chemin du kit **sur ton ordinateur**. Avant de publier, remplace-le par celui du dépôt :

```toml
[dependencies]
spotirust-plugin = { path = "../../sdk" }
```

Filtres, échos, oscillateurs, analyse du son : tout est dans le [guide des effets](https://github.com/Codealuxz/SpotiRust/blob/main/docs/plugins/effets.md).

## 6. Ajouter une icône et une image

Pose les deux fichiers dans le dossier du plugin et déclare-les dans `plugin.json` :

```json
{
  "id": "mon-plugin",
  "name": "Mon plugin",
  "version": "1.0.0",
  "author": "ton pseudo",
  "description": "Une ou deux phrases, 280 caractères au plus.",
  "script": "plugin.js",
  "icon": "icon.svg",
  "image": "cover.svg"
}
```

| Champ | Où elle s'affiche | Format | Poids |
|---|---|---|---|
| `icon` | À côté du nom | Carrée, 128 × 128 au moins | 64 Ko au plus |
| `image` | En haut de la carte de la Boutique | 16:9, par exemple 1280 × 720 | 512 Ko au plus |

Les formats acceptés sont `.svg`, `.png`, `.jpg` et `.webp`. Un SVG ne doit contenir ni script, ni lien vers un fichier extérieur. L'icône s'affiche en 44 pixels : une forme simple se lit mieux qu'un dessin détaillé, et le texte y devient illisible.

Les deux sont facultatives. Sans elles, SpotiRust affiche l'initiale du nom.

### PC, mobile ou les deux

Ajoute `platforms` à `plugin.json` pour dire où ton plugin fonctionne :

| Valeur | Dans la Boutique |
|---|---|
| `["desktop", "mobile"]` | PC et mobile |
| `["desktop"]` | PC seulement |
| `["mobile"]` | Mobile seulement (iPhone et Android) |

Sans ce champ, le plugin est proposé partout. Un plugin qui a besoin du survol, d'un raccourci clavier ou de la fenêtre du bureau est à réserver au PC.

## 7. Publier dans la Boutique

Vérifie d'abord ton plugin depuis la racine de ton fork :

```bash
python3 tools/plugins.py check mon-plugin
python3 tools/plugins.py build mon-plugin
```

Puis envoie-le sur une branche :

```bash
git checkout -b mon-plugin
git add plugins/mon-plugin
git commit -m "Ajoute mon-plugin"
git push -u origin mon-plugin
```

GitHub te propose alors d'ouvrir une pull request vers `Codealuxz/SpotiRust-Plugins`. Ensuite :

1. La CI vérifie la fiche et compile l'effet. Si elle refuse, son message dit quoi corriger : un nouveau `git push` relance la vérification.
2. Le code est relu. Les règles sont dans [CONTRIBUTING.md](../CONTRIBUTING.md).
3. Une fois la pull request fusionnée, le plugin arrive dans la Boutique de tout le monde en quelques minutes.

**Ton nom.** La Boutique affiche le compte GitHub qui a ouvert la pull request, avec sa photo et un lien vers son profil. Il est lu chez GitHub : rien à remplir, et personne ne peut publier sous le nom d'un autre. Le champ `author` de `plugin.json` sert de nom tant que le plugin n'est pas publié.

## 8. Mettre à jour

Modifie ton plugin, **augmente `version`** dans `plugin.json` (`1.0.0` devient `1.0.1`) et ouvre une nouvelle pull request. Sans nouvelle version, l'app ne propose pas la mise à jour. Le plugin reste au nom de la personne qui l'a publié en premier.

## Un problème ?

| Ce que tu vois | Ce qu'il faut regarder |
|---|---|
| Le plugin n'apparaît pas | `plugin.json` est-il valide, avec un `effect` ou un `script` ? |
| Une erreur sur la carte | Le message vient du script ou de l'effet : corrige, enregistre, il se recharge |
| L'effet ne s'entend pas | Le traitement audio est-il activé dans **Son › Lecture** ? |
| La CI échoue sur l'effet alors qu'il marche chez toi | `Cargo.toml` pointe-t-il vers `../../sdk` ? |

Toujours bloqué ? [Ouvre une issue](https://github.com/Codealuxz/SpotiRust-Plugins/issues).
