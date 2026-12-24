import io
import json
import re
import stat
import unicodedata
import zlib
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Final
from zipfile import ZIP_DEFLATED, ZIP_STORED, BadZipFile, ZipFile, ZipInfo

MIB: Final = 1024 * 1024
MAX_ARCHIVE: Final = 10 * MIB
PLUGIN_TAG: Final = "daswork-codex-plugin"
SKILL_TAG: Final = "daswork-skill"
MANIFESTS: Final = (".codex-plugin/plugin.json", "plugin.json")


@dataclass(frozen=True)
class CodexPackage:
    name: str
    version: str | None
    description: str
    skills: tuple[str, ...]
    mcp: bool
    hooks: bool


def _unique(pairs: list[tuple[str, object]]) -> dict[str, object]:
    values = dict(pairs)
    if len(values) != len(pairs):
        raise ValueError("Duplicate JSON key")
    return values


def safe_name(entry: ZipInfo) -> str:
    raw = entry.orig_filename
    path = raw.removesuffix("/")
    kind = stat.S_IFMT(entry.external_attr >> 16)
    if (
        not path or len(path) > 1024 or raw != entry.filename or "\\" in path or ":" in path
        or any(ord(char) < 32 for char in path)
        or any(not part or part.endswith((" ", ".")) for part in path.split("/"))
        or entry.flag_bits & 1 or kind not in (0, stat.S_IFDIR if entry.is_dir() else stat.S_IFREG)
        or entry.compress_type not in (ZIP_STORED, ZIP_DEFLATED)
        or entry.file_size > MAX_ARCHIVE
    ):
        raise ValueError("Invalid ZIP entry")
    return path


def archive_files(content: bytes) -> dict[str, bytes]:
    if len(content) > MAX_ARCHIVE:
        raise ValueError("ZIP exceeds 10 MiB")
    try:
        with ZipFile(io.BytesIO(content)) as archive:
            entries = archive.infolist()
            if len(entries) > 1000 or sum(item.file_size for item in entries) > 50 * MIB:
                raise ValueError("ZIP exceeds extraction limits")
            names = tuple(unicodedata.normalize("NFC", safe_name(item)).casefold() for item in entries)
            if len(set(names)) != len(entries):
                raise ValueError("Duplicate ZIP path")
            files = {name for name, item in zip(names, entries) if not item.is_dir()}
            if any(str(parent) in files for name in names for parent in PurePosixPath(name).parents):
                raise ValueError("Ambiguous ZIP paths")
            return {item.filename: archive.read(item) for item in entries if not item.is_dir()}
    except (BadZipFile, RuntimeError, OSError, EOFError, zlib.error) as exc:
        raise ValueError("Invalid ZIP") from exc


def _object(data: bytes) -> dict[str, object]:
    if len(data) > MIB:
        raise ValueError("Manifest exceeds 1 MiB")
    result: object = json.loads(data.decode("utf-8"), object_pairs_hook=_unique)
    if not isinstance(result, dict):
        raise ValueError("Expected a JSON object")
    return result


def _path(value: str) -> str:
    path = value.removeprefix("./").removesuffix("/")
    if not path or ":" in path or "\\" in path or any(p in ("", ".", "..") for p in path.split("/")):
        raise ValueError("Invalid plugin path")
    return path


def parse_plugin(files: dict[str, bytes]) -> CodexPackage:
    manifests = tuple(path for path in MANIFESTS if path in files)
    if len(manifests) != 1 or "SKILL.md" in files:
        raise ValueError("Expected one Codex plugin manifest")
    spec = _object(files[manifests[0]])
    name, version, description = spec.get("name"), spec.get("version"), spec.get("description", "")
    if not isinstance(name, str) or not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,63}", name):
        raise ValueError("Invalid plugin name")
    if version is not None and (not isinstance(version, str) or len(version) > 100):
        raise ValueError("Invalid plugin version")
    if not isinstance(description, str) or len(description) > 2048:
        raise ValueError("Invalid plugin description")
    location = spec.get("skills", "skills")
    if not isinstance(location, str):
        raise ValueError("Expected a relative skill directory")
    prefix = _path(location) + "/"
    skills = tuple(sorted(
        path[len(prefix):-len("/SKILL.md")] for path in files
        if path.startswith(prefix) and path.endswith("/SKILL.md")
    ))
    if "skills" in spec and not skills:
        raise ValueError("Missing declared skills")
    extensions = spec.get("extensions")
    settings = extensions.get("com.openai") if isinstance(extensions, dict) else None

    def component(key: str, default: str) -> bool:
        value = spec.get(key, settings.get(key) if isinstance(settings, dict) else None)
        if isinstance(value, str) or (value is None and default in files):
            filename = _path(value) if isinstance(value, str) else default
            if filename not in files:
                raise ValueError("Missing plugin configuration")
            _object(files[filename])
            return True
        if value is not None and not isinstance(value, dict):
            raise ValueError("Expected a configuration object or path")
        return value is not None

    return CodexPackage(name, version, description, skills, component("mcpServers", ".mcp.json"),
                        component("hooks", "hooks/hooks.json"))
