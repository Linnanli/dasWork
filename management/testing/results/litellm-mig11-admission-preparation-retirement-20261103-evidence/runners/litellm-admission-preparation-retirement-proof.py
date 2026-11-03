from pathlib import Path
import json,hashlib,subprocess,zipfile,shutil,importlib.util
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-admission-preparation-retirement-20261103-evidence';src='management/backend/ruoyi-admin/src/';main=src+'main/java/org/dromara/web/enterprise/execution/';test=src+'test/java/org/dromara/web/enterprise/';target=root/'management/backend/ruoyi-admin/target';owner='org/dromara/web/enterprise/execution/ExecutionAdmissionPolicy'
spec=importlib.util.spec_from_file_location('m','/tmp/litellm-admission-scope-methods.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
pre=json.loads((out/'retained-source-before-tests.json').read_text());a=(out/'sources/original'/(main+'ExecutionAdmissionPolicy.java')).read_text();b=(root/(main+'ExecutionAdmissionPolicy.java')).read_text();h=(root/(test+'execution/HistoricalExecutionAdmissionPolicyFixture.java')).read_text()
for n,digest in pre['retainedProductionMethodAndConstructorHashes'].items():assert m.method(a,n)==m.method(b,n) and hashlib.sha256(m.method(b,n).encode()).hexdigest()==digest,n
for n in ['prepare','transaction','unavailable']:assert m.method(a,n)==m.method(h,n),n
assert 'public record Admission(' not in b and 'prepare(' not in b
for prefix in ['    public enum Profile ', '    public record Scope(']:
 originalLine=next(line for line in a.splitlines() if line.startswith(prefix));assert originalLine in b.splitlines(),prefix
for n in ['requireCurrent','transaction','unavailable']:assert n+'(' in b
frozen=json.loads((out/'backend-round2-source-seal.json').read_text());assert len(frozen)==9
for n,digest in frozen.items():assert sha(root/n)==digest,n
round1=json.loads((out/'backend-round1-source-seal.json').read_text());production=main+'ExecutionAdmissionPolicy.java';assert frozen[production]==round1[production]
shared=test+'execution/DesktopPreparedCredentialFixture.java';assert (out/'sources/original'/shared).read_text().replace('new ExecutionAdmissionPolicy(\"TRUSTED_MAIN_V1\").prepare(', 'new HistoricalExecutionAdmissionPolicyFixture(\"TRUSTED_MAIN_V1\").prepare(')==(root/shared).read_text()
classes=target/'classes';expected={owner+suffix+'.class' for suffix in ['', '$Profile','$Scope']};actual={str(p.relative_to(classes)) for p in (classes/owner).parent.glob('ExecutionAdmissionPolicy*.class')};assert actual==expected,actual
classhashes={}
with zipfile.ZipFile(target/'ruoyi-admin.jar') as z:
 names=z.namelist();assert {n.removeprefix('BOOT-INF/classes/') for n in names if n.startswith('BOOT-INF/classes/'+owner) and n.endswith('.class')}==expected
 assert not [n for n in names if 'Historical' in n and 'Fixture' in n]
 retained=['gateway/NativeBusinessRequestAuthority','gateway/NativeSessionAdmissionService','gateway/NativeSessionKeyService','gateway/NativeCredentialCleanupWorker','execution/ExecutionInstanceService','execution/DesktopCredentialCleanupService','execution/NativeDiagnosticKeyDeliveryService','model/DesktopNativeDiagnosticResultService']
 expected|={'org/dromara/web/enterprise/'+n+'.class' for n in retained}
 for name in sorted(expected):
  p=classes/name;assert z.read('BOOT-INF/classes/'+name)==p.read_bytes(),name;classhashes[name]=sha(p);dest=out/'artifacts'/name;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(p.read_bytes())
previous=root/'management/testing/results/litellm-mig11-admission-scope-retirement-20261103-evidence/artifacts/org/dromara/web/enterprise/gateway/NativeBusinessRequestAuthority.class';assert sha(previous)==classhashes['org/dromara/web/enterprise/gateway/NativeBusinessRequestAuthority.class']
full=owner.replace('/','.');declaration=subprocess.check_output(['javap','-p','-classpath',str(classes),full],text=True);assert ' prepare(' not in declaration and ' requireCurrent(' in declaration and ' void transaction(' in declaration
(out/'ExecutionAdmissionPolicy-javap.txt').write_text(declaration)
r={'retainedProductionMethodAndConstructorHashes':pre['retainedProductionMethodAndConstructorHashes'],'profileAndScopeExactlyUnchanged':True,'historicalPrepareAndHelpersExactlyUnchanged':True,'admissionRecordOnlyInExplicitTestFixture':True,'allFrozenBackendSourcesMatch':True,'frozenSourceEntries':len(frozen),'productionPrepareAndAdmissionClassAbsent':True,'compiledClassHashesMatchJar':classhashes,'previousProductionDeadlineAuthorityByteIdentical':True,'currentSessionAndSafetyClassesRetained':retained,'jarSha256':sha(target/'ruoyi-admin.jar'),'jarBootedSeparately':False,'formalAcceptance':False}
(out/'source-and-jar-proof.json').write_text(json.dumps(r,indent=2)+'\n');shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps({'sourceEntries':len(frozen),'classEntries':len(classhashes),'productionPreparationAbsent':True,'deadlineAuthorityUnchanged':True,'jarSha256':r['jarSha256']}))
