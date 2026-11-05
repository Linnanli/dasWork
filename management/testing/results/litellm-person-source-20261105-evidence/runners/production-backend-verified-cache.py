"""Original backend Dockerfile, with explicitly verified existing JRE base cache."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import subprocess
import time

ROOT = Path(__file__).resolve().parents[5]
EVIDENCE = Path(__file__).resolve().parents[1]
OUT = EVIDENCE / 'production-backend-verified-cache'
OUT.mkdir(exist_ok=False)
RUN_ID = 'cc8521b9'

def save(name, value):
    (OUT / name).write_text(json.dumps(value, indent=2) + '\n')

def capture(args):
    return subprocess.check_output(args, cwd=ROOT, text=True, timeout=30)

def containers():
    ids = capture(['docker', 'ps', '-aq']).split()
    rows = json.loads(capture(['docker', 'inspect', *ids])) if ids else []
    return {r['Id']: {'name': r['Name'], 'image': r['Image'], 'state': r['State']['Status'],
                     'running': r['State']['Running'], 'ports': r['HostConfig']['PortBindings']} for r in rows}

proof = json.loads((EVIDENCE / 'existing-base-cache-verification.json').read_text())
assert proof['accepted']
jre = next(r for r in proof['rows'] if r['reference'] == 'eclipse-temurin:21-jre')
assert json.loads(capture(['docker', 'image', 'inspect', jre['reference']]))[0]['Id'] == jre['existingImageId']
maven = json.loads((EVIDENCE / 'maven-distribution-comparison.json').read_text())
assert maven['originalIndexDigest'] == maven['ecrIndexDigest'] and maven['samePlatformManifests']
inputs = json.loads((EVIDENCE / 'production-build-verified-distribution/inputs.json').read_text())['sourceSha256']
assert all(hashlib.sha256((ROOT / name).read_bytes()).hexdigest() == value for name, value in inputs.items())
save('inputs.json', {'sourceSha256': inputs, 'matchesPreviousBuildInputs': True,
                    'baseSelection': 'EXPLICIT_EXISTING_LOCAL_JRE_CACHE_VERSION_NOT_CURRENT_FLOATING_TAG',
                    'mavenDigest': maven['originalIndexDigest'], 'jreDigest': jre['digest'],
                    'jreCreatedAt': json.loads((EVIDENCE / 'existing-base-image-cache.json').read_text())[jre['reference']]['Created'],
                    'dockerfilesModified': False, 'sharedDeploymentChanged': False})
before = containers()
save('docker-before.json', before)
tag = 'daswork/enterprise-backend-validation:20261105-' + RUN_ID + '-r3'
assert subprocess.run(['docker', 'image', 'inspect', tag], capture_output=True).returncode != 0
command = ['docker', 'build', '--pull=false', '--progress=plain',
           '--build-context', 'maven:3.9-eclipse-temurin-21=docker-image://public.ecr.aws/docker/library/maven@' + maven['originalIndexDigest'],
           '--build-context', jre['reference'] + '=' + jre['verifiedContext'],
           '--label', 'com.daswork.test-run=' + RUN_ID,
           '--label', 'com.daswork.purpose=production-dockerfile-validation',
           '--file', str(ROOT / 'management/backend/Dockerfile.management'),
           '--tag', tag, '--iidfile', str(OUT / 'backend.iid'), str(ROOT / 'management/backend')]
meta = {'command': command, 'state': 'RUNNING', 'timeoutSeconds': 1200,
        'startedAtUtc': datetime.now(timezone.utc).isoformat(), 'modelCalls': 0}
save('backend-meta.json', meta)
started = time.monotonic()
with (OUT / 'backend.log').open('w') as log:
    try:
        run = subprocess.run(command, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, timeout=1200)
        meta.update(state='FINISHED', exitCode=run.returncode)
    except subprocess.TimeoutExpired:
        meta.update(state='TIMED_OUT', exitCode=None)
meta['elapsedSeconds'] = round(time.monotonic() - started, 2)
if meta['exitCode'] == 0:
    row = json.loads(capture(['docker', 'image', 'inspect', tag]))[0]
    meta['image'] = {key: row.get(key) for key in ['Id', 'RepoTags', 'RepoDigests', 'Created', 'Architecture', 'Os', 'Size']}
save('backend-meta.json', meta)
after = containers()
save('docker-after.json', after)
save('preservation.json', {'originalContainersUnchanged': all(after.get(k) == v for k, v in before.items()),
                         'productionInputsUnchanged': all(hashlib.sha256((ROOT / name).read_bytes()).hexdigest() == v for name, v in inputs.items()),
                         'sharedDeploymentChanged': False})
print(json.dumps(meta), flush=True)
