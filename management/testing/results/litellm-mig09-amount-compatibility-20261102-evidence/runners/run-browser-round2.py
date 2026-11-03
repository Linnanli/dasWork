from pathlib import Path
import os, json, time, subprocess, shutil, re

root = Path('/Users/nallylin/Documents/code/dasCowork')
out = root / 'management/testing/results/litellm-mig09-amount-compatibility-20261102-evidence'
settings = {
    'MANAGEMENT_NATIVE_BROWSER': 'true', 'MANAGEMENT_NATIVE_HEALTH': 'true',
    'MANAGEMENT_NATIVE_CALENDAR': 'true', 'MANAGEMENT_NATIVE_CALENDAR_SCENARIO': 'DAILY_WRITER', 'MANAGEMENT_NATIVE_CALENDAR_CLOCK_ROOT': '/tmp/litellm-calendar-clock-packages-v2', 'MANAGEMENT_NATIVE_SESSION': 'true', 'MANAGEMENT_NATIVE_LOG_WRITER': 'false', 'MANAGEMENT_NATIVE_BUDGET_RECOVERY': 'false', 'MANAGEMENT_NATIVE_BUDGET_CYCLE': 'true',
    'MANAGEMENT_NATIVE_SESSION_ACCESS': 'false', 'MANAGEMENT_NATIVE_SESSION_BUDGET': 'false',
    'MANAGEMENT_NATIVE_SESSION_FAULTS': 'false', 'MANAGEMENT_NATIVE_TAG_USAGE': 'false',
    'MANAGEMENT_TEST_RUN_ID': 'a7ca1102',
    'MANAGEMENT_NATIVE_IMAGE': 'daswork/litellm-native-policy:mig09-private-statistics-20261102',
    'MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID': 'sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53',
}
assert re.fullmatch('[a-f0-9]{8}', settings['MANAGEMENT_TEST_RUN_ID'])
probe=json.loads((root/'management/testing/results/litellm-mig09-calendar-20261102-evidence/clock-runtime-probe-round4.json').read_text());assert all(x['exitCode']==0 for x in probe)
for x in probe:
 assert '2026-11-30T15:59:59' in x['output'] and '2026-11-30T16:00:01' in x['output']
def docker(arguments):
    return subprocess.check_output(['docker', *arguments], text=True)
before = docker(['ps', '-a', '--format', '{{json .}}'])
(out / 'round2-docker-before.jsonl').write_text(before)
command = ['./node_modules/.bin/playwright', 'test', 'tests/e2e/desktop-native-session.spec.ts',
           '--project=chromium', '--output=../testing/results/litellm-mig09-amount-compatibility-20261102-evidence/browser-round2']
metadata = {'command': command, 'environment': settings, 'state': 'RUNNING'}
meta = out / 'browser-round2-meta.json'
assert not meta.exists()
meta.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n')
started = time.monotonic()
with (out / 'browser-round2.log').open('wb') as log:
    child = subprocess.Popen(command, cwd=root / 'management/frontend',
                             env={**os.environ, **settings}, stdout=log, stderr=subprocess.STDOUT)
    code = child.wait()
metadata.update(state='FINISHED', exitCode=code, elapsedSeconds=round(time.monotonic() - started, 2))
meta.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n')
shutil.copy2(root / 'management/frontend/test-results/playwright.xml', out / 'browser-round2-junit.xml')
after = docker(['ps', '-a', '--format', '{{json .}}'])
(out / 'round2-docker-after.jsonl').write_text(after)
def states(raw):
    rows = [json.loads(line) for line in raw.splitlines() if line]
    return {row['ID']: {k: row[k] for k in ['Names', 'Image', 'State']} for row in rows}
remaining = {}
for name, args in [('containers', ['ps', '-a']), ('networks', ['network', 'ls']), ('volumes', ['volume', 'ls'])]:
    remaining[name] = docker([*args, '--filter', 'label=com.daswork.test-run=a7ca1102', '--format', '{{.Name}}' if name == 'volumes' else '{{.ID}}']).splitlines()
preserved = {'beforeCount': len(states(before)), 'afterCount': len(states(after)),
             'baselineIdentityImageAndStateUnchanged': states(before) == states(after), 'ownedResourcesRemaining': remaining}
(out / 'round2-docker-preservation-check.json').write_text(json.dumps(preserved, indent=2) + '\n')
print(json.dumps({'run': metadata, 'docker': preserved}, ensure_ascii=False))
