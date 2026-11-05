from pathlib import Path
import hashlib
import json
import re
import subprocess
import sys

root = Path(__file__).resolve().parents[5]
out = root / 'management/testing/results/litellm-native-mcp-tools-20261104-evidence'
scope = out / 'mcp_tools'
number = int(sys.argv[1])
sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
initial = json.loads((out / 'initial-worktree.json').read_text())
declared = [
    'management/frontend/tests/e2e/desktop-native-session.spec.ts',
    'management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-session-chain-upstream.py',
    'docs/specs/litellm-native-current-scope.md',
    'docs/specs/litellm-a04-implementation-plan.md',
    'management/testing/README.md',
]

def save(name, value):
    (out / name).write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n')

missing = [name for name in initial['files'] if not (root / name).is_file()]
changed = [name for name, digest in initial['files'].items()
           if (root / name).is_file() and sha(root / name) != digest]
assert not missing
assert sorted(changed) == sorted(set(declared).intersection(initial['files']))
assert subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip() == initial['head']
assert hashlib.sha256(subprocess.check_output(['git', 'ls-files', '--stage', '-z'], cwd=root)).hexdigest() == initial['stagedEntriesSha256']
save('worktree-preservation-check.json', {
    'initialDirtyAndUntrackedFileCount': len(initial['files']),
    'headUnchanged': True, 'stagedEntriesUnchanged': True,
    'missingInitialFiles': missing, 'changedInitialFiles': changed,
    'allOtherInitialFilesUnchanged': True, 'noResetCleanStageOrCommit': True,
})
seal = json.loads((scope / f'seal-before-native-round{number}.json').read_text())
differences = {kind: [name for name, digest in seal[kind].items()
                     if not (root / name).is_file() or sha(root / name) != digest]
               for kind in ['sources', 'artifacts']}
assert differences == {'sources': [], 'artifacts': []}
save('actual-build-preservation-check.json', {
    'sourceCount': len(seal['sources']), 'artifactCount': len(seal['artifacts']),
    'changed': differences, 'allUnchangedSinceFinalActualRound': True,
    'productionChangesInThisBatch': False,
})
rounds = []
for current in range(1, number + 1):
    stem = f'native-round{current}'
    metadata = json.loads((scope / (stem + '-meta.json')).read_text())
    assert metadata['state'] == 'FINISHED'
    docker = json.loads((scope / (stem + '-docker-preservation-check.json')).read_text())
    assert docker['originalIdsImagesStatesAndPortsUnchanged'] and docker['baselineIdentityImageAndStateUnchanged']
    assert not any(docker['ownedResourcesRemaining'].values())
    proof_path = next((scope / stem).rglob('native-session-chain-proof.json'))
    proof = json.loads(proof_path.read_text())
    assert proof['appServerProcessesExited'] and not proof['appServerProcessesRemaining']
    assert not proof['mcpProcessCleanup']['processesRemaining']
    original = json.loads((scope / f'seal-before-native-round{current}.json').read_text())
    rounds.append({
        'round': current, 'result': 'PASSED' if metadata['exitCode'] == 0 else 'FAILED',
        'elapsedSeconds': metadata['elapsedSeconds'], 'exitCode': metadata['exitCode'],
        'checkpointCount': len(proof['checkpoints']),
        'sourceCount': len(original['sources']), 'artifactCount': len(original['artifacts']),
        'failure': None if metadata['exitCode'] == 0 else 'MCP management API returned neutral failure after login; exact lower-level cause not captured',
        'metadata': str((scope / (stem + '-meta.json')).relative_to(root)),
        'log': str((scope / (stem + '.log')).relative_to(root)),
        'proof': str(proof_path.relative_to(root)),
        'dockerPreservation': str((scope / (stem + '-docker-preservation-check.json')).relative_to(root)),
    })
assert rounds[-1]['result'] == 'PASSED'
assert proof['positiveInferenceAccepted'] and proof['mcpTools']['accepted']
assert proof['mcpTools']['actualMcpToolExecutions'] == 2
assert proof['mcpTools']['actualSyntheticModelCallIncrement'] == 6
assert proof['mcpTools']['legacyExecutionWrites'] == 0
assert json.loads((scope / f'native-round{number}-runtime-verification-meta.json').read_text())['exitCode'] == 0
assert (out / 'typecheck-round4.exit').read_text().strip() == '0'
assert (out / 'lint-round4.exit').read_text().strip() == '0'
check = subprocess.run(['git', 'diff', '--check', '--', *declared], cwd=root, capture_output=True, text=True)
(out / 'diff-check.log').write_text(check.stdout + check.stderr)
assert check.returncode == 0

