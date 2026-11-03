"""Prepare pinned, test-only libraries outside the checkout; no install or host clock change."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tarfile
import urllib.request


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    # Never replace an existing dependency tree, including a previous failed attempt.
    args.output.mkdir(parents=True, exist_ok=False)
    pins = json.loads(Path(__file__).with_name('native-calendar-clock-packages.json').read_text())
    manifest = {**pins, 'kind': 'DASWORK_OWNED_CALENDAR_CLOCK_V1', 'libraries': {}}
    for libc, package in pins['packages'].items():
        with urllib.request.urlopen(package['url'], timeout=30) as response:
            archive = response.read(2 * 1024 * 1024)
        if hashlib.sha256(archive).hexdigest() != package['sha256']:
            raise ValueError('Calendar clock package hash differs from its reviewed pin: ' + libc)
        package_path = args.output / (libc + '.package')
        package_path.write_bytes(archive)
        if libc == 'glibc':
            payload = subprocess.check_output(['tar', '-xOf', str(package_path), 'data.tar.xz'])
            with tarfile.open(fileobj=io.BytesIO(payload), mode='r:xz') as members:
                library = members.extractfile('./usr/lib/x86_64-linux-gnu/faketime/libfaketimeMT.so.1').read()
        else:
            library = subprocess.check_output(['tar', '-xzOf', str(package_path), 'usr/lib/faketime/libfaketimeMT.so.1'])
        destination = args.output / libc
        destination.mkdir()
        (destination / 'libfaketimeMT.so.1').write_bytes(library)
        manifest['libraries'][libc] = hashlib.sha256(library).hexdigest()
    (args.output / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print(json.dumps({'kind': manifest['kind'], 'architecture': pins['architecture'],
                      'libraries': manifest['libraries']}))


if __name__ == '__main__':
    main()
