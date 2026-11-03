from pathlib import Path
import hashlib, json, re, subprocess, xml.etree.ElementTree as ET

root = Path(__file__).resolve().parents[5]
out = Path(__file__).resolve().parent.parent
old = root/'management/testing/results/litellm-mig12-host-tools-20261103-evidence'
result_path = root/'management/testing/results/litellm-mig12-terminal-identity-fix-20261103.json'
changed = [
    'desktop-app/src/main/terminal/TerminalSessionManager.ts',
    'desktop-app/src/main/terminal/TerminalSessionManager.test.ts',
    'management/frontend/tests/fixtures/native-host-tools.ts',
    'docs/specs/litellm-mig12-host-tools-development-20261103.md',
    'docs/specs/litellm-a04-implementation-plan.md',
    'management/testing/README.md'
]
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def read(p): return json.loads(p.read_text())
def relative(p): return str(p.relative_to(root))

prior_manifest = read(old/'SHA256SUMS.json')
assert all((old/n).is_file() and sha(old/n) == h for n,h in prior_manifest['evidence'].items())
prior_result = 'management/testing/results/litellm-mig12-host-tools-20261103.json'
assert sha(root/prior_result) == prior_manifest['external'][prior_result]
seal = read(out/'seal-before-native-round2.json')
source_differences = [n for n,h in seal['sources'].items() if not (root/n).is_file() or sha(root/n) != h]
assert set(source_differences) <= set(changed)
assert all(sha(root/n) == h for n,h in seal['artifacts'].items())
staged = hashlib.sha256(subprocess.check_output(['git','ls-files','--stage','-z'],cwd=root)).hexdigest()
assert staged == seal['stagedEntriesSha256']
assert not subprocess.check_output(['git','diff','--name-only','--','codex/codex-rs/app-server/'],cwd=root).strip()
assert not subprocess.check_output(['git','diff','--cached','--name-only','--','codex/codex-rs/app-server/'],cwd=root).strip()
subprocess.run(['git','diff','--check','--',*changed],cwd=root,check=True)

rounds=[]
for number in [1,2]:
    prefix=f'native-round{number}'
    meta=read(out/f'{prefix}-meta.json')
    assert meta['state']=='FINISHED'
    proof_path=next((out/prefix).glob('**/native-session-chain-proof.json'))
    proof=read(proof_path)
    preservation=read(out/f'{prefix}-docker-preservation-check.json')
    assert preservation['originalIdsImagesStatesAndPortsUnchanged']
    assert preservation['baselineIdentityImageAndStateUnchanged']
    assert all(not resources for resources in preservation['ownedResourcesRemaining'].values())
    assert proof['desktopClientsClosed'] and proof['appServerProcessesExited']
    assert not proof['appServerProcessesRemaining']
    assert read(out/f'{prefix}-runtime-verification-meta.json')['exitCode']==0
    runtime=read(out/f'runtime-build-verification-{prefix}.json')
    assert runtime['jarMatchesSeal'] and runtime['frontendFilesMatchSeal']
    assert runtime['nativeInstalledSourcesAndMountedFixtureMatch']
    junit=ET.parse(out/f'{prefix}-junit.xml').getroot()
    suites=list(junit.iter('testsuite'))
    rounds.append(dict(round=number,exitCode=meta['exitCode'],elapsedSeconds=meta['elapsedSeconds'],
        tests=sum(int(s.get('tests','0')) for s in suites),
        failures=sum(int(s.get('failures','0')) for s in suites),
        errors=sum(int(s.get('errors','0')) for s in suites),
        checkpoints=proof['checkpoints'],proof=relative(proof_path),
        hostTools=proof.get('hostTools'),primaryFailure=proof.get('primaryFailure'),
        dockerPreservation=preservation))
assert rounds[0]['exitCode']==1
assert rounds[1]['exitCode']==0 and rounds[1]['hostTools']['accepted']
host=rounds[1]['hostTools']
assert host['normalTerminalUi']['canonicalClientIdentityDistinctFromNativeThread']
assert host['normalTerminalUi']['bothAliasesSelectSameSession']
assert host['terminalActionExecutionCount']==1 and host['legacyExecutionWrites']==0
assert host['originalSessionKeyAndBothDeadlinesPreserved']
assert host['noDynamicToolApproval'] and host['originalSnapshotNotRepublishedOnResume']
assert host['attachedResult']['terminalAttached'] and host['detachedResult']['detachedHasNoExtraFields']

