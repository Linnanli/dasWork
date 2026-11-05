"""Frontend production Dockerfile with native pnpm store cache and verified existing base versions."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import subprocess
import time

ROOT = Path(__file__).resolve().parents[5]
EVIDENCE = Path(__file__).resolve().parents[1]
OUT = EVIDENCE / 'production-frontend-pnpm-cache-warm-r6'
OUT.mkdir(exist_ok=False)
RUN_ID = '445c24a1'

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
refs = ['node:22-bookworm-slim', 'nginx:stable-alpine']
rows = [next(r for r in proof['rows'] if r['reference'] == ref) for ref in refs]
for row in rows:
    assert json.loads(capture(['docker', 'image', 'inspect', row['reference']]))[0]['Id'] == row['existingImageId']
inputs = json.loads((EVIDENCE / 'production-build-verified-distribution/inputs.json').read_text())['sourceSha256']
before_inputs = inputs
inputs = {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() for name in before_inputs}
changed = [name for name in inputs if inputs[name] != before_inputs[name]]
assert changed == ['management/frontend/Dockerfile'], changed
prior_inputs = json.loads((EVIDENCE / 'production-frontend-pnpm-cache-warm-r5/inputs.json').read_text())['sourceSha256']
assert inputs == prior_inputs, 'Round 6 must retain exact round 5 source inputs'

assert hashlib.sha256((EVIDENCE / 'frontend-Dockerfile-before-cache-mount').read_bytes()).hexdigest() == before_inputs[changed[0]]
save('inputs.json', {'sourceSha256': inputs, 'matchesPreviousBuildInputs': False,
                    'changedSinceOriginalInput': changed,
                    'changeScope': 'NATIVE_BUILDKIT_PNPM_STORE_CACHE_ONLY',
                    'baseSelection': 'EXPLICIT_EXISTING_LOCAL_NODE_NGINX_CACHE_VERSIONS_NOT_CURRENT_FLOATING_TAG',
                    'baseDigests': {r['reference']: r['digest'] for r in rows},
                    'dockerfilesModified': True, 'sharedDeploymentChanged': False})
before = containers()
save('docker-before.json', before)
tag = 'daswork/enterprise-frontend-validation:20261105-' + RUN_ID + '-r6'
assert subprocess.run(['docker', 'image', 'inspect', tag], capture_output=True).returncode != 0
context_args = [arg for r in rows for arg in ['--build-context', r['reference'] + '=' + r['verifiedContext']]]
command = ['docker', 'build', '--pull=false', '--progress=plain', *context_args,
           '--label', 'com.daswork.test-run=' + RUN_ID,
           '--label', 'com.daswork.purpose=production-dockerfile-validation',
           '--file', str(ROOT / 'management/frontend/Dockerfile'),
           '--tag', tag, '--iidfile', str(OUT / 'frontend.iid'), str(ROOT / 'management/frontend')]
meta = {'command': command, 'state': 'RUNNING', 'timeoutSeconds': 1200,
        'startedAtUtc': datetime.now(timezone.utc).isoformat(), 'modelCalls': 0}
save('frontend-meta.json', meta)
started = time.monotonic()
with (OUT / 'frontend.log').open('w') as log:
    try:
        run = subprocess.run(command, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, timeout=1200)
        meta.update(state='FINISHED', exitCode=run.returncode)
    except subprocess.TimeoutExpired:
        meta.update(state='TIMED_OUT', exitCode=None)
meta['elapsedSeconds'] = round(time.monotonic() - started, 2)
if meta['exitCode'] == 0:
    row = json.loads(capture(['docker', 'image', 'inspect', tag]))[0]
    meta['image'] = {key: row.get(key) for key in ['Id', 'RepoTags', 'RepoDigests', 'Created', 'Architecture', 'Os', 'Size']}
save('frontend-meta.json', meta)
after = containers()
save('docker-after.json', after)
save('preservation.json', {'originalContainersUnchanged': all(after.get(k) == v for k, v in before.items()),
                         'productionInputsUnchanged': all(hashlib.sha256((ROOT / name).read_bytes()).hexdigest() == v for name, v in inputs.items()),
                         'sharedDeploymentChanged': False})
print(json.dumps(meta), flush=True)
