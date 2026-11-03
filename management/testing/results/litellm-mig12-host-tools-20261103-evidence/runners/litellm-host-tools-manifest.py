from pathlib import Path
import hashlib
import json
import shutil

root = Path('/Users/nallylin/Documents/code/dasCowork')
stem = 'litellm-mig12-host-tools-20261103'
out = root / 'management/testing/results' / (stem + '-evidence')
target = out / 'SHA256SUMS.json'
assert not target.exists()
workspace = json.loads((out / 'workspace-preservation-check.json').read_text())
report = json.loads((root / 'management/testing/results' / (stem + '.json')).read_text())
assert report['closure']['status'] == 'PASSED'
assert report['localAcceptance']['dockerFinalIndependentCheck']['status'] == 'PASSED'
if report['localAcceptance']['status'] == 'PASSED_SELECTED_CURRENT_CHAIN':
    assert report['localAcceptance']['rounds'][-1]['terminalExitCodeObserved'] == 0
    assert report['currentAcceptedFacts']['accepted']
else:
    assert report['localAcceptance']['status'] == 'FAILED_CONFIRMED_BUSINESS_GAP'
    assert all(r['terminalExitCodeObserved'] == 1 for r in report['localAcceptance']['rounds'])
    assert not report['currentObservedFacts']['accepted']
    assert report['awaitingUserConfirmation']
    gap = json.loads((out / report['businessGap']).read_text())
    assert gap['classification'] == 'CONFIRMED_PRODUCTION_TERMINAL_IDENTITY_ASSOCIATION_GAP'
    assert gap['normalTerminalUi']['openedByWorkspaceButton']
    assert gap['actualNativeToolResult']['terminalAttached'] is False
assert report['formalAcceptance']['status'] == 'NOT_RUN'
assert not report['development']['productionSourceChanges']
external = workspace['changedExistingFiles'] + workspace['newExternalFiles']
for name in external:
    assert (root / name).read_bytes() == (out / 'sources/current' / name).read_bytes(), name
shutil.copy2(__file__, out / 'runners' / Path(__file__).name)

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

result = {'schemaVersion': 1,
          'evidence': {str(p.relative_to(out)): sha(p) for p in sorted(out.rglob('*')) if p.is_file()},
          'external': {name: sha(root / name) for name in sorted(external)},
          'deletedOriginalSources': {}}
with target.open('x') as stream:
    stream.write(json.dumps(result, indent=2) + '\n')
loaded = json.loads(target.read_text())
for name, digest in loaded['evidence'].items():
    assert sha(out / name) == digest, name
for name, digest in loaded['external'].items():
    assert sha(root / name) == digest, name
assert set(loaded['evidence']) == {str(p.relative_to(out)) for p in out.rglob('*') if p.is_file() and p != target}
print(json.dumps({'evidenceFiles': len(loaded['evidence']), 'externalFiles': len(loaded['external']),
                  'deletedOriginalSources': 0, 'manifestSha256': sha(target), 'verified': True}))