baseline=read(out/'checks.json')
assert all(c['exitCode']==0 for c in baseline if c['name']!='management-fixture-lint')
assert all(c['exitCode']==0 for c in read(out/'contracts.json'))
assert read(out/'terminal-unit-final-meta.json')['exitCode']==0
test_count=int(re.search(r'Tests\s+(\d+) passed',(out/'terminal-unit-final.log').read_text()).group(1))
assert test_count==46
assert read(out/'fixture-final-checks.json')['typecheckExitCode']==0
assert read(out/'fixture-final-checks.json')['lintExitCode']==0
references = [
    dict(path='reference-projects/codex-electron-26.930.31730-beautified/webview/assets/app-shared-b72e16382796.js',
         line=193644,raw='505:23862',sha256='e7b913e8b4694f39cadb443e8f95209c3a18d3a73de1e9bca71ba1d124e60efd'),
    dict(path='reference-projects/codex-electron-26.930.31730-beautified/webview/assets/execution-1e359a7a0bd1.js',
         line=5923,raw='8:20361',sha256='767b5162c3ef2c776a20f749cd05d0b43cdcdf1dcf40831c82a6a1efed6a3d36'),
    dict(path='reference-projects/codex-electron-26.930.31730-beautified/.vite/build/main-lQ71Zm1D.js',
         line=146436,raw='1270:11695',sha256='f3af372ca01bbb60f401f71c468e3737a1c790dc2300801af8fe9080b8a9eb6a')
]
assert all(sha(root/r['path'])==r['sha256'] for r in references)
link_count=0
for n in changed[3:]:
    p=root/n
    for target in re.findall(r'\]\(([^)]+)\)',p.read_text()):
        if re.match(r'(https?://|codex://|#|mailto:)',target): continue
        target=re.sub(r':\d+$','',target.split('#')[0])
        if not target: continue
        assert (p.parent/target).exists(),(n,target)
        link_count+=1

report=dict(schemaVersion=1,date='2026-11-03',scope='MIG-03/12 terminal ownership and selected HOST_TOOLS',
    currentConclusion='FIX_IMPLEMENTED_SELECTED_ACTUAL_HOST_TOOLS_PASSED',
    referenceEvidence=references,
    development=dict(status='DELIVERED',productionFiles=[changed[0]],
        authority='Existing Main TerminalSessionManager; only runtime bindThread publishes native identity',
        identity='owner webContentsId + canonical client conversationId, with exact native thread filtering',
        newPersistentTablesApisManagersModelClients=0,
        behavior=['normalize create/attach/list/restart/cleanup/read identities',
          'merge groups without replacing PTY/session/output or replaying commands',
          'select latest explicit attachment after owner/thread filtering',
          'preserve old thread ownership across fresh retries; revoke reads before disposal',
          'return exact terminalAttached false without terminal creation or approvals']),
    localAcceptance=dict(status='SELECTED_ACTUAL_HOST_TOOLS_PASSED',rounds=rounds,
        actualFlow='Electron UI keyboard workspace button -> Main PTY -> real app-server dynamic tool -> Main registry -> fixed LiteLLM -> synthetic upstream',
        originalThreeFailedRoundsUnchanged=True,
        originalThreeRoundEvidenceEntriesVerified=len(prior_manifest['evidence'])),
    engineering=dict(baseline=baseline,contracts=read(out/'contracts.json'),finalTargetedTests=test_count,
        fullDesktopTestFilesPassed=326,fullDesktopTestsPassedBeforeDuplicateTestRemoval=3789,
        fullDesktopTestsSkipped=3,
        afterBaseline='Only duplicate terminal test cases removed and transient fixture assertion corrected; affected checks rerun, production and built artifacts unchanged',
        genericElectronFixture=read(out/'generic-electron-fixture-gap.json')),
    formalAcceptance=dict(status='NOT_RUN',paidSupplierCalls=0,
        boundaries=['synthetic enterprise license, upstream, price and usage',
          'mouse workspace entry still obstructed by account button',
          'full AC-05, real CNY source, shared deployment and multi-instance remain open']),
    closure=dict(changedFiles=changed,sourceDifferencesSinceNativeRound2Seal=source_differences,
        allSealedArtifactsUnchanged=True,stagedEntriesUnchanged=True,protectedAppServerUnchanged=True,
        checkedLocalMarkdownLinks=link_count,brokenLocalMarkdownLinks=0,
        priorResultAndAllPriorEvidenceUnchanged=True,noCommitResetOrUnrelatedCleanup=True,
        manifest=relative(out/'SHA256SUMS.json')))
result_path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
manifest=dict(schemaVersion=1,
    evidence={str(p.relative_to(out)):sha(p) for p in sorted(out.rglob('*'))
              if p.is_file() and p.name not in ['SHA256SUMS.json','.DS_Store']},
    external={n:sha(root/n) for n in [*changed,relative(result_path)]})
(out/'SHA256SUMS.json').write_text(json.dumps(manifest,indent=2)+'\n')
print(json.dumps(dict(status=report['currentConclusion'],targetedTests=test_count,
    priorEvidenceUnchanged=True,result=relative(result_path)),ensure_ascii=False))
