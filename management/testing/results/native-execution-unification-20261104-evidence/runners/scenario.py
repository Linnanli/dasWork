from pathlib import Path
import os, json, time, subprocess, shutil, sys, re
from urllib.request import build_opener, ProxyHandler
from urllib.error import HTTPError

root = Path(__file__).resolve().parents[5]
out = root/'management/testing/results/native-execution-unification-20261104-evidence'/sys.argv[4].lower()
out.mkdir(exist_ok=True)
os.environ['PATH'] = os.environ.get('PATH', '') + ':/usr/local/bin'
kind, number, label, scenario = sys.argv[1:]
assert scenario in {'STOP_ISOLATION','COLD_HISTORY','GOAL_STEER','GIT_COMMIT_MESSAGE','GIT_FAULTS','GIT_RACES','COMMAND_TOOLS','HOST_TOOLS','MCP_TOOLS','COMPACTION','LONG_QUEUE','SECURITY_REVOCATION'}
assert kind == 'native' and number.isdigit()
assert re.fullmatch(r'[a-f0-9]{8}', label), 'Use the existing cleanup ownership identity contract'
prefix = f'{kind}-round{number}'
settings = {
    'MANAGEMENT_NATIVE_BROWSER': 'true', 'MANAGEMENT_NATIVE_HEALTH': 'true',
    'MANAGEMENT_NATIVE_CALENDAR': 'false', 'MANAGEMENT_NATIVE_CALENDAR_SCENARIO': 'BUDGET_CYCLE',
    'MANAGEMENT_NATIVE_SESSION': 'true', 'MANAGEMENT_NATIVE_AUTH_CORRELATION': 'true', 'MANAGEMENT_NATIVE_MULTI': 'false', 'MANAGEMENT_NATIVE_PROFILE': 'false', 'MANAGEMENT_NATIVE_LOG_WRITER': 'false',
    'MANAGEMENT_NATIVE_BUDGET_RECOVERY': 'false', 'MANAGEMENT_NATIVE_BUDGET_CYCLE': 'false',
    'MANAGEMENT_NATIVE_SESSION_ACCESS': 'false', 'MANAGEMENT_NATIVE_SESSION_BUDGET': 'false',
    'MANAGEMENT_NATIVE_SESSION_FAULTS': 'false', 'MANAGEMENT_NATIVE_TAG_USAGE': 'false',
    'MANAGEMENT_TEST_RUN_ID': label,
    'MANAGEMENT_NATIVE_SESSION_SCENARIO': scenario,
    'DASWORK_TEST_OPENSSL_BIN': '/usr/local/opt/openssl@3/bin/openssl',
    'MANAGEMENT_NATIVE_IMAGE': 'daswork/litellm-native-policy:mig09-private-statistics-20261102',
    'MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID': 'sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53'
}
def docker(arguments):
    return subprocess.check_output(['docker', *arguments], text=True, timeout=30)

def redact_startup_log(raw, environment):
    """Owned startup evidence only; retain stack names, never credential material."""
    secrets = []
    def collect(value, sensitive=False):
        if isinstance(value, dict):
            for key, child in value.items():
                collect(child, sensitive or bool(re.search(r'key|token|password|secret', key, re.I)))
        elif isinstance(value, list):
            for child in value:
                collect(child, sensitive)
        elif sensitive and isinstance(value, str):
            secrets.append(value)
    for entry in environment:
        name, _, value = entry.partition('=')
        if re.search(r'KEY|TOKEN|PASSWORD|SECRET|DATABASE_URL', name):
            secrets.append(value)
        if name == 'SPRING_APPLICATION_JSON':
            collect(json.loads(value))
    for secret in sorted(secrets, key=len, reverse=True):
        if len(secret) >= 5:
            raw = raw.replace(secret, '<redacted>')
    raw = re.sub(r'sk-[A-Za-z0-9_-]+', '<redacted>', raw)
    raw = re.sub(r'(?i)(bearer\s+)[^\s"\']+', r'\1<redacted>', raw)
    raw = re.sub(r'(postgres(?:ql)?://)[^@\s]+@', r'\1<redacted>@', raw)
    return re.sub(r'eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+', '<redacted>', raw)

