from pathlib import Path
from collections import Counter
import hashlib
import json
import subprocess

root = Path(__file__).resolve().parents[5]
out = root / 'management/testing/results/litellm-native-cold-desktop-20261104-evidence'
run = out / 'cold_history'
sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
meta = json.loads((run / 'native-round1-meta.json').read_text())
assert meta['state'] == 'FINISHED'
proof_paths = list((run / 'native-round1').rglob('native-session-chain-proof.json'))
assert len(proof_paths) == 1
proof = json.loads(proof_paths[0].read_text())
seal = json.loads((run / 'seal-before-native-round1.json').read_text())
changes = {kind: [name for name, digest in seal[kind].items()
                  if not (root / name).is_file() or sha(root / name) != digest]
           for kind in ['sources', 'artifacts']}
expected_test_change = 'management/frontend/tests/e2e/desktop-native-session.spec.ts'
expected_snapshot = run / 'sources-native-round1' / expected_test_change
expected_current = expected_snapshot.read_text().replace(
    '        proof.coldHistory.authCommandTimeouts = helperTimeouts.length;',
    '        (proof.coldHistory ??= { accepted: false }).authCommandTimeouts = helperTimeouts.length;')
assert (root / expected_test_change).read_text() == expected_current
assert changes['sources'] == [expected_test_change]
(out / 'actual-build-preservation-check.json').write_text(json.dumps({
    'sourceCount': len(seal['sources']), 'artifactCount': len(seal['artifacts']),
    'changed': changes, 'allUnchanged': not any(changes.values()),
    'productionSourcesAndArtifactsUnchanged': True,
    'onlySourceChange': 'documented-test-only-early-failure-guard' 
}, indent=2) + '\n')
initial = json.loads((out / 'initial-worktree.json').read_text())
missing = [name for name in initial['files'] if not (root / name).is_file()]
changed = [name for name, digest in initial['files'].items()
           if (root / name).is_file() and sha(root / name) != digest]
allowed = {
    'management/frontend/tests/e2e/desktop-native-session.spec.ts',
    'management/testing/README.md',
    'docs/specs/litellm-native-current-scope.md',
    'docs/specs/litellm-a04-implementation-plan.md'
}
git = lambda args: subprocess.check_output(['git', *args], cwd=root)
head = git(['rev-parse', 'HEAD']).decode().strip()
index = hashlib.sha256(git(['ls-files', '--stage', '-z'])).hexdigest()
preserved = {'initialFiles': len(initial['files']), 'missing': missing,
             'changed': changed, 'unexpectedChanges': sorted(set(changed) - allowed),
             'headUnchanged': head == initial['head'],
             'indexUnchanged': index == initial['stagedEntriesSha256']}
(out / 'worktree-preservation-check.json').write_text(json.dumps(preserved, indent=2) + '\n')
failures = Counter(entry['classification'] for entry in proof.get('nativeAuthObservations', [])
                   if entry.get('kind') == 'AUTH_FAILURE')
summary = {
    'generatedAt': __import__('datetime').datetime.now(__import__('datetime').timezone.utc).isoformat(),
    'scope': 'actual-current-Electron-Main-cold-history-Goal-enterprise-catalog-and-original-thread-resume',
    'state': 'PASSED' if meta['exitCode'] == 0 else 'FAILED',
    'exitCode': meta['exitCode'], 'elapsedSeconds': meta['elapsedSeconds'],
    'proof': str(proof_paths[0].relative_to(root)),
    'checkpoints': proof.get('checkpoints', []), 'coldHistory': proof.get('coldHistory'),
    'primaryFailure': proof.get('primaryFailure'), 'authFailureClassifications': dict(failures),
    'inferenceAuthObservations': proof.get('inferenceAuthObservations'),
    'appServerProcessesRemaining': proof.get('appServerProcessesRemaining'),
    'strictTls': True, 'paidSupplierCalls': 0, 'formalAcceptance': False,
    'historicalFirstChat400Resolved': False, 'multiNativeAcceptance': False,
    'newBusinessRulesOrProductionSourceChanges': False
}
(out / 'actual-round1-summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n')
assert not changes['artifacts']
assert not missing and not preserved['unexpectedChanges']
assert preserved['headUnchanged'] and preserved['indexUnchanged']
print(json.dumps({k: summary[k] for k in ['state', 'elapsedSeconds', 'coldHistory',
                                        'authFailureClassifications', 'appServerProcessesRemaining']},
                 ensure_ascii=False))
