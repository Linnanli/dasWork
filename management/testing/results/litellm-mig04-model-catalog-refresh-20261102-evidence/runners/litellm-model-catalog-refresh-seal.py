from pathlib import Path
import json,hashlib,subprocess,shutil,sys
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig04-model-catalog-refresh-20261102-evidence';number=sys.argv[1]
audit=Path(Path('/tmp/litellm-model-catalog-refresh-active').read_text().strip())
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
oldPath=root/'management/testing/results/litellm-mig04-security-revocation-20261102-evidence/seal-before-native-round3.json';old=json.loads(oldPath.read_text())
changed=set(json.loads((audit/'allowed-existing.json').read_text()))-{'docs/specs/litellm-a04-implementation-plan.md','docs/specs/litellm-native-current-scope.md'}
assert all(sha(root/n)==h for n,h in old['sources'].items() if n not in changed)
assert all(sha(root/n)==h for n,h in old['artifacts'].items())
names=set(old['sources'])|changed
for base in ['desktop-app/src','desktop-app/vendors/codex-app-server-client/src','desktop-app/resources/enterprise-native']:
 names.update(str(p.relative_to(root)) for p in (root/base).rglob('*') if p.is_file() and not p.is_symlink())
sources={n:sha(root/n) for n in sorted(names)}
artifacts=dict(old['artifacts']);artifacts.update({str(p.relative_to(root)):sha(p) for p in (root/'desktop-app/out').rglob('*') if p.is_file() and not p.is_symlink()})
assert 'desktop-app/out/main/index.js' in artifacts
seal={'sources':sources,'artifacts':artifacts,'stagedEntriesSha256':hashlib.sha256(subprocess.check_output(['/usr/bin/git','ls-files','--stage','-z'],cwd=root)).hexdigest(),'head':subprocess.check_output(['/usr/bin/git','rev-parse','HEAD'],cwd=root,text=True).strip(),'previousManagementProductionArtifactsReusedUnchanged':True,'previousSeal':str(oldPath.relative_to(root)),'desktopBuildChanged':True}
p=out/f'seal-before-native-round{number}.json';assert not p.exists();p.write_text(json.dumps(seal,indent=2)+'\n')
for n in sorted(changed):
 p=out/f'sources/native-round{number}'/n;p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/n,p)
print(json.dumps({'round':number,'sources':len(sources),'artifacts':len(artifacts),'desktopArtifacts':sum(n.startswith('desktop-app/') for n in artifacts),'managementArtifactsUnchanged':True}))
