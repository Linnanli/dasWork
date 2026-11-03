from pathlib import Path
import hashlib,json,subprocess,shutil,sys
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig04-security-revocation-20261102-evidence';number=int(sys.argv[1])
previous=root/'management/testing/results/litellm-mig04-grant-refresh-20261102-evidence/seal-before-native-round5.json';old=json.loads(previous.read_text())
changedNames={'management/frontend/tests/e2e/desktop-native-session.spec.ts','management/frontend/tests/fixtures/native-session.ts','management/testing/compose.native-session.yml','management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-session-chain-server.py'}
newHelper='management/frontend/tests/fixtures/native-security-revocation.ts'
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
names=set(old['sources'])|changedNames|{newHelper};sources={n:sha(root/n) for n in sorted(names)}
changed=[n for n in old['sources'] if old['sources'][n]!=sources[n]];assert set(changed)==changedNames&set(old['sources']),changed
assert all(sha(root/n)==h for n,h in old['artifacts'].items())
seal={'sources':sources,'artifacts':old['artifacts'],'stagedEntriesSha256':hashlib.sha256(subprocess.check_output(['/usr/bin/git','ls-files','--stage','-z'])).hexdigest(),'head':subprocess.check_output(['/usr/bin/git','rev-parse','HEAD'],text=True).strip(),'previousProductionArtifactsReusedUnchanged':True,'previousSeal':str(previous.relative_to(root))}
target=out/f'seal-before-native-round{number}.json';assert not target.exists();target.write_text(json.dumps(seal,indent=2)+'\n')
for name in sorted(changedNames|{newHelper}):
 target=out/f'sources/native-round{number}'/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/name,target)
(out/f'source-change-scope-before-native-round{number}.json').write_text(json.dumps({'changedExistingSources':sorted(changedNames),'addedSource':newHelper,'productionSourcesUnchanged':True,'backendJarUnchanged':True,'frontend67BuildFilesUnchanged':True},indent=2)+'\n')
print(json.dumps({'round':number,'sources':len(sources),'artifacts':len(old['artifacts']),'productionArtifactsUnchanged':True}))
