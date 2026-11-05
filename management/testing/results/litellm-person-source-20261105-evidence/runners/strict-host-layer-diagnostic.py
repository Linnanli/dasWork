"""Bounded download of one public original JRE layer; no Docker or settings mutation."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import time

OUT = Path(__file__).resolve().parents[1]
REPORT = OUT / 'strict-host-layer-diagnostic.json'
assert not REPORT.exists()
REPOSITORY = 'library/eclipse-temurin'
MANIFEST = 'sha256:6e994f194cdbcb1372486c2210c7e6381a9b2ad7a813ba96cd7f2c9abec799e9'
LAYER = 'sha256:d6c2cb069076049f26b59aaca7c1d09fd75a23b64cc4b2b4f63d04465e334ea7'
RESOLVE = ['--resolve', 'auth.docker.io:443:104.18.43.178',
           '--resolve', 'registry-1.docker.io:443:98.94.168.235']
result = {'observedAtUtc': datetime.now(timezone.utc).isoformat(), 'scope': 'PUBLIC_LAYER_DOWNLOAD_DIAGNOSTIC',
          'repository': REPOSITORY, 'manifest': MANIFEST, 'layer': LAYER,
          'tlsRelaxed': False, 'globalDnsOrDockerChanged': False, 'tokenSavedOrPrinted': False,
          'imageLoaded': False, 'modelCalls': 0, 'state': 'RUNNING'}
started = time.monotonic()

def curl(url, *, config=None, extra=(), seconds=20):
    return subprocess.run(['curl', '--silent', '--show-error', '--fail', '--proto', '=https',
                           '--proto-redir', '=https', '--max-time', str(seconds), *RESOLVE,
                           *(('--config', '-') if config else ()), *extra, url],
                          input=config, capture_output=True, timeout=seconds + 5)

try:
    token_response = curl('https://auth.docker.io/token?service=registry.docker.io&scope=repository:' + REPOSITORY + ':pull')
    if token_response.returncode:
        raise RuntimeError('anonymous-token-download-failed-' + str(token_response.returncode))
    token = json.loads(token_response.stdout)['token']
    # Secret lives in process memory and stdin only, never a command argument or output file.
    auth = ('header = "Authorization: Bearer ' + token + '"\n').encode()
    manifest_response = curl('https://registry-1.docker.io/v2/' + REPOSITORY + '/manifests/' + MANIFEST,
                             config=auth, extra=('--header', 'Accept: application/vnd.oci.image.manifest.v1+json'))
    if manifest_response.returncode:
        raise RuntimeError('manifest-download-failed-' + str(manifest_response.returncode))
    assert 'sha256:' + hashlib.sha256(manifest_response.stdout).hexdigest() == MANIFEST
    manifest = json.loads(manifest_response.stdout)
    layer = next(item for item in manifest['layers'] if item['digest'] == LAYER)
    result['expectedBytes'] = layer['size']
    result['configDigest'] = manifest['config']['digest']
    (OUT / 'original-jre-amd64-manifest.json').write_bytes(manifest_response.stdout)
    with tempfile.TemporaryDirectory(prefix='daswork-public-layer-') as directory:
        path = Path(directory) / 'layer'
        fetched = curl('https://registry-1.docker.io/v2/' + REPOSITORY + '/blobs/' + LAYER,
                       config=auth, extra=('--location', '--output', str(path), '--write-out',
                                          'http=%{http_code}\nbytes=%{size_download}\nseconds=%{time_total}\nssl_verify=%{ssl_verify_result}\n'), seconds=60)
        result.update(downloadExitCode=fetched.returncode, transferMetadata=fetched.stdout.decode(errors='replace'),
                      actualBytes=path.stat().st_size if path.exists() else 0)
        if fetched.returncode == 0:
            digest = 'sha256:' + hashlib.sha256(path.read_bytes()).hexdigest()
            result['actualDigest'] = digest
            result['accepted'] = digest == LAYER and path.stat().st_size == layer['size']
        else:
            # Curl diagnostics may contain redirect URLs; retain only the status category.
            result['accepted'] = False
            result['failureCheckpoint'] = 'PUBLIC_LAYER_TRANSFER'
    result.update(state='FINISHED', temporaryLayerRemoved=True)
except Exception as error:
    result.update(state='FAILED', accepted=False, failureCategory=type(error).__name__,
                  failureCheckpoint=str(error) if isinstance(error, RuntimeError) else 'MANIFEST_OR_TRANSFER_CHECK')
finally:
    result['elapsedSeconds'] = round(time.monotonic() - started, 2)
    REPORT.write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps(result), flush=True)
