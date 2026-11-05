"""Run only new, labelled resources on an internal network; preserve all others."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import secrets
import shutil
import subprocess
import tempfile
import time

OUT = Path(__file__).resolve().parents[1]
ROUND = OUT / 'round2'
ROUND.mkdir(exist_ok=False)
LABEL = '325a4fe1'
NETWORK = 'daswork-writer-' + LABEL
NATIVE = 'daswork/litellm-native-policy:mig09-private-statistics-20261102'
# Keep the exact previously accepted image digest; never rely only on a mutable tag.
EXPECTED = 'sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53'


def call(args, *, timeout=30, check=True):
    result = subprocess.run(['docker', *args], capture_output=True, text=True, timeout=timeout)
    if check and result.returncode:
        raise RuntimeError('Docker operation failed: ' + args[0])
    return result


def save(name, value):
    (ROUND / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')


def protected():
    ids = call(['ps', '-aq']).stdout.split()
    rows = json.loads(call(['inspect', *ids]).stdout) if ids else []
    return {r['Id']: {'name': r['Name'], 'image': r['Image'], 'state': r['State']['Status'],
                     'running': r['State']['Running'], 'ports': r['HostConfig']['PortBindings']} for r in rows}


before = protected()
save('docker-before.json', before)
images = {}
for image in [NATIVE, 'postgres:17-alpine', 'redis:7-alpine']:
    row = json.loads(call(['image', 'inspect', image]).stdout)[0]
    images[image] = {'id': row['Id'], 'architecture': row['Architecture'], 'os': row['Os']}
assert images[NATIVE]['id'] == EXPECTED
save('images.json', images)
for source in [Path(__file__), OUT / 'runners/writer-probe.py', OUT / 'native-source-pins.json']:
    shutil.copy2(source, ROUND / source.name)
save('runner-inputs.json', {source.name: hashlib.sha256(source.read_bytes()).hexdigest()
                          for source in [Path(__file__), ROUND / 'writer-probe.py', ROUND / 'native-source-pins.json']})
temporary = Path(tempfile.mkdtemp(prefix='daswork-writer-' + LABEL + '-'))
temporary.chmod(0o700)
db_password, redis_password = secrets.token_hex(24), secrets.token_hex(24)
env = temporary / 'owned.env'
env.write_text('\n'.join([
    'POSTGRES_DB=writer_probe', 'POSTGRES_USER=writer_probe', 'POSTGRES_PASSWORD=' + db_password,
    'DATABASE_URL=postgresql://writer_probe:' + db_password + '@writer-postgres:5432/writer_probe',
    'WRITER_REDIS_PASSWORD=' + redis_password, 'LITELLM_LOCAL_MODEL_COST_MAP=True',
    'LITELLM_TELEMETRY=False', 'LITELLM_LOG=ERROR',
]) + '\n')
env.chmod(0o600)
redis_conf = temporary / 'redis.conf'
redis_conf.write_text('bind 0.0.0.0\nport 6379\nrequirepass ' + redis_password + '\nappendonly no\nsave ""\n')
# The private parent directory remains 0700; Redis drops to its own UID inside
# the container and must be able to read this single read-only mounted file.
redis_conf.chmod(0o644)
names = []
network_created = False
meta = {'startedAt': datetime.now(timezone.utc).isoformat(), 'state': 'RUNNING',
        'networkInternal': True, 'hostPortsPublished': False, 'modelRequests': 0,
        'sharedDeploymentChanged': False, 'sourceOrProductionRulesChanged': False}
save('run-meta.json', meta)
started = time.monotonic()


def start(name, args):
    result = call(['run', '-d', '--pull=never', '--name', name, '--label', 'com.daswork.test-run=' + LABEL,
                   '--network', NETWORK, *args])
    names.append(name)
    return result.stdout.strip()


try:
    call(['network', 'create', '--internal', '--label', 'com.daswork.test-run=' + LABEL, NETWORK])
    network_created = True
    postgres = 'daswork-writer-pg-' + LABEL
    start(postgres, ['--network-alias', 'writer-postgres', '--env-file', str(env),
                    '--tmpfs', '/var/lib/postgresql/data', 'postgres:17-alpine'])
    deadline = time.monotonic() + 90
    while call(['exec', postgres, 'pg_isready', '-U', 'writer_probe', '-d', 'writer_probe'], check=False).returncode:
        if time.monotonic() >= deadline:
            raise TimeoutError('Owned PostgreSQL readiness')
        time.sleep(1)
    start('daswork-writer-redis-' + LABEL, ['--network-alias', 'writer-redis',
          '--tmpfs', '/data',
          '--mount', f'type=bind,src={redis_conf},dst=/test-redis.conf,readonly',
          'redis:7-alpine', 'redis-server', '/test-redis.conf'])
    probe = 'daswork-writer-probe-' + LABEL
    start(probe, ['--env-file', str(env),
        '--mount', f'type=bind,src={ROUND / "writer-probe.py"},dst=/probe/writer-probe.py,readonly',
        '--mount', f'type=bind,src={ROUND / "native-source-pins.json"},dst=/probe/native-source-pins.json,readonly',
        '--mount', f'type=bind,src={ROUND},dst=/evidence', '--entrypoint', 'sh', NATIVE, '-c',
        'prisma db push --schema=/app/schema.prisma --skip-generate && exec /app/.venv/bin/python /probe/writer-probe.py'])
    result = call(['wait', probe], timeout=600)
    meta.update(state='FINISHED', exitCode=int(result.stdout.strip()))
except BaseException as error:
    meta.update(state='HARNESS_FAILED', errorClass=type(error).__name__, exitCode=None)
finally:
    for name in names:
        raw = call(['logs', name], timeout=30, check=False)
        safe = raw.stdout + raw.stderr
        for secret in [db_password, redis_password]:
            safe = safe.replace(secret, '<redacted>')
        (ROUND / (name + '.log')).write_text(safe)
        # Inspect identity before touching any container. A name alone never authorizes cleanup.
        label = call(['inspect', '--format', '{{index .Config.Labels "com.daswork.test-run"}}', name], check=False)
        if label.returncode == 0 and label.stdout.strip() == LABEL:
            call(['rm', '-f', '-v', name])
    if network_created:
        label = call(['network', 'inspect', '--format', '{{index .Labels "com.daswork.test-run"}}', NETWORK])
        assert label.stdout.strip() == LABEL
        call(['network', 'rm', NETWORK])
    shutil.rmtree(temporary)
    meta['elapsedSeconds'] = round(time.monotonic() - started, 2)
    meta['completedAt'] = datetime.now(timezone.utc).isoformat()
    save('run-meta.json', meta)
    after = protected()
    save('docker-after.json', after)
    remaining = {kind: call([*args, '--filter', 'label=com.daswork.test-run=' + LABEL, '--format', fmt]).stdout.split()
                 for kind, args, fmt in [('containers', ['ps', '-a'], '{{.ID}}'),
                                         ('networks', ['network', 'ls'], '{{.ID}}'),
                                         ('volumes', ['volume', 'ls'], '{{.Name}}')]}
    preserved = {'originalContainersUnchanged': all(after.get(k) == v for k, v in before.items()),
                 'ownedResourcesRemaining': remaining, 'ownedTemporarySecretsRemoved': not temporary.exists()}
    save('preservation.json', preserved)
    print(json.dumps({'run': meta, 'preservation': preserved}), flush=True)
    assert preserved['originalContainersUnchanged'] and not any(remaining.values())
raise SystemExit(0 if meta.get('exitCode') == 0 else 1)
