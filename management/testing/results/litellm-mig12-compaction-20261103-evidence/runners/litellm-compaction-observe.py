from pathlib import Path
import json
import re
import shutil
import subprocess
import sys
import time

root = Path('/Users/nallylin/Documents/code/dasCowork')
out = root / 'management/testing/results/litellm-mig12-compaction-20261103-evidence'
number, label = sys.argv[1:]
assert number.isdigit() and re.fullmatch('[a-f0-9]{8}', label)
target = out / f'native-round{number}-compaction-observations.json'
assert not target.exists()
keys = {'id', 'phase', 'seededReportedInputTokens', 'nativeCompactPromptRecognized', 'nativeSummaryReachedNextRequest'}
started = time.monotonic()
while time.monotonic() - started < 240:
    ids = subprocess.check_output(['/usr/local/bin/docker', 'ps', '-q', '--filter',
        'label=com.daswork.test-run=' + label, '--filter',
        'label=com.docker.compose.service=native-management'], text=True).split()
    if len(ids) != 1:
        print(json.dumps({'liveNativeContainers': len(ids), 'observation': 'NO_LIVE_TARGET'}))
        sys.exit(0)
    raw = subprocess.check_output(['/usr/local/bin/docker', 'logs', ids[0]], text=True, stderr=subprocess.STDOUT)
    values = [{k: v for k, v in json.loads(match.group(1)).items() if k in keys}
              for match in re.finditer(r'DASWORK_SESSION_NATIVE_COMPACTION (\{[^\n]*\})', raw)]
    if values:
        target.write_text(json.dumps(values, indent=2) + '\n')
    if any(value.get('phase') == 'CONTINUED' for value in values):
        shutil.copy2(__file__, out / 'runners' / Path(__file__).name)
        print(json.dumps({'liveNativeContainers': 1, 'observations': values}))
        sys.exit(0)
    time.sleep(3)
print(json.dumps({'observation': 'NO_HOST_RESULT_OBSERVED_WITHIN_BOUND', 'runNotStoppedOrRestarted': True}))
