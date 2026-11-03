from pathlib import Path
import hashlib,json,subprocess,shutil,sys
root=Path(__file__).resolve().parents[5];out=Path(__file__).resolve().parent.parent
prior=root/'management/testing/results/litellm-mig12-host-tools-20261103-evidence/seal-before-native-round3.json'
old=json.loads(prior.read_text())
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
management_artifacts={n:h for n,h in old['artifacts'].items() if n.startswith('management/')}
assert all(sha(root/n)==h for n,h in management_artifacts.items()),'Unchanged management artifacts no longer match prior run'
modified=['desktop-app/src/main/conversations/ConversationApiService.ts','desktop-app/src/main/conversations/AppServerThreadClient.ts','desktop-app/src/main/conversations/ConversationApiService.test.ts','desktop-app/src/main/taskExecution/SessionTaskService.test.ts','management/frontend/tests/fixtures/native-goal-steer.ts','management/frontend/tests/e2e/desktop-native-session.spec.ts']
names=set(old['sources'])|set(modified)
sources={n:sha(root/n) for n in sorted(names) if (root/n).is_file()}
artifacts={**management_artifacts,**{str(p.relative_to(root)):sha(p) for p in (root/'desktop-app/out').rglob('*') if p.is_file() and p.name!='.DS_Store'}}
seal=dict(sources=sources,artifacts=artifacts,managementArtifactsUnchangedFromPriorRun=True,priorSeal=str(prior.relative_to(root)),stagedEntriesSha256=hashlib.sha256(subprocess.check_output(['git','ls-files','--stage','-z'],cwd=root)).hexdigest())
p=out/f'seal-before-native-round{sys.argv[1] if len(sys.argv)>1 else 1}.json';assert not p.exists();p.write_text(json.dumps(seal,indent=2)+'\n')
for n in modified:
 dest=out/'sources'/n;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/n,dest)
print(json.dumps(dict(sources=len(sources),artifacts=len(artifacts),managementArtifactsUnchanged=True)))