def public_readiness(container, port):
    endpoint = docker(['port', container, str(port)+'/tcp']).strip()
    if not re.fullmatch(r'127\.0\.0\.1:[0-9]+', endpoint):
        raise ValueError('Owned loopback endpoint required')
    try:
        with build_opener(ProxyHandler({})).open('http://'+endpoint+'/api/enterprise/setup/status', timeout=3) as response:
            return {'status': response.status}
    except HTTPError as error:
        error.close()
        return {'status': error.code}
    except OSError as error:
        return {'errorClass': type(error).__name__}
assert not (out/f'{prefix}-preflight-blocked.json').exists()
assert not (out/f'{prefix}-meta.json').exists()
try:
    before = docker(['ps', '-a', '--format', '{{json .}}'])
    original_ids = docker(['ps','-aq']).split()
    original_rows = json.loads(docker(['inspect',*original_ids]))
except subprocess.TimeoutExpired:
    (out/f'{prefix}-preflight-blocked.json').write_text(json.dumps({'state':'DOCKER_PREFLIGHT_TIMEOUT','seconds':30,'playwrightStarted':False,'dockerMutationStarted':False},indent=2)+'\n')
    raise SystemExit(2)
def protected(rows):
    return {r['Id']:{'name':r['Name'],'image':r['Image'],'state':r['State']['Status'],'running':r['State']['Running'],'ports':r['HostConfig']['PortBindings']} for r in rows}
original = protected(original_rows)
(out/f'{prefix}-docker-original.json').write_text(json.dumps(original,indent=2)+'\n')
(out/f'{prefix}-docker-before.jsonl').write_text(before)
spec = 'session-key-sync.spec.ts' if kind == 'fixtures' else 'desktop-native-session.spec.ts'
command = ['./node_modules/.bin/playwright', 'test', 'tests/e2e/'+spec, '--project=chromium', '--workers=1', '--retries=0',
           '--output='+str(out/prefix)]
