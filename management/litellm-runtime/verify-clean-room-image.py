#!/usr/bin/env python3
"""Audit every layer and the offline imports of one license-free image ID."""

import argparse
from email import policy
from email.parser import BytesParser
from io import BytesIO
import json
from pathlib import PurePosixPath
import re
import subprocess
import sys
import tarfile
from zipfile import BadZipFile, ZipFile


UPSTREAM_PACKAGE = re.compile(r"^litellm[-_.]+enterprise(?:$|[-_.])", re.IGNORECASE)
UPSTREAM_REQUIREMENT = re.compile(r"^litellm[-_.]+enterprise(?=\s|[<>=!~;\[@(]|$)", re.IGNORECASE)
COMMUNITY_RUNTIMES = {"community-v109-base", "community-v109"}
OPTIONAL_PROXY_EXTRA = re.compile(r"extra\s*==\s*(?:'proxy'|\"proxy\")")
RUNTIME_PROBE = """\
import importlib.metadata as metadata
import importlib.util
import json
import os
import pathlib
import re
import sys

names = ('enterprise', 'litellm_enterprise')
if any(importlib.util.find_spec(name) is not None for name in names):
    raise RuntimeError('An upstream enterprise module is importable')
if os.environ.get('LITELLM_LICENSE'):
    raise RuntimeError('The image configured a LiteLLM license')
from litellm.proxy import proxy_server
from litellm.rust_bridge import _native as bridge
from daswork_enterprise.app import create_app
if any(name in sys.modules for name in names) or not callable(create_app) or not callable(proxy_server.app):
    raise RuntimeError('Proxy or product factory import failed')
path = pathlib.Path(bridge.__file__)
with path.open('rb') as stream:
    if stream.read(4) != b'\\x7fELF':
        raise RuntimeError('The packaged Rust extension is not a Linux ELF binary')
installed = []
for distribution in metadata.distributions():
    name = re.sub(r'[-_.]+', '-', distribution.metadata['Name']).lower()
    if name == 'litellm-enterprise':
        raise RuntimeError('An upstream enterprise distribution is installed')
    installed.append([name, distribution.version])
print('DASWORK_CLEAN_ROOM_PROBE ' + json.dumps({
    'distributions': sorted(installed),
    'gatewayModule': create_app.__module__,
    'nativeBridge': str(path),
    'proxyModule': proxy_server.__name__,
    'python': '.'.join(map(str, sys.version_info[:3])),
}, sort_keys=True))
"""

COMMUNITY_PROBE = """\
import importlib.metadata as metadata
import importlib.util
import json
import os
from pathlib import Path
import sys

from litellm.proxy import proxy_server
from litellm.rust_bridge import _native as bridge
from prisma.client import BINARY_PATHS

if 'LITELLM_LICENSE' in os.environ or proxy_server.premium_user:
    raise RuntimeError('The image is not running the community license state')
for name in ('enterprise', 'litellm_enterprise', 'litellm.proxy.enterprise'):
    if importlib.util.find_spec(name) is not None:
        raise RuntimeError('An upstream enterprise module is importable: ' + name)
try:
    metadata.distribution('litellm-enterprise')
except metadata.PackageNotFoundError:
    pass
else:
    raise RuntimeError('An upstream enterprise distribution is installed')

versions = {name: metadata.version(name) for name in ('litellm', 'litellm-proxy-extras', 'prisma')}
if versions != {'litellm': '1.109.1', 'litellm-proxy-extras': '0.4.113', 'prisma': '0.11.0'}:
    raise RuntimeError('Unexpected community runtime package versions: ' + str(versions))
if Path(bridge.__file__).read_bytes()[:4] != b'\\x7fELF' or not callable(proxy_server.app):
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
if sys.argv[1] == 'community-v109':
    distribution = metadata.distribution('daswork-enterprise')
    expected = distribution.locate_file('daswork_enterprise/__init__.py').resolve()
    if module is None or Path(module.origin).resolve() != expected:
        raise RuntimeError('The DasWork module is not loaded from its distribution')
    extension = {'version': distribution.version, 'module': str(expected)}
elif module is not None:
    raise RuntimeError('The community base unexpectedly includes the DasWork extension')

print('DASWORK_CLEAN_ROOM_PROBE ' + json.dumps({
    'licenseEnvironmentPresent': False, 'upstreamEnterpriseImportable': False,
    'distributions': versions, 'extension': extension, 'prismaCli': prisma_cli,
    'nativeBridge': str(bridge.__file__), 'proxyModule': proxy_server.__name__,
}, sort_keys=True))
"""


def upstream_path(name):
    return any(
        part.lower() in {"enterprise", "enterprise.py", "enterprise.pyc"} or UPSTREAM_PACKAGE.match(part)
        for part in PurePosixPath(name).parts
    )