report = {
    'date': '2026-11-04',
    'scope': 'MIG-03/12 real enterprise LiteLLM Desktop manual MCP, tool result/error, cold reads and optional outage',
    'developmentDelivery': 'TEST_HARNESS_DELIVERED; reused existing preload/Main/native MCP; no production changes',
    'localAcceptance': f'SELECTED_WHOLE_GROUP_PASSED_IN_ROUND_{number}',
    'formalAcceptance': 'NOT_RUN', 'paidSupplierCalls': 0,
    'explicitSyntheticLicenceUpstreamUsageAndPrice': True,
    'productionComposeProfileTested': False, 'rounds': rounds,
    'checkpoints': proof['checkpoints'], 'mcpTools': proof['mcpTools'],
    'actualToolEvents': [event for client in proof['nativeDesktopDiagnostics'] for event in client['mcpToolEvents']],
    'mcpManagementObservations': [client['mcpManagementEvents'] for client in proof['nativeDesktopDiagnostics']],
    'mcpManagementObservationLimit': 'Existing packet logger emitted requests but no methodless RPC responses; no first-two-round cause established',
    'independentConfigProbes': [json.loads((out / name).read_text()) for name in [
        'catalog-probe.json', 'service-probe.json', 'metadata-probe.json',
        'metadata-shared-probe.json', 'metadata-concurrent-probe.json']],
    'mcpProcessCleanup': proof['mcpProcessCleanup'],
    'inferenceAuthObservations': proof['inferenceAuthObservations'],
    'appServerProcessesExited': proof['appServerProcessesExited'],
    'appServerProcessesRemaining': proof['appServerProcessesRemaining'],
    'authHelperTimeouts': sum(entry.get('classification') == 'COMMAND_TIMEOUT' for entry in proof['nativeAuthObservations']),
    'unresolvedAndNotUpgraded': [
        'production profile gateway-service-id binding pending human decision',
        'budget failed/systemError terminal close receipt pending human decision',
        'managed credential DELETE ingress whitelist pending human decision',
        'enterprise web_search product boundary pending human decision',
        'historical first-chat HTTP 400 exact helper trigger',
        'first two MCP configuration failures exact cause; later pass does not establish a fix',
        'full Desktop baseline remains failed in the previous batch',
        'complete AC-05/CNY/multi-instance/deployment and formal R01-R06',
    ],
    'build': {
        'sourceCount': len(seal['sources']), 'artifactCount': len(seal['artifacts']),
        'runtimeVerification': str((scope / f'runtime-build-verification-native-round{number}.json').relative_to(root)),
        'appServerVersion': proof['appServerVersion'], 'appServerBinarySha256': proof['appServerBinarySha256'],
    },
    'preservation': {
        'initialDirtyAndUntrackedFileCount': len(initial['files']),
        'headUnchanged': True, 'stagedEntriesUnchanged': True, 'allOtherInitialFilesUnchanged': True,
        'originalContainersUnchanged': True, 'ownedDockerResourcesRemaining': 0,
    },
}
machine = root / 'management/testing/results/litellm-native-mcp-tools-20261104.json'
machine.write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n')
documents = [root / name for name in [
    'docs/specs/litellm-native-current-scope.md', 'docs/specs/litellm-a04-implementation-plan.md',
    'management/testing/README.md', 'docs/specs/litellm-mig12-mcp-tools-development-20261104.md',
    'management/testing/results/litellm-native-mcp-tools-20261104-evidence/README.md',
]]
links = []
for document in documents:
    for target in re.findall(r'\]\(([^)]+)\)', document.read_text()):
        if '://' in target or target.startswith('#'):
            continue
        path = (document.parent / target.split('#')[0]).resolve()
        assert path.exists(), (document, target)
        links.append({'document': str(document.relative_to(root)), 'target': target})
save('document-links-check.json', {'count': len(links), 'allTargetsExist': True})
files = [path for path in out.rglob('*') if path.is_file() and path.name != 'evidence-sha256.json']
files.extend([machine, *documents[:-1]])
manifest = {str(path.relative_to(root)): sha(path) for path in sorted(set(files))}
save('evidence-sha256.json', manifest)
assert all(sha(root / name) == digest for name, digest in manifest.items())
print(json.dumps({'rounds': rounds, 'checkpoints': len(proof['checkpoints']),
                  'filesSealed': len(manifest), 'manifestSha256': sha(out / 'evidence-sha256.json')}))