subprocess.run([sys.executable, str(out.parent/'runners/seal.py'),scenario,number],check=True)
metadata = {'command': command, 'environment': settings, 'state': 'RUNNING'}
meta = out/f'{prefix}-meta.json'
assert not meta.exists()
meta.write_text(json.dumps(metadata, ensure_ascii=False, indent=2)+'\n')
started = time.monotonic()
with (out/f'{prefix}.log').open('wb') as log:
    child = subprocess.Popen(['caffeinate','-i','-t','1800',*command], cwd=root/'management/frontend',
                             env={**os.environ, **settings}, stdout=log, stderr=subprocess.STDOUT)
    health_observations = []
    runtime_attempted = False
    seen_health = None
    captured_log_stages = set()
    backend_observations = []
    backend_signatures = set()
    backend_running_since = None
    backend_probe_at = -100
    backend_readiness = []
    backend_stages = set()
    backend_dump_requested_at = None
    backend_dump_collected = False
    host_load = []
    while child.poll() is None:
        if len(host_load) < 600:
            host_load.append({'elapsedSeconds':round(time.monotonic()-started,2),
                              'cpuCount':os.cpu_count(),'loadAverage':os.getloadavg()})
            (out/f'{prefix}-host-load.json').write_text(json.dumps(host_load,indent=2)+'\n')
        try:
            raw = docker(['ps', '-a', '--filter', 'label=com.daswork.test-run='+label,
                          '--format', '{{.ID}} {{.Label "com.docker.compose.service"}} {{.State}}'])
            own = {line.split()[1]:(line.split()[0], line.split()[2]) for line in raw.splitlines() if line}
            backend = own.get('backend')
            if backend:
                # Persist fixed classifications only, never Redis endpoints, credentials or raw business logs.
                backend_log = subprocess.check_output(['docker','logs','--tail','350',backend[0]],
                                                      text=True,stderr=subprocess.STDOUT,timeout=20)
                markers = ['Unable to connect to Redis server', 'Connection refused', 'Connection timed out',
                           'ConnectTimeoutException', 'RedisConnectionException', 'RedisTimeoutException',
                           'Command execution timeout', 'NativeCredentialConfiguration',
                           'Application run failed', 'Started DromaraApplication', 'OutOfMemoryError',
                           'unable to create native thread', 'Failed to create a child event loop']
                classes = sorted(marker for marker in markers if marker in backend_log)
                signature = (backend[0], backend[1], tuple(classes))
                if signature not in backend_signatures:
                    backend_signatures.add(signature)
                    backend_observations.append({'elapsedSeconds':round(time.monotonic()-started,2),
                                                 'container':backend[0], 'state':backend[1], 'classes':classes})
                    (out/f'{prefix}-backend-observations.json').write_text(json.dumps(backend_observations,indent=2)+'\n')
                if backend[1] == 'running':
                    now = time.monotonic()
                    if backend_running_since is None:
                        backend_running_since = now
                    if now - backend_probe_at >= 15:
                        backend_probe_at = now
                        observation = {'elapsedSeconds':round(now-started,2),
                                       'backend':public_readiness(backend[0],8080)}
                        if own.get('frontend', ('', ''))[1] == 'running':
                            observation['frontend'] = public_readiness(own['frontend'][0],80)
                        backend_readiness.append(observation)
                        (out/f'{prefix}-backend-readiness.json').write_text(json.dumps(backend_readiness,indent=2)+'\n')
                    age = now - backend_running_since
                    stage = 90 if age >= 90 else 45 if age >= 45 else None
                    if 'Started DromaraApplication' not in classes and stage and stage not in backend_stages:
                        backend_stages.add(stage)
                        # This is the current round's Java PID 1 only. SIGQUIT requests a stack dump,
                        # leaves the JVM running, and does not change readiness or test timeouts.
                        identity = docker(['inspect','--format','{{index .Config.Labels "com.daswork.test-run"}}',backend[0]]).strip()
                        process = docker(['exec',backend[0],'cat','/proc/1/comm']).strip()
                        if identity != label or process != 'java':
                            raise ValueError('Owned Java startup target required')
                        environment = json.loads(docker(['inspect','--format','{{json .Config.Env}}',backend[0]]))
                        safe_log = redact_startup_log(backend_log,environment)
                        (out/f'{prefix}-backend-startup-{stage}-sanitized.log').write_text(safe_log)
                        if backend_dump_requested_at is None:
                            backend_dump_requested_at = time.monotonic()
                            docker(['kill','--signal=QUIT',backend[0]])
                            (out/f'{prefix}-backend-stack-request.json').write_text(json.dumps({
                                'elapsedSeconds':round(backend_dump_requested_at-started,2),
                                'ownedLabelVerified':True,'pid1JavaVerified':True,
                                'signal':'QUIT','testTimeoutChanged':False})+'\n')
                    if (backend_dump_requested_at is not None and not backend_dump_collected
                            and time.monotonic()-backend_dump_requested_at >= 1):
                        stack = subprocess.check_output(['docker','logs','--tail','2500',backend[0]],
                                                        text=True,stderr=subprocess.STDOUT,timeout=20)
                        environment = json.loads(docker(['inspect','--format','{{json .Config.Env}}',backend[0]]))
                        (out/f'{prefix}-backend-stack-sanitized.log').write_text(redact_startup_log(stack,environment))
                        backend_dump_collected = True
            native = own.get('native-management')
            if native:
                # Inspect State only. Never archive Config.Env or raw application logs.
                state = json.loads(docker(['inspect', '--format', '{{json .State}}', native[0]]))
                health = state.get('Health', {})
                probes = [{k:probe.get(k) for k in ['Start','End','ExitCode','Output']}
                          for probe in health.get('Log', [])]
                signature = [state.get('Status'), health.get('Status'), health.get('FailingStreak'),
                             probes[-1].get('End') if probes else None]
                if signature != seen_health:
                    observation = {'elapsedSeconds':round(time.monotonic()-started,2),
                                   'container':native[0], 'state':state.get('Status'),
                                   'healthStatus':health.get('Status'),
                                   'failingStreak':health.get('FailingStreak'), 'healthProbes':probes}
                    # The configured probe reads public liveliness only; redact any unexpected credential pattern.
                    for probe in probes:
                        probe['Output'] = re.sub(r'sk-[A-Za-z0-9_-]+', '<redacted>', probe.get('Output') or '')
                    health_observations.append(observation)
                    (out/f'{prefix}-native-health.json').write_text(json.dumps(health_observations,indent=2)+'\n')
                    seen_health = signature
                stage = health.get('FailingStreak', 0)
                log_stage = 'unhealthy' if health.get('Status') == 'unhealthy' else ('startup' if stage >= 5 else None)
                if log_stage and log_stage not in captured_log_stages:
                    captured_log_stages.add(log_stage)
                    # Keep known credential values in memory solely for redaction; never write environment data.
                    env_values = json.loads(docker(['inspect','--format','{{json .Config.Env}}',native[0]]))
                    secrets = [entry.split('=',1)[1] for entry in env_values if '=' in entry and
                               any(key in entry.split('=',1)[0].upper() for key in ['KEY','TOKEN','PASSWORD','SECRET','DATABASE_URL'])]
                    safe_log = subprocess.check_output(['docker','logs','--tail','100',native[0]],
                                                       text=True,stderr=subprocess.STDOUT)
                    for secret in sorted(secrets,key=len,reverse=True):
                        if len(secret) >= 5: safe_log = safe_log.replace(secret,'<redacted>')
                    safe_log = re.sub(r'sk-[A-Za-z0-9_-]+','<redacted>',safe_log)
                    safe_log = re.sub(r'(?i)(bearer\s+)[^\s"\']+',r'\1<redacted>',safe_log)
                    safe_log = re.sub(r'(postgres(?:ql)?://)[^@\s]+@',r'\1<redacted>@',safe_log)
                    (out/f'{prefix}-native-{log_stage}-sanitized.log').write_text(safe_log)
            if kind == 'native' and not runtime_attempted and all(
                name in own and own[name][1] == 'running' for name in ['backend','frontend']):
                runtime_attempted = True
                with (out/f'{prefix}-runtime-verification.log').open('wb') as runtime_log:
                    check = subprocess.run([sys.executable, str(out.parent/'runners/runtime-check.py'),kind,number,label,scenario],
                                           stdout=runtime_log, stderr=subprocess.STDOUT)
                (out/f'{prefix}-runtime-verification-meta.json').write_text(json.dumps({'exitCode':check.returncode})+'\n')
        except Exception as error:
            # An observation failure does not end or restart the active Playwright run.
            with (out/f'{prefix}-observation-errors.jsonl').open('a') as err:
                err.write(json.dumps({'elapsedSeconds':round(time.monotonic()-started,2),
                                      'type':type(error).__name__})+'\n')
        time.sleep(3)
    code = child.wait()
