from pathlib import Path
import datetime, hashlib, json, os, subprocess, sys, time

root = Path(__file__).resolve().parents[5]
out = root / 'management/testing/results/litellm-continuation-20261103-evidence'
number = sys.argv[1]
assert number.isdigit()
prefix = 'enterprise-session-round' + number
meta = out / (prefix + '-meta.json')
assert not meta.exists()

def docker(args):
    return subprocess.check_output(['/usr/local/bin/docker', *args], text=True)

def protected(rows):
    return {r['Id']: {'name': r['Name'], 'image': r['Image'],
                     'state': r['State']['Status'], 'running': r['State']['Running'],
                     'ports': r['HostConfig']['PortBindings']} for r in rows}

ids = docker(['ps', '-aq']).split()
original = protected(json.loads(docker(['inspect', *ids]))) if ids else {}
(out / (prefix + '-docker-original.json')).write_text(json.dumps(original, indent=2) + '\n')
sources = [p for p in (root / 'desktop-app/tests/e2e').rglob('*') if p.is_file()]
snapshot = out / (prefix + '-sources')
for source in sources:
    target = snapshot / source.relative_to(root)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(source.read_bytes())

command = ['./node_modules/.bin/playwright', 'test', 'tests/e2e/enterprise-session.e2e.ts',
           '--workers=1', '--retries=0', '--output=' + str(out / prefix), '--reporter=list,junit']
settings = {'DASWORK_ENTERPRISE_SESSION_REAL_E2E': '1',
            'DASWORK_E2E_DOCKER_BIN': '/usr/local/bin/docker',
            'DASWORK_TEST_OPENSSL_BIN': '/usr/local/opt/openssl@3/bin/openssl',
            'PLAYWRIGHT_JUNIT_OUTPUT_FILE': str(out / (prefix + '-junit.xml'))}
record = {'command': command, 'environment': settings, 'state': 'RUNNING',
          'startedAtUtc': datetime.datetime.now(datetime.timezone.utc).isoformat(),
          'sources': {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sources},
          'paidSupplierCalls': 0, 'formalAcceptance': False, 'productionRebuild': False}
meta.write_text(json.dumps(record, indent=2) + '\n')
started = time.monotonic()
with (out / (prefix + '.log')).open('wb') as log:
    result = subprocess.run(['caffeinate', '-i', '-t', '900', *command], cwd=root / 'desktop-app',
                            env={**os.environ, **settings}, stdout=log, stderr=subprocess.STDOUT)
after_ids = docker(['ps', '-aq']).split()
after = protected(json.loads(docker(['inspect', *after_ids]))) if after_ids else {}
changed = [identity for identity, value in original.items() if after.get(identity) != value]
new_owned = [identity for identity, value in after.items() if identity not in original and
             value['name'].startswith('/daswork-desktop-auth-')]
(out / (prefix + '-docker-preservation-check.json')).write_text(json.dumps({
    'originalContainers': len(original), 'originalRunning': sum(r['running'] for r in original.values()),
    'originalResourcesUnchanged': not changed, 'changedOriginalIds': changed,
    'newOwnedRemainingIds': new_owned, 'cleanupPassed': not new_owned}, indent=2) + '\n')
record.update(state='FINISHED', exitCode=result.returncode, elapsedSeconds=round(time.monotonic()-started, 2),
              finishedAtUtc=datetime.datetime.now(datetime.timezone.utc).isoformat())
meta.write_text(json.dumps(record, indent=2) + '\n')
print(json.dumps({k: v for k, v in record.items() if k != 'sources'}))
sys.exit(result.returncode)
