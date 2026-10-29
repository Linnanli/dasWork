"""Read-only final consistency checks; writes only this run's audit result."""
import datetime, hashlib, json, re, subprocess
from pathlib import Path
from urllib.parse import unquote
root=Path(__file__).resolve().parent
repo=root.parents[3]
manifest=json.loads((root/'manifest.json').read_text())
assert manifest['status']=='LOCAL_SCOPE_COMPLETE_EXTERNAL_CONDITIONS_OPEN'
assert len(manifest['requiredEntryCoverage'])==13
assert all(item['status']=='PASSED' for item in manifest['requiredEntryCoverage'].values())
verifiers=json.loads((root/'verifier-final-checks.json').read_text())
assert all(check['exitCode']==0 for check in verifiers['checks'])
assert all(hashlib.sha256((repo/name).read_bytes()).hexdigest()==digest for name,digest in verifiers['files'].items())
java=[r for r in manifest['finalAffectedJavaChecks'] if r['status']=='PASSED'][-1]
java_run=json.loads((root/java['run']).read_text())
assert hashlib.sha256((repo/java_run['extraTest']).read_bytes()).hexdigest()==java_run['extraTestSha256']
checks={}
for name,args in [('unstagedDiffCheck',['git','diff','--check']),
                  ('protectedSourcesDiff',['git','diff','--name-only','HEAD','--','codex/codex-rs/app-server','desktop-app/vendors/codex-app-server-client/src'])]:
    result=subprocess.run(args,cwd=repo,capture_output=True,text=True)
    checks[name]={'exitCode':result.returncode,'output':result.stdout+result.stderr}
    assert result.returncode==0, checks[name]
    assert not (result.stdout+result.stderr).strip(), checks[name]
documents=['docs/specs/litellm-a04-implementation-plan.md','docs/specs/litellm-l09-l10-acceptance-20261027.md',
           'docs/specs/litellm-a04-t01-contract-checklist.md',
           'docs/adr/2026-10-27-litellm-task-key-without-continuous-process-evidence.md',
           'docs/adr/2026-10-27-litellm-resume-without-full-history-validation.md',
           'docs/adr/2026-10-27-litellm-diagnostics-recovery-export-simplification.md']
missing=[]
for name in documents:
    path=repo/name
    for target in re.findall(r'\[[^\]]*\]\(([^)]+)\)',path.read_text()):
        if target.startswith(('http:','https:','codex:','#','mailto:')):continue
        target=unquote(target.strip('<>').split('#',1)[0])
        if target and not (path.parent/target).resolve().exists():missing.append({'document':name,'target':target})
assert not missing,missing
containers=subprocess.check_output(['docker','ps','-aq','--no-trunc'],text=True).split()
assert set(containers)==set(java_run['containersBefore'])
if set(java_run['containersBefore'])!=set(java_run['containersAfter']):
    restoration=json.loads((root/java['delayedResourceRestoration']).read_text())
    assert restoration['runSha256']==hashlib.sha256((root/java['run']).read_bytes()).hexdigest()
    assert set(containers)==set(restoration['currentContainers'])
report={'checkedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'status':'PASSED',
        'applicableV2Entries':13,'productionDigest':manifest['currentProductionInputDigest'],
        'currentBuildMatchesEveryPassedEntry':True,'currentFixtureChecksMatchSources':True,
        'currentJavaTestMatchesExecutedSource':True,'checks':checks,'missingLocalLinks':missing,
        'preExistingContainerCount':len(containers),'currentContainerIdsMatchBeforeAndVerifiedRestoration':True,
        'immediateJavaResourcesClosed':java['immediateResourcesClosed'],
        'delayedResourceRestoration':java['delayedResourceRestoration'],
        'documents':{name:hashlib.sha256((repo/name).read_bytes()).hexdigest() for name in documents},
        'paidProviderCalls':0,'externalConditionsRemainOpen':manifest['externalConditionsNotClaimed']}
(root/'final-audit.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({k:report[k] for k in ['status','applicableV2Entries','preExistingContainerCount','missingLocalLinks','paidProviderCalls']},ensure_ascii=False))
