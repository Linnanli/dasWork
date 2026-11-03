from pathlib import Path
import json,hashlib,subprocess,zipfile,shutil,re
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-hold-write-retirement-20261103-evidence';main='management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/';test='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/'
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def method(text,name):
 lines=text.splitlines(keepends=True);start=next(i for i,l in enumerate(lines) if re.match(r'^    (?:@.*? )?(?:public |private |static |Hold |List<).*\b'+re.escape(name)+r'\(',l));end=start+1
 if lines[start].rstrip().endswith('}'):return lines[start]
 while end<len(lines) and not re.match(r'^    [^ \n}]',lines[end]):end+=1
 return ''.join(lines[start:end])
checks={};historical={}
for prod,methods in {'GatewayRequestHoldStore':['cancel','cancelCommit','finish','failAuthentication','failCredentialAuthentication','get','executionDeadline','desktopGetCommit','desktopDiscoverCommit','desktopDiscoverySourceCommit','desktopOwned','confirmationPayload'],'DesktopRequestHoldService':['discover','get','live','commit','view'],'GatewayRequestHoldController':['get','executionDeadline','cancel','finish','authenticationFailed','credentialAuthenticationFailed','control','read','oversized'],'DesktopRequestHoldController':['discover','get']}.items():
 before=(out/'sources/original'/main/(prod+'.java')).read_text();now=(root/main/(prod+'.java')).read_text()
 for m in methods:
  fragment=method(before,m)
  checks[prod+'.'+m]=fragment==method(now,m)
assert all(checks.values()),checks
for prod,fixture,methods in [('GatewayRequestHoldStore','HistoricalGatewayRequestHoldFixture',['observe','observeAuthenticated','recordAuthenticationCommit','observeCommit','confirm','claim','desktopConfirmCommit','confirmCommit','requireDispatchOpen','current','authenticatedCurrent','checked','requireSame','expire','nativeId','conflict']),('DesktopRequestHoldService','HistoricalDesktopRequestHoldServiceFixture',['confirm'])]:
 before=(out/'sources/original'/main/(prod+'.java')).read_text();after=(root/test/(fixture+'.java')).read_text()
 for m in methods:historical[fixture+'.'+m]=method(before,m) in after
assert all(historical.values()),historical
frozen=json.loads((out/'source-at-backend-round1.json').read_text());assert all(sha(root/n)==h for n,h in frozen.items())
components=['HistoricalGatewayRequestHoldControllerFixture','HistoricalDesktopRequestHoldControllerFixture'];assert all('@org.springframework.boot.test.context.TestComponent' in (root/test/(n+'.java')).read_text() for n in components)
target=root/'management/backend/ruoyi-admin/target';classes=target/'classes';jar=target/'ruoyi-admin.jar';pkg='org/dromara/web/enterprise/gateway/';hashes={}
with zipfile.ZipFile(jar) as z:
 fixtures=[n for n in z.namelist() if 'Historical' in n and 'Fixture' in n];assert not fixtures
 for name in ['GatewayRequestHoldStore','DesktopRequestHoldService','GatewayRequestHoldController','DesktopRequestHoldController']:
  rel=pkg+name+'.class';b=z.read('BOOT-INF/classes/'+rel);assert b==(classes/rel).read_bytes();hashes[rel]=hashlib.sha256(b).hexdigest();p=out/'artifacts'/rel;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(b)
  declaration=subprocess.check_output(['javap','-p','-classpath',str(classes),'org.dromara.web.enterprise.gateway.'+name],text=True);(out/(name+'-javap.txt')).write_text(declaration)
  bytecode=subprocess.check_output(['javap','-c','-p','-classpath',str(classes),'org.dromara.web.enterprise.gateway.'+name],text=True);(out/(name+'-javap-bytecode.txt')).write_text(bytecode)
  if name=='GatewayRequestHoldStore':assert not any(' '+s+'(' in declaration for s in ['observe','observeAuthenticated','confirm','claim','desktopConfirmCommit']);assert b'ExecutionProof' not in b and b'SecureRandom' not in b
  if name=='DesktopRequestHoldService':assert ' confirm(' not in declaration
  if name.endswith('Controller'):assert not any(x in bytecode for x in ['GatewayRequestHoldStore.observeAuthenticated:', 'GatewayRequestHoldStore.claim:', 'DesktopRequestHoldService.confirm:'])
 required=['NativeSessionKeyService','NativeSessionAdmissionService','NativeSessionAccessService','NativeSessionKeyCleanupService','NativeCredentialCleanupWorker','NativeRequestProtocol','NativeBusinessRequestAuthority','GatewayServiceIdentity','NativeRequestRegistrationStore','NativeRequestAdmissionStore']
 assert all('BOOT-INF/classes/'+pkg+n+'.class' in z.namelist() for n in required)
result={'retainedProductionReadCleanupMethodsByteIdentical':checks,'historicalWriteBodiesMatchOriginal':historical,'allBackendRound1SourcesMatch':True,'removedHoldMethods':['observe','observeAuthenticated','confirm','claim','desktopConfirmCommit'],'desktopConfirmationProducerRemoved':True,'historicalFixtureEntriesInJar':fixtures,'historicalHttpFixturesMarkedTestComponents':components,'retainedCurrentAndHistoricalClasses':required,'compiledClassHashesMatchJar':hashes,'jarSha256':sha(jar),'jarBootedSeparately':False,'formalAcceptance':False}
(out/'source-and-jar-proof.json').write_text(json.dumps(result,indent=2)+'\n');shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps({'retainedMethods':len(checks),'historicalBodies':len(historical),'jarSha256':result['jarSha256']}))
