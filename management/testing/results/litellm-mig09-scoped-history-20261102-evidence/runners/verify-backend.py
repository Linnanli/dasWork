from pathlib import Path
import subprocess,time,json,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig09-scoped-history-20261102-evidence'
cmd=['./mvnw','-B','-ntp','-Pdev,gen,integration-tests','-pl','ruoyi-admin','-am','-Dtest=NativeLogApiAdapterTest,NativeLogReadControllerTest,NativeLogManagementGateTest','-Dsurefire.failIfNoSpecifiedTests=false','-Dit.test=NativeUsageReadIT,NativeDepartmentUsageReadIT','-Ddaswork.test.run-id=adca1102','verify']
t=time.monotonic()
with (out/'backend-round1.log').open('wb') as f:code=subprocess.call(cmd,cwd=root/'management/backend',stdout=f,stderr=subprocess.STDOUT)
meta={'command':cmd,'exitCode':code,'elapsedSeconds':round(time.monotonic()-t,2)};(out/'backend-round1-meta.json').write_text(json.dumps(meta,indent=2)+'\n')
for folder,classes in [('surefire-reports',['NativeLogApiAdapterTest','NativeLogReadControllerTest','NativeLogManagementGateTest']),('failsafe-reports',['NativeUsageReadIT','NativeDepartmentUsageReadIT'])]:
 for name in classes:
  for p in (root/'management/backend/ruoyi-admin/target'/folder).glob('*'+name+'*'):
   dest=out/'backend-round1'/folder/p.name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,dest)
print(meta,flush=True)
if code:print((out/'backend-round1.log').read_text()[-4000:])
