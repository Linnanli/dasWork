from pathlib import Path
import json,hashlib,subprocess,tempfile,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-request-write-retirement-20261103';out=root/'management/testing/results'/(stem+'-evidence');assert not out.exists()
audit=Path(tempfile.mkdtemp(prefix=stem+'-'));Path('/tmp/litellm-request-retirement-active').write_text(str(audit))
def git(*args):return subprocess.check_output(['/usr/bin/git',*args],cwd=root)
names=[x.decode() for x in git('ls-files','--cached','--others','--exclude-standard','-z').split(b'\0') if x];baseline={n:hashlib.sha256((root/n).read_bytes()).hexdigest() for n in names if (root/n).is_file() and not (root/n).is_symlink()}
main='management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/';test='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/'
allowed=[main+n+'.java' for n in ['NativeRequestRegistrationStore','NativeRequestAdmissionStore','GatewayRequestRegistrationController','DesktopRequestRegistrationController','GatewayServiceConfiguration']]+[test+n+'.java' for n in ['NativeRequestRegistrationControllerTest','NativeTurnActivationIT','NativeDiagnosticWorkbenchEmployee','NativeDiagnosticWorkbenchRuntime','NativeDiagnosticJdbcObservation']]+['docs/specs/litellm-a04-implementation-plan.md','docs/specs/litellm-native-current-scope.md','docs/specs/litellm-legacy-exit-plan-20261030.md']
(audit/'baseline.json').write_text(json.dumps(baseline,indent=2)+'\n');(audit/'allowed.json').write_text(json.dumps(allowed,indent=2)+'\n')
for name,args in [('status.bin',['status','--porcelain=v1','-z']),('staged-entries.bin',['ls-files','--stage','-z']),('staged.patch',['diff','--cached','--binary']),('head',['rev-parse','HEAD'])]:(audit/name).write_bytes(git(*args))
(audit/'codex-head').write_bytes(subprocess.check_output(['/usr/bin/git','rev-parse','HEAD'],cwd=root/'codex'));app=subprocess.check_output(['/usr/bin/git','status','--porcelain=v1','--','codex-rs/app-server/'],cwd=root/'codex');assert not app
out.mkdir();(out/'runners').mkdir();shutil.copy2(__file__,out/'runners'/Path(__file__).name)
for n in allowed:
 p=out/'sources/original'/n;p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/n,p)
for n in ['baseline.json','allowed.json','status.bin','staged-entries.bin','staged.patch','head','codex-head']:shutil.copy2(audit/n,out/n)
print(json.dumps({'baselineFiles':len(baseline),'allowedExistingFiles':len(allowed),'audit':str(audit),'head':(audit/'head').read_text().strip(),'previousGoalTurn':'PROGRESS: model producer retirement delivered and sealed; 26 unit/207 PG passed round 2, native public HTTP passed round 3; full goal remains incomplete'}))
