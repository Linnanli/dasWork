from pathlib import Path
import json,hashlib,subprocess,zipfile,shutil,sys,re
sys.path.insert(0,'/tmp')
import importlib.util
spec=importlib.util.spec_from_file_location('method_helper','/tmp/litellm-task-retirement-methods.py');helper=importlib.util.module_from_spec(spec);spec.loader.exec_module(helper);method=helper.method
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-task-write-retirement-20261103-evidence';main='management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/';test='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/execution/'
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def source(n):return (root/main/(n+'.java')).read_text()
def original(n):return (out/'sources/original'/main/(n+'.java')).read_text()
pre=json.loads((out/'retained-source-methods-before-tests.json').read_text());retained={};historical={}
for key in pre['retained']:
 owner,name=key.split('.');retained[key]=method(original(owner),name)==method(source(owner),name)
owner='TaskExecutionLimitService';signature='    public Preparation requirePreparationCommit('
a=original(owner);b=source(owner);retained[owner+'.requirePreparationCommit(continuation)']=method(a[a.index(signature):],'requirePreparationCommit')==method(b[b.index(signature):],'requirePreparationCommit')
assert all(retained.values()),retained
mapping={'HistoricalDesktopTaskServiceFixture':'DesktopTaskService','HistoricalDesktopGenerationServiceFixture':'DesktopGenerationService','HistoricalTaskExecutionLimitFixture':'TaskExecutionLimitService','HistoricalDesktopGenerationPreparationFixture':'DesktopGenerationPreparationService'}
for key in pre['historical']:
 fixture,name=key.split('.');historical[key]=method(original(mapping[fixture]),name) in (root/test/(fixture+'.java')).read_text()
assert all(historical.values()),historical
roundname=sys.argv[1];frozen=json.loads((out/('source-at-'+roundname+'.json')).read_text());assert all((sha(root/n) if (root/n).exists() else None)==h for n,h in frozen.items())
components=['HistoricalDesktopTaskControllerFixture','HistoricalDesktopGenerationControllerFixture'];assert all('@org.springframework.boot.test.context.TestComponent' in (root/test/(n+'.java')).read_text() for n in components)
assert not (root/main/'DesktopGenerationPreparationService.java').exists()
target=root/'management/backend/ruoyi-admin/target';classes=target/'classes';jar=target/'ruoyi-admin.jar';pkg='org/dromara/web/enterprise/execution/';hashes={}
with zipfile.ZipFile(jar) as z:
 names=set(z.namelist());fixtures=[n for n in names if 'Historical' in n and 'Fixture' in n];assert not fixtures
 assert 'BOOT-INF/classes/'+pkg+'DesktopGenerationPreparationService.class' not in names
 assert not list((classes/pkg).glob('DesktopGenerationPreparationService*.class'))
 for name in ['DesktopTaskService','DesktopGenerationService','TaskExecutionLimitService','DesktopTaskController','DesktopGenerationController']:
  rel=pkg+name+'.class';data=z.read('BOOT-INF/classes/'+rel);assert data==(classes/rel).read_bytes();hashes[rel]=hashlib.sha256(data).hexdigest();p=out/'artifacts'/rel;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(data)
  decl=subprocess.check_output(['javap','-p','-classpath',str(classes),'org.dromara.web.enterprise.execution.'+name],text=True);(out/(name+'-javap.txt')).write_text(decl)
  bytecode=subprocess.check_output(['javap','-c','-p','-classpath',str(classes),'org.dromara.web.enterprise.execution.'+name],text=True);(out/(name+'-javap-bytecode.txt')).write_text(bytecode)
  if name in ('DesktopTaskService','DesktopGenerationService'):assert not any(' '+m+'(' in decl for m in ['challenge','create','assess']);assert b'SecureRandom' not in data
  if name=='DesktopGenerationService':assert b'DesktopGenerationPreparationService' not in data and b'TaskExecutionLimitService' not in data
  if name=='TaskExecutionLimitService':
   assert not any(' '+m+'(' in decl for m in ['freezeConfigured','parse','positive']);assert b'enterprise.ai.tasks.' not in data and b'SecureRandom' not in data and b'springframework/beans/factory/annotation/Value' not in data
  if name.endswith('Controller'):assert not any(x in bytecode for x in ['DesktopTaskService.challenge:', 'DesktopTaskService.create:', 'DesktopGenerationService.challenge:', 'DesktopGenerationService.create:'])
 required=['gateway/NativeSessionKeyService','gateway/NativeSessionAdmissionService','gateway/NativeSessionAccessService','gateway/NativeSessionKeyCleanupService','gateway/NativeCredentialCleanupWorker','gateway/NativeRequestProtocol','gateway/NativeBusinessRequestAuthority','gateway/NativeRequestRegistrationStore','gateway/NativeRequestAdmissionStore','execution/DesktopTaskService','execution/DesktopGenerationService','execution/TaskExecutionLimitService']
 assert all('BOOT-INF/classes/org/dromara/web/enterprise/'+n+'.class' in names for n in required)
result={'retainedProductionMethodsByteIdentical':retained,'historicalWriteBodiesMatchOriginal':historical,'frozenBackendRound':roundname,'allFrozenBackendSourcesMatch':True,'deletedProductionPreparationAbsentFromSourceClassesAndJar':True,'removedTaskAndGenerationWriteMethods':['challenge','create','assess'],'taskLimitConfigurationAndInitializationRemoved':True,'historicalFixtureEntriesInJar':fixtures,'historicalHttpFixturesMarkedTestComponents':components,'retainedCurrentAndHistoricalClasses':required,'compiledClassHashesMatchJar':hashes,'jarSha256':sha(jar),'jarBootedSeparately':False,'formalAcceptance':False}
(out/'source-and-jar-proof.json').write_text(json.dumps(result,indent=2)+'\n');shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps({'retainedMethods':len(retained),'historicalBodies':len(historical),'jarSha256':result['jarSha256']}))
