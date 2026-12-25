#!/usr/bin/env python3
"""Verify every layer and the offline runtime of a pinned LiteLLM community image."""

import argparse
from email import policy
from email.parser import BytesParser
import hashlib
from io import BytesIO
import json
from pathlib import PurePosixPath
import re
import subprocess
import sys
import tarfile
from zipfile import BadZipFile, ZipFile

from community_v114_source import BASELINE, CORE_VERSION, PRICING_CATALOG, PRICING_TYPES, SOURCE_TREE, git, verify_source_tree


UPSTREAM_PACKAGE = re.compile(r"^litellm[-_.]+enterprise(?:$|[-_.])", re.IGNORECASE)
UPSTREAM_REQUIREMENT = re.compile(r"^litellm[-_.]+enterprise(?=\s|[<>=!~;\[@(]|$)", re.IGNORECASE)
COMMUNITY_RUNTIME = "community-v114"
COMMUNITY_BASE = "community-v114-base"
OPTIONAL_PROXY_EXTRA = re.compile(r"extra\s*==\s*(?:'proxy'|\"proxy\")")
PROBE_MARKER = "DASWORK_COMMUNITY_PROBE "

COMMUNITY_PROBE = """\
import hashlib
import importlib.metadata as metadata
import importlib.util
import json
import os
from pathlib import Path
import sys

import litellm
from litellm.proxy import proxy_server
from litellm.rust_bridge import _rust as bridge
from prisma.client import BINARY_PATHS
from prisma.models import LiteLLM_ClaudeCodePluginTable
from starlette.routing import Match

if 'LITELLM_LICENSE' in os.environ or proxy_server.premium_user:
    raise RuntimeError('The image is not running the community license state')
for name in ('enterprise', 'litellm_enterprise', 'litellm.enterprise', 'litellm.proxy.enterprise'):
    if importlib.util.find_spec(name) is not None:
        raise RuntimeError('An upstream enterprise module is importable: ' + name)
try:
    metadata.distribution('litellm-enterprise')
except metadata.PackageNotFoundError:
    pass
else:
    raise RuntimeError('An upstream enterprise distribution is installed')

variant, core, pricing_files, marker = sys.argv[1:]
versions = {name: metadata.version(name) for name in ('litellm', 'litellm-proxy-extras', 'prisma')}
if versions != {'litellm': core, 'litellm-proxy-extras': '0.4.126.post2', 'prisma': '0.11.0'}:
    raise RuntimeError('Unexpected community runtime package versions: ' + str(versions))
package_root = Path(litellm.__file__).resolve().parent.parent
dashboard = Path(proxy_server.__file__).resolve().parent / '_experimental' / 'out'
if not all((dashboard / page).is_file() for page in ('index.html', 'skills/index.html')) or not any(
    (dashboard / '_next/static').rglob('*.js')
):
    raise RuntimeError('The packaged admin UI or Skills Hub page is missing')
for name, digest in json.loads(pricing_files).items():
    if hashlib.sha256((package_root / name).read_bytes()).hexdigest() != digest:
        raise RuntimeError('Installed pricing source differs from the pinned Git tree: ' + name)
with Path(bridge.__file__).open('rb') as stream:
    if stream.read(4) != b'\\x7fELF' or not callable(proxy_server.app):
        raise RuntimeError('LiteLLM proxy or its native bridge is unavailable')
prisma_root = Path('/opt/prisma/binaries')
engines = list(BINARY_PATHS.query_engine.values())
if not engines or not all(Path(p).is_relative_to(prisma_root) and Path(p).is_file() for p in engines):
    raise RuntimeError('Prisma is missing its offline query engine')
prisma_cli = json.loads((prisma_root / 'node_modules/prisma/package.json').read_text())['version']
if prisma_cli != '5.4.2':
    raise RuntimeError('Unexpected offline Prisma CLI version: ' + prisma_cli)

module = importlib.util.find_spec('daswork_enterprise')
extension = None
schema = Path('/app/schema.prisma').read_bytes()
for relative in ('litellm/proxy/schema.prisma', 'litellm_proxy_extras/schema.prisma', 'prisma/schema.prisma'):
    if (package_root / relative).read_bytes() != schema:
        raise RuntimeError('Inconsistent Prisma schema in ' + relative)
if {'revocation_revision', 'force_disabled', 'last_revocation_id'} & LiteLLM_ClaudeCodePluginTable.model_fields.keys():
    raise RuntimeError('Unexpected enterprise state in the native plugin model')
migration = package_root / 'litellm_proxy_extras/migrations/20261225000000_daswork_market_revocation/migration.sql'
if migration.is_file() != (variant == 'community-v114'):
    raise RuntimeError('Unexpected Skills Hub migration set')
for method, path in (('GET', 'catalog'), ('POST', 'items/probe/visibility'), ('POST', 'policies/check'),
                     ('POST', 'items/probe/revoke'), ('GET', 'items/probe/media/icon')):
    scope = {'type': 'http', 'path': '/skill-hub/daswork/' + path, 'method': method, 'root_path': ''}
    mounted = any(route.matches(scope)[0] is Match.FULL for route in proxy_server.app.routes)
    if mounted != (variant == 'community-v114'):
        raise RuntimeError('Unexpected Skills Hub route configuration: ' + path)
if variant == 'community-v114':
    distribution = metadata.distribution('daswork-enterprise')
    expected = distribution.locate_file('daswork_enterprise/__init__.py').resolve()
    if module is None or Path(module.origin).resolve() != expected:
        raise RuntimeError('The DasWork module is not loaded from its distribution')
    from PIL import Image

    formats = set(Image.registered_extensions().values())
    if not {'JPEG', 'PNG', 'WEBP'} <= formats:
        raise RuntimeError('Skills Hub image decoders are missing')
    extension = {'version': distribution.version, 'module': str(expected),
                 'marketMigration': migration.parent.name, 'imageDecoder': metadata.version('pillow')}
elif module is not None:
    raise RuntimeError('The community base unexpectedly includes the DasWork extension')

print(marker + json.dumps({
    'licenseEnvironmentPresent': False, 'upstreamEnterpriseImportable': False,
    'distributions': versions, 'extension': extension, 'prismaCli': prisma_cli,
    'nativeBridge': str(bridge.__file__), 'proxyModule': proxy_server.__name__,
    'skillsHubPage': 'skills/index.html',
}, sort_keys=True))
"""


