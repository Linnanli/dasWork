#!/usr/bin/env python3
"""Apply the versioned integration delta to an exported LiteLLM snapshot only."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('snapshot', type=Path)
    args = parser.parse_args()
    snapshot = args.snapshot.resolve(strict=True)
    bundle = Path(__file__).resolve().parent
    manifest = json.loads((bundle / 'manifest.json').read_text())
    if (snapshot / '.git').exists():
        raise ValueError('Refusing to patch a Git checkout; export the fixed source first')
    if (manifest['patchId'] != 'daswork-router-cost-replay-off-peak-dates-v1'
            or manifest['sourceCommit'] != '246c0e126b6ef09654af058a9f0cb966ad78c18d'
            or [item['path'] for item in manifest['files']] != ['litellm/router.py', 'litellm/litellm_core_utils/llm_cost_calc/utils.py', 'litellm/types/utils.py']):
        raise ValueError('Unsupported integration patch manifest')
    patch = bundle / manifest['patchFile']
    if sha256(patch) != manifest['patchSha256']:
        raise ValueError('Integration patch content mismatch')
    states = []
    for item in manifest['files']:
        target = snapshot / item['path']
        if target.is_symlink() or not target.resolve().is_relative_to(snapshot):
            raise ValueError('Invalid snapshot target')
        current = sha256(target)
        if current == item['patchedSha256']:
            states.append('patched')
        elif current == item['sourceSha256']:
            states.append('source')
        else:
            raise ValueError('Snapshot does not match the fixed source or this exact patch')
    if set(states) == {'patched'}:
        status = 'ALREADY_APPLIED'
    elif set(states) == {'source'}:
        subprocess.run(['git', 'apply', '--check', '--whitespace=error-all', str(patch)], cwd=snapshot, check=True)
        subprocess.run(['git', 'apply', '--whitespace=error-all', str(patch)], cwd=snapshot, check=True)
        if any(sha256(snapshot / item['path']) != item['patchedSha256'] for item in manifest['files']):
            raise ValueError('Patched source content mismatch')
        status = 'APPLIED'
    else:
        raise ValueError('Partially patched snapshot is not an accepted input')
    print(json.dumps({'status': status, 'patchId': manifest['patchId']}))



if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        print(str(error), file=sys.stderr)
        raise SystemExit(1)
