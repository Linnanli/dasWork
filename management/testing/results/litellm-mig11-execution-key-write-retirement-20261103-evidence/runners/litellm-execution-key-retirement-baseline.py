from pathlib import Path
import json,hashlib,subprocess,tempfile,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-execution-key-write-retirement-20261103';out=root/'management/testing/results'/(stem+'-evidence');assert not out.exists()
audit=Path(tempfile.mkdtemp(prefix=stem+'-'));Path('/tmp/litellm-execution-key-retirement-active').write_text(str(audit))
def git(*args):return subprocess.check_output(['/usr/bin/git',*args],cwd=root)
names=[x.decode() for x in git('ls-files','--cached','--others','--exclude-standard','-z').split(b'\0') if x];baseline={n:hashlib.sha256((root/n).read_bytes()).hexdigest() for n in names if (root/n).is_file() and not (root/n).is_symlink()}
main='management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/';test='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/'
allowed=[main+n+'.java' for n in ['execution/DesktopCredentialService','execution/DesktopCredentialController','gateway/GatewayCredentialService','gateway/GatewayBindingLeaseService','gateway/GatewayCredentialIntentService','gateway/NativeCredentialConfiguration']]
matched=git('grep','-l','-E','GatewayCredentialService|GatewayCredentialIntentService|GatewayBindingLeaseService|DesktopCredentialController|DesktopCredentialService','--','management/backend/ruoyi-admin/src/test/java').decode().splitlines() if False else []
result=subprocess.run(['rg','-l','GatewayCredentialService|GatewayCredentialIntentService|GatewayBindingLeaseService|DesktopCredentialController|DesktopCredentialService',test,'--glob','*.java'],cwd=root,text=True,capture_output=True);assert result.returncode==0
allowed += sorted(set(result.stdout.splitlines())-{test+'gateway/NativeCredentialCleanupWorkerTest.java'})
allowed += [test+'gateway/NativeRequestFixtureIsolationTest.java']
allowed += ['docs/specs/litellm-a04-implementation-plan.md','docs/specs/litellm-native-current-scope.md','docs/specs/litellm-legacy-exit-plan-20261030.md']
assert len(allowed)==len(set(allowed))

previous=root/'management/testing/results/litellm-mig11-replacement-write-retirement-20261103-evidence';manifest=json.loads((previous/'SHA256SUMS.json').read_text())
for n,h in manifest['evidence'].items():assert hashlib.sha256((previous/n).read_bytes()).hexdigest()==h,n
for n,h in manifest['external'].items():assert hashlib.sha256((root/n).read_bytes()).hexdigest()==h,n
for n,h in manifest['deletedOriginalSources'].items():assert not (root/n).exists() and hashlib.sha256((previous/'sources/original'/n).read_bytes()).hexdigest()==h,n
(audit/'baseline.json').write_text(json.dumps(baseline,indent=2)+'\n');(audit/'allowed.json').write_text(json.dumps(allowed,indent=2)+'\n')
for name,args in [('status.bin',['status','--porcelain=v1','-z']),('staged-entries.bin',['ls-files','--stage','-z']),('staged.patch',['diff','--cached','--binary']),('head',['rev-parse','HEAD'])]:(audit/name).write_bytes(git(*args))
(audit/'codex-head').write_bytes(subprocess.check_output(['/usr/bin/git','rev-parse','HEAD'],cwd=root/'codex'));app=subprocess.check_output(['/usr/bin/git','status','--porcelain=v1','--','codex-rs/app-server/'],cwd=root/'codex');assert not app
out.mkdir();(out/'runners').mkdir();shutil.copy2(__file__,out/'runners'/Path(__file__).name)
for n in allowed:
 p=out/'sources/original'/n;p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/n,p)
for n in ['baseline.json','allowed.json','status.bin','staged-entries.bin','staged.patch','head','codex-head']:shutil.copy2(audit/n,out/n)
print(json.dumps({'baselineFiles':len(baseline),'allowedExistingFiles':len(allowed),'audit':str(audit),'head':(audit/'head').read_text().strip(),'previousGoalTurn':'PROGRESS: legacy replacement preparation/issue/claim retired; same Maven run 5 unit/43 PG/1 public HTTP passed; last manifest verified; overall MIG-11 and goal incomplete'}))
