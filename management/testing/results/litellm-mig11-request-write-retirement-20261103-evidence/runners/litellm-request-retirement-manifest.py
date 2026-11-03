from pathlib import Path
import json,hashlib,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-request-write-retirement-20261103';out=root/'management/testing/results'/(stem+'-evidence')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
closure=json.loads((out/'final-closure-verification.json').read_text());external=sorted(set(closure['changedExistingFiles'])|{'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/NativeRequestFixtureIsolationTest.java', 'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/HistoricalGatewayRequestRegistrationControllerFixture.java', 'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/HistoricalNativeRequestAdmissionFixture.java', 'docs/specs/litellm-mig11-request-write-retirement-development-20261103.md', 'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/HistoricalNativeRequestRegistrationFixture.java', 'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/HistoricalDesktopRequestRegistrationControllerFixture.java', 'management/testing/results/litellm-mig11-request-write-retirement-20261103.json'})
p=out/'SHA256SUMS.json';assert not p.exists()
m={'algorithm':'SHA-256','evidence':{str(q.relative_to(out)):sha(q) for q in sorted(out.rglob('*')) if q.is_file() and q!=p},'external':{n:sha(root/n) for n in external},'baselineAndIndexPreserved':True,'productionRetainedReadCleanupCodeUnchanged':True,'selectedMavenRound1Passed':False,'selectedMavenRound2Passed':True,'round2OptionalSkippedCases':1,'selectedMavenRound3CurrentMtlsPassed':True,'selectedMavenRound4FixtureIsolationPassed':True,'actualNativePublicHttpOfCompiledClasses':True,'actualJarBooted':False,'actualDesktopSameRun':False,'formalAcceptance':False}
p.write_text(json.dumps(m,ensure_ascii=False,indent=2)+'\n')
for n,h in m['evidence'].items():assert sha(out/n)==h,n
for n,h in m['external'].items():assert sha(root/n)==h,n
print(json.dumps({'evidenceFiles':len(m['evidence']),'externalFiles':len(m['external']),'manifestSha256':sha(p),'verified':True}))
