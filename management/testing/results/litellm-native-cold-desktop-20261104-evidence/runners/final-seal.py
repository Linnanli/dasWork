from pathlib import Path
import hashlib
import json
import subprocess

root = Path(__file__).resolve().parents[5]
out = root / 'management/testing/results/litellm-native-cold-desktop-20261104-evidence'
target = out / 'evidence-sha256.json'
assert not target.exists()
files = [path for path in out.rglob('*') if path.is_file()]
files += [root / name for name in [
    'management/testing/results/litellm-native-cold-desktop-20261104.json',
    'docs/specs/litellm-native-cold-desktop-development-20261104.md',
    'management/frontend/tests/fixtures/native-cold-history.ts',
    'management/frontend/tests/e2e/desktop-native-session.spec.ts',
    'management/testing/README.md',
    'docs/specs/litellm-native-current-scope.md',
    'docs/specs/litellm-a04-implementation-plan.md'
]]
sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
initial = json.loads((out / 'initial-worktree.json').read_text())
assert subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root).decode().strip() == initial['head']
assert hashlib.sha256(subprocess.check_output(['git', 'ls-files', '--stage', '-z'], cwd=root)).hexdigest() == initial['stagedEntriesSha256']
manifest = {'schemaVersion': 1, 'relativeRoot': 'repository',
            'files': {str(path.relative_to(root)): sha(path) for path in sorted(set(files))}}
target.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
assert all(sha(root / name) == digest for name, digest in manifest['files'].items())
print(json.dumps({'files': len(manifest['files']), 'allHashesVerified': True,
                  'manifestSha256': sha(target), 'headAndIndexUnchanged': True}))