def forbidden_metadata(data, allow_optional_proxy_extra):
    headers = BytesParser(policy=policy.default).parsebytes(data, headersonly=True)
    name = headers.get("Name", "")
    if UPSTREAM_PACKAGE.match(name):
        return True
    for requirement in headers.get_all("Requires-Dist", []):
        if UPSTREAM_REQUIREMENT.match(requirement.strip()):
            marker = requirement.partition(";")[2].strip()
            if not (allow_optional_proxy_extra and name == "litellm" and OPTIONAL_PROXY_EXTRA.fullmatch(marker)):
                return True
    return False


def scan_layer(stream, allow_optional_proxy_extra=False):
    files = 0
    violations = []
    with tarfile.open(fileobj=stream, mode="r|*") as layer:
        for item in layer:
            files += item.isfile()
            if upstream_path(item.name) or ((item.issym() or item.islnk()) and upstream_path(item.linkname)):
                violations.append(item.name)
            if item.isfile() and item.name.endswith(".dist-info/METADATA"):
                if forbidden_metadata(layer.extractfile(item).read(), allow_optional_proxy_extra):
                    violations.append(item.name)
            if item.isfile() and item.name.endswith(".whl"):
                with ZipFile(BytesIO(layer.extractfile(item).read())) as wheel:
                    for name in wheel.namelist():
                        if upstream_path(name) or (name.endswith(".dist-info/METADATA") and
                                forbidden_metadata(wheel.read(name), allow_optional_proxy_extra)):
                            violations.append(f"{item.name}/{name}")
    return {"regularFiles": files, "violations": sorted(set(violations))}


def scan_archive(stream, inspected, allow_optional_proxy_extra=False):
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
                scanned[name] = scan_layer(blob, allow_optional_proxy_extra)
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
    parser.add_argument("--source-commit", required=True, help="Full fork commit used for the subtree import")
    parser.add_argument("--source-tree", required=True, help="Full Git tree object of that commit")
    parser.add_argument("--runtime", choices=["clean-room", *sorted(COMMUNITY_RUNTIMES)], default="clean-room")
    args = parser.parse_args()
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", args.image_id) or not all(
        re.fullmatch(r"[0-9a-f]{40}", value) for value in (args.source_commit, args.source_tree)
    ):
        parser.error("Expected an immutable Docker image ID and two full Git object IDs")
    config = json.loads(subprocess.check_output(["docker", "image", "inspect", args.image_id]))[0]
    labels = config["Config"].get("Labels") or {}
    community = args.runtime in COMMUNITY_RUNTIMES
    if config["Id"] != args.image_id or any(labels.get(key) != value for key, value in {
        "org.daswork.litellm-runtime": args.runtime,
        "org.daswork.source-commit": args.source_commit,
        "org.daswork.source-tree": args.source_tree,
    }.items()):
        raise RuntimeError("The image does not match the selected source commit and tree")
    fingerprint = labels.get("org.daswork.source-input-sha256")
    reference = labels.get("org.daswork.extension-reference")
    if community and not re.fullmatch(r"[0-9a-f]{64}", fingerprint or ""):
        raise RuntimeError("The community image is missing its source fingerprint")
    if args.runtime == "community-v109" and not re.fullmatch(r"[0-9a-f]{40}", reference or ""):
        raise RuntimeError("The DasWork extension is missing its reference commit")

    with subprocess.Popen(["docker", "image", "save", args.image_id], stdout=subprocess.PIPE) as export:
        try:
            layers = scan_archive(export.stdout, config, community)
        except BaseException:
            export.terminate()
            raise
        if export.wait() != 0:
            raise RuntimeError("Docker image export failed")

    runtime = subprocess.run([
        "docker", "run", "--rm", "--pull", "never", "--network", "none", "-i", "--entrypoint", "python",
        "-e", "LITELLM_LOCAL_MODEL_COST_MAP=True", args.image_id, "-B", "-", args.runtime,
    ], input=COMMUNITY_PROBE if community else RUNTIME_PROBE, capture_output=True, text=True, timeout=120)
    if runtime.returncode:
        raise RuntimeError("The offline runtime probe failed: " + runtime.stderr.strip())
    marker = "DASWORK_CLEAN_ROOM_PROBE "
    probes = [json.loads(line.removeprefix(marker)) for line in runtime.stdout.splitlines() if line.startswith(marker)]
    if len(probes) != 1:
        raise RuntimeError("The offline runtime probe did not return one inventory")
    evidence = {
        "status": "PASS", "imageId": args.image_id, "sourceCommit": args.source_commit, "sourceTree": args.source_tree,
        "platform": f"{config['Os']}/{config['Architecture']}", "layers": layers, "runtime": probes[0],
    }
    if community:
        evidence.update(variant=args.runtime, sourceInputSha256=fingerprint, extensionReference=reference)
    print(json.dumps(evidence, indent=2, sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, ValueError, subprocess.SubprocessError, tarfile.TarError, BadZipFile) as error:
        print(f"Clean-room image audit failed: {error}", file=sys.stderr)
        sys.exit(1)
