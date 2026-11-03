from pathlib import Path
import json,hashlib,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-admission-preparation-retirement-20261103';out=root/'management/testing/results'/(stem+'-evidence')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
shutil.copy2(__file__,out/'runners'/Path(__file__).name);seal=json.loads((out/'source-build-seal.json').read_text());report=json.loads((root/'management/testing/results'/(stem+'.json')).read_text());p=out/'SHA256SUMS.json';assert not p.exists()
m={'algorithm':'SHA-256','evidence':{str(q.relative_to(out)):sha(q) for q in sorted(out.rglob('*')) if q.is_file() and q!=p},'external':{n:sha(root/n) for n,h in seal['sources'].items() if h is not None},'deletedOriginalSources':seal['deletedOriginalSources'],'baselineAndIndexPreservedExceptAuthorizedEdits':True,'productionRetainedOriginalReadUnknownCleanupAndSignedLeaseCodeUnchanged':True,'testRounds':report['testRounds'],'actualNativePublicHttpOfCompiledClasses':False,'actualPostgresqlTestsOfCompiledClasses':True,'actualJarBooted':False,'actualDesktopSameRun':False,'formalAcceptance':False}
p.write_text(json.dumps(m,ensure_ascii=False,indent=2)+'\n')
for n,h in m['evidence'].items():assert sha(out/n)==h,n
for n,h in m['external'].items():assert sha(root/n)==h,n
for n,h in m['deletedOriginalSources'].items():assert not (root/n).exists() and sha(out/'sources/original'/n)==h,n
print(json.dumps({'evidenceFiles':len(m['evidence']),'externalFiles':len(m['external']),'deletedOriginalSources':len(m['deletedOriginalSources']),'manifestSha256':sha(p),'verified':True}))
