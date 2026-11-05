from pathlib import Path
import hashlib, json, os, subprocess, sys, time

root = Path(__file__).resolve().parents[5]
out = root / 'management/testing/results/litellm-continuation-20261103-evidence'
number = sys.argv[1]
assert number.isdigit()
prefix = 'generic-round' + number
meta = out / (prefix + '-meta.json')
assert not meta.exists()
command = [
    './node_modules/.bin/playwright', 'test',
    'tests/e2e/app-tools-host.e2e.ts', 'tests/e2e/right-workspace.e2e.ts',
    'tests/e2e/chat.e2e.ts', 'tests/e2e/render-units.e2e.ts',
    '--grep', 'APP-TOOLS-PROTOCOL|RW-E2E-|ARTIFACT-E2E-|sends a real desktop chat turn|renders web search and exploration',
    '--workers=1', '--retries=0',
    '--output=' + str(out / prefix), '--reporter=list,junit'
]
sources = [p for p in (root / 'desktop-app/tests/e2e').rglob('*') if p.is_file()]
sources.append(root / 'desktop-app/scripts/lib/primary-runtime-local-tls.mjs')
snap = out / (prefix + '-sources')
for p in sources:
    target = snap / p.relative_to(root)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(p.read_bytes())
source_hashes = {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sources}
settings = {'DASWORK_TEST_OPENSSL_BIN': '/usr/local/opt/openssl@3/bin/openssl',
            'PLAYWRIGHT_JUNIT_OUTPUT_FILE': str(out / (prefix + '-junit.xml'))}
record = {'command': command, 'environment': settings, 'state': 'RUNNING', 'sources': source_hashes,
          'paidSupplierCalls': 0, 'formalAcceptance': False}
meta.write_text(json.dumps(record, indent=2) + '\n')
started = time.monotonic()
with (out / (prefix + '.log')).open('wb') as log:
    result = subprocess.run(['caffeinate', '-i', '-t', '1800', *command],
                            cwd=root / 'desktop-app', env={**os.environ, **settings},
                            stdout=log, stderr=subprocess.STDOUT)
record.update(state='FINISHED', exitCode=result.returncode, elapsedSeconds=round(time.monotonic()-started, 2))
meta.write_text(json.dumps(record, indent=2) + '\n')
print(json.dumps({k:v for k,v in record.items() if k != 'sources'}))
sys.exit(result.returncode)
