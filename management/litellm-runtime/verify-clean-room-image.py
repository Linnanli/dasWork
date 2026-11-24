#!/usr/bin/env python3
"""Audit the layers and offline Python imports of one clean-room image ID."""

import argparse
from email import policy
from email.parser import BytesParser
import json
from pathlib import PurePosixPath
import re
import subprocess
import sys
import tarfile


UPSTREAM_PACKAGE = re.compile(r"^litellm[-_.]+enterprise(?:$|[-_.])", re.IGNORECASE)
UPSTREAM_REQUIREMENT = re.compile(r"^litellm[-_.]+enterprise(?=\s|[<>=!~;\[@(]|$)", re.IGNORECASE)
RUNTIME_PROBE = """\
import importlib.metadata as metadata
import importlib.resources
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
from daswork_enterprise.native import register
if any(name in sys.modules for name in names) or not callable(register) or not callable(proxy_server.app):
    raise RuntimeError('Native Proxy or DasWork registration import failed')
schema = importlib.resources.files('daswork_enterprise').joinpath('schema.sql')
if not schema.read_text(encoding='utf-8').strip():
    raise RuntimeError('The packaged DasWork schema is empty')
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
    'gatewayModule': register.__module__,
    'nativeBridge': str(path),
    'proxyModule': proxy_server.__name__,
    'schema': str(schema),
    'python': '.'.join(map(str, sys.version_info[:3])),
}, sort_keys=True))
"""


def upstream_path(name):
    return any(
        part.lower() in {"enterprise", "enterprise.py", "enterprise.pyc"} or UPSTREAM_PACKAGE.match(part)
        for part in PurePosixPath(name).parts
    )


def scan_layer(stream):
    files = 0
    violations = []
    with tarfile.open(fileobj=stream, mode="r|*") as layer:
        for item in layer:
            files += item.isfile()
            if upstream_path(item.name) or ((item.issym() or item.islnk()) and upstream_path(item.linkname)):
                violations.append(item.name)
            if item.isfile() and item.name.endswith(".dist-info/METADATA"):
                headers = BytesParser(policy=policy.default).parsebytes(layer.extractfile(item).read(), headersonly=True)
                if UPSTREAM_PACKAGE.match(headers.get("Name", "")) or any(
                    UPSTREAM_REQUIREMENT.match(value.strip())
                    for value in headers.get_all("Requires-Dist", [])
                ):
                    violations.append(item.name)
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
    parser.add_argument("--source-commit", required=True, help="Full commit in the exported product repository")
    parser.add_argument("--source-tree", required=True, help="Full Git tree object of that commit")
    args = parser.parse_args()
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", args.image_id) or not all(
        re.fullmatch(r"[0-9a-f]{40}", value) for value in (args.source_commit, args.source_tree)
    ):
        parser.error("Expected an immutable Docker image ID and two full Git object IDs")
    config = json.loads(subprocess.check_output(["docker", "image", "inspect", args.image_id]))[0]
    labels = config["Config"].get("Labels") or {}
    if config["Config"].get("Entrypoint") != ["python", "-m", "uvicorn", "litellm.proxy.proxy_server:app"]:
        raise RuntimeError("The image does not start the native Proxy")
    if config["Id"] != args.image_id or any(labels.get(key) != value for key, value in {
        "org.daswork.litellm-runtime": "clean-room",
        "org.daswork.source-commit": args.source_commit,
        "org.daswork.source-tree": args.source_tree,
    }.items()):
        raise RuntimeError("The image does not match the selected source commit and tree")

    with subprocess.Popen(["docker", "image", "save", args.image_id], stdout=subprocess.PIPE) as export:
        try:
            layers = scan_archive(export.stdout, config)
        except BaseException:
            export.terminate()
            raise
        if export.wait() != 0:
            raise RuntimeError("Docker image export failed")

    runtime = subprocess.run([
        "docker", "run", "--rm", "--pull", "never", "--network", "none", "-i", "--entrypoint", "python",
        args.image_id, "-B", "-",
    ], input=RUNTIME_PROBE, capture_output=True, text=True, timeout=120)
    if runtime.returncode:
        raise RuntimeError("The offline runtime probe failed: " + runtime.stderr.strip())
    marker = "DASWORK_CLEAN_ROOM_PROBE "
    probes = [json.loads(line.removeprefix(marker)) for line in runtime.stdout.splitlines() if line.startswith(marker)]
    if len(probes) != 1:
        raise RuntimeError("The offline runtime probe did not return one inventory")
    print(json.dumps({
        "status": "PASS", "imageId": args.image_id, "sourceCommit": args.source_commit, "sourceTree": args.source_tree,
        "platform": f"{config['Os']}/{config['Architecture']}", "layers": layers, "runtime": probes[0],
    }, indent=2, sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, ValueError, subprocess.SubprocessError, tarfile.TarError) as error:
        print(f"Clean-room image audit failed: {error}", file=sys.stderr)
        sys.exit(1)
