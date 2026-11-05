from pathlib import Path
from datetime import datetime, timezone
import hashlib
import json

root = Path(__file__).resolve().parents[5]
out = Path(__file__).resolve().parent.parent
def read(name):
    return json.loads((out / name).read_text())
def cohort(prefix, numbers):
    result = []
    for number in numbers:
        name = f'{prefix}-round{number}'
        report = read(name + '.json')
        path = out / (name + '-native-auth-correlation.jsonl')
        rows = [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []
        result.append({'round': number, 'path': str((out / (name + '.json')).relative_to(root)),
            'statusWithinDefinedScriptScope': report['status'], 'failure': report.get('failure'),
            'events': report['events'], 'helperTimeouts': sum(row.get('classification') == 'COMMAND_TIMEOUT' for row in rows),
            'nativeProcessesRemaining': report['nativeProcessesRemaining'], 'openChannelServers': report['openChannelServers']})
    return result
before, after = read('cold-history-round5.json'), read('cold-history-round6.json')
assert before['runnerSha256'] == after['runnerSha256']
assert before['helperSha256'] == after['helperSha256']
assert before['binarySha256'] == after['binarySha256']
sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
current = read('current-build-seal.json')
seal_check = {key: [path for path, digest in current[key].items()
    if not (root / path).is_file() or sha(root / path) != digest] for key in ['sources', 'artifacts']}
assert not any(seal_check.values()), seal_check
report = {
    'generatedAt': datetime.now(timezone.utc).isoformat(),
    'currentConclusion': 'RUNTIME_HELPER_MODE_FIXED_LOCAL_SCOPE_PASSED_FULL_BASELINE_FAILED_AND_BUSINESS_TERMINAL_FIX_PENDING',
    'developmentDelivered': ['Fixed non-secret Electron Node execution mode in nativeCreationLaunch',
        'Initialize correlation with payload-free bounded observation', 'Existing redacted Main diagnostics for MULTI_NATIVE'],
    'businessChangesImplemented': False,
    'pendingBusinessDecision': {
        'state': 'AWAITING_USER_CONFIRMATION', 'rule': 'Accept systemError only for an original verified FAILED native tail without in-flight activity',
        'productionStateMachineChanged': False, 'permissionSource': 'User explicitly requested pausing newly discovered business logic bugs'},
    'formalAcceptance': False, 'paidSupplierCalls': 0, 'strictTls': True,
    'historicalInitialChat400RootCauseProven': False,
    'actualDualNative': {'round': 6, 'label': 'd704c68e', 'state': 'FAILED_BEFORE_PRODUCTION_FIX',
        'elapsedSeconds': 444.06, 'checkpoints': 9, 'initializeSucceededBeforeAuthTimeout': True,
        'peerZeroBudgetRequestExecuted': False, 'budgetRestoreExecuted': False,
        'proof': str((out / 'actual-round6-summary.json').relative_to(root)),
        'dockerPreservation': read('multi_native/native-round6-docker-preservation-check.json')},
    'controlledMainCreation': cohort('main-creation', [1, 2, 3]),
    'controlledColdHistory': cohort('cold-history', [1, 2, 3, 4, 5, 6]),
    'helperModeComparison': read('helper-mode-round1.json'),
    'coldModelComparison': {
        'sameRunnerSha256': before['runnerSha256'], 'sameNativeSha256': before['binarySha256'],
        'sameHelperSha256': before['helperSha256'], 'separateTemporaryIdentityKeyAndCaPerRound': True,
        'before': {'round': 5, 'modelListMs': 12032, 'helperTimeouts': 4},
        'after': {'round': 6, 'modelListMs': 831, 'helperTimeouts': 0},
        'authorizationBoundary': read('cold-model-auth-boundary-check.json')},
    'checks': {
        'observerUnitTests': {'exitCode': 0, 'passed': 7, 'log': 'observer-tests-round2.log'},
        'nativeCreationFile': {'exitCode': 0, 'passed': 98, 'log': 'native-creation-tests-round1.log'},
        'frontendTestTypecheck': {'exitCode': 0, 'log': 'typecheck-round2.log'},
        'scopedFrontendLint': {'exitCode': 0, 'log': 'lint-round1.log'},
        'observerFormat': {'state': 'PASSED'},
        'desktopLint': {'exitCode': 0, 'errors': 0, 'warnings': 564, 'log': 'desktop-lint-round1.log'},
        'desktopTypecheckAndBuild': {'exitCode': 0, 'log': 'desktop-build-round1.log'},
        'fullDesktopTest': {'exitCode': 1, 'passed': 3823, 'failed': 2, 'skipped': 3,
            'filesPassed': 324, 'filesFailed': 2, 'filesSkipped': 3, 'seconds': 438.89,
            'failures': ['reviewFileContent UTF-8 read exceeded 5000ms', 'TaskService cold Stop cleanup receipt not observed within vi.waitFor'],
            'log': 'desktop-test-round1.log'},
        'twoFailedFilesIndependentRetest': {'exitCode': 0, 'passed': 31, 'codeOrTimeoutChanged': False,
            'uniqueOriginalFailureCauseProven': False, 'log': 'desktop-targeted-retest-round1.log'},
        'releaseContractSeparately': {'exitCode': 0, 'passed': 47, 'log': 'release-contract-round1.log'},
        'referenceContractSeparately': {'exitCode': 0, 'passed': 10, 'log': 'reference-contract-round1.log'},
        'codexVerifierContractSeparately': {'exitCode': 0, 'passed': 35, 'log': 'codex-contract-round1.log'},
        'fullBaselineReclassifiedGreen': False},
    'build': {'sealedSources': len(current['sources']), 'sealedArtifacts': len(current['artifacts']),
        'changesSinceCurrentBuildSeal': seal_check, 'seal': str((out / 'current-build-seal.json').relative_to(root))},
    'remaining': ['Original failed/systemError workflow terminal decision', 'Post-fix actual dual-Native whole group',
        'Historical first chat POST /v1/responses 400 exact trigger', 'Shared Redis fault/concurrency and complete EB/MF',
        'Original managed credential DELETE and enterprise web_search decisions', 'Formal acceptance and release gates']
}
path = root / 'management/testing/results/litellm-native-initialize-20261104.json'
assert not path.exists()
path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'machineReport': str(path.relative_to(root)), 'fullBaseline': 'FAILED',
    'controlledModelDiscoveryTimeoutsAfterFix': 0, 'sealedSources': len(current['sources']), 'sealedArtifacts': len(current['artifacts'])}))
