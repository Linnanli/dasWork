from pathlib import Path
import hashlib,json,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');prefix='management/testing/results/litellm-mig04-model-catalog-refresh-20261102';out=root/(prefix+'-evidence')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
closure=json.loads((out/'final-closure-verification.json').read_text());external=sorted(set(closure['changedExistingFiles'])|{'docs/specs/litellm-mig04-model-catalog-refresh-development-20261102.md',prefix+'.json'})
p=out/'SHA256SUMS.json';assert not p.exists()
manifest={'algorithm':'SHA-256','evidence':{str(q.relative_to(out)):sha(q) for q in sorted(out.rglob('*')) if q.is_file() and q!=p},'external':{n:sha(root/n) for n in external},'baselineAndIndexPreserved':True,'currentSourcesAndBuildsMatchActualNativeRound1':True,'nativeSelectedScenarioPassed':True,'singleFullDesktopBaselinePassed':False,'formalAcceptance':False}
p.write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n');loaded=json.loads(p.read_text())
for n,h in loaded['evidence'].items():assert sha(out/n)==h,n
for n,h in loaded['external'].items():assert sha(root/n)==h,n
print(json.dumps({'evidenceFiles':len(loaded['evidence']),'externalFiles':len(external),'manifestSha256':sha(p),'verified':True}))
