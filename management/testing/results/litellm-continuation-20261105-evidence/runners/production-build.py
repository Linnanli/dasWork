"""Unchanged production inputs, fresh image tags and bounded original builds."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import subprocess
import time

ROOT = Path(__file__).resolve().parents[5]
OUT = Path(__file__).resolve().parents[1] / 'production-build'
OUT.mkdir(exist_ok=False)
RUN_ID = 'b572e9a4'


def save(name, value):
    (OUT / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')


def capture(args):
    return subprocess.check_output(args, cwd=ROOT, text=True, timeout=30)


def containers():
    ids = capture(['docker', 'ps', '-aq']).split()
    rows = json.loads(capture(['docker', 'inspect', *ids])) if ids else []
    return {row['Id']: {'name': row['Name'], 'image': row['Image'],
            'state': row['State']['Status'], 'running': row['State']['Running'],
            'ports': row['HostConfig']['PortBindings']} for row in rows}


previous = json.loads((ROOT / 'management/testing/results/litellm-native-production-build-20261104-evidence/source-seal.json').read_text())['sourceSha256']
inputs = {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() for name in previous}
save('inputs.json', {'sourceSha256': inputs, 'matchesPreviousBuildInputs': inputs == previous,
                    'dockerfilesModified': False, 'sharedDeploymentChanged': False})
assert inputs == previous, 'Build inputs changed; inspect before proceeding'
before = containers()
save('docker-before.json', before)
for role, context, dockerfile in [('backend', 'management/backend', 'Dockerfile.management'),
                                  ('frontend', 'management/frontend', 'Dockerfile')]:
    tag = f'daswork/enterprise-{role}-validation:20261105-{RUN_ID}-r1'
    existing = subprocess.run(['docker', 'image', 'inspect', tag], capture_output=True)
    assert existing.returncode != 0, 'Never overwrite an existing image tag'
    command = ['docker', 'build', '--pull=false', '--progress=plain',
               '--label', 'com.daswork.test-run=' + RUN_ID,
               '--label', 'com.daswork.purpose=production-dockerfile-validation',
               '--file', str(ROOT / context / dockerfile), '--tag', tag,
               '--iidfile', str(OUT / (role + '.iid')), str(ROOT / context)]
    meta = {'command': command, 'state': 'RUNNING', 'timeoutSeconds': 1200,
            'startedAtUtc': datetime.now(timezone.utc).isoformat(),
            'paidModelCalls': 0, 'sharedDeploymentChanged': False}
    save(role + '-meta.json', meta)
    started = time.monotonic()
    with (OUT / (role + '.log')).open('w') as log:
        try:
            result = subprocess.run(command, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, timeout=1200)
            meta.update(state='FINISHED', exitCode=result.returncode)
        except subprocess.TimeoutExpired:
            meta.update(state='TIMED_OUT', exitCode=None)
    meta['elapsedSeconds'] = round(time.monotonic() - started, 2)
    if meta['exitCode'] == 0:
        row = json.loads(capture(['docker', 'image', 'inspect', tag]))[0]
        meta['image'] = {key: row.get(key) for key in ['Id', 'RepoTags', 'RepoDigests', 'Created', 'Architecture', 'Os', 'Size']}
    save(role + '-meta.json', meta)
    print(json.dumps({'role': role, **meta}), flush=True)
after = containers()
save('docker-after.json', after)
# A concurrent owned budget test can finish during these builds. Compare the original
# user resources with that test's pre-start baseline, never require test resources to persist.
original = json.loads((OUT.parent / 'multi_native/native-round1-docker-original.json').read_text())
preserved = all(after.get(key) == value for key, value in original.items())
save('preservation.json', {'originalContainersUnchanged': preserved,
                         'productionInputsUnchanged': all(hashlib.sha256((ROOT / name).read_bytes()).hexdigest() == value for name, value in inputs.items()),
                         'sharedDeploymentChanged': False})
assert preserved