def upstream_path(name):
    return any(
        part.lower() in {"enterprise", "enterprise.py", "enterprise.pyc"} or UPSTREAM_PACKAGE.match(part)
        for part in PurePosixPath(name).parts
    )


def forbidden_metadata(data):
    headers = BytesParser(policy=policy.default).parsebytes(data, headersonly=True)
    name = headers.get("Name", "")
    if UPSTREAM_PACKAGE.match(name):
        return True
    for requirement in headers.get_all("Requires-Dist", []):
        if UPSTREAM_REQUIREMENT.match(requirement.strip()):
            marker = requirement.partition(";")[2].strip()
            if not (name == "litellm" and OPTIONAL_PROXY_EXTRA.fullmatch(marker)):
                return True
    return False


def scan_layer(stream):
    files = 0
    violations = []
    with tarfile.open(fileobj=stream, mode="r|*") as layer:
        for item in layer:
            files += item.isfile()
            if upstream_path(item.name) or ((item.issym() or item.islnk()) and upstream_path(item.linkname)):
                violations.append(item.name)
            if item.isfile() and item.name.endswith(".dist-info/METADATA"):
                if forbidden_metadata(layer.extractfile(item).read()):
                    violations.append(item.name)
            if item.isfile() and item.name.endswith(".whl"):
                with ZipFile(BytesIO(layer.extractfile(item).read())) as wheel:
                    for name in wheel.namelist():
                        if upstream_path(name) or (name.endswith(".dist-info/METADATA") and
                                forbidden_metadata(wheel.read(name))):
                            violations.append(f"{item.name}/{name}")
    return {"regularFiles": files, "violations": sorted(set(violations))}


