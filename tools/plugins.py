"""Vérifie, compile et empaquette les plugins du dépôt. Sans dépendance : Python 3.9+ et Rust."""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PLUGINS = ROOT / "plugins"
DIST = ROOT / "dist"
TARGET = "wasm32-unknown-unknown"
ID_PATTERN = re.compile(r"^[a-z0-9_-]{1,48}$")
VERSION_PATTERN = re.compile(r"^\d+\.\d+\.\d+$")
SERVED = {".js", ".mjs", ".css", ".json", ".svg", ".png", ".jpg", ".webp", ".woff2"}
SOURCES = {".rs", ".toml", ".md", ".lock"}
REQUIRED = ("id", "name", "version", "author", "description")
KNOWN = set(REQUIRED) | {"effect", "script", "style", "homepage", "icon", "image", "platforms"}
# Où le plugin fonctionne, dans l'ordre du catalogue. Sans le champ : partout.
PLATFORMS = ("desktop", "mobile")
ART = {".svg", ".png", ".jpg", ".webp"}
ART_LIMITS = {"icon": 64 * 1024, "image": 512 * 1024}
REPOSITORY = os.environ.get("GITHUB_REPOSITORY", "Codealuxz/SpotiRust-Plugins")
SVG_FORBIDDEN = re.compile(r"""<script|<foreignObject|\son\w+\s*=|(?:href|src)\s*=\s*['"](?!#)|url\(\s*['"]?(?!#)|@import""", re.I)
FILE_LIMIT = 2 * 1024 * 1024
DESCRIPTION_LIMIT = 280
REMOTE_IMPORT = re.compile(r"""(?:import|from)\s*\(?\s*['"](?:https?:)?//""")


def problems_of(folder: Path) -> list[str]:
    problems = []
    manifest_path = folder / "plugin.json"
    if not manifest_path.is_file():
        return ["plugin.json absent"]
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (ValueError, UnicodeDecodeError) as error:
        return [f"plugin.json illisible : {error}"]
    for field in REQUIRED:
        if not isinstance(manifest.get(field), str) or not manifest[field].strip():
            problems.append(f"champ « {field} » manquant ou vide")
    for field in manifest:
        if field not in KNOWN:
            problems.append(f"champ « {field} » inconnu")
    if manifest.get("id") != folder.name:
        problems.append(f"l'identifiant doit être le nom du dossier ({folder.name})")
    if not ID_PATTERN.match(str(manifest.get("id", ""))):
        problems.append("identifiant : minuscules, chiffres, - et _ seulement")
    if not VERSION_PATTERN.match(str(manifest.get("version", ""))):
        problems.append("version au format 1.2.3")
    if len(str(manifest.get("description", ""))) > DESCRIPTION_LIMIT:
        problems.append(f"description de {DESCRIPTION_LIMIT} caractères au plus")
    if not manifest.get("effect") and not manifest.get("script"):
        problems.append("un plugin a au moins un « effect » ou un « script »")
    if manifest.get("effect"):
        if manifest["effect"] != "effect.wasm":
            problems.append("« effect » vaut toujours effect.wasm (il est compilé par la CI)")
        cargo = folder / "Cargo.toml"
        if not cargo.is_file():
            problems.append("un effet a besoin d'un Cargo.toml")
        elif 'path = "../../sdk"' not in cargo.read_text(encoding="utf-8"):
            problems.append('Cargo.toml doit dépendre du kit par spotirust-plugin = { path = "../../sdk" }')
        if (folder / "effect.wasm").exists():
            problems.append("ne commite pas effect.wasm : la CI le compile depuis les sources")
    for key in ("script", "style"):
        name = manifest.get(key)
        if name and not (folder / name).is_file():
            problems.append(f"« {key} » : {name} introuvable")
    platforms = manifest.get("platforms", list(PLATFORMS))
    if not isinstance(platforms, list) or not platforms or any(name not in PLATFORMS for name in platforms) or len(platforms) != len(set(platforms)):
        problems.append("« platforms » : une liste avec \"desktop\", \"mobile\" ou les deux, sans doublon")
    for key, limit in ART_LIMITS.items():
        name = manifest.get(key)
        if name is None:
            continue
        path = folder / str(name)
        if not isinstance(name, str) or path.suffix.lower() not in ART or not path.is_file() or folder.resolve() not in path.resolve().parents:
            problems.append(f"« {key} » : une image .svg, .png, .jpg ou .webp du dossier")
        elif path.stat().st_size > limit:
            problems.append(f"« {key} » : {limit // 1024} Ko au plus")
        elif path.suffix.lower() == ".svg" and SVG_FORBIDDEN.search(path.read_text(encoding="utf-8", errors="ignore")):
            problems.append(f"« {key} » : le SVG ne doit contenir ni script, ni lien vers l'extérieur")
    for path in folder.rglob("*"):
        if path.is_dir() or "target" in path.relative_to(folder).parts:
            continue
        relative = path.relative_to(folder)
        suffix = path.suffix.lower()
        if suffix not in SERVED | SOURCES:
            problems.append(f"{relative} : type de fichier refusé")
        if path.stat().st_size > FILE_LIMIT:
            problems.append(f"{relative} : plus de 2 Mo")
        if suffix in {".js", ".mjs"} and REMOTE_IMPORT.search(path.read_text(encoding="utf-8", errors="ignore")):
            problems.append(f"{relative} : import depuis Internet interdit (tout le code reste dans le dépôt)")
    return problems


