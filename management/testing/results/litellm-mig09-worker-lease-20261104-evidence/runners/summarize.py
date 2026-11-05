from pathlib import Path
import json
from datetime import datetime

root = Path(__file__).resolve().parents[5]
out = root / 'management/testing/results/litellm-mig09-worker-lease-20261104-evidence'
folder = out / 'budget_lease'
rounds = []
for number in (1, 2):
    meta = json.loads((folder / f'native-round{number}-meta.json').read_text())
    proofs = list((folder / f'native-round{number}').rglob('native-budget-worker-lease-proof.json'))
    assert meta['state'] == 'FINISHED' and len(proofs) == 1
    proof = json.loads(proofs[0].read_text())
    preservation = json.loads((folder / f'native-round{number}-docker-preservation-check.json').read_text())
    runtime = json.loads((folder / f'native-round{number}-runtime-verification-meta.json').read_text())
    assert preservation['originalIdsImagesStatesAndPortsUnchanged']
    assert all(not value for value in preservation['ownedResourcesRemaining'].values())
    assert runtime['exitCode'] == 0
    rounds.append({'round': number, 'label': meta['environment']['MANAGEMENT_TEST_RUN_ID'],
                   'exitCode': meta['exitCode'], 'elapsedSeconds': meta['elapsedSeconds'],
                   'accepted': proof['accepted'], 'stage': proof['stage'],
                   'passedPhases': [s['phase'] for s in proof['scenarios'] if s.get('passed')],
                   'proof': str(proofs[0].relative_to(root)),
                   'runtimeVerified': True, 'originalDockerPreserved': True,
                   'ownedResourcesRemaining': preservation['ownedResourcesRemaining']})
assert rounds[0]['exitCode'] == 1 and not rounds[0]['accepted']
assert rounds[1]['exitCode'] == 0 and rounds[1]['accepted']
assert rounds[1]['passedPhases'] == ['BEFORE_COMMIT', 'AFTER_COMMIT']
events = proof['nativeEvents']
assert len([e for e in events if e['stage'] == 'WRITE_ENTERED']) == 3
assert not any(e['stage'] in ('INFERENCE_ENTERED', 'HOLD_EXPIRED') for e in events)
durations = []
for scenario in proof['scenarios']:
    claimed = scenario['claimed']
    handoff = scenario['handoff']
    assert handoff['id'] == claimed['senderEvent']
    assert handoff['worker'] != claimed['senderWorker']
    assert handoff['fence'] == 2 and handoff['attempts'] == 2 and handoff['state'] == 'DONE'
    for key in ['sendClaim', 'senderEvent', 'senderWorker', 'senderFence', 'baseline']:
        assert scenario['afterReconcile'][key] == claimed[key]
    assert not scenario['afterReconcile']['writeAckPresent']
    own = [e for e in events if e.get('id') == scenario['holdId']]
    held = next(e['atMillis'] for e in own if e['stage'] == 'HELD')
    released = next(e['atMillis'] for e in own if e['stage'] == 'RELEASED')
    deadline = datetime.fromisoformat(scenario['outboxBefore']['leaseUntil']).timestamp() * 1000
    assert released >= deadline
    completions = [e for e in own if e['stage'] == 'NATIVE_COMPLETED']
    assert len(completions) == 1 and completions[0]['nativeStatus'] == 200
    durations.append({'phase': scenario['phase'], 'heldMillis': released - held,
                      'releasedAfterOriginalLeaseDeadline': True})
assert proof['witness']['originalOperationUnchanged']
assert proof['witness']['intent']['senderWorker'] == proof['scenarios'][1]['claimed']['senderWorker']
assert proof['witness']['intent']['writeAckPresent']
result = {
    'date': '2026-11-04', 'scope': 'MIG-09 two actual Java workers, natural lease takeover and resumed stale sender',
    'development': 'TEST_FIXTURE_DELIVERED_NO_PRODUCTION_CHANGE',
    'localAcceptance': 'ROUND_2_SELECTED_GROUP_PASSED', 'formalAcceptance': 'NOT_RUN',
    'wholeMIG09Complete': False, 'mockEnterpriseLicense': True,
    'modelCalls': 0, 'paidSupplierCalls': 0, 'rounds': rounds,
    'processes': proof['processes'], 'restartedOriginal': proof['restartedOriginal'],
    'passedRoundSummary': {'naturalLeases': durations, 'scenarios': proof['scenarios'], 'witness': proof['witness'],
                           'finalAssertions': 'Three native write entries, two unknown original intents without ACK and one succeeded resumed-worker witness; zero native session Key/SpendLogs and six legacy tables empty'},
    'open': ['Actual late success ACK across Java workers', 'Native shared cache/multiple instances and Redis faults',
             'Complete EB/MF, natural month and complete history/writer', 'Formal license/CNY/deployment gates'],
    'preservation': 'See final-preservation.json and per-round Docker checks in the evidence directory'
}
target = out.parent / 'litellm-mig09-worker-lease-20261104.json'
assert not target.exists()
target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'rounds': rounds, 'leases': durations, 'restart': proof['restartedOriginal']}, ensure_ascii=False))