def scan_archive(stream, inspected):
    # OCI archives list compressed layer blobs before manifest.json. Scan each
    # tar blob as it arrives and then match the selected image's declared layers.
    scanned = {}
    configs = {}
    manifest = None
    with tarfile.open(fileobj=stream, mode="r|") as archive:
        for item in archive:
            if not item.isfile():
                continue
            name = item.name.removeprefix("./")
            if name == "manifest.json":
                manifest = json.load(archive.extractfile(item))
                continue
            if not (name.startswith("blobs/") or name.endswith(("/layer.tar", ".json"))):
                continue
            blob = archive.extractfile(item)
            prefix = blob.peek(512)
            if (name.endswith("/layer.tar") or prefix.startswith(b"\x1f\x8b")
                    or prefix[257:262] == b"ustar" or prefix.startswith(b"\0" * 512)):
                scanned[name] = scan_layer(blob)
            elif prefix.startswith(b"{") and item.size < 8 * 1024 * 1024:
                data = json.load(blob)
                if "rootfs" in data and "config" in data:
                    configs[name] = data

    if not isinstance(manifest, list):
        raise RuntimeError("The Docker export has no image manifest")
    # With the containerd image store, the local image ID can be a manifest
    # digest. Match the exported config using the engine's inspected layers.
    root_layers = inspected["RootFS"]["Layers"]
    if not root_layers:
        raise RuntimeError("The selected image does not have filesystem layers")
    matching = []
    for entry in manifest:
        data = configs.get(entry["Config"], {})
        if (data.get("rootfs", {}).get("diff_ids") == root_layers
                and data.get("os") == inspected["Os"] and data.get("architecture") == inspected["Architecture"]
                and (data.get("config", {}).get("Labels") or {}) == (inspected["Config"].get("Labels") or {})):
            matching.append(entry)
    if len(matching) != 1 or not matching[0]["Layers"]:
        raise RuntimeError("The Docker export does not identify exactly one matching image")
    layers = matching[0]["Layers"]
    if len(layers) != len(root_layers):
        raise RuntimeError("The Docker export layer count differs from the inspected image")
    for name in layers:
        if name not in scanned:
            raise RuntimeError("Missing or unsupported layer in the Docker export: " + name)
        if scanned[name]["violations"]:
            raise RuntimeError("Upstream enterprise artifact or dependency in a layer: " +
                               ", ".join(scanned[name]["violations"]))
    return [{"blob": name, "regularFiles": scanned[name]["regularFiles"]} for name in layers]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image_id", help="Immutable local image ID (sha256:...)")
    parser.add_argument("--runtime", choices=(COMMUNITY_RUNTIME, COMMUNITY_BASE), default=COMMUNITY_RUNTIME)
    args = parser.parse_args()
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", args.image_id):
        parser.error("Expected an immutable Docker image ID")
    verify_source_tree()
    config = json.loads(subprocess.check_output(["docker", "image", "inspect", args.image_id]))[0]
    labels = config["Config"].get("Labels") or {}
    if config["Id"] != args.image_id or any(labels.get(key) != value for key, value in {
        "org.daswork.litellm-runtime": args.runtime,
        "org.daswork.source-commit": BASELINE,
        "org.daswork.source-tree": SOURCE_TREE,
    }.items()):
        raise RuntimeError("The image does not match the selected source commit and tree")
    fingerprint = labels.get("org.daswork.source-input-sha256")
    reference = labels.get("org.daswork.extension-reference")
    if not re.fullmatch(r"[0-9a-f]{64}", fingerprint or ""):
        raise RuntimeError("The community image is missing its source fingerprint")
    if args.runtime == COMMUNITY_RUNTIME and not re.fullmatch(r"[0-9a-f]{40}", reference or ""):
        raise RuntimeError("The DasWork extension is missing its reference commit")

    with subprocess.Popen(["docker", "image", "save", args.image_id], stdout=subprocess.PIPE) as export:
        try:
            layers = scan_archive(export.stdout, config)
        except BaseException:
            export.terminate()
            raise
        if export.wait() != 0:
            raise RuntimeError("Docker image export failed")

    pricing_files = {name: hashlib.sha256(git("show", f"{SOURCE_TREE}:{name}").stdout).hexdigest()
                     for name in (PRICING_CATALOG, PRICING_TYPES)}
    runtime = subprocess.run([
        "docker", "run", "--rm", "--pull", "never", "--network", "none", "-i", "--entrypoint", "python",
        "-e", "LITELLM_LOCAL_MODEL_COST_MAP=True", args.image_id, "-B", "-", args.runtime,
        CORE_VERSION, json.dumps(pricing_files), PROBE_MARKER,
    ], input=COMMUNITY_PROBE, capture_output=True, text=True, timeout=120)
    if runtime.returncode:
        raise RuntimeError("The offline runtime probe failed: " + runtime.stderr.strip())
    probes = [json.loads(line.removeprefix(PROBE_MARKER)) for line in runtime.stdout.splitlines()
              if line.startswith(PROBE_MARKER)]
    if len(probes) != 1:
        raise RuntimeError("The offline runtime probe did not return one inventory")
    evidence = {
        "status": "PASS", "imageId": args.image_id, "sourceCommit": BASELINE, "sourceTree": SOURCE_TREE,
        "platform": f"{config['Os']}/{config['Architecture']}", "layers": layers, "runtime": probes[0],
        "variant": args.runtime, "sourceInputSha256": fingerprint, "extensionReference": reference,
        "pricingSources": pricing_files,
    }
    print(json.dumps(evidence, indent=2, sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, ValueError, subprocess.SubprocessError, tarfile.TarError, BadZipFile) as error:
        print(f"Community image audit failed: {error}", file=sys.stderr)
        sys.exit(1)
