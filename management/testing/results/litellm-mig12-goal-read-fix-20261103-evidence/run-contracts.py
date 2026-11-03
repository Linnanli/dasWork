from pathlib import Path
import json
import subprocess
import sys

out = Path(__file__).resolve().parent
results = []
for name in ['release-contract', 'reference-analysis', 'codex-verifiers']:
    code = subprocess.call([sys.executable, str(out / 'run-check.py'), name,
                            'npm', '--prefix', 'desktop-app', 'run', 'test:' + name],
                           cwd=out.parents[3])
    results.append({'check': name, 'exitCode': code})
print(json.dumps(results))
sys.exit(1 if any(row['exitCode'] for row in results) else 0)
