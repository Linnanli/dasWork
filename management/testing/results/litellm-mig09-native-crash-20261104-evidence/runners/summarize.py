from pathlib import Path
import json

root = Path(__file__).resolve().parents[5]
out = root / 'management/testing/results/litellm-mig09-native-crash-20261104-evidence'
rounds = []
for number in (1, 2):
    folder = out / 'budget_crash'
    meta = json.loads((folder / f'native-round{number}-meta.json').read_text())
    proof_paths = list((folder / f'native-round{number}').rglob('native-budget-crash-proof.json'))
    assert meta['state'] == 'FINISHED' and len(proof_paths) == 1
    proof = json.loads(proof_paths[0].read_text())
    preservation = json.loads((folder / f'native-round{number}-docker-preservation-check.json').read_text())
    runtime = json.loads((folder / f'native-round{number}-runtime-verification-meta.json').read_text())
    assert preservation['originalIdsImagesStatesAndPortsUnchanged']
    assert all(not value for value in preservation['ownedResourcesRemaining'].values())
    assert runtime['exitCode'] == 0
    rounds.append({
        'round': number, 'label': meta['environment']['MANAGEMENT_TEST_RUN_ID'],
        'exitCode': meta['exitCode'], 'elapsedSeconds': meta['elapsedSeconds'],
        'accepted': proof['accepted'], 'stage': proof['stage'],
        'passedScenarios': [s['phase'] for s in proof['scenarios'] if s.get('passed')],
        'proof': str(proof_paths[0].relative_to(root)),
        'runtimeVerified': True, 'originalDockerPreserved': True,
        'ownedResourcesRemaining': preservation['ownedResourcesRemaining']
    })
assert rounds[0]['exitCode'] == 1 and not rounds[0]['accepted']
assert rounds[1]['exitCode'] == 0 and rounds[1]['accepted']
assert rounds[1]['passedScenarios'] == ['BEFORE_NATIVE', 'AFTER_NATIVE']
events = proof['nativeEvents']
assert sum(e['stage'] == 'WRITE_ENTERED' for e in events) == 2
assert [e['nativeStatus'] for e in events if e['stage'] == 'NATIVE_COMPLETED'] == [200]
assert not any(e['stage'] in ('INFERENCE_ENTERED', 'HOLD_EXPIRED', 'RELEASED_WITHOUT_ACK') for e in events)
result = {
    'date': '2026-11-04', 'scope': 'MIG-09 owned native budget process crash',
    'development': 'TEST_FIXTURE_DELIVERED_NO_PRODUCTION_CHANGE',
    'localAcceptance': 'ROUND_2_SELECTED_GROUP_PASSED', 'formalAcceptance': 'NOT_RUN',
    'wholeMIG09Complete': False, 'mockEnterpriseLicense': True,
    'modelCalls': 0, 'paidSupplierCalls': 0, 'rounds': rounds,
    'passedRoundSummary': {
        'nativeWriteEntries': 2, 'realNativeWriteCompletions': 1,
        'scenarios': proof['scenarios'],
        'finalAssertions': 'Two SEND_CLAIMED intents, zero ACK; zero native session Key/SpendLogs and six legacy tables empty'
    },
    'open': ['Cross-Java-worker in-flight lease transfer', 'Native shared cache/multiple instances',
             'Complete EB/MF, natural month and complete history/writer', 'Formal license/CNY/deployment gates'],
    'preservation': 'See evidence/final-preservation.json and round-specific Docker checks'
}
target = out.parent / 'litellm-mig09-native-crash-20261104.json'
assert not target.exists()
target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'rounds': rounds, 'localAcceptance': result['localAcceptance']}, ensure_ascii=False))
