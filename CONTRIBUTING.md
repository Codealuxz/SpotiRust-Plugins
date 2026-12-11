# Contribuer un plugin

## Structure

```
plugins/mon-plugin/
├── plugin.json      obligatoire
├── Cargo.toml       si le plugin a un effet audio
├── src/lib.rs       l'effet
├── plugin.js        le script d'interface, s'il y en a un
├── style.css        facultatif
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
  "homepage": "https://…"
}
```

- `id` est le nom du dossier : minuscules, chiffres, `-` et `_`.
- `version` au format `1.2.3`. Augmente-la à chaque modification : c'est ce qui propose la mise à jour dans l'app.
- `effect` vaut toujours `effect.wasm` : il est compilé par la CI, **ne le commite pas**.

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
- 2 Mo au plus par fichier.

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
