"""Compare host, owned container, and Docker CLI resolver paths without changing DNS/TLS/proxies."""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[4]
OUT = Path(__file__).resolve().parent
RUN_ID = json.loads((OUT / 'initial-worktree.json').read_text())['runId']

def save(name, value):
    (OUT / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')

def capture(args, timeout=30, **kwargs):
    return subprocess.check_output(args, text=True, timeout=timeout, **kwargs)

def containers():
    ids = capture(['docker', 'ps', '-aq']).split()
    rows = json.loads(capture(['docker', 'inspect', *ids])) if ids else []
    return {r['Id']: {'name': r['Name'], 'image': r['Image'],
                     'state': r['State']['Status'], 'running': r['State']['Running'],
                     'ports': r['HostConfig']['PortBindings']} for r in rows}

save('docker-before.json', containers())
state = {'startedAtUtc': datetime.now(timezone.utc).isoformat(), 'state': 'RUNNING',
         'runId': RUN_ID, 'productionBuildRepeated': False, 'paidModelCalls': 0,
         'proxyDnsOrTlsChanged': False}
save('round1-meta.json', state)
node = shutil.which('node')
assert node, 'Existing Node runtime required'
source = (OUT / 'probe.mjs').read_text()
for name, command in [
    ('host', [node, str(OUT / 'probe.mjs')]),
    ('container', ['docker', 'run', '--rm', '--pull=never', '--network', 'bridge',
                   '--name', 'daswork-build-network-' + RUN_ID,
                   '--label', 'com.daswork.test-run=' + RUN_ID,
                   '--label', 'com.daswork.purpose=production-build-network-diagnostic',
                   '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges',
                   'node:22-bookworm-slim', 'node', '--input-type=module', '-e', source]),
]:
    start = time.monotonic()
    done = subprocess.run(command, text=True, capture_output=True, timeout=150)
    result = {'exitCode': done.returncode, 'elapsedSeconds': round(time.monotonic()-start, 2)}
    if done.returncode == 0:
        result['probe'] = json.loads(done.stdout)
    else:
        # Node diagnostic errors contain only runtime paths; do not collect container logs or environment.
        result['stderr'] = done.stderr[-2000:]
    save(name + '-round1.json', result)
    print(json.dumps({'surface': name, **result}), flush=True)

# A fresh temporary Docker client config prevents use of stored registry credentials.
with tempfile.TemporaryDirectory(prefix='daswork-build-network-') as config:
    Path(config, 'config.json').write_text('{"auths":{}}\n')
    env = {**os.environ, 'GODEBUG': 'netdns=go+2'}
    command = ['docker', '--config', config, 'manifest', 'inspect', 'docker/dockerfile:1']
    start = time.monotonic()
    try:
        done = subprocess.run(command, env=env, text=True, capture_output=True, timeout=45)
        result = {'state': 'FINISHED', 'exitCode': done.returncode,
                  'resolverDiagnostics': done.stderr[-6000:], 'anonymousFreshConfig': True}
        if done.returncode == 0:
            data = json.loads(done.stdout)
            result['platformManifestCount'] = len(data.get('manifests', []))
    except subprocess.TimeoutExpired as error:
        stderr = error.stderr or b''
        result = {'state': 'TIMED_OUT', 'exitCode': None, 'anonymousFreshConfig': True,
                  'resolverDiagnostics': stderr.decode(errors='replace')[-6000:] if isinstance(stderr, bytes) else stderr[-6000:]}
    result['elapsedSeconds'] = round(time.monotonic()-start, 2)
    save('host-docker-cli-manifest-round1.json', result)
    print(json.dumps({'surface': 'host-docker-cli', **result}), flush=True)

after = containers()
save('docker-after.json', after)
before = json.loads((OUT / 'docker-before.json').read_text())
owned = capture(['docker', 'ps', '-aq', '--filter', 'label=com.daswork.test-run=' + RUN_ID]).split()
check = {'originalContainersUnchanged': before == after, 'ownedContainersRemaining': owned,
         'beforeCount': len(before), 'beforeRunning': sum(r['running'] for r in before.values())}
save('docker-preservation-check.json', check)
state.update(state='FINISHED', finishedAtUtc=datetime.now(timezone.utc).isoformat())
save('round1-meta.json', state)
assert check['originalContainersUnchanged'] and not owned
