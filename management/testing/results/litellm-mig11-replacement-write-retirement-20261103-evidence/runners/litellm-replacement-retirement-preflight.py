from pathlib import Path
import json,hashlib,shutil,sys,re,importlib.util
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-replacement-write-retirement-20261103-evidence';original=out/'sources/original'
spec=importlib.util.spec_from_file_location('methods','/tmp/litellm-task-retirement-methods.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
g='management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/'
e='management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/'
t='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/'
retained=[]
for name in ['DesktopCredentialReplacementService','DesktopReplacementKeyService']:
 old=(original/(g+name+'.java')).read_text();new=(root/(g+name+'.java')).read_text()
 for method in ['operation','receipt','live','commit','missing']:
  assert m.method(old,method)==m.method(new,method),(name,method)
  retained.append(name+'.'+method)
for name in ['DesktopCredentialReplacementController','DesktopReplacementKeyController']:
 assert m.method((original/(e+name+'.java')).read_text(),'operation')==m.method((root/(e+name+'.java')).read_text(),'operation');retained.append(name+'.operation')
name='NativeCredentialReplacementIntentService';old=(original/(g+name+'.java')).read_text();new=(root/(t+'gateway/HistoricalNativeCredentialReplacementIntentFixture.java')).read_text();assert old.replace(name,'HistoricalNativeCredentialReplacementIntentFixture')==new
fixtures=[]
for name in ['DesktopCredentialReplacementService','DesktopReplacementKeyService']:
 old=(original/(g+name+'.java')).read_text();new=(root/(t+'gateway/Historical'+name+'Fixture.java')).read_text()
 names=re.findall(r'^    (?=\S)(?:@.*? )?(?:(?:public|private|static|final|protected)\s+)*(?:[^();{}]+?\s+)?(\w+)\(',old,re.M)
 for method in names:
  if method in [name,'operation']:continue
  a=m.method(old,method).replace('NativeCredentialReplacementIntentService','HistoricalNativeCredentialReplacementIntentFixture');b=m.method(new,method);assert a==b,(name,method);fixtures.append(name+'.'+method)
result={'retainedMethodCount':len(retained),'retainedMethodsExactlyUnchanged':retained,'historicalNativeIntentClassExactExceptIdentity':True,'historicalServiceMethodCount':len(fixtures),'historicalServiceMethodsExactExceptIntentTypeIdentity':fixtures}
(out/'source-preflight.json').write_text(json.dumps(result,indent=2)+'\n')
# Archive only the removed producer's stale classes, preserving exact original bytes before removal.
classes=root/'management/backend/ruoyi-admin/target/classes/org/dromara/web/enterprise/gateway'
archived=[]
for p in sorted(classes.glob('NativeCredentialReplacementIntentService*.class')):
 dest=out/'removed-build-classes'/p.name;assert not dest.exists();dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,dest);digest=hashlib.sha256(p.read_bytes()).hexdigest();assert hashlib.sha256(dest.read_bytes()).hexdigest()==digest;p.unlink();archived.append({'class':p.name,'sha256':digest,'bytes':dest.stat().st_size})
(out/'removed-build-classes.json').write_text(json.dumps({'scope':'Only stale classes for the deleted producer; archived before exact removal','classes':archived},indent=2)+'\n')
for suffix in ['check','docker-before','docker']:
 p=Path('/tmp/litellm-activation-retirement-'+suffix+'.py');s=p.read_text().replace('litellm-mig11-activation-write-retirement-20261103-evidence','litellm-mig11-replacement-write-retirement-20261103-evidence').replace('native-public-http-runtime-round2.json','native-public-http-runtime-round1.json');Path('/tmp/litellm-replacement-retirement-'+suffix+'.py').write_text(s)
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(json.dumps({'retainedMethods':len(retained),'historicalServiceMethods':len(fixtures),'removedStaleClasses':len(archived)}))
