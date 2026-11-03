from pathlib import Path
import json,hashlib,subprocess,zipfile,shutil,importlib.util,re,sys
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-replacement-write-retirement-20261103-evidence';main='management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/';test='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/'
spec=importlib.util.spec_from_file_location('methods','/tmp/litellm-task-retirement-methods.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
renames={'DesktopCredentialReplacementService':'HistoricalDesktopCredentialReplacementServiceFixture','DesktopReplacementKeyService':'HistoricalDesktopReplacementKeyServiceFixture','NativeCredentialReplacementIntentService':'HistoricalNativeCredentialReplacementIntentFixture','DesktopCredentialReplacementController':'HistoricalDesktopCredentialReplacementControllerFixture','DesktopReplacementKeyController':'HistoricalDesktopReplacementKeyControllerFixture'}
retained=[];historical=[]
for owner in ['DesktopCredentialReplacementService','DesktopReplacementKeyService']:
 old=(out/'sources/original'/(main+'gateway/'+owner+'.java')).read_text();new=(root/(main+'gateway/'+owner+'.java')).read_text();fixture=(root/(test+'gateway/'+renames[owner]+'.java')).read_text()
 for n in ['operation','receipt','live','commit','missing']:assert m.method(old,n)==m.method(new,n);retained.append(owner+'.'+n)
 for n in re.findall(r'^    (?=\S)(?:@.*? )?(?:(?:public|private|static|final|protected)\s+)*(?:[^();{}]+?\s+)?(\w+)\(',old,re.M):
  if n in [owner,'operation']:continue
  assert m.method(old,n).replace('NativeCredentialReplacementIntentService','HistoricalNativeCredentialReplacementIntentFixture')==m.method(fixture,n),(owner,n);historical.append(owner+'.'+n)
 assert 'return current.operation(operation)' in fixture
 assert not any(' '+n+'(' in new for n in ['challenge','prepare','issue','claim','authorize'])
for owner in ['DesktopCredentialReplacementController','DesktopReplacementKeyController']:
 old=(out/'sources/original'/(main+'execution/'+owner+'.java')).read_text();new=(root/(main+'execution/'+owner+'.java')).read_text();assert m.method(old,'operation')==m.method(new,'operation');retained.append(owner+'.operation')
 expected=old
 for a,b in renames.items():expected=re.sub(r'\b'+a+r'\b',b,expected)
 expected=expected.replace('@RestController\n','@org.springframework.boot.test.context.TestComponent\n@RestController\n',1);assert expected==(root/(test+'execution/'+renames[owner]+'.java')).read_text()
old=(out/'sources/original'/(main+'gateway/NativeCredentialReplacementIntentService.java')).read_text();assert old.replace('NativeCredentialReplacementIntentService','HistoricalNativeCredentialReplacementIntentFixture')==(root/(test+'gateway/HistoricalNativeCredentialReplacementIntentFixture.java')).read_text()
roundname=sys.argv[1];frozen=json.loads((out/(roundname+'-source-seal.json')).read_text());assert len(frozen)==15
for n,h in frozen.items():assert (sha(root/n) if (root/n).exists() else None)==h,n
assert not (root/(main+'gateway/NativeCredentialReplacementIntentService.java')).exists()
target=root/'management/backend/ruoyi-admin/target';classes=target/'classes';jar=target/'ruoyi-admin.jar';owners=['gateway/DesktopCredentialReplacementService','gateway/DesktopReplacementKeyService','gateway/GatewayServiceConfiguration','execution/DesktopCredentialReplacementController','execution/DesktopReplacementKeyController'];hashes={}
with zipfile.ZipFile(jar) as z:
 names=set(z.namelist());fixtures=[n for n in names if 'Historical' in n and 'Fixture' in n];assert not fixtures;assert not any('NativeCredentialReplacementIntentService' in n for n in names);assert not list((classes/'org/dromara/web/enterprise/gateway').glob('NativeCredentialReplacementIntentService*.class'))
 for owner in owners:
  package,name=owner.split('/');full='org.dromara.web.enterprise.'+package+'.'+name
  for p in sorted((classes/('org/dromara/web/enterprise/'+package)).glob(name+'*.class')):
   rel=str(p.relative_to(classes));data=z.read('BOOT-INF/classes/'+rel);assert data==p.read_bytes();hashes[rel]=hashlib.sha256(data).hexdigest();dest=out/'artifacts'/rel;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(data)
  decl=subprocess.check_output(['javap','-p','-classpath',str(classes),full],text=True);code=subprocess.check_output(['javap','-c','-p','-classpath',str(classes),full],text=True);(out/(name+'-javap.txt')).write_text(decl);(out/(name+'-javap-bytecode.txt')).write_text(code);assert 'NativeCredentialReplacementIntentService' not in decl+code
  if owner in owners[:2]:
   assert not any(' '+n+'(' in decl for n in ['challenge','prepare','issue','claim','authorize']);constructors=[l for l in decl.splitlines() if 'public '+full+'(' in l];assert len(constructors)==1 and constructors[0].count(',')==1
   assert not any(x in decl+code for x in ['ExecutionInstanceService','NativeRuntime','java.security.SecureRandom','java.security.Signature','GatewayCredentialService'])
  if package=='execution':assert not any(x in code for x in ['AiJson.read','getOutputStream','Consumer.accept','/gateway/DesktopReplacementKeyService.issue','/gateway/DesktopReplacementKeyService.claim','/gateway/DesktopCredentialReplacementService.prepare'])
 required=['gateway/NativeSessionKeyService','gateway/NativeSessionAdmissionService','gateway/NativeSessionAccessService','gateway/NativeSessionKeyCleanupService','gateway/NativeCredentialCleanupWorker','gateway/NativeBusinessRequestAuthority','gateway/GatewayCredentialService','gateway/GatewayCredentialRevocationService','execution/DesktopCredentialCleanupService','gateway/GatewayRequestHoldStore','gateway/NativeRequestAdmissionStore']
 assert all('BOOT-INF/classes/org/dromara/web/enterprise/'+n+'.class' in names for n in required),[n for n in required if 'BOOT-INF/classes/org/dromara/web/enterprise/'+n+'.class' not in names]
result={'retainedReadMethodsExactlyUnchanged':retained,'historicalServiceCodeBlocksExactExceptIntentTypeIdentity':historical,'historicalServiceMethodsExactExceptIntentTypeIdentity':[n for n in historical if n.rsplit('.',1)[-1] not in ['Live','Accepted','SecureRandom']],'historicalRecordBlocks':3,'historicalRandomSourceFields':2,'historicalNativeIntentClassExactExceptIdentity':True,'historicalControllerClassesExactExceptTypeIdentityAndTestComponent':True,'historicalPublicOperationReadsDelegateCurrentProduction':True,'frozenBackendRound':roundname,'frozenSources':len(frozen),'allFrozenBackendSourcesMatch':True,'removedNativeIntentSourceAndClassesAbsent':True,'readonlyServiceConstructorParameters':2,'retiredPostControllersDoNotParseBodiesOrDeliverKeys':True,'historicalFixtureEntriesInJar':fixtures,'retainedCurrentAndCleanupClasses':required,'compiledClassHashesMatchJar':hashes,'jarSha256':sha(jar),'jarBootedSeparately':False,'formalAcceptance':False}
(out/'source-and-jar-proof.json').write_text(json.dumps(result,indent=2)+'\n');shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps({'retainedReadMethods':len(retained),'historicalServiceMethods':len([n for n in historical if n.rsplit('.',1)[-1] not in ['Live','Accepted','SecureRandom']]),'historicalCodeBlocks':len(historical),'relatedClassFiles':len(hashes),'jarSha256':result['jarSha256']}))