metadata.update(state='FINISHED', exitCode=code, elapsedSeconds=round(time.monotonic()-started, 2))
meta.write_text(json.dumps(metadata, ensure_ascii=False, indent=2)+'\n')
shutil.copy2(root/'management/frontend/test-results/playwright.xml', out/f'{prefix}-junit.xml')
after = docker(['ps', '-a', '--format', '{{json .}}'])
(out/f'{prefix}-docker-after.jsonl').write_text(after)
def states(raw):
    return {row['ID']: {k: row[k] for k in ['Names', 'Image', 'State']}
            for row in (json.loads(line) for line in raw.splitlines() if line)}
remaining = {}
for name, args in [('containers', ['ps', '-a']), ('networks', ['network', 'ls']), ('volumes', ['volume', 'ls'])]:
    remaining[name] = docker([*args, '--filter', 'label=com.daswork.test-run='+label,
                              '--format', '{{.Name}}' if name == 'volumes' else '{{.ID}}']).splitlines()
preserved = {'beforeCount': len(states(before)), 'afterCount': len(states(after)),
             'runningBefore': sum(row['State']=='running' for row in states(before).values()),
             'runningAfter': sum(row['State']=='running' for row in states(after).values()),
             'baselineIdentityImageAndStateUnchanged': states(before)==states(after),
             'ownedResourcesRemaining': remaining,
             'originalIdsImagesStatesAndPortsUnchanged': protected(json.loads(docker(['inspect',*docker(['ps','-aq']).split()]))) == original}
(out/f'{prefix}-docker-preservation-check.json').write_text(json.dumps(preserved, indent=2)+'\n')
print(json.dumps({'run': metadata, 'docker': preserved}, ensure_ascii=False))
assert preserved['originalIdsImagesStatesAndPortsUnchanged'] and preserved['baselineIdentityImageAndStateUnchanged'] and all(not value for value in remaining.values())
sys.exit(code)
