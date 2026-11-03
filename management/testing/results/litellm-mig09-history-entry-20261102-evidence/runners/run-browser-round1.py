from pathlib import Path
import os, json, time, subprocess, shutil, re

root = Path('/Users/nallylin/Documents/code/dasCowork')
out = root / 'management/testing/results/litellm-mig09-history-entry-20261102-evidence'
settings = {
    'MANAGEMENT_NATIVE_BROWSER': 'true', 'MANAGEMENT_NATIVE_HEALTH': 'false',
    'MANAGEMENT_NATIVE_CALENDAR': 'false', 'MANAGEMENT_NATIVE_CALENDAR_SCENARIO': 'BUDGET_CYCLE',
    'MANAGEMENT_NATIVE_SESSION': 'false', 'MANAGEMENT_NATIVE_LOG_WRITER': 'false',
    'MANAGEMENT_NATIVE_BUDGET_RECOVERY': 'false', 'MANAGEMENT_NATIVE_BUDGET_CYCLE': 'false',
    'MANAGEMENT_NATIVE_SESSION_ACCESS': 'false', 'MANAGEMENT_NATIVE_SESSION_BUDGET': 'false',
    'MANAGEMENT_NATIVE_SESSION_FAULTS': 'false', 'MANAGEMENT_NATIVE_TAG_USAGE': 'false',
    'MANAGEMENT_TEST_RUN_ID': 'b2ca1102',
    'MANAGEMENT_NATIVE_IMAGE': 'daswork/litellm-native-policy:mig09-private-statistics-20261102',
    'MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID': 'sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53',
}
def docker(arguments):
    return subprocess.check_output(['docker', *arguments], text=True)
before = docker(['ps', '-a', '--format', '{{json .}}'])
(out / 'round1-docker-before.jsonl').write_text(before)
command = ['./node_modules/.bin/playwright', 'test', 'tests/e2e/ai-scoped-log-history-native.spec.ts', 'tests/e2e/native-log-history-entry.spec.ts', 'tests/e2e/person-ai-read.spec.ts', 'tests/e2e/person-native-logs.spec.ts',
           '--project=chromium', '--output=../testing/results/litellm-mig09-history-entry-20261102-evidence/browser-round1']
metadata = {'command': command, 'environment': settings, 'state': 'RUNNING'}
meta = out / 'browser-round1-meta.json'
assert not meta.exists()
meta.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n')
started = time.monotonic()
with (out / 'browser-round1.log').open('wb') as log:
    child = subprocess.Popen(command, cwd=root / 'management/frontend',
                             env={**os.environ, **settings}, stdout=log, stderr=subprocess.STDOUT)
    code = child.wait()
metadata.update(state='FINISHED', exitCode=code, elapsedSeconds=round(time.monotonic() - started, 2))
meta.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n')
shutil.copy2(root / 'management/frontend/test-results/playwright.xml', out / 'browser-round1-junit.xml')
after = docker(['ps', '-a', '--format', '{{json .}}'])
(out / 'round1-docker-after.jsonl').write_text(after)
def states(raw):
    rows = [json.loads(line) for line in raw.splitlines() if line]
    return {row['ID']: {k: row[k] for k in ['Names', 'Image', 'State']} for row in rows}
remaining = {}
for name, args in [('containers', ['ps', '-a']), ('networks', ['network', 'ls']), ('volumes', ['volume', 'ls'])]:
    remaining[name] = docker([*args, '--filter', 'label=com.daswork.test-run=b2ca1102', '--format', '{{.Name}}' if name == 'volumes' else '{{.ID}}']).splitlines()
preserved = {'beforeCount': len(states(before)), 'afterCount': len(states(after)),
             'baselineIdentityImageAndStateUnchanged': states(before) == states(after), 'ownedResourcesRemaining': remaining}
(out / 'round1-docker-preservation-check.json').write_text(json.dumps(preserved, indent=2) + '\n')
print(json.dumps({'run': metadata, 'docker': preserved}, ensure_ascii=False))
