from pathlib import Path
import json,hashlib,subprocess,zipfile,shutil,importlib.util,re,sys
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-execution-key-write-retirement-20261103-evidence';main='management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/';test='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/'
spec=importlib.util.spec_from_file_location('methods','/tmp/litellm-task-retirement-methods.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
renames={'GatewayCredentialService':'HistoricalGatewayCredentialFixture','GatewayBindingLeaseService':'HistoricalGatewayBindingLeaseFixture','GatewayCredentialIntentService':'HistoricalGatewayCredentialIntentFixture','DesktopCredentialService':'HistoricalDesktopCredentialServiceFixture','DesktopCredentialController':'HistoricalDesktopCredentialControllerFixture'}
def mapped(s):
 for a,b in renames.items():s=re.sub(r'\b'+a+r'\b(?!\.(?:Metadata|ReadObservation|RequestLogObservation|Lease)\b)',b,s)
 return s
retained=json.loads((out/'retained-source-methods-before-tests.json').read_text())['retainedMethodsExactlyUnchanged']+['execution/DesktopCredentialController.writeClaim']
for entry in retained:
 owner,n=entry.rsplit('.',1);a=(out/'sources/original'/(main+owner+'.java')).read_text();b=(root/(main+owner+'.java')).read_text()
 if n=='recordRevoked(expired)':
  sig='    private void recordRevoked(Map<String,Object> row,NativeKey observed,boolean expired) {';a=a[a.index(sig):];b=b[b.index(sig):];n='recordRevoked'
 assert m.method(a,n)==m.method(b,n),entry
historical=[]
for owner,names in {'gateway/GatewayCredentialService':['withCurrentAuthority','withReplacementAuthority','prepare','execute','finish','claim','preparing','requireReplacementAction','current','delivery','context','generate'], 'gateway/GatewayBindingLeaseService':['issue','renew','requireRenewalWindowCommit','require','context','row','event','control','requireLive','lease','number','stale','conflict']}.items():
 original=(out/'sources/original'/(main+owner+'.java')).read_text();fixture=(root/(test+owner.split('/')[0]+'/'+renames[owner.split('/')[1]]+'.java')).read_text()
 for n in names:assert mapped(m.method(original,n))==m.method(fixture,n),(owner,n);historical.append(owner+'.'+n)
original=(out/'sources/original'/(main+'execution/DesktopCredentialService.java')).read_text();fixture=(root/(test+'execution/HistoricalDesktopCredentialServiceFixture.java')).read_text()
for line in original.splitlines():
 if not re.match(r'^    (public|private) ',line) or ' record ' in line or '=' in line.split('(')[0] or '(' not in line:continue
 name=line.split('(')[0].split()[-1]
 if name in ['DesktopCredentialService','operation']:continue
 expected=mapped(m.method(original,name)).replace('accepted.runtime().coordinator().withCurrentAuthority','((HistoricalNativeCredentialRuntimeFixture)accepted.runtime()).historicalCoordinator().withCurrentAuthority');assert expected==m.method(fixture,name),name;historical.append('execution/DesktopCredentialService.'+name)
for owner in ['GatewayCredentialService','GatewayBindingLeaseService']:
 s=(root/(test+'gateway/'+renames[owner]+'.java')).read_text()
 for n in (['get','revoke','reconcile','observeOriginalKey','observeOriginalRequestLog'] if owner=='GatewayCredentialService' else ['get','revoke','expire','requireCurrent','requirePreparing']):assert 'return current.'+n+'(' in m.method(s,n)
assert 'return current.operation(operationId)' in fixture
original=(out/'sources/original'/(main+'gateway/GatewayCredentialIntentService.java')).read_text();assert mapped(original)==(root/(test+'gateway/HistoricalGatewayCredentialIntentFixture.java')).read_text()
original=(out/'sources/original'/(main+'execution/DesktopCredentialController.java')).read_text();expected=mapped(original).replace('@RestController\n','@org.springframework.boot.test.context.TestComponent\n@RestController\n',1);assert expected==(root/(test+'execution/HistoricalDesktopCredentialControllerFixture.java')).read_text()
roundname=sys.argv[1];frozen=json.loads((out/(roundname+'-source-seal.json')).read_text());assert len(frozen)==27
for n,h in frozen.items():assert (sha(root/n) if (root/n).exists() else None)==h,n
assert not (root/(main+'gateway/GatewayCredentialIntentService.java')).exists()
target=root/'management/backend/ruoyi-admin/target';classes=target/'classes';jar=target/'ruoyi-admin.jar';owners=['gateway/GatewayCredentialService','gateway/GatewayBindingLeaseService','gateway/NativeCredentialConfiguration','execution/DesktopCredentialService','execution/DesktopCredentialController'];hashes={}
with zipfile.ZipFile(jar) as z:
 names=set(z.namelist());fixtures=[n for n in names if 'Historical' in n and 'Fixture' in n];assert not fixtures
 absent=['gateway/GatewayCredentialIntentService','gateway/GatewayCredentialService$Claim','execution/DesktopCredentialService$Accepted']
 for n in absent:assert not (classes/('org/dromara/web/enterprise/'+n+'.class')).exists() and 'BOOT-INF/classes/org/dromara/web/enterprise/'+n+'.class' not in names
 assert not any('GatewayCredentialIntentService' in n for n in names)
 for owner in owners:
  package,name=owner.split('/');full='org.dromara.web.enterprise.'+package+'.'+name
  for p in sorted((classes/('org/dromara/web/enterprise/'+package)).glob(name+'*.class')):
   rel=str(p.relative_to(classes));data=z.read('BOOT-INF/classes/'+rel);assert data==p.read_bytes();hashes[rel]=hashlib.sha256(data).hexdigest();dest=out/'artifacts'/rel;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(data)
  decl=subprocess.check_output(['javap','-p','-classpath',str(classes),full],text=True);code=subprocess.check_output(['javap','-c','-p','-classpath',str(classes),full],text=True);(out/(name+'-javap.txt')).write_text(decl);(out/(name+'-javap-bytecode.txt')).write_text(code);assert 'GatewayCredentialIntentService' not in decl+code
  absentmethods={'GatewayCredentialService':['withCurrentAuthority','withReplacementAuthority','prepare','execute','finish','claim','preparing','requireReplacementAction','current','generate'],'GatewayBindingLeaseService':['issue','renew','requireRenewalWindowCommit'],'DesktopCredentialService':['challenge','issue','claim','authorize','scoped']}.get(name,[])
  assert not any(' '+n+'(' in decl for n in absentmethods),(name,absentmethods)
  if name in ['GatewayCredentialService','DesktopCredentialService']:
   count=4 if name=='GatewayCredentialService' else 2;constructors=[l for l in decl.splitlines() if 'public '+full+'(' in l];assert len(constructors)==1 and constructors[0].count(',')==count-1
  if name=='GatewayCredentialService':assert not any(' '+n+';' in decl for n in ['leases','resolver','nativeContext','authority','replacementOperation']);assert 'NativeV1AdminAdapter.generate:' not in code
  if name=='DesktopCredentialController':assert 'AiJson.read:' not in code and 'getOutputStream' not in code;assert 'writeClaim(' in decl
 required=['gateway/NativeSessionKeyService','gateway/NativeSessionAdmissionService','gateway/NativeSessionAccessService','gateway/NativeSessionKeyCleanupService','gateway/NativeCredentialCleanupWorker','gateway/NativeBusinessRequestAuthority','gateway/GatewayCredentialOwnership','execution/DesktopCredentialCleanupService','execution/DesktopNativeDiagnosticKeyController','gateway/GatewayRequestHoldStore','gateway/NativeRequestAdmissionStore']
 assert all('BOOT-INF/classes/org/dromara/web/enterprise/'+n+'.class' in names for n in required)
result={'retainedProductionMethodsExactlyUnchanged':retained,'retainedProductionMethodCount':len(retained),'historicalWriterAndHelperMethodsExactExceptTypeIdentityAndExplicitTestRuntimeAccess':historical,'historicalWriterAndHelperMethodCount':len(historical),'historicalWholeIntentAndControllerExactExceptClassIdentityAndTestComponent':True,'historicalReadsAndCleanupDelegateProduction':True,'sharedOriginalDiagnosticFormatterRetainedExactly':True,'currentTaskPostMethodsNeverCallSharedFormatter':True,'testOnlyRuntimeExtendsCurrentReadCleanupRuntimeWithoutProductionInterfaceChanges':True,'frozenBackendRound':roundname,'frozenSources':len(frozen),'allFrozenBackendSourcesMatch':True,'deletedIntentAndRemovedRecordsAbsentFromSourceOrClassesAsApplicableAndJar':True,'gatewayCoordinatorConstructorParameters':4,'desktopMetadataConstructorParameters':2,'historicalFixtureEntriesInJar':fixtures,'retainedCurrentAndCleanupClasses':required,'compiledClassHashesMatchJar':hashes,'jarSha256':sha(jar),'jarBootedSeparately':False,'formalAcceptance':False}
(out/'source-and-jar-proof.json').write_text(json.dumps(result,indent=2)+'\n');shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps({'retainedMethods':len(retained),'historicalWriterAndHelperMethods':len(historical),'relatedClasses':len(hashes),'jarSha256':result['jarSha256']}))
