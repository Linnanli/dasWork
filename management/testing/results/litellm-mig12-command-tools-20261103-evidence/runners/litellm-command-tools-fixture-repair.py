from pathlib import Path
import hashlib
import json
import shutil

root = Path('/Users/nallylin/Documents/code/dasCowork')
out = root / 'management/testing/results/litellm-mig12-command-tools-20261103-evidence'
observations = json.loads((out / 'native-round1-tool-observations.json').read_text())
assert len(observations) == 4
assert observations[2]['mode'] == 'deny'
assert observations[3]['toolResultCount'] == 1
assert not observations[3]['markerPresent'] and not observations[3]['cwdMatches']
meta = json.loads((out / 'native-round1-meta.json').read_text())
assert meta['state'] == 'FINISHED' and meta['exitCode'] == 1
log = (out / 'native-round1.log').read_text()
assert 'Expected: 2' in log and 'Received: 1' in log
assert 'actual-native-command-refusal-stops-turn-without-execution-tool-result-or-extra-model-call' in log
result = {
    'round': 1, 'classification': 'SYNTHETIC_UPSTREAM_HISTORY_MATCHING_ERROR',
    'terminalExitCodeObserved': 1,
    'failure': 'Final explicit ordinary continuation expected two session-chain-ok messages but observed one',
    'evidence': ['native-round1.log', 'native-round1-tool-observations.json',
                 'sources/native-round1/management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-session-chain-upstream.py'],
    'observed': 'Refusal stopped its turn without another model request; a later explicit ordinary request contained the declined tool result in history',
    'cause': 'Synthetic fixture scanned every selected command without distinguishing allow and deny, consuming historical decline as a pending successful continuation',
    'fix': 'Only allow-mode command results may consume the synthetic tool-result acknowledgment; denial history is retained for the ordinary response',
    'productionSourceChanges': False, 'assertionsWeakened': False,
    'originalRoundFailurePreserved': True,
    'secondRoundPrestartFailure': {
        'exitCode': 1, 'stage': 'Docker opening read before run metadata or any fixture resources',
        'reason': 'Sandbox permission denied connecting to unix:///Users/nallylin/.docker/run/docker.sock',
        'testStarted': False, 'resourceMutationStarted': False,
        'resolution': 'Same authorized isolated runner retried with reviewed Docker access',
        'notCountedAsBrowserRound': True
    }
}
p = out / 'fixture-repair-round1.json'
assert not p.exists()
p.write_text(json.dumps(result, indent=2) + '\n')
shutil.copy2(__file__, out / 'runners' / Path(__file__).name)
print(json.dumps({'fixtureRepairEvidence': p.name, 'round1Preserved': True}))
