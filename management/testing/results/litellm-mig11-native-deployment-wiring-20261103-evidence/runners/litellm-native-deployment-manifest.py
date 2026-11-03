from pathlib import Path
import json,hashlib,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-native-deployment-wiring-20261103';out=root/'management/testing/results'/(stem+'-evidence');target=out/'SHA256SUMS.json';assert not target.exists()
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
workspace=json.loads((out/'workspace-preservation-check.json').read_text());external=workspace['changedExistingFiles']+workspace['newExternalFiles']
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
result={'schemaVersion':1,'evidence':{str(p.relative_to(out)):sha(p) for p in sorted(out.rglob('*')) if p.is_file()},'external':{n:sha(root/n) for n in sorted(external)},'deletedOriginalSources':{}}
with target.open('x') as f:f.write(json.dumps(result,indent=2)+'\n')
loaded=json.loads(target.read_text())
for n,h in loaded['evidence'].items():assert sha(out/n)==h,n
for n,h in loaded['external'].items():assert sha(root/n)==h,n
assert set(loaded['evidence'])=={str(p.relative_to(out)) for p in out.rglob('*') if p.is_file() and p!=target}
print(json.dumps({'evidenceFiles':len(loaded['evidence']),'externalFiles':len(loaded['external']),'deletedOriginalSources':0,'manifestSha256':sha(target),'verified':True}))
