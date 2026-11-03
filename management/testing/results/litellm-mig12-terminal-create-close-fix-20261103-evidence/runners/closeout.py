from pathlib import Path
import difflib
import hashlib
import json
import re
import shutil
import subprocess
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parents[5]
out = Path(__file__).resolve().parent.parent
result_path = root / 'management/testing/results/litellm-mig12-terminal-create-close-fix-20261103.json'
changed = [
    'desktop-app/src/main/terminal/TerminalSessionManager.ts',
    'desktop-app/src/main/terminal/TerminalSessionManager.test.ts',
    'docs/specs/litellm-mig12-host-tools-development-20261103.md'
]


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read(path):
    return json.loads(path.read_text())


def relative(path):
    return str(path.relative_to(root))


prior = []
for name in ['litellm-mig12-host-tools-20261103', 'litellm-mig12-terminal-identity-fix-20261103']:
    folder = root / ('management/testing/results/' + name + '-evidence')
    manifest = read(folder / 'SHA256SUMS.json')
    assert all(sha(folder / name) == digest for name, digest in manifest['evidence'].items())
    report = 'management/testing/results/' + name + '.json'
    assert sha(root / report) == manifest['external'][report]
    prior.append(dict(result=report, evidenceEntriesVerified=len(manifest['evidence']), unchanged=True))

seal = read(out / 'seal-before-native-round1.json')
source_differences = [name for name, digest in seal['sources'].items() if sha(root / name) != digest]
assert set(source_differences) <= set(changed)
assert all(sha(root / name) == digest for name, digest in seal['artifacts'].items())
before = read(out / 'before-state.json')
assert hashlib.sha256(subprocess.check_output(['git', '-c', 'core.quotePath=false', 'diff', '--cached', '--binary'], cwd=root)).hexdigest() == before['stagedDiffSha256']
assert hashlib.sha256(subprocess.check_output(['git', 'ls-files', '--stage', '-z'], cwd=root)).hexdigest() == seal['stagedEntriesSha256']
for args in [[], ['--cached']]:
    assert not subprocess.check_output(['git', 'diff', *args, '--name-only', '--', 'codex/codex-rs/app-server/'], cwd=root).strip()
subprocess.run(['git', 'diff', '--check', '--', *changed], cwd=root, check=True)

meta = read(out / 'native-round1-meta.json')
assert meta['state'] == 'FINISHED' and meta['exitCode'] == 0
proof_path = next((out / 'native-round1').glob('**/native-session-chain-proof.json'))
proof = read(proof_path)
host = proof['hostTools']
assert host['accepted'] and host['terminalActionExecutionCount'] == 1 and host['legacyExecutionWrites'] == 0
assert host['originalSessionKeyAndBothDeadlinesPreserved']
assert host['noDynamicToolApproval'] and host['originalSnapshotNotRepublishedOnResume']
assert host['normalTerminalUi']['canonicalClientIdentityDistinctFromNativeThread']
assert host['normalTerminalUi']['bothAliasesSelectSameSession']
assert host['attachedResult']['terminalAttached'] and host['detachedResult']['detachedHasNoExtraFields']
assert proof['desktopClientsClosed'] and proof['appServerProcessesExited'] and not proof['appServerProcessesRemaining']
preservation = read(out / 'native-round1-docker-preservation-check.json')
assert preservation['originalIdsImagesStatesAndPortsUnchanged'] and preservation['baselineIdentityImageAndStateUnchanged']
assert all(not values for values in preservation['ownedResourcesRemaining'].values())
assert read(out / 'native-round1-runtime-verification-meta.json')['exitCode'] == 0
runtime = read(out / 'runtime-build-verification-native-round1.json')
assert runtime['jarMatchesSeal'] and runtime['frontendFilesMatchSeal'] and runtime['nativeInstalledSourcesAndMountedFixtureMatch']
suites = list(ET.parse(out / 'native-round1-junit.xml').getroot().iter('testsuite'))
assert sum(int(s.get('tests', '0')) for s in suites) == 1
assert sum(int(s.get('failures', '0')) + int(s.get('errors', '0')) for s in suites) == 0
checks = read(out / 'checks.json')
contracts = read(out / 'contracts.json')
assert all(check['exitCode'] == 0 for check in checks + contracts)
directed = (out / 'terminal-directed-final.log').read_text()
assert re.search(r'Tests\s+64 passed', directed)
full = (out / 'test.log').read_text()
full_tests = re.search(r'Tests\s+(\d+) passed\s*\|\s*(\d+) skipped', full)
full_files = re.search(r'Test Files\s+(\d+) passed\s*\|\s*(\d+) skipped', full)
assert full_tests and full_files
reference = root / 'reference-projects/codex-electron-26.930.31730-beautified/_analysis/semantic-slices/terminal-close-race-20261103/terminal-close-race-evidence.json'
reference_evidence = read(reference)
reference_root = root / 'reference-projects/codex-electron-26.930.31730-beautified'
for item in reference_evidence['files']:
    assert sha(reference_root / item['path']) == item['readableSha256']
    assert sha(reference_root / item['rawPath']) == item['rawSha256']

