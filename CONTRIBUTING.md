# Contribuer un plugin

Premier plugin ? Suis plutôt le [guide pas à pas](docs/creer-un-plugin.md). Cette page rassemble les règles.

## Structure

```
plugins/mon-plugin/
├── plugin.json      obligatoire
├── Cargo.toml       si le plugin a un effet audio
├── src/lib.rs       l'effet
├── plugin.js        le script d'interface, s'il y en a un
├── style.css        facultatif
├── icon.svg         l'icône, carrée (facultative)
├── cover.svg        l'image de la Boutique, en 16:9 (facultative)
└── README.md        facultatif : captures, explications
```

Le plus simple est de partir d'un plugin existant du catalogue, ou de `plugin.sh new` dans le dépôt SpotiRust puis de copier le dossier ici.

## `plugin.json`

```json
{
  "id": "mon-plugin",
  "name": "Mon plugin",
  "version": "1.0.0",
  "author": "ton pseudo",
  "description": "Une ou deux phrases, 280 caractères au plus.",
  "effect": "effect.wasm",
  "script": "plugin.js",
  "homepage": "https://…",
  "icon": "icon.svg",
  "image": "cover.svg",
  "platforms": ["desktop", "mobile"]
}
```

- `id` est le nom du dossier : minuscules, chiffres, `-` et `_`.
- `version` au format `1.2.3`. Augmente-la à chaque modification : c'est ce qui propose la mise à jour dans l'app.
- `effect` vaut toujours `effect.wasm` : il est compilé par la CI, **ne le commite pas**.
- `icon` (64 Ko au plus) et `image` (512 Ko au plus) : `.svg`, `.png`, `.jpg` ou `.webp`.
- `platforms` dit où le plugin fonctionne : `["desktop", "mobile"]`, `["desktop"]` ou `["mobile"]`. `mobile` couvre iPhone et Android. Sans ce champ, il est proposé partout.
- Le compte GitHub affiché dans la Boutique est celui de la pull request qui a ajouté le plugin. Il ne se déclare pas dans la fiche.

Pour un effet, `Cargo.toml` dépend du kit du dépôt :

```toml
[dependencies]
spotirust-plugin = { path = "../../sdk" }

[workspace]
```

## Règles

La CI refuse la pull request si l'une n'est pas respectée :

- une fiche complète et un identifiant égal au nom du dossier ;
- aucun binaire (`effect.wasm`, `.dylib`…) : seulement des sources, du JS, du CSS et des images ;
- aucun `import` depuis Internet dans un script ;
- 2 Mo au plus par fichier ;
- pas de script ni de lien extérieur dans une icône ou une image SVG.

Et à la relecture :

- un script fait ce que dit sa description, et rien d'autre ;
- pas de collecte de données, pas de requête vers un autre service que Spotify ;
- pas de code minifié ou obscurci : tout doit pouvoir se relire ;
- pas de copie d'un plugin existant d'un autre projet sans sa licence.

## Tester avant d'envoyer

```bash
python3 tools/plugins.py check          # la fiche et les fichiers
python3 tools/plugins.py build          # compile tout dans dist/
```

Et dans SpotiRust, avec l'outil du dépôt principal :

```bash
"<dépôt SpotiRust>/plugins/plugin.sh" watch plugins/mon-plugin
```
