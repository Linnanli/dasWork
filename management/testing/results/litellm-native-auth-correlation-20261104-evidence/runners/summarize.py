from pathlib import Path
import collections, hashlib, json, subprocess

root = Path(__file__).resolve().parents[5]
out = root/'management/testing/results/litellm-native-auth-correlation-20261104-evidence'
proof_path = next((out/'default/native-round1').rglob('native-session-chain-proof.json'))
proof = json.loads(proof_path.read_text())
meta = json.loads((out/'default/native-round1-meta.json').read_text())
docker = json.loads((out/'default/native-round1-docker-preservation-check.json').read_text())
rows = proof['nativeAuthCorrelation']
failures = [row for row in rows if row['kind'] == 'AUTH_FAILURE']
assert meta['exitCode'] == 0 and len(proof['checkpoints']) == 6
assert len(failures) == 4
assert all(row['phase'] == 'THREAD_START_PENDING' and row['pendingMethods'] == ['thread/start']
           and row['classification'] == 'COMMAND_EXITED' and row['commandExitCode'] == 1 for row in failures)
active_pid = failures[0]['nativePid']
active = [row for row in rows if row['nativePid'] == active_pid]
thread_response = next(row for row in active if row['kind'] == 'RPC_RESPONSE' and row['method'] == 'thread/start')
turn_request = next(row for row in active if row['kind'] == 'RPC_REQUEST' and row['method'] == 'turn/start')
assert max(row['sequence'] for row in failures) < thread_response['sequence'] < turn_request['sequence']
assert any(row['kind'] == 'TURN_COMPLETED' and row['status'] == 'completed' for row in active)
closed = [row for row in rows if row['kind'] == 'CORRELATION_CLOSED']
assert len(closed) == 2 and all(row['discardedLines'] == row['droppedEvents'] == 0 and not row['pendingMethods'] for row in closed)
assert proof['inferenceAuthObservations'] == [{'authorizationPresent': True, 'bearerPresent': True, 'status': 200, 'failureClasses': []}]
assert proof['appServerProcessesExited'] and not proof['appServerProcessesRemaining']
assert docker['originalIdsImagesStatesAndPortsUnchanged'] and all(not values for values in docker['ownedResourcesRemaining'].values())
delayed = json.loads((out/'delayed-install-round2.json').read_text())
assert delayed['status'] == 'PASSED' and delayed['nativeChildrenExited'] and delayed['scratchRemoved']
assert [(row['status'], row['authorizationPresent'], row['originalCredentialMatched']) for row in delayed['exchanges']] == [(400, False, False), (200, True, True)]
delayed_failures = [row for row in delayed['correlation'] if row['kind'] == 'AUTH_FAILURE']
assert len(delayed_failures) == 6 and all(row['phase'] == 'TURN_ACTIVE' for row in delayed_failures)
seal = json.loads((out/'default/seal-before-native-round1.json').read_text())
def sha(path): return hashlib.sha256(path.read_bytes()).hexdigest()
changes = {kind: [key for key, digest in seal[kind].items() if not (root/key).is_file() or sha(root/key) != digest] for kind in ['sources','artifacts']}
assert not any(changes.values())
report = {
    'schemaVersion': 1, 'date': '2026-11-04',
    'developmentDelivery': 'TEST_ONLY_AUTH_PROTOCOL_STAGE_CORRELATION_DELIVERED',
    'localAcceptance': {'desktopRound': 1, 'desktopExitCode': 0, 'desktopElapsedSeconds': meta['elapsedSeconds'],
        'desktopCheckpoints': proof['checkpoints'], 'desktopAuthFailures': 4, 'desktopAuthFailurePhase': 'THREAD_START_PENDING',
        'desktopCorrelationRows': len(rows), 'desktopCorrelationClosedProcesses': len(closed),
        'desktopInferenceStatus': 200, 'delayedInstallRound': 2, 'delayedInstallStatus': 'PASSED',
        'delayedFirstTurnFailures': len(delayed_failures), 'delayedFirstTurnStatus': 400, 'installedOriginalKeyNextTurnStatus': 200,
        'observerTests': {'round': 2, 'passed': 6}, 'testTypecheckExitCode': 0, 'testLintRound2ExitCode': 0,
        'testFormatCheckExitCode': 0},
    'historicalIncident': {'noApiKeyProvenByPriorImageEvidence': True, 'specificHelperTriggerProven': False,
        'rootCauseFixed': False, 'missing': 'Original incident has no helper execution/stage evidence; the controlled timing is not historical proof.'},
    'preservedFailure': {'controlledRound': 1, 'exitCode': 1,
        'reason': 'Overbroad assertion expected helper errors during minimal thread creation; actual errors belonged to the first uninstalled turn.'},
    'productionChanged': False, 'protectedAppServerChanged': False, 'newModelClient': False,
    'strictTls': True, 'paidProviderCalls': 0, 'formalAcceptance': 'NOT_EXECUTED',
    'sourceAndBuild': {'sealedSources': len(seal['sources']), 'sealedArtifacts': len(seal['artifacts']), 'changes': changes},
    'dockerPreservation': docker, 'proof': str(proof_path.relative_to(root)),
    'remaining': ['Original HTTP400 helper trigger lacks historical evidence', 'Managed credential DELETE policy fix awaits user decision',
        'Enterprise web-search scope awaits user decision', 'Native shared-cache/multi-instance and full EB/MF/AC-05 matrices', 'Formal R01-R06 and deployment acceptance']
}
target = root/'management/testing/results/litellm-native-auth-correlation-20261104.json'
assert not target.exists()
target.write_text(json.dumps(report, indent=2, ensure_ascii=False)+'\n')
(out/'validation-summary.json').write_text(json.dumps(report, indent=2, ensure_ascii=False)+'\n')
print(json.dumps({'desktop': 'PASS', 'controlledRound2': 'PASS', 'historicalTriggerProven': False,
                  'sealedSources': len(seal['sources']), 'sealedArtifacts': len(seal['artifacts'])}))