for name in changed:
    source = root / name
    destination = out / 'final-sources' / name
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, destination)
    patch = ''.join(difflib.unified_diff((out / 'before' / name).read_text().splitlines(True), source.read_text().splitlines(True), fromfile='before/' + name, tofile=name))
    destination = out / 'final-diffs' / (source.name + '.patch')
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(patch)

link_targets = []
document = root / changed[2]
for target in re.findall(r'\]\(([^)]+)\)', document.read_text()):
    if re.match(r'(https?://|codex://|#|mailto:)', target):
        continue
    target = re.sub(r':\d+$', '', target.split('#')[0])
    link_targets.append(document.parent / target)
links = len(link_targets)

report = dict(
    schemaVersion=1, date='2026-11-03',
    scope='Main terminal pending creation cancellation and late backend close race',
    currentConclusion='CREATE_CLOSE_RACE_FIXED_INDEPENDENT_ACTUAL_HOST_TOOLS_PASSED',
    development=dict(status='DELIVERED', changedFiles=changed,
        authority='Existing Main TerminalSessionManager; private pending operation registry before first await',
        publicApiSchemaPreloadClientAndAppServerChanges=0,
        cancellationBeforeTargetResolutionCompletesStartsNoPty=True,
        alreadyStartedBackendMayConstructProcessBeforeLateDisposal=True,
        noAutomaticTerminalCreationRestartOrCommandReplay=True),
    engineering=dict(baseline=checks, contracts=contracts, directedTestsPassed=64,
        fullTestsPassed=int(full_tests.group(1)), fullTestsSkipped=int(full_tests.group(2)),
        fullTestFilesPassed=int(full_files.group(1)), fullTestFilesSkipped=int(full_files.group(2)),
        initialFullTestAttempt=read(out / 'first-host-checks.json'),
        initialFullTestOutcome=dict(passed=3794, failed=3, skipped=3,
            log=relative(out / 'first-host-full-test.log')),
        unchangedFailureFilesIsolatedRerun=read(out / 'unrelated-failures-isolated.json'),
        finalFullTestConcurrency='Vitest --maxWorkers=2; same complete test collection, no exclusions or timeout changes',
        regressionBefore='9 new assertions failed before production changes',
        firstTypecheck='New test omitted list request version; test corrected, affected checks passed',
        sandboxAttempt=read(out / 'sandbox-test-interruption.json')),
    localAcceptance=dict(status='PASSED', tests=1, checkpoints=proof['checkpoints'],
        elapsedSeconds=meta['elapsedSeconds'], proof=relative(proof_path), hostTools=host,
        dockerPreservation=preservation, runtimeBuildVerification=relative(out / 'runtime-build-verification-native-round1.json')),
    referenceEvidence=relative(reference), priorHistory=prior,
    formalAcceptance=dict(status='NOT_RUN', paidSupplierCalls=0,
        limitations=['Synthetic enterprise license, upstream, price and usage',
            'Mouse workspace entry obstruction, Goal, Git race and legacy generic E2E fixture migration outside scope',
            'Full AC-05, real CNY supplier, shared deployment and multi-instance remain open']),
    closure=dict(stagedDiffUnchanged=True, protectedAppServerUnchanged=True,
        sealedArtifactsUnchanged=True, sourceDifferencesSinceSeal=source_differences,
        checkedLocalMarkdownLinks=links, previousEvidenceAndResultsUnchanged=True,
        noCommitResetOrUnrelatedCleanup=True, manifest=relative(out / 'SHA256SUMS.json'))
)
result_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
assert all(path.exists() for path in link_targets)
manifest = dict(schemaVersion=1,
    evidence={str(path.relative_to(out)): sha(path) for path in sorted(out.rglob('*')) if path.is_file() and path.name not in ['SHA256SUMS.json', '.DS_Store']},
    external={name: sha(root / name) for name in [*changed, relative(result_path)]})
(out / 'SHA256SUMS.json').write_text(json.dumps(manifest, indent=2) + '\n')
print(json.dumps(dict(status=report['currentConclusion'], directedTests=64,
    fullTests=report['engineering']['fullTestsPassed'], hostCheckpoints=len(proof['checkpoints']),
    priorEvidenceUnchanged=True, result=relative(result_path)), ensure_ascii=False))
