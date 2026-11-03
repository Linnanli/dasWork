from pathlib import Path
import hashlib
import json
import re
import subprocess
import urllib.parse
import xml.etree.ElementTree as ET

r = Path('/Users/nallylin/Documents/code/dasCowork')
o = r / 'management/testing/results/litellm-mig09-day-boundary-20261102-evidence'
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
def save(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
def command(args, cwd=r):
    return subprocess.check_output(args, cwd=cwd)

metas = [json.loads((o / f'browser-round{i}-meta.json').read_text()) for i in [1, 2, 3, 4, 5, 6, 7, 8]]
assert all(m['state'] == 'FINISHED' for m in metas)
assert [m['exitCode'] for m in metas] == [1, 1, 1, 1, 1, 1, 1, 1]
rounds = []
for i, meta in enumerate(metas, 1):
    cases = ET.parse(o / f'browser-round{i}-junit.xml').getroot().findall('.//testcase')
    assert len(cases) == 1
    failed = any(c.find(k) is not None for c in cases for k in ['failure', 'error'])
    assert failed
    rounds.append({'round': i, 'metadata': meta, 'caseCount': 1, 'passed': int(not failed), 'failed': int(failed)})

proof_path = next((o / 'browser-round8').rglob('actual-native-daily-writer-proof.json'))
proof = json.loads(proof_path.read_text())
cycle_path = next((o / 'browser-round8').rglob('actual-native-budget-cycle-proof.json'))
cycle = json.loads(cycle_path.read_text())
main_path = next((o / 'browser-round8').rglob('native-session-chain-proof.json'))
main = json.loads(main_path.read_text())
assert not proof['accepted'] and cycle['accepted'] and main['positiveInferenceAccepted']
assert len(proof['checkpoints']) == 2
assert main['sessionKey'] == {'count': 1, 'duration': 86400}
assert main['desktopClockScope'] == 'MAIN_DATE_NOW_ONLY_TEST_INPUT'
assert not proof['formalAcceptance'] and not proof['naturalCalendarWait']
assert all(proof[k] == 0 for k in ['paidSupplierCalls', 'spendRowsInsertedByTest', 'dailyRowsInsertedByTest', 'countersWrittenByTest'])
assert len(proof['beforeNewRequest']['logs']) == 2 and len(proof['afterNewRequest']['logs']) == 3
assert proof['beforeNewRequest']['keys'] == proof['afterNewRequest']['keys'] == cycle['initial']['keys']
assert proof['overview']['nativeReference']['state'] == 'UNKNOWN'
fifth = json.loads(next((o / 'browser-round5').rglob('actual-native-daily-writer-proof.json')).read_text())
assert not fifth['accepted'] and len(fifth['checkpoints']) == 2
assert fifth['overview']['nativeReference']['state'] == 'UNKNOWN'
for kind in ['organization', 'department']:
    v = proof['nativeApi'][kind]
    assert v['status'] == 200 and v['metadata']['total_api_requests'] == 3
    assert v['metadata']['total_spend_decimal_scale'] > 18 if kind == 'organization' else v['metadata']['total_spend_decimal_scale'] <= 18
    assert len(v['results']) == 1 and v['results'][0]['onlyExpectedEntity']
    assert v['results'][0]['metrics']['spend_decimal_scale'] > 18 if kind == 'organization' else v['results'][0]['metrics']['spend_decimal_scale'] <= 18
assert 'logs' not in proof
assert proof['department']['state'] == 'OBSERVED'
assert proof['readSession'] == 'FRESH_WEB_LOGIN_AFTER_CONTROLLED_CLOCK_TRANSITION'
first = json.loads(next((o / 'browser-round1').rglob('actual-native-budget-cycle-proof.json')).read_text())
assert not first['accepted'] and len(first['checkpoints']) == 4
assert len(first['afterLateWriter']['logs']) == 2
assert not list((o / 'browser-round1').rglob('actual-native-daily-writer-proof.json'))
assert not list((o / 'browser-round2').rglob('actual-native-daily-writer-proof.json'))
third = json.loads(next((o / 'browser-round3').rglob('actual-native-budget-cycle-proof.json')).read_text())
assert not third['accepted'] and len(third['checkpoints']) == 1
assert not list((o / 'browser-round3').rglob('actual-native-daily-writer-proof.json'))
failure_line = next(line.strip() for line in (o / 'browser-round4.log').read_text().splitlines() if line.strip().startswith('Error: {'))
fourth_failure = json.loads(failure_line[len('Error: '):])
assert fourth_failure['phase'] == 'AFTER' and fourth_failure['failureCheckpoint'] == 'WALL_CLOCK_PHASE'
assert fourth_failure['clockObservation']['distanceSeconds'] < 0
assert not list((o / 'browser-round4').rglob('actual-native-daily-writer-proof.json'))
save(o / 'round4-reset-failure-extract.json', {'sourceLog': str((o / 'browser-round4.log').relative_to(r)), 'sourceSha256': sha(o / 'browser-round4.log'), 'failure': fourth_failure})
static = {str(i): json.loads((o / f'static-round{i}.json').read_text()) for i in [1, 2, 3, 4, 5, 6, 7, 8]}
assert all(x['exitCode'] == 0 for values in static.values() for x in values)

seal = json.loads((o / 'seal-before-browser-round8.json').read_text())
seal_check = {}
for category in ['sources', 'artifacts']:
    bad = [p for p, h in seal[category].items() if not (r / p).is_file() or sha(r / p) != h]
    assert not bad, bad
    seal_check[category] = {'count': len(seal[category]), 'changedOrMissing': bad}
assert seal_check['sources']['count'] == 60 and seal_check['artifacts']['count'] == 564
archives = []
for i in [1, 2, 3, 4, 5, 6, 7, 8]:
    old = json.loads((o / f'seal-before-browser-round{i}.json').read_text())
    assert old['artifacts'] == seal['artifacts']
    bad = [p for p, h in old['sources'].items() if not (o / 'sources' / f'round{i}' / p).is_file() or sha(o / 'sources' / f'round{i}' / p) != h]
    assert not bad, bad
    archives.append({'round': i, 'sourceCount': len(old['sources']), 'changedOrMissing': bad, 'artifactSealUnchanged': True})
save(o / 'final-seal-verification.json', seal_check)
save(o / 'round-source-archives-verification.json', archives)
jar = json.loads((o / 'usage-jar-class-verification.json').read_text())
assert sha(r / jar['jar']) == jar['jarSha256']

def states(raw):
    return {v['ID']: {k: v[k] for k in ['Names', 'Image', 'State']} for v in map(json.loads, raw.splitlines())}
baseline = states((o / 'docker-before.jsonl').read_text())
assert len(baseline) == 28 and sum(v['State'] == 'running' for v in baseline.values()) == 8
docker = []
for i in [1, 2, 3, 4, 5, 6, 7, 8]:
    data = json.loads((o / f'round{i}-docker-preservation-check.json').read_text())
    assert data['beforeCount'] == data['afterCount'] == 28 and data['baselineIdentityImageAndStateUnchanged']
    assert not any(data['ownedResourcesRemaining'].values())
    assert states((o / f'round{i}-docker-before.jsonl').read_text()) == baseline == states((o / f'round{i}-docker-after.jsonl').read_text())
    docker.append({'round': i, **data})
final = command(['docker', 'ps', '-a', '--format', '{{json .}}']).decode()
(o / 'docker-final.jsonl').write_text(final)
assert states(final) == baseline
resources = {}
for label in ['2da41102', '3da41102', '4da41102', '5da41102', '6da41102', '7da41102', '8da41102', '9da41102', 'bda41102', 'cda41102']:
    resources[label] = {}
    for kind, args in [('containers', ['ps', '-a']), ('networks', ['network', 'ls']), ('volumes', ['volume', 'ls'])]:
        values = command(['docker', *args, '--filter', 'label=com.daswork.test-run=' + label, '--format', '{{.Name}}' if kind == 'volumes' else '{{.ID}}']).decode().splitlines()
        assert not values, (label, kind, values)
        resources[label][kind] = values
assert json.loads((o / 'native-daily-route-probe.json').read_text())['dockerPreserved']
assert json.loads((o / 'private-statistics-docker-preservation.json').read_text())['originalIdentityImageStateUnchanged']
save(o / 'docker-all-rounds-preservation-check.json', {'baselineCount': 28, 'runningBefore': 8, 'initialAndFinalIdentityImageAndStateUnchanged': True, 'rounds': docker, 'ownedResourcesRemaining': resources})

source_changes = {
    'management/frontend/tests/fixtures/native-calendar-clock.ts',
    'management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-budget-cycle-clock.py',
    'management/frontend/tests/fixtures/native-management.ts',
    'management/frontend/tests/fixtures/native-budget-cycle.ts',
    'management/frontend/tests/fixtures/native-daily-writer.ts',
    'management/frontend/tests/e2e/desktop-native-session.spec.ts',
    'management/litellm-runtime/native-policy-v1/daswork_native_policy/process.py',
    'management/litellm-runtime/native-policy-v1/tests/test_process.py'}
doc_names = [
    'docs/specs/litellm-mig09-day-boundary-development-20261102.md',
    'docs/specs/litellm-native-current-scope.md',
    'docs/specs/litellm-a04-implementation-plan.md',
    'management/testing/README.md']
result = r / 'management/testing/results/litellm-mig09-day-boundary-20261102.json'
prefix = str(o.relative_to(r)) + '/'
before = json.loads((o / 'worktree-before.json').read_text())
original_sources = json.loads((o / 'production-before/sha256.json').read_text())
for path, digest in original_sources.items():
    assert before['files'][path] == digest
    assert sha(o / 'production-before' / path) == digest
image = json.loads((o / 'private-statistics-image.json').read_text())
image_check = {}
for kind, tag, expected in [('original', image['baseTag'], image['baseImageId']), ('new', image['tag'], image['imageId'])]:
    actual = command(['docker', 'image', 'inspect', '--format', '{{.Id}}', tag]).decode().strip()
    assert actual == expected, (kind, actual, expected)
    image_check[kind] = {'tag': tag, 'imageId': actual, 'matchesSealedImage': True}
assert sha(r / 'management/litellm-runtime/native-policy-v1/daswork_native_policy/process.py') == image['productionProcessSha256']
save(o / 'final-native-image-verification.json', image_check)
ingress_commands = json.loads((o / 'private-statistics-commands.json').read_text())
assert [v['exitCode'] for v in ingress_commands] == [1, 0, 0]
assert '401 != 404' in (o / 'private-statistics-original-regression.log').read_text()
assert 'Ran 35 tests' in (o / 'private-statistics-process-tests.log').read_text()
assert (o / 'private-statistics-process-tests.log').read_text().rstrip().endswith('OK')
missing = [p for p in before['files'] if not (r / p).is_file()]
changed = [p for p, h in before['files'].items() if (r / p).is_file() and sha(r / p) != h]
unexpected = sorted(set(changed) - source_changes - set(doc_names))
assert not missing and not unexpected, (missing, unexpected)
staged = hashlib.sha256(command(['git', 'diff', '--cached', '--binary'])).hexdigest()
assert staged == before['stagedDiffSha256']
branch = command(['git', 'branch', '--show-current']).decode().strip()
assert branch == before['branch']
assert Path('/tmp/litellm-log-deployments-7lxe9y8a/index-entries-before.bin').read_bytes() == command(['git', 'ls-files', '--stage', '-z'])
current = set(command(['git', 'ls-files', '-co', '--exclude-standard', '-z']).decode().split('\0')) - {''}
new_files = sorted(p for p in current - set(before['files']) if (r / p).is_file())
unexpected_new = [p for p in new_files if p not in source_changes and p not in doc_names and p != str(result.relative_to(r)) and not p.startswith(prefix)]
assert not unexpected_new, unexpected_new
save(o / 'worktree-preservation-check.json', {'baselineFiles': len(before['files']), 'branch': branch, 'branchUnchanged': True, 'missing': missing, 'changedWithinScope': changed, 'unexpectedChanges': unexpected, 'unexpectedNewFiles': unexpected_new, 'newFilesOutsideEvidence': [p for p in new_files if not p.startswith(prefix)], 'stagedDiffUnchanged': True, 'indexEntriesUnchanged': True})
(o / 'final-git-status.z').write_bytes(command(['git', 'status', '--porcelain=v1', '-z', '--untracked-files=all']))
protected = {}
for label, predicate in [('sql', lambda p: p.endswith('.sql')), ('appServerRegularFiles', lambda p: p.startswith('codex/codex-rs/app-server/')), ('priorResults', lambda p: p.startswith('management/testing/results/') and not p.startswith(prefix))]:
    paths = [p for p in before['files'] if predicate(p)]
    bad = [p for p in paths if p in missing or p in changed]
    assert not bad
    protected[label] = {'count': len(paths), 'changedOrMissing': bad}
save(o / 'protected-files-check.json', protected)
gitlink = command(['git', 'ls-files', '--stage', '--', 'codex']).decode().strip()
head = command(['git', 'rev-parse', 'HEAD'], r / 'codex').decode().strip()
app_status = command(['git', 'status', '--porcelain=v1', '--untracked-files=all', '--', 'codex-rs/app-server/'], r / 'codex').decode()
assert gitlink.startswith('160000 ') and gitlink.split()[1] == head and not app_status
save(o / 'app-server-gitlink-check.json', {'rootIndexEntry': gitlink, 'submoduleHead': head, 'headMatchesUnchangedIndex': True, 'appServerStatus': app_status, 'explanation': 'Root tracks codex as a gitlink; protected-file count zero is not a source-file audit. Index unchanged, submodule HEAD matches it, and protected path has no local changes.'})

prior = []
for name in ['log-deployments-20261101', 'person-logs-20261102', 'log-writer-20261102', 'budget-recovery-20261102', 'budget-cycle-20261102', 'calendar-20261102']:
    report = r / ('management/testing/results/litellm-mig09-' + name + '.json')
    entries = json.loads(report.read_text())['artifacts']
    bad = [a['path'] for a in entries if not (r / a['path']).is_file() or sha(r / a['path']) != a['sha256']]
    assert not bad, bad
    prior.append({'report': str(report.relative_to(r)), 'artifactCount': len(entries), 'changedOrMissing': bad})
assert sum(v['artifactCount'] for v in prior) == 672
save(o / 'prior-artifact-preservation-check.json', prior)

report = {
    'evidenceDate': '20261102',
    'scope': 'Actual Desktop/app-server daily writer and scoped native API date and decimal observations under isolated running server clocks; Java daily acceptance failed',
    'stages': {'development': 'NATIVE_INGRESS_FIX_AND_TEST_INCREMENT_DELIVERED', 'localAcceptance': 'NOT_PASSED_NATIVE_DAILY_READ_DECIMAL_INCOMPATIBILITY', 'formalAcceptance': 'NOT_EXECUTED'},
    'productionChangesThisIncrement': True, 'productionScope': 'Existing private management ingress forwards three exact existing Java daily/CSV GET paths with master authentication and native authorization retained', 'realCalendarRollover': False,
    'clockScope': 'SIX_SERVER_CONTAINERS_AND_TEST_MAIN_DATE_NOW_ONLY', 'clockMode': 'RUNNING_RELATIVE_OFFSET',
    'static': static, 'browserRounds': rounds, 'nativeIngressCommands': json.loads((o / 'private-statistics-commands.json').read_text()), 'nativeIngressImage': json.loads((o / 'private-statistics-image.json').read_text()), 'routeProbe': json.loads((o / 'native-daily-route-probe.json').read_text()),
    'failedRoundClassifications': [
        {'round': 1, 'classification': 'ORIGINAL_OPERATION_PROGRESS_PANEL_NOT_OPEN', 'observation': 'Original operation API reached SUCCEEDED and UI control showed matching ACK/read, but exact success label absent while progress panel closed. Daily helper never ran. Remount cause remains an inference.', 'correction': 'Use existing query-only progress UI and assert original ID; no production change.'},
        {'round': 2, 'classification': 'ENTERPRISE_FIXTURE_DEFAULT_TIMEOUT', 'observation': '90second fixture setup timeout before body or business checkpoints. Cleanup interrupted reset SQL; this is not proof of an independent database crash.', 'correction': 'Move existing scenario timeout to file-level Playwright configuration covering fixture setup.'},
        {'round': 3, 'classification': 'RESET_AFTER_RUNTIME_ERROR_CAUSE_UNRESOLVED', 'observation': 'Initial request and BEFORE registered reset passed. AFTER raised RuntimeError without retained checkpoint or clock values; later failures/passes cannot establish this round cause.', 'correction': 'Add safe test-only checkpoints and clock fields; production reset algorithm unchanged.'},
        {'round': 4, 'classification': 'LIVE_NATIVE_CLOCK_PHASE_NOT_PROPAGATED', 'failure': fourth_failure, 'observation': 'AFTER guard observed before-boundary time; this tick did not invoke native reset.', 'correction': 'Bounded5real-second readiness wait within unchanged phase guard; registered native reset invoked once only after readiness.'},
        {'round': 5, 'classification': 'JAVA_OVERVIEW_UNKNOWN_AFTER_ACTUAL_DAILY_WRITES', 'observation': 'Actual3requests and Organization/Tag/User daily rows passed. Java overview source UNKNOWN. Native API response not retained in this round; do not infer its exact payload from round6.'},
        {'round': 6, 'classification': 'PRIVATE_NATIVE_DAILY_OBSERVER_HTTP404', 'observation': 'Actual3requests and3daily kinds passed. Added observer raisedHTTP404 before returning the combined organization/Tag result; endpoint not separately retained and Java overview not reached. No actual API amount captured in this round.'},
        {'round': 7, 'classification': 'PUBLIC_JAVA_OVERVIEW_HTTP401_AFTER_NATIVE_API200', 'observation': 'Actual3requests and3daily kinds passed; new native ingress forwards organization/Tag APIs200. Organization spend scale21, Tag scale7. Public Java overviewHTTP401, no overview body or Java decimal rejection captured. Old token cause not fully pinned; clock transition and client header are test preconditions.', 'correction': 'Use existing public fresh Web login after controlled clock transition and standard enterprise-web client header; do not extend original Web/Desktop/Key lifetime.'},
        {'round': 8, 'classification': 'ORGANIZATION_NATIVE_FLOAT_REJECTED_BY_JAVA_18_SCALE_GUARD', 'observation': 'Fresh authorized public Java read returns200 with organization referenceUNKNOWN; native organizationAPI200 has scale21. Native TagAPI200 has scale7 and Java departmentOBSERVED. All facts from round8 only; log and UI comparison not reached.'}],
    'proof': str(proof_path.relative_to(r)), 'facts': proof, 'cycleProof': str(cycle_path.relative_to(r)), 'sessionProof': str(main_path.relative_to(r)),
    'decision': {'state': 'AWAITING_USER_CONFIRMATION_BEFORE_RELATED_PRODUCTION_FIX', 'proposal': 'Adapt read-only native raw spend decimals to preserve floating-point source representation without rounding/repricing/currency conversion; preserve integer, authorization, paging and payload bounds. Budget input and write precision unchanged. No production fix implemented.'},
    'boundaries': [
        'All8browser rounds failed independently; there is no daily-Java-log-UI same-run acceptance. Round8native API observations are not added to earlier rounds.',
        'Three actual Desktop/app-server requests per reached daily helper; synthetic upstream/prices, mock enterprise license, zero paid supplier calls and zero test SQL daily/spend/counter writes.',
        'Selected UTC fixed-image writer puts actual3requests on same native start date despite last request starting after Shanghai midnight. Logs/Java/page comparison did not complete; no UI2/1 acceptance claim.',
        'No qualification of CNY, complete writer branches, reliable personnel historical permissions, Shanghai aggregate completeness or natural calendar waiting.',
        'Only reset job paused across jump; manually invoked registered native job, no automatic scheduler/lease/multi-instance or native shared Redis acceptance.',
        'Sixowned server container running wall-clock offsets plus test Main Date.now; Renderer/host/Rust app-server clocks unchanged.',
        'Original86400second Key identity/fingerprint/expiry preserved where observed; no renewal, absolute expiry patch or replacement.',
        'Existing diagnostic mapping pin reused solely in owned daily fixture; no diagnostic request or formal isolation claim.',
        'Round4guard failure is confirmed; round3cause remains unresolved. Passing later immediate readiness checks did not exercise5second timeout or delayed readiness branches.',
        'All prior evidence, failed rounds, immutable source archives and reused Java/frontend/Desktop build hashes retained. One production native ingress file changed and one regression test added; no applied SQL or Java production change.'],
    'preservation': {'seal': 'final-seal-verification.json', 'sourceArchives': 'round-source-archives-verification.json', 'worktree': 'worktree-preservation-check.json', 'protected': 'protected-files-check.json', 'appServer': 'app-server-gitlink-check.json', 'docker': 'docker-all-rounds-preservation-check.json', 'priorArtifacts': 'prior-artifact-preservation-check.json', 'jarClasses': 'usage-jar-class-verification.json', 'nativeImages': 'final-native-image-verification.json', 'productionBeforeMatchesWorktreeBaseline': True},
    'evidenceRoot': str(o.relative_to(r))}
assert not result.exists()
save(result, report)

links = []; broken = []
docs = [r / p for p in doc_names]
for doc in docs:
    content = doc.read_text()
    for match in re.finditer(r'\[[^\]\n]*\]\(', content):
        start = match.end(); pos = start; depth = 1
        while pos < len(content) and depth:
            if content[pos] == '(':
                depth += 1
            elif content[pos] == ')':
                depth -= 1
            pos += 1
        if depth:
            continue
        target = content[start:pos-1].strip()
        target = target[1:target.index('>')] if target.startswith('<') else target.split(' "', 1)[0]
        if re.match(r'[a-z][a-z0-9+.-]*:', target) or target.startswith('#'):
            continue
        name = re.sub(r':\d+(?::\d+)?$', '', urllib.parse.unquote(target.split('#')[0]))
        entry = {'document': str(doc.relative_to(r)), 'target': target}
        links.append(entry)
        if not (doc.parent / name).resolve().exists():
            broken.append(entry)
diff = subprocess.run(['git', 'diff', '--check', '--', *doc_names, *source_changes], cwd=r, capture_output=True, text=True)
trailing = [str(p.relative_to(r)) + ':' + str(n) for p in [*docs, *(r / s for s in source_changes)] for n, line in enumerate(p.read_text().splitlines(), 1) if line.rstrip() != line]
doc_check = {'documents': len(docs), 'localTargetsChecked': len(links), 'missingTargets': broken, 'diffCheckExitCode': diff.returncode, 'diffCheckOutput': diff.stdout + diff.stderr, 'trailingWhitespace': trailing}
save(o / 'final-document-check.json', doc_check)
assert not broken and not trailing and diff.returncode == 0, doc_check
report['artifacts'] = [{'path': str(p.relative_to(r)), 'sha256': sha(p), 'bytes': p.stat().st_size} for p in sorted(o.rglob('*')) if p.is_file()]
save(result, report)
for entry in report['artifacts']:
    assert sha(r / entry['path']) == entry['sha256']
print(json.dumps({'localAccepted': False, 'closureChecksPassed': True, 'artifacts': len(report['artifacts']), 'seal': seal_check, 'baseline': len(before['files']), 'priorArtifacts': 672, 'protected': protected, 'documents': doc_check, 'docker': {'original':28, 'running':8, 'ownedResourcesRemaining':resources}}, ensure_ascii=False))
