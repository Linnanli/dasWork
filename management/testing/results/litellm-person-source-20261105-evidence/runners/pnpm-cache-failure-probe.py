"""Verify failed-build cache survival, offline reuse, and package use after store unmount."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import subprocess
import time

EVIDENCE = Path(__file__).resolve().parents[1]
OUT = EVIDENCE / 'pnpm-cache-failure-probe'
OUT.mkdir(exist_ok=False)
FIXTURE = EVIDENCE / 'pnpm-cache-fixture'
RUN_ID = '0c657dae'
TAG = 'daswork/pnpm-cache-validation:20261105-' + RUN_ID
proof = json.loads((EVIDENCE / 'existing-base-cache-verification.json').read_text())
node = next(r for r in proof['rows'] if r['reference'] == 'node:22-bookworm-slim')
assert proof['accepted'] and node['accepted']
assert subprocess.run(['docker', 'image', 'inspect', TAG], capture_output=True).returncode != 0
assert json.loads(subprocess.check_output(['docker', 'image', 'inspect', node['reference']]))[0]['Id'] == node['existingImageId']

def save(name, value):
    (OUT / name).write_text(json.dumps(value, indent=2) + '\n')

base = ['docker', 'build', '--pull=false', '--progress=plain', '--build-context',
        node['reference'] + '=' + node['verifiedContext'], '--label', 'com.daswork.test-run=' + RUN_ID,
        '--tag', TAG, '--file', str(FIXTURE / 'Dockerfile')]
result = {'scope': 'TARGETED_NATIVE_PNPM_BUILDKIT_CACHE_ONLY', 'accepted': False, 'appBuildAccepted': False,
          'modelCalls': 0, 'startedAtUtc': datetime.now(timezone.utc).isoformat(),
          'fixtureSha256': {f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in FIXTURE.iterdir()},
          'cacheId': 'daswork-owned-pnpm-cache-probe-' + RUN_ID,
          'cacheContainsOnlyPublicTestPackage': True, 'steps': []}
started = time.monotonic()
try:
    for name, extra in [('controlled-failure', []),
                        ('offline-recovery', ['--network=none', '--build-arg', 'FAIL_AFTER_INSTALL=0', '--build-arg', 'OFFLINE_FLAG=--offline'])]:
        command = base + extra + [str(FIXTURE)]
        step = {'name': name, 'command': command}
        step_started = time.monotonic()
        with (OUT / (name + '.log')).open('w') as log:
            try:
                run = subprocess.run(command, stdout=log, stderr=subprocess.STDOUT, timeout=180)
                step.update(state='FINISHED', exitCode=run.returncode)
            except subprocess.TimeoutExpired:
                step.update(state='TIMED_OUT', exitCode=None)
        step['elapsedSeconds'] = round(time.monotonic() - step_started, 2)
        result['steps'].append(step)
        output = (OUT / (name + '.log')).read_text()
        if name == 'controlled-failure':
            assert step['exitCode'] != 0 and 'CACHE_PROBE_EXPECTED_FAILURE_AFTER_INSTALL' in output
            assert 'exit code: 83' in output
        else:
            assert step['exitCode'] == 0 and 'CACHE_PROBE_PACKAGE_WORKS_AFTER_STORE_UNMOUNT' in output
            assert 'reused 1' in output and 'downloaded 0' in output
    result['accepted'] = True
except Exception as error:
    result['failureCategory'] = type(error).__name__
finally:
    found = subprocess.run(['docker', 'image', 'inspect', TAG], capture_output=True, text=True, timeout=20)
    if found.returncode == 0:
        row = json.loads(found.stdout)[0]
        assert row['Config']['Labels'].get('com.daswork.test-run') == RUN_ID
        result['imageId'] = row['Id']
        removed = subprocess.run(['docker', 'image', 'rm', TAG], capture_output=True, text=True, timeout=30)
        result['ownedTestImageRemoved'] = removed.returncode == 0
    else:
        result['ownedTestImageRemoved'] = True
    result['elapsedSeconds'] = round(time.monotonic() - started, 2)
    result['buildKitTestCacheRetained'] = True
    save('result.json', result)
    print(json.dumps(result), flush=True)
