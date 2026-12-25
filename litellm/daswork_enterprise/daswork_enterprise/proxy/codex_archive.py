import io
import json
import re
import stat
import unicodedata
import zlib
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import Final, Literal
from urllib.parse import urlsplit
from zipfile import ZIP_DEFLATED, ZIP_STORED, BadZipFile, ZipFile, ZipInfo

MIB: Final = 1024 * 1024
MAX_ARCHIVE: Final = 10 * MIB
PLUGIN_TAG: Final = "daswork-codex-plugin"
SKILL_TAG: Final = "daswork-skill"
MANIFESTS: Final = (".codex-plugin/plugin.json", "plugin.json")


MediaSlot = Literal["icon", "screenshot"]


@dataclass(frozen=True, slots=True)
class PluginDisplay:
    display_name: str | None
    author: str | None
    category: str | None
    short_description: str | None
    long_description: str | None
    brand_color: str | None
    default_prompts: tuple[str, ...]
    website_url: str | None
    privacy_policy_url: str | None
    terms_of_service_url: str | None
    mcp_servers: tuple[str, ...]
    hook_events: tuple[str, ...]
    icon: bool
    screenshot: bool


@dataclass(frozen=True, slots=True)
class CodexPackage:
    name: str
    version: str | None
    description: str
    skills: tuple[str, ...]
    mcp: bool
    hooks: bool
    display: PluginDisplay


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


def _text(value: object, limit: int = 160) -> str | None:
    if isinstance(value, str) and len(value) <= limit and "\0" not in value:
        return value.strip() or None
    return None


def _url(value: object) -> str | None:
    url: Final = _text(value, 2048)
    if not url or "\\" in url or any(ord(char) <= 32 for char in url):
        return None
    try:
        parsed: Final = urlsplit(url)
        if parsed.scheme == "https" and parsed.hostname and parsed.username is None:
            return url
    except ValueError:
        return None
    return None


def _prompts(value: object) -> tuple[str, ...]:
    values: Final = value[:6] if isinstance(value, list) else (value,)
    return tuple(text for entry in values if (text := _text(entry, 4096)))


def _component_names(component: dict[str, object] | None, key: str) -> tuple[str, ...]:
    if not component:
        return ()
    nested: Final = component.get(key, component)
    if not isinstance(nested, dict):
        return ()
    return tuple(sorted(k for k in nested if re.fullmatch(r"[\w.-]{1,128}", k)))[:100]


def _interface(spec: dict[str, object]) -> dict[str, object]:
    extensions: Final = spec.get("extensions")
    settings: Final = extensions.get("com.openai") if isinstance(extensions, dict) else None
    interface: Final = spec.get("interface", settings.get("interface") if isinstance(settings, dict) else None)
    return interface if isinstance(interface, dict) else {}


def _asset(files: dict[str, bytes], interface: dict[str, object], slot: MediaSlot) -> bytes | None:
    screenshots: Final = interface.get("screenshots")
    first: Final = screenshots[0] if isinstance(screenshots, list) and screenshots else None
    ref: Final = interface.get("logo", interface.get("icon", interface.get("composerIcon"))) if slot == "icon" else first
    if not isinstance(ref, str):
        return None
    try:
        path: Final = _path(ref)
    except ValueError:
        return None
    value: Final = files.get(path)
    if not value or len(value) > (MIB // 2 if slot == "icon" else 2 * MIB):
        return None
    return value if path.lower().endswith((".png", ".jpg", ".jpeg", ".webp")) else None


def plugin_image(content: bytes, slot: MediaSlot) -> bytes | None:
    from PIL import Image

    try:
        files: Final = archive_files(content)
        manifests: Final = tuple(path for path in MANIFESTS if path in files)
        if len(manifests) != 1:
            return None
        asset: Final = _asset(files, _interface(_object(files[manifests[0]])), slot)
        if not asset:
            return None
        with Image.open(io.BytesIO(asset), formats=("PNG", "JPEG", "WEBP")) as image:
            if image.width * image.height > (1024**2 if slot == "icon" else 4096 * 2160):
                return None
            if getattr(image, "is_animated", False):
                return None
            decoded: Final = image.convert("RGBA")
            decoded.info.clear()
            buffer: Final = io.BytesIO()
            decoded.save(buffer, format="PNG")
            return buffer.getvalue() if buffer.tell() <= (MIB // 2 if slot == "icon" else 2 * MIB) else None
    except (Image.DecompressionBombError, OSError, ValueError, RecursionError, OverflowError, SyntaxError):
        return None


def _display(
    spec: dict[str, object], files: dict[str, bytes], mcp: dict[str, object] | None, hooks: dict[str, object] | None
) -> PluginDisplay:
    interface: Final = _interface(spec)
    author: Final = spec.get("author")
    color: Final = _text(interface.get("brandColor"))
    return PluginDisplay(
        display_name=_text(interface.get("displayName")),
        author=_text(author.get("name") if isinstance(author, dict) else author) or _text(interface.get("developerName")),
        category=_text(interface.get("category", spec.get("category"))),
        short_description=_text(interface.get("shortDescription"), 2048),
        long_description=_text(interface.get("longDescription"), 16384),
        brand_color=color if color and re.fullmatch(r"#[\da-fA-F]{6}", color) else None,
        default_prompts=_prompts(interface.get("defaultPrompt", interface.get("defaultPrompts"))),
        website_url=_url(interface.get("websiteURL", interface.get("websiteUrl", spec.get("homepage")))),
        privacy_policy_url=_url(interface.get("privacyPolicyURL", interface.get("privacyPolicyUrl"))),
        terms_of_service_url=_url(interface.get("termsOfServiceURL", interface.get("termsOfServiceUrl"))),
        mcp_servers=_component_names(mcp, "mcpServers"),
        hook_events=_component_names(hooks, "hooks"),
        icon=_asset(files, interface, "icon") is not None,
        screenshot=_asset(files, interface, "screenshot") is not None,
    )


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

    def component(key: str, default: str) -> dict[str, object] | None:
        value = spec.get(key, settings.get(key) if isinstance(settings, dict) else None)
        if isinstance(value, str) or (value is None and default in files):
            filename = _path(value) if isinstance(value, str) else default
            if filename not in files:
                raise ValueError("Missing plugin configuration")
            return _object(files[filename])
        if value is not None and not isinstance(value, dict):
            raise ValueError("Expected a configuration object or path")
        return value

    mcp: Final = component("mcpServers", ".mcp.json")
    hooks: Final = component("hooks", "hooks/hooks.json")
    return CodexPackage(
        name, version, description, skills, mcp is not None, hooks is not None, _display(spec, files, mcp, hooks)
    )
