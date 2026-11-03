from pathlib import Path
import json,hashlib,subprocess,zipfile,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-request-write-retirement-20261103-evidence';main='management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/';test='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/'
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
checks={}
for name,start,end in [('NativeRequestRegistrationStore','    /** Current gateway identity','    /** V2 domain separation'),('NativeRequestAdmissionStore','    /** Recover the original state',None),('GatewayRequestRegistrationController','    @GetMapping("/{id}")','    @PostMapping(value="/{id}:admit"'),('GatewayRequestRegistrationController','    @PostMapping(value="/{id}:cancel"','    private static org.dromara'),('DesktopRequestRegistrationController','    @GetMapping public','    @PostMapping(value="/{id}:prove"')]:
 before=(out/'sources/original'/main/(name+'.java')).read_text();after=(root/main/(name+'.java')).read_text()
 if end=='    private static org.dromara':fragment=before[before.index(start):before.rindex('}')]
 else:fragment=before[before.index(start):before.index(end)] if end else before[before.index(start):]
 checks[name+':'+start.strip()]=fragment in after
assert all(checks.values()),checks
reg=(root/main/'NativeRequestRegistrationStore.java').read_text();admit=(root/main/'NativeRequestAdmissionStore.java').read_text()
assert not any(s in reg for s in ['public Registration register(', 'public Registration prove(', 'SecureRandom','insert into enterprise_ai_native_request_registration',"set state='PROVED'"])
assert not any(s in admit for s in ['public Result admit(', 'TaskExecutionLimitService', 'insert into enterprise_ai_native_request_admission'])
frozen=json.loads((out/'source-at-backend-round4.json').read_text());assert all(sha(root/n)==h for n,h in frozen.items() if n.endswith('.java'))
round2=json.loads((out/'source-at-backend-round2.json').read_text());assert all(sha(root/n)==h for n,h in round2.items() if '/src/main/' in n)
testComponents=['HistoricalGatewayRequestRegistrationControllerFixture','HistoricalDesktopRequestRegistrationControllerFixture']
assert all('@org.springframework.boot.test.context.TestComponent' in (root/test/(name+'.java')).read_text() for name in testComponents)
historical={}
for prod,fixture,start,end in [('NativeRequestRegistrationStore','HistoricalNativeRequestRegistrationFixture','    /** Only the authenticated gateway','    /** Current gateway identity'),('NativeRequestAdmissionStore','HistoricalNativeRequestAdmissionFixture','    /** Main proof, current business checks','    /** Recover the original state')]:
 before=(out/'sources/original'/main/(prod+'.java')).read_text();body=before[before.index(start):before.index(end)];historical[fixture]=body in (root/test/(fixture+'.java')).read_text()
assert all(historical.values())
target=root/'management/backend/ruoyi-admin/target';classes=target/'classes';jar=target/'ruoyi-admin.jar';pkg='org/dromara/web/enterprise/gateway/';hashes={}
with zipfile.ZipFile(jar) as z:
 fixtures=[n for n in z.namelist() if 'Historical' in n and 'Fixture' in n];assert not fixtures
 for name in ['NativeRequestRegistrationStore','NativeRequestAdmissionStore','GatewayRequestRegistrationController','DesktopRequestRegistrationController','GatewayServiceConfiguration']:
  rel=pkg+name+'.class';b=z.read('BOOT-INF/classes/'+rel);assert b==(classes/rel).read_bytes();hashes[rel]=hashlib.sha256(b).hexdigest();p=out/'artifacts'/rel;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(b)
  declaration=subprocess.check_output(['javap','-p','-classpath',str(classes),'org.dromara.web.enterprise.gateway.'+name],text=True);(out/(name+'-javap.txt')).write_text(declaration)
  bytecode=subprocess.check_output(['javap','-c','-p','-classpath',str(classes),'org.dromara.web.enterprise.gateway.'+name],text=True);(out/(name+'-javap-bytecode.txt')).write_text(bytecode)
  if name=='NativeRequestRegistrationStore':assert ' register(' not in declaration and ' prove(' not in declaration
  if name=='NativeRequestAdmissionStore':assert ' admit(' not in declaration and b'TaskExecutionLimitService' not in b
  if name.endswith('Controller'):assert not any(x in bytecode for x in ['NativeRequestRegistrationStore.register:', 'NativeRequestRegistrationStore.prove:', 'NativeRequestAdmissionStore.admit:'])
 required=['NativeSessionKeyService','NativeSessionAdmissionService','NativeSessionAccessService','NativeSessionKeyCleanupService','NativeCredentialCleanupWorker','NativeRequestProtocol','NativeBusinessRequestAuthority','GatewayServiceIdentity','GatewayRequestHoldStore']
 for name in required:assert 'BOOT-INF/classes/'+pkg+name+'.class' in z.namelist()
result={'retainedProductionReadCleanupBlocksByteIdentical':checks,'historicalWriteBodiesMatchOriginal':historical,'allFinalRound4JavaSourcesMatch':True,'round2ProductionJavaSourcesUnchanged':True,'registrationProductionMethodsRemoved':['register','prove'],'admissionProductionMethodsRemoved':['admit'],'admissionDependenciesBefore':5,'admissionDependenciesAfter':4,'historicalFixtureEntriesInJar':fixtures,'historicalHttpFixturesMarkedTestComponents':testComponents,'retainedCurrentAndHistoricalClasses':required,'compiledClassHashesMatchJar':hashes,'jarSha256':sha(jar),'jarBootedSeparately':False,'formalAcceptance':False}
(out/'source-and-jar-proof.json').write_text(json.dumps(result,indent=2)+'\n');shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps(result))
