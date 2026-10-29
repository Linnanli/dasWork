"""Summarize immutable local runs without changing their results or raw evidence."""
import datetime
import hashlib
import json
from pathlib import Path
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parent
repo = root.parents[3]
def production_input(name):
    return (name.startswith('desktop-app/src/') and not any(part in name for part in ['.test.', '__tests__', '/test/'])) or name.startswith('management/backend/ruoyi-admin/src/main/') or name.startswith('management/database/') or name.startswith('deployments/ai-gateway-validation/policy/')

current_hashes = {
    str(path.relative_to(repo)): hashlib.sha256(path.read_bytes()).hexdigest()
    for folder in ['desktop-app/src', 'management/backend/ruoyi-admin/src/main', 'management/database', 'deployments/ai-gateway-validation/policy']
    for path in (repo / folder).rglob('*')
    if path.is_file() and production_input(str(path.relative_to(repo))) and path.name != '.DS_Store' and '__pycache__' not in path.parts and path.suffix != '.pyc'
}
entries = []
for path in sorted(root.glob('entry-*/run.json')):
    run = json.loads(path.read_text())
    if 'finishedAt' not in run:
        entries.append({'run': str(path.relative_to(root)), 'status': 'RUNNING',
                        'entry': next(arg.split('=', 1)[1] for arg in run['command'] if arg.startswith('-Ddaswork.native.desktop-diagnostic-entry='))})
        continue
    node_path = path.parent / 'native-diagnostic-workbench-employee-chat-node.json'
    node = json.loads(node_path.read_text()) if node_path.exists() else {}
    java_path = path.parent / 'native-diagnostic-workbench-employee.json'
    java = json.loads(java_path.read_text()).get('actualEmployee', {}) if java_path.exists() else {}
    totals = dict.fromkeys(['tests', 'failures', 'errors', 'skipped'], 0)
    for junit in path.parent.glob('target-reports/TEST-*.xml'):
        suite = ET.parse(junit).getroot()
        for key in totals:
            totals[key] += int(suite.attrib.get(key, '0'))
    unchanged_resources = set(run['containersBefore']) == set(run['containersAfter'])
    frozen_production = {name: digest for name, digest in run['inputHashes'].items() if production_input(name)}
    changed_production = sorted(name for name in frozen_production.keys() | current_hashes.keys() if frozen_production.get(name) != current_hashes.get(name))
    changed_build = sorted(name for name, digest in run['inputHashes'].items()
                           if name.startswith('desktop-app/out/') and
                           (not (repo / name).is_file() or hashlib.sha256((repo / name).read_bytes()).hexdigest() != digest))
    entries.append({
        'run': str(path.relative_to(root)),
        'entry': next(arg.split('=', 1)[1] for arg in run['command'] if arg.startswith('-Ddaswork.native.desktop-diagnostic-entry=')),
        'status': 'PASSED' if run['exitCode'] == 0 else 'FAILED',
        'exitCode': run['exitCode'],
        'startedAt': run['startedAt'],
        'finishedAt': run['finishedAt'],
        'junit': totals,
        'changedInputs': run['changedInputs'],
        'productionDifferencesFromCurrent': changed_production,
        'desktopBuildDifferencesFromCurrent': changed_build,
        'preExistingContainersPreservedAndOwnedContainersRemoved': unchanged_resources,
        'resourcesClosed': node.get('resourcesClosed'),
        'completedGenerations': node.get('completedTurns'),
        'checks': node.get('checks', []),
        'verifierFailures': node.get('failures', []),
        'stats': node.get('stats', node.get('diagnostic', {}).get('stats')),
        'consumedCalls': java.get('consumedCalls'),
        'taskCounters': java.get('taskCounters'),
        'requestAdmissionProfile': java.get('requestAdmissionProfile'),
        'authenticationFailureTerminatedAndCleanedBeforeManualFallback': java.get('authenticationFailureTerminatedAndCleanedBeforeManualFallback'),
        'longToolCrossedOriginalNativeExpiry': java.get('longToolCrossedOriginalNativeExpiry'),
        'continuousCollectorRequired': run['continuousCollectorRequired'],
        'paidProviderCalls': run['paidProviderCalls'],
    })

required_entries = ['tools', 'auto-compact', 'goal', 'goal-existing', 'skills', 'plugins', 'long-tool', 'concurrent',
                    'active-restart', 'queued-follow-up', 'steer', 'authentication-failure', 'server-logout']
coverage = {}
for name in required_entries:
    candidates = [item for item in entries if item.get('entry') == name and item['status'] == 'PASSED'
                  and not item['changedInputs'] and not item['productionDifferencesFromCurrent']
                  and not item['desktopBuildDifferencesFromCurrent']
                  and item['junit'] == {'tests': 11, 'failures': 0, 'errors': 0, 'skipped': 0}
                  and item['resourcesClosed'] is True and item['preExistingContainersPreservedAndOwnedContainersRemoved']]
    latest = max(candidates, key=lambda item: item['finishedAt']) if candidates else None
    coverage[name] = {'status': 'PASSED' if latest else 'PENDING', 'run': latest['run'] if latest else None}

