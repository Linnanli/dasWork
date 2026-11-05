"""Validate this batch without rewriting its source or historical evidence."""
from pathlib import Path
import hashlib
import json
import re
import subprocess
from urllib.parse import unquote

out = Path(__file__).resolve().parent.parent
root = out.parents[3]
before = json.loads((out / 'workspace-before.json').read_text())
allowed = {
    'docs/specs/litellm-progress-review-20261105.md',
    'docs/specs/litellm-native-current-scope.md',
    'docs/specs/litellm-a04-implementation-plan.md',
    'docs/specs/litellm-legacy-exit-plan-20261030.md',
}
def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

missing = []
changed = {}
for name, original in before['files'].items():
    path = root / name
    if not path.is_file():
        missing.append(name)
    elif (current := sha(path)) != original:
        changed[name] = {'before': original, 'after': current}
unexpected = sorted(set(changed) - allowed)
index_sha = hashlib.sha256(subprocess.check_output(
    ['git', 'ls-files', '--stage', '-z'], cwd=root)).hexdigest()
head = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
syntax = []
for path in sorted((out / 'runners').rglob('*.py')):
    compile(path.read_text(), str(path), 'exec')
    syntax.append({'path': str(path.relative_to(root)), 'kind': 'python-compile', 'exitCode': 0})
for path in sorted([*out.glob('*.mjs'), *(out / 'runners').rglob('*.mjs')]):
    result = subprocess.run(['node', '--check', str(path)], capture_output=True, text=True)
    syntax.append({'path': str(path.relative_to(root)), 'kind': 'node-check', 'exitCode': result.returncode})
    assert result.returncode == 0, (path, result.stderr)
round_shas = []
for number in range(1, 5):
    report = json.loads((out / f'main-driver-budget-round{number}.json').read_text())
    actual = sha(out / f'runners/snapshots/main-driver-budget-round{number}.mjs')
    round_shas.append({'round': number, 'sha256': actual, 'matchesOriginalReport': actual == report['runnerSha256']})

doc = root / 'docs/specs/litellm-continuation-development-20261105.md'
links = []
for source in [doc, out / 'README.md']:
    for target in re.findall(r'\]\(([^)]+)\)', source.read_text()):
        if re.match(r'^[A-Za-z][A-Za-z0-9+.-]*:', target) or target.startswith('#'):
            continue
        resolved = source.parent / unquote(target.split('#', 1)[0])
        links.append({'source': str(source.relative_to(root)), 'target': target, 'exists': resolved.exists()})
diff = subprocess.run(['git', 'diff', '--check', '--', *sorted(allowed)],
                      cwd=root, capture_output=True, text=True)
new_doc_space = [n for n, line in enumerate(doc.read_text().splitlines(), 1) if line.rstrip() != line]
validation = {
    'baselineFileCount': len(before['files']), 'missingBaselineFiles': missing,
    'changedExistingFiles': changed, 'unexpectedChangedFiles': unexpected,
    'headUnchanged': head == before['head'], 'stagedEntriesUnchanged': index_sha == before['stagedEntriesSha256'],
    'stagedEntriesSha256': index_sha, 'syntaxChecks': syntax, 'perRoundRunnerShaChecks': round_shas,
    'newDocumentLocalLinks': links, 'trackedDocumentDiffCheckExitCode': diff.returncode,
    'trackedDocumentDiffCheckOutput': diff.stdout + diff.stderr,
    'newDocumentTrailingWhitespaceLines': new_doc_space,
}
validation['accepted'] = (
    not missing and not unexpected and validation['headUnchanged'] and validation['stagedEntriesUnchanged']
    and all(row['matchesOriginalReport'] for row in round_shas) and all(row['exists'] for row in links)
    and diff.returncode == 0 and not new_doc_space
)
target = out / 'final-workspace-validation.json'
assert not target.exists(), 'Preserve the previous validation'
target.write_text(json.dumps(validation, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({k: validation[k] for k in ['baselineFileCount', 'unexpectedChangedFiles',
    'missingBaselineFiles', 'headUnchanged', 'stagedEntriesUnchanged', 'accepted']}, ensure_ascii=False))
assert validation['accepted']
