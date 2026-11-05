"""Verify existing cached base digests against original public registry and alternate distribution."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import subprocess
import time

OUT = Path(__file__).resolve().parents[1]
REPORT = OUT / 'existing-base-cache-verification.json'
assert not REPORT.exists()
cache = json.loads((OUT / 'existing-base-image-cache.json').read_text())
started = time.monotonic()

def run(reference):
    name = reference.split(':')[0]
    row = cache[reference]
    digest = row['RepoDigests'][0].split('@')[1]
    result = {'reference': reference, 'existingImageId': row['Id'], 'digest': digest,
              'accepted': False, 'imageDownloadedOrLoaded': False}
    def curl(url, config=None):
        return subprocess.run(['curl', '--silent', '--show-error', '--fail', '--max-time', '20',
             '--proto', '=https', '--resolve', 'auth.docker.io:443:104.18.43.178',
             '--resolve', 'registry-1.docker.io:443:98.94.168.235',
             *(('--config', '-') if config else ()),
             '--header', 'Accept: application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json', url],
             input=config, capture_output=True, timeout=25)
    try:
        token_request = curl('https://auth.docker.io/token?service=registry.docker.io&scope=repository:library/' + name + ':pull')
        if token_request.returncode:
            raise RuntimeError('TOKEN_' + str(token_request.returncode))
        token = json.loads(token_request.stdout)['token']
        config = ('header = "Authorization: Bearer ' + token + '"\n').encode()
        original = curl('https://registry-1.docker.io/v2/library/' + name + '/manifests/' + digest, config)
        result['originalExitCode'] = original.returncode
        if original.returncode:
            raise RuntimeError('ORIGINAL_MANIFEST_' + str(original.returncode))
        result['originalDigest'] = 'sha256:' + hashlib.sha256(original.stdout).hexdigest()
        assert result['originalDigest'] == digest
        (OUT / (name + '-existing-original-manifest.json')).write_bytes(original.stdout)
        mirror = subprocess.run(['docker', 'buildx', 'imagetools', 'inspect', '--raw',
            'public.ecr.aws/docker/library/' + name + '@' + digest], capture_output=True, timeout=45)
        result['mirrorExitCode'] = mirror.returncode
        if mirror.returncode:
            raise RuntimeError('MIRROR_MANIFEST_' + str(mirror.returncode))
        result['mirrorDigest'] = 'sha256:' + hashlib.sha256(mirror.stdout).hexdigest()
        result['indexBytesEqual'] = original.stdout == mirror.stdout
        result['accepted'] = result['indexBytesEqual'] and result['mirrorDigest'] == digest
        (OUT / (name + '-existing-mirror-manifest.json')).write_bytes(mirror.stdout)
        result['verifiedContext'] = 'docker-image://public.ecr.aws/docker/library/' + name + '@' + digest
    except Exception as error:
        result['failureCategory'] = type(error).__name__
        result['failureCheckpoint'] = str(error) if isinstance(error, RuntimeError) else 'MANIFEST_CHECK'
    return result

references = ['node:22-bookworm-slim', 'nginx:stable-alpine', 'eclipse-temurin:21-jre']
with ThreadPoolExecutor(max_workers=3) as executor:
    rows = list(executor.map(run, references))
report = {'scope': 'EXISTING_LOCAL_BASE_CACHE_ORIGINAL_PROVENANCE', 'accepted': all(row['accepted'] for row in rows),
          'rows': rows, 'tlsRelaxed': False, 'globalDnsOrDockerChanged': False,
          'tokenSavedOrPrinted': False, 'modelCalls': 0, 'elapsedSeconds': round(time.monotonic()-started,2)}
REPORT.write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps(report), flush=True)
