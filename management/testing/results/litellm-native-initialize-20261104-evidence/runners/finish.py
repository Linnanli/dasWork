from pathlib import Path
import ast
import hashlib
import json
import re
import subprocess
from urllib.parse import unquote

root = Path(__file__).resolve().parents[5]
out = Path(__file__).resolve().parent.parent
sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
initial = json.loads((out / 'initial-worktree.json').read_text())
allowed_initial = {
    'docs/specs/litellm-a04-implementation-plan.md', 'docs/specs/litellm-native-current-scope.md',
    'management/testing/README.md', 'management/frontend/tests/e2e/desktop-native-session.spec.ts',
    'management/frontend/tests/fixtures/native-auth-correlation.mjs',
    'management/frontend/tests/fixtures/native-auth-correlation.node-test.mjs'
}
allowed_new = {
    'desktop-app/src/main/taskExecution/NativeCreation.ts',
    'desktop-app/src/main/taskExecution/NativeCreation.test.ts',
    'docs/specs/litellm-native-initialize-development-20261104.md',
    'management/testing/results/litellm-native-initialize-20261104.json'
}
missing = [path for path in initial['files'] if not (root / path).is_file()]
changed = [path for path, digest in initial['files'].items()
    if (root / path).is_file() and sha(root / path) != digest]
dirty = {item.decode() for item in subprocess.check_output(
    ['git', 'ls-files', '--modified', '--others', '--exclude-standard', '-z'], cwd=root).split(b'\0') if item}
new = sorted(path for path in dirty if path not in initial['files'] and (root / path).is_file())
unexpected_new = [path for path in new if path not in allowed_new and not path.startswith(str(out.relative_to(root)) + '/')]
report = {'initialFiles': len(initial['files']), 'initialFilesRemoved': missing,
    'initialFilesChanged': changed, 'unexpectedInitialChanges': sorted(set(changed) - allowed_initial),
    'unexpectedNewDirtyFiles': unexpected_new,
    'headUnchanged': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root).decode().strip() == initial['head'],
    'stagedEntriesUnchanged': hashlib.sha256(subprocess.check_output(['git', 'ls-files', '--stage', '-z'], cwd=root)).hexdigest() == initial['stagedEntriesSha256']}
(out / 'worktree-preservation-check.json').write_text(json.dumps(report, indent=2) + '\n')
assert not missing and not report['unexpectedInitialChanges'] and not unexpected_new
assert report['headUnchanged'] and report['stagedEntriesUnchanged']
doc = root / 'docs/specs/litellm-native-initialize-development-20261104.md'
broken = []
links = re.findall(r'\]\(([^)]+)\)', doc.read_text())
for target in links:
    if '://' in target or target.startswith('#'):
        continue
    if not (doc.parent / unquote(target.split('#')[0])).resolve().exists():
        broken.append(target)
assert not broken, broken
asts = []
for path in (out / 'runners').glob('*.py'):
    ast.parse(path.read_text())
    asts.append(str(path.relative_to(out)))
content = {'newDocumentLinks': len(links), 'brokenLinks': broken, 'pythonAstFiles': asts,
    'fullBaselineStillFailed': json.loads((root / 'management/testing/results/litellm-native-initialize-20261104.json').read_text())['checks']['fullBaselineReclassifiedGreen'] is False}
(out / 'content-check.json').write_text(json.dumps(content, indent=2) + '\n')
manifest = {str(path.relative_to(root)): {'sha256': sha(path), 'bytes': path.stat().st_size}
    for path in out.rglob('*') if path.is_file() and path.name != 'evidence-sha256.json'}
for path in [doc, root / 'management/testing/results/litellm-native-initialize-20261104.json',
    *[root / key for key in sorted(allowed_initial | allowed_new)
      if key.endswith(('.ts', '.mjs', '.md'))]]:
    manifest[str(path.relative_to(root))] = {'sha256': sha(path), 'bytes': path.stat().st_size}
seal = out / 'evidence-sha256.json'
assert not seal.exists()
seal.write_text(json.dumps({'files': dict(sorted(manifest.items()))}, indent=2) + '\n')
print(json.dumps({'initialFiles': report['initialFiles'], 'unexpectedChanges': 0,
    'headUnchanged': True, 'stagedEntriesUnchanged': True, 'newDocumentLinks': len(links),
    'brokenLinks': 0, 'sealedFiles': len(manifest), 'manifestSha256': sha(seal)}))
