from pathlib import Path
import difflib
import hashlib
import json
import re
import shutil
import subprocess
import urllib.parse

root = Path('/Users/nallylin/Documents/code/dasCowork')
stem = 'litellm-mig12-git-races-20261103'
out = root / 'management/testing/results' / (stem + '-evidence')
audit = Path(Path('/tmp/litellm-git-races-active').read_text().strip())

def git(*args):
    return subprocess.check_output(['git', *args], cwd=root)

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

baseline = json.loads((out / 'baseline.json').read_text())
allowed = json.loads((out / 'allowed.json').read_text())
changed, missing = [], []
for name, digest in baseline.items():
    path = root / name
    if not path.is_file():
        missing.append(name)
    elif sha(path.read_bytes()) != digest:
        changed.append(name)
assert not missing and set(changed) == set(allowed), (missing, changed)
for name, args in [('index.bin', ['ls-files', '--stage', '-z']),
                   ('staged.patch', ['diff', '--cached', '--binary']),
                   ('head', ['rev-parse', 'HEAD'])]:
    assert git(*args) == (audit / name).read_bytes(), name
codex = root / 'codex'
codex_head = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=codex).decode().strip()
assert codex_head == '451c0a437f2434a95c5e3893613f8afb192f4781'
assert not subprocess.check_output(['git', 'status', '--porcelain=v1', '--', 'codex-rs/app-server/'], cwd=codex)
new_external = ['management/frontend/tests/fixtures/native-git-races.ts',
                'management/frontend/tests/fixtures/native-git-rpc-gate.mjs',
                'docs/specs/litellm-mig12-git-races-development-20261103.md',
                'management/testing/results/' + stem + '.json']
assert all(name not in baseline and (root / name).is_file() for name in new_external)
current = [value.decode() for value in git('ls-files', '--cached', '--others', '--exclude-standard', '-z').split(b'\0')
           if value and (root / value.decode()).is_file() and not (root / value.decode()).is_symlink()]
unexpected = [name for name in current if name not in baseline and name not in new_external
              and not name.startswith(str(out.relative_to(root)) + '/')]
assert not unexpected, unexpected
check = subprocess.run(['git', 'diff', '--check'], cwd=root, capture_output=True, text=True)
(out / 'diff-check.txt').write_text(check.stdout + check.stderr)
assert check.returncode == 0
for name in new_external:
    check = subprocess.run(['git', 'diff', '--no-index', '--check', '/dev/null', name],
                           cwd=root, capture_output=True, text=True)
    assert check.returncode in (0, 1) and not check.stdout and not check.stderr, (name, check.stdout, check.stderr)
links = []
for name in allowed + new_external:
    if not name.endswith('.md'):
        continue
    for raw in re.findall(r'(?<!!)\[[^\]]*\]\(([^)]+)\)', (root / name).read_text()):
        target = raw.split('#', 1)[0].split(' "', 1)[0].strip('<>')
        if not target or re.match(r'^[a-z][a-z0-9+.-]*:', target, re.I):
            continue
        assert ((root / name).parent / urllib.parse.unquote(target)).exists(), (name, raw)
        links.append({'file': name, 'target': raw})
groups = {}
for label, predicate in [('appliedSql', lambda n: n.endswith('.sql')),
                         ('desktop', lambda n: n.startswith('desktop-app/')),
                         ('frontendExceptSelectedTest', lambda n: n.startswith('management/frontend/') and n not in allowed),
                         ('nativeRuntime', lambda n: n.startswith('management/litellm-runtime/')),
                         ('previousEvidence', lambda n: n.startswith('management/testing/results/')),
                         ('backendExceptSelectedFixture', lambda n: n.startswith('management/backend/') and n not in allowed)]:
    entries = [name for name in baseline if predicate(name)]
    assert not set(entries) & set(changed), label
    groups[label] = {'files': len(entries), 'unchanged': True}
prior = root / 'management/testing/results/litellm-mig12-git-faults-20261103-evidence'
manifest = json.loads((prior / 'SHA256SUMS.json').read_text())
for name, digest in manifest['evidence'].items():
    assert sha((prior / name).read_bytes()) == digest, name
for name, digest in manifest['external'].items():
    if name not in allowed:
        assert sha((root / name).read_bytes()) == digest, name
result = {'baselineFiles': len(baseline), 'changedExistingFiles': changed,
          'newExternalFiles': new_external, 'missingOriginalFiles': missing,
          'unexpectedNewFiles': unexpected, 'indexSha256': sha((audit / 'index.bin').read_bytes()),
          'stagedDiffSha256': sha((audit / 'staged.patch').read_bytes()),
          'head': git('rev-parse', 'HEAD').decode().strip(), 'indexStagedAndHeadUnchanged': True,
          'codexHead': codex_head, 'appServerClean': True, 'protectedGroups': groups,
          'markdownLinksChecked': len(links), 'diffCheckPassed': True,
          'newFileWhitespacePassed': True, 'priorEvidenceAndUnchangedExternalVerified': True}
seal_path = max(out.glob('seal-before-native-round*.json'), key=lambda p:int(re.search(r'round(\d+)',p.name).group(1)))
seal = json.loads(seal_path.read_text())
for group in ['sources','artifacts']:
    for name,digest in seal[group].items():
        assert sha((root/name).read_bytes()) == digest, name
result['frozenSeal'] = seal_path.name
result['frozenSourcesAndArtifactsUnchanged'] = {k:len(seal[k]) for k in ['sources','artifacts']}
(out / 'workspace-preservation-check.json').write_text(json.dumps(result, indent=2) + '\n')
(out / 'links-check.json').write_text(json.dumps(links, ensure_ascii=False, indent=2) + '\n')
(out / 'status-after.bin').write_bytes(git('status', '--porcelain=v1', '-z'))
report = root / 'management/testing/results' / (stem + '.json')
value = json.loads(report.read_text())
value['closure'] = {'status': 'PASSED', 'workspace': result, 'evidenceManifest': 'SHA256SUMS.json'}
report.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')
patch = []
for name in allowed + new_external:
    path = root / name
    if name in allowed:
        opening = out / 'sources/opening' / name
        assert sha(opening.read_bytes()) == baseline[name], name
        before = opening.read_text()
    else:
        before = ''
    patch.extend(difflib.unified_diff(before.splitlines(keepends=True), path.read_text().splitlines(keepends=True),
                                     fromfile='opening/' + name, tofile='current/' + name))
    target = out / 'sources/current' / name
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(path, target)
(out / 'increment.patch').write_text(''.join(patch))
shutil.copy2(__file__, out / 'runners' / Path(__file__).name)
print(json.dumps({'baselineFiles': len(baseline), 'changedExistingFiles': len(changed),
                  'newExternalFiles': len(new_external), 'linksChecked': len(links),
                  'indexStagedAndHeadUnchanged': True, 'protectedGroups': groups}))
