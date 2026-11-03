from pathlib import Path
import json,hashlib,subprocess,shutil,sys
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig12-git-races-20261103-evidence';number=sys.argv[1]
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
old_path=root/'management/testing/results/litellm-mig12-git-faults-20261103-evidence/seal-before-native-round2.json';old=json.loads(old_path.read_text())
changed={n for n in json.loads((out/'allowed.json').read_text()) if not n.endswith('.md')}
assert all(sha(root/n)==h for n,h in old['sources'].items() if n not in changed)
assert all(sha(root/n)==h for n,h in old['artifacts'].items())
names=set(old['sources'])|changed|{'management/frontend/tests/fixtures/native-git-races.ts','management/frontend/tests/fixtures/native-git-rpc-gate.mjs'}
seal={'sources':{n:sha(root/n) for n in sorted(names)},'artifacts':old['artifacts'],
 'stagedEntriesSha256':hashlib.sha256(subprocess.check_output(['git','ls-files','--stage','-z'],cwd=root)).hexdigest(),
 'head':subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip(),
 'previousProductionSourcesAndArtifactsReusedUnchanged':True,'previousSeal':str(old_path.relative_to(root))}
p=out/f'seal-before-native-round{number}.json';assert not p.exists();p.write_text(json.dumps(seal,indent=2)+'\n')
for n in sorted(changed|{'management/frontend/tests/fixtures/native-git-races.ts','management/frontend/tests/fixtures/native-git-rpc-gate.mjs'}):
 p=out/f'sources/native-round{number}'/n;p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/n,p)
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(json.dumps({'round':number,'sources':len(seal['sources']),'artifacts':len(seal['artifacts']),'productionArtifactsUnchanged':True}))
