#!/usr/bin/env python3
"""Install the exact official Rust components pinned by the integration build manifest."""
import argparse
import hashlib
import json
from pathlib import Path
import platform
import re
import subprocess
import tarfile
import tempfile
import urllib.request


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def validate(manifest):
    require(manifest['schemaVersion'] == 1 and manifest['channel'] == '1.98.0', 'Unexpected Rust release')
    require(manifest['officialManifestUrl'] == 'https://static.rust-lang.org/dist/channel-rust-1.98.0.toml', 'Unexpected Rust manifest source')
    require(re.fullmatch(r'[0-9a-f]{64}', manifest['officialManifestSha256']), 'Invalid Rust manifest hash')
    require(re.fullmatch(r'\d{4}-\d{2}-\d{2}', manifest['releaseDate']), 'Invalid Rust release date')
    expected_targets = {'x86_64-unknown-linux-gnu', 'aarch64-unknown-linux-gnu'}
    require(set(manifest['targets']) == expected_targets, 'Unexpected Rust target set')
    for target, artifacts in manifest['targets'].items():
        require(len(artifacts) == 3 and {a['component'] for a in artifacts} == {'rustc', 'cargo', 'rust-std'}, 'Unexpected Rust component set')
        for artifact in artifacts:
            name = artifact['component'] + '-1.98.0-' + target
            require(artifact['url'] == 'https://static.rust-lang.org/dist/' + manifest['releaseDate'] + '/' + name + '.tar.xz', 'Unexpected Rust component URL')
            require(re.fullmatch(r'[0-9a-f]{64}', artifact['sha256']), 'Invalid Rust component hash')
    return manifest


def download(artifact, destination):
    digest = hashlib.sha256()
    size = 0
    with urllib.request.urlopen(artifact['url'], timeout=60) as response, destination.open('wb') as output:
        require(response.geturl() == artifact['url'], 'Unexpected Rust artifact redirect')
        while block := response.read(1024 * 1024):
            size += len(block)
            require(size <= 512 * 1024 * 1024, 'Rust artifact exceeds the build size bound')
            digest.update(block)
            output.write(block)
    require(digest.hexdigest() == artifact['sha256'], 'Rust artifact content mismatch: ' + artifact['component'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest', type=Path, required=True)
    parser.add_argument('--prefix', type=Path, default=Path('/opt/rust'))
    parser.add_argument('--check-only', action='store_true')
    args = parser.parse_args()
    manifest = validate(json.loads(args.manifest.read_text()))
    if args.check_only:
        print('Rust artifact manifest syntax: PASS')
        return
    target = {'x86_64': 'x86_64-unknown-linux-gnu', 'aarch64': 'aarch64-unknown-linux-gnu'}.get(platform.machine())
    require(target in manifest['targets'], 'Unsupported Rust build architecture')
    require(args.prefix.is_absolute(), 'Rust install prefix must be absolute')
    with tempfile.TemporaryDirectory(prefix='daswork-rust-') as temporary:
        work = Path(temporary)
        for artifact in manifest['targets'][target]:
            name = artifact['component'] + '-1.98.0-' + target
            archive = work / (name + '.tar.xz')
            print('Installing pinned Rust component: ' + name, flush=True)
            download(artifact, archive)
            with tarfile.open(archive, 'r:xz') as bundle:
                bundle.extractall(work, filter='data')
            subprocess.run([str(work / name / 'install.sh'), '--prefix=' + str(args.prefix), '--disable-ldconfig'], cwd=work / name, check=True)
    compiler = subprocess.check_output([str(args.prefix / 'bin/rustc'), '--version'], text=True).strip()
    require(compiler.startswith('rustc 1.98.0 '), 'Installed Rust compiler version differs from the fixed source')
    print(compiler)


if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, OSError, KeyError, ValueError) as error:
        raise SystemExit(str(error))
