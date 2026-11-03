from pathlib import Path
import subprocess, json, time, concurrent.futures

root = Path('/Users/nallylin/Documents/code/dasCowork')
out = root/'management/testing/results/litellm-mig04-grant-refresh-20261102-evidence'
cwd = root/'management/frontend'
files = ['src/pages/admin/ai-catalog/index.tsx', 'src/pages/admin/ai-catalog/SessionKeySyncStatus.tsx',
         'tests/e2e/session-key-sync.spec.ts']
subprocess.run(['./node_modules/.bin/oxfmt', '--config', '.oxfmtrc.json', *files], cwd=cwd, check=True)
def run(name, command, number=2):
    meta = out/f'{name}-round{number}-meta.json'
    assert not meta.exists()
    started = time.monotonic()
    with (out/f'{name}-round{number}.log').open('wb') as log:
        code = subprocess.run(command, cwd=cwd, stdout=log, stderr=subprocess.STDOUT).returncode
    result = {'command': command, 'exitCode': code, 'elapsedSeconds': round(time.monotonic()-started, 2)}
    meta.write_text(json.dumps(result, indent=2)+'\n')
    print(json.dumps({name: result}), flush=True)
    return code
checks = [
    ('test-types', ['./node_modules/.bin/tsc', '-p', 'tests/tsconfig.json']),
    ('test-lint', ['./node_modules/.bin/oxlint', 'tests/e2e/session-key-sync.spec.ts', 'tests/e2e/desktop-native-session.spec.ts']),
    ('app-oxlint', ['./node_modules/.bin/oxlint', 'src', 'config', 'vite.config.ts'])
]
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
    codes = list(pool.map(lambda check: run(*check), checks))
assert all(code == 0 for code in codes)
# Expand the existing package scripts into their installed local executables.
# No install, package-manager version resolution, or dependency change is required.
for name, command in [
    ('app-setup', ['./node_modules/.bin/cross-env', 'UMI_ENV=development', 'BABEL_POLYFILL=none', './node_modules/.bin/max', 'setup']),
    ('app-types', ['./node_modules/.bin/tsc', '--noEmit']),
    ('build', ['./node_modules/.bin/cross-env', 'UMI_ENV=production', 'BABEL_POLYFILL=none', './node_modules/.bin/max', 'build'])
]:
    assert run(name, command) == 0
