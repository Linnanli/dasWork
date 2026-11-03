from pathlib import Path
import json
import os
import signal
import subprocess
import sys

name = sys.argv[1]
out = Path(__file__).resolve().parent
metadata_path = out / f"{name}-meta.json"
metadata = json.loads(metadata_path.read_text())
suffix = 'management/testing/results/' + out.name + '/run-check.py ' + name + ' ' + ' '.join(metadata['command'])
rows = []
for line in subprocess.check_output(['ps', '-axo', 'pid=,ppid=,command='], text=True).splitlines():
    parts = line.strip().split(None, 2)
    if len(parts) == 3:
        rows.append((int(parts[0]), int(parts[1]), parts[2]))
roots = [pid for pid, parent, command in rows if command.endswith(suffix) and 'python' in command.split()[0]]
assert len(roots) <= 1
pids = set(roots)
while True:
    children = {pid for pid, parent, command in rows if parent in pids}
    if children <= pids:
        break
    pids.update(children)
for pid in sorted(pids - set(roots), reverse=True) + roots:
    try:
        os.kill(pid, signal.SIGTERM)
    except ProcessLookupError:
        pass
metadata.update(state='INTERRUPTED', reason='Multiple unrelated test timeouts during host load average 124.50; preserve partial failures and rerun the complete unchanged baseline with VITEST_MAX_WORKERS=2.', stoppedOwnedTestProcessCount=len(pids))
metadata_path.write_text(json.dumps(metadata, indent=2) + '\n')
print(json.dumps(metadata))