def check() -> list[Path]:
    folders = sorted(path for path in PLUGINS.iterdir() if path.is_dir())
    failed = False
    for folder in folders:
        for problem in problems_of(folder):
            failed = True
            print(f"::error file=plugins/{folder.name}/plugin.json::{folder.name} : {problem}")
    if failed:
        sys.exit(1)
    print(f"{len(folders)} plugins valides")
    return folders


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def github(path: str):
    request = urllib.request.Request(f"https://api.github.com/repos/{REPOSITORY}/{path}", headers={"Accept": "application/vnd.github+json"})
    if token := os.environ.get("GITHUB_TOKEN"):
        request.add_header("Authorization", f"Bearer {token}")
    with urllib.request.urlopen(request, timeout=20) as response:
        return json.load(response)


def publisher_of(plugin: str) -> str | None:
    """Compte GitHub qui a apporté le plugin : l'auteur de la pull request, sinon celui du premier commit.

    Lu chez GitHub et jamais dans plugin.json, où n'importe qui pourrait écrire le nom d'un autre.
    """
    try:
        first, page = None, 1
        while commits := github(f"commits?path=plugins/{plugin}&per_page=100&page={page}"):
            first, page = commits[-1], page + 1
            if len(commits) < 100:
                break
        if not first:
            return None
        merged = [pull for pull in github(f"commits/{first['sha']}/pulls") if pull.get("merged_at")]
        return ((merged[0]["user"] if merged else first.get("author")) or {}).get("login")
    except OSError as error:
        # En ligne, mieux vaut une publication à relancer qu'un catalogue sans ses auteurs.
        if os.environ.get("CI"):
            raise
        print(f"{plugin} : compte GitHub non lu ({error})")
        return None


def build(folders: list[Path]) -> None:
    shutil.rmtree(DIST, ignore_errors=True)
    entries = []
    for folder in folders:
        manifest = json.loads((folder / "plugin.json").read_text(encoding="utf-8"))
        out = DIST / folder.name
        out.mkdir(parents=True)
        if manifest.get("effect"):
            subprocess.run(["cargo", "build", "--quiet", "--release", "--target", TARGET, "--target-dir", str(ROOT / "target")], cwd=folder, check=True)
            crate = re.search(r'^name\s*=\s*"([^"]+)"', (folder / "Cargo.toml").read_text(encoding="utf-8"), re.M).group(1)
            shutil.copy(ROOT / "target" / TARGET / "release" / f"{crate.replace('-', '_')}.wasm", out / "effect.wasm")
        for path in folder.rglob("*"):
            relative = path.relative_to(folder)
            if path.is_file() and path.suffix.lower() in SERVED and "target" not in relative.parts:
                (out / relative).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy(path, out / relative)
        files = [
            {"path": str(path.relative_to(out)), "sha256": sha256(path), "size": path.stat().st_size}
            for path in sorted(out.rglob("*"))
            if path.is_file()
        ]
        kinds = [kind for kind, key in (("effet", "effect"), ("interface", "script")) if manifest.get(key)]
        entries.append({**{key: manifest.get(key) for key in ("id", "name", "version", "author", "description", "homepage", "icon", "image")}, "platforms": [name for name in PLATFORMS if name in manifest.get("platforms", PLATFORMS)], "publisher": publisher_of(folder.name), "kinds": kinds, "files": files})
        print(f"{folder.name} {manifest['version']} : {len(files)} fichiers")
    index = {"format": 1, "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "plugins": entries}
    (DIST / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else "check"
    plugins = check()
    if command == "build":
        build(plugins)
