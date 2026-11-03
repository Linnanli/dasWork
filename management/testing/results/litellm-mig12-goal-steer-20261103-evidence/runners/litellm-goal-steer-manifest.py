from pathlib import Path
import hashlib
import json
import shutil

root = Path('/Users/nallylin/Documents/code/dasCowork')
stem = 'litellm-mig12-goal-steer-20261103'
out = root / 'management/testing/results' / (stem + '-evidence')
target = out / 'SHA256SUMS.json'
assert not target.exists()
workspace = json.loads((out / 'workspace-preservation-check.json').read_text())
report = json.loads((root / 'management/testing/results' / (stem + '.json')).read_text())
assert report['closure']['status'] == 'PASSED'
assert report['localAcceptance']['dockerFinalIndependentCheck']['status'] == 'PASSED'
assert report['localAcceptance']['status'] == 'FAILED_GOAL_READ_AWAITING_USER_CONFIRMATION'
assert len(report['localAcceptance']['rounds']) == 3
assert all(r['terminalExitCodeObserved'] == 1 for r in report['localAcceptance']['rounds'])
assert not report['businessGap']['productionFixImplemented']
assert not report['currentAcceptedFacts']['fullGoalScenarioAccepted']
assert report['formalAcceptance']['status'] == 'NOT_RUN'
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
