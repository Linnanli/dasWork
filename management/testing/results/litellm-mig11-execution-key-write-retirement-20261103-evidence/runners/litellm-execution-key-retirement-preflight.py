from pathlib import Path
import json,hashlib,shutil,importlib.util
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-execution-key-write-retirement-20261103-evidence';main='management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/'
spec=importlib.util.spec_from_file_location('methods','/tmp/litellm-task-retirement-methods.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
kept={'gateway/GatewayCredentialService':['revoke','reconcile','get','observeOriginalKey','observeOriginalRequestLog','recordRevoked','invalidate','credential','credentialEvent','deliveryEvent','control','databaseNow','deleteCopy','lookup','deleteNative','requireGateway','requireNativeV1','metadata','text','unavailable'],'gateway/GatewayBindingLeaseService':['revoke','expire','requireCurrent','requirePreparing','require','get','context','row','event','control','requireLive','lease','number','stale'],'execution/DesktopCredentialService':['operation','receipt','live','commit','missing'],'execution/DesktopCredentialController':['operation']}
result=[]
for owner,names in kept.items():
 a=(out/'sources/original'/(main+owner+'.java')).read_text();b=(root/(main+owner+'.java')).read_text()
 for n in names:assert m.method(a,n)==m.method(b,n),(owner,n);result.append(owner+'.'+n)
 if owner.endswith('GatewayCredentialService'):
  sig='    private void recordRevoked(Map<String,Object> row,NativeKey observed,boolean expired) {';assert m.method(a[a.index(sig):],'recordRevoked')==m.method(b[b.index(sig):],'recordRevoked');result.append(owner+'.recordRevoked(expired)')
(out/'retained-source-methods-before-tests.json').write_text(json.dumps({'retainedMethodCount':len(result),'retainedMethodsExactlyUnchanged':result},indent=2)+'\n')
classes=root/'management/backend/ruoyi-admin/target/classes/org/dromara/web/enterprise';stale=list((classes/'gateway').glob('GatewayCredentialIntentService*.class'))+[classes/'gateway/GatewayCredentialService$Claim.class',classes/'execution/DesktopCredentialService$Accepted.class'];archived=[]
for p in stale:
 if not p.exists():continue
 dest=out/'removed-build-classes'/p.relative_to(classes);assert not dest.exists();dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,dest);digest=hashlib.sha256(p.read_bytes()).hexdigest();assert hashlib.sha256(dest.read_bytes()).hexdigest()==digest;p.unlink();archived.append({'class':str(p.relative_to(classes)),'sha256':digest,'bytes':dest.stat().st_size})
(out/'removed-build-classes.json').write_text(json.dumps({'scope':'Only deleted intent producer and removed Claim/Accepted records; archived before exact removal','classes':archived},indent=2)+'\n')
for suffix in ['check','docker-before','docker']:
 s=Path('/tmp/litellm-replacement-retirement-'+suffix+'.py').read_text().replace('litellm-mig11-replacement-write-retirement-20261103-evidence','litellm-mig11-execution-key-write-retirement-20261103-evidence');Path('/tmp/litellm-execution-key-retirement-'+suffix+'.py').write_text(s)
shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps({'retainedMethods':len(result),'staleClassesArchivedBeforeRemoval':len(archived)}))