java_runs = []
for path in sorted(root.glob('java-final-attempt*/run.json')):
    run = json.loads(path.read_text())
    immediate_resources_closed = set(run.get('containersBefore', [])) == set(run.get('containersAfter', ['RUNNING']))
    restoration_path = path.parent / 'resource-restoration.json'
    restoration = json.loads(restoration_path.read_text()) if restoration_path.exists() else None
    delayed_resources_closed = bool(restoration and 'finishedAt' in run
        and restoration['runSha256'] == hashlib.sha256(path.read_bytes()).hexdigest()
        and restoration['observedAt'] > run['finishedAt']
        and set(restoration['currentContainers']) == set(run['containersBefore']))
    suites = []
    for junit in sorted(path.parent.glob('target-reports/TEST-*.xml')):
        suite = ET.parse(junit).getroot()
        suites.append({'name': suite.attrib['name'], **{key: int(suite.attrib.get(key, '0'))
                       for key in ['tests', 'failures', 'errors', 'skipped']}})
    java_runs.append({'run': str(path.relative_to(root)), 'status': 'RUNNING' if 'finishedAt' not in run else
                      ('PASSED' if run['exitCode'] == 0 else 'FAILED'), 'suites': suites,
                      'resourcesClosed': immediate_resources_closed or delayed_resources_closed,
                      'immediateResourcesClosed': immediate_resources_closed,
                      'delayedResourceRestoration': str(restoration_path.relative_to(root)) if delayed_resources_closed else None,
                      'paidProviderCalls': run['paidProviderCalls']})
required_java_suites = {'DesktopGenerationClosureProofTest', 'NativeModelPermissionSyncWorkerTest',
                        'NativeCredentialCleanupWorkerTest', 'NativeExecutionCredentialIT',
                        'NativeModelManagedConfigurationSourceIT', 'NativeModelQualificationCostSourceIT',
                        'NativeTurnActivationIT'}
java_passed = any(item['status'] == 'PASSED' and item['resourcesClosed']
                  and required_java_suites <= {suite['name'].rsplit('.', 1)[-1] for suite in item['suites']}
                  and all(suite['tests'] > suite['skipped'] and suite['failures'] == 0 and suite['errors'] == 0
                          for suite in item['suites']) for item in java_runs)
migrations = json.loads((root / 'migrations-v045-v047/report.json').read_text())
local_complete = all(item['status'] == 'PASSED' for item in coverage.values()) and java_passed and migrations['status'] == 'PASSED'
reused_evidence = []
for name in ['litellm-native-permission-sync-cache-20261025.json',
             'litellm-native-permission-process-read-20261025.json',
             'litellm-native-permission-employee-cleanup-20261025.json',
             'litellm-native-permission-authenticated-wait-20261025.json',
             'litellm-pf-performance-progress-20261026.json',
             'litellm-git-commit-message-20261027.json']:
    path = root.parent / name
    reused_evidence.append({'path': str(path.relative_to(repo)),
                            'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
                            'scope': 'Original dated scope only; native primitives/PF/L11 are not rerun or expanded'})
manifest = {
    'generatedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(),
    'scope': 'K01-K04/H01-H04 local isolated development and acceptance; explicit login, supplier and CNY fixtures',
    'status': 'LOCAL_SCOPE_COMPLETE_EXTERNAL_CONDITIONS_OPEN' if local_complete else 'IN_PROGRESS',
    'entries': entries,
    'requiredEntryCoverage': coverage,
    'finalAffectedJavaChecks': java_runs,
    'requiredJavaSuites': sorted(required_java_suites),
    'currentProductionInputDigest': hashlib.sha256(json.dumps(current_hashes, sort_keys=True).encode()).hexdigest(),
    'currentProductionInputCount': len(current_hashes),
    'migrations': 'migrations-v045-v047/report.json',
    'reusedEvidence': reused_evidence,
    'retainedLimitations': [
        'Silent MCP progress notifications did not reach desktop activity; two-minute inactivity protection remains unchanged',
        'Logout invalidates the session and stops local native execution; immediate physical Key deletion was not established',
        'Later ordinary-generation Keys in the long-tool entry followed normal lifecycle and were cleaned by the explicit test fallback',
        'Original two-second admission failures remain preserved; no stable-load latency or capacity claim',
        'Known-runtime/quiesce regression uses real PG and explicit accepted-journal prerequisites; original native restart/cache primitives are reused',
    ],
    'desktopBaseline': {
        'vitest': {'passedFiles': 321, 'skippedFiles': 3, 'passedTests': 3801, 'skippedTests': 3, 'log': 'desktop-vitest-attempt3.log'},
        'lint': {'errors': 0, 'existingWarnings': 580, 'log': 'desktop-lint-final.log'},
        'typecheck': {'node': 'PASSED', 'web': 'PASSED', 'log': 'desktop-typecheck-final.log'},
        'nodeContracts': {'release': 44, 'reference': 10, 'codexVerifiers': 35, 'lastCommandLog': 'desktop-contracts-attempt1.log'},
        'nativeProtocol': {'status': 'PASSED', 'log': 'protocol-contract-final.log'},
        'runtimeBoundaries': {'status': 'PASSED', 'log': 'runtime-boundaries-final.log'},
    },
    'externalConditionsNotClaimed': ['formal enterprise licence', 'paid supplier CNY evidence', 'complete production budget acceptance', 'independent OS process identity', 'multi-worker/load-balancer deployment'],
    'paidProviderCalls': 0,
    'appServerModified': False,
    'sharedServicesModified': False,
}
(root / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'entries': len(entries), 'passed': sum(item['status'] == 'PASSED' for item in entries)}, indent=2))
