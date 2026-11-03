from pathlib import Path
import importlib.util,hashlib,json,subprocess,zipfile,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-admission-scope-retirement-20261103-evidence';base='management/backend/ruoyi-admin/src/';main=base+'main/java/org/dromara/web/enterprise/gateway/';test=base+'test/java/org/dromara/web/enterprise/gateway/'
spec=importlib.util.spec_from_file_location('m','/tmp/litellm-admission-scope-methods.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
a=(out/'sources/original'/(main+'NativeBusinessRequestAuthority.java')).read_text();b=(root/(main+'NativeBusinessRequestAuthority.java')).read_text();h=(root/(test+'HistoricalNativeBusinessRequestScopeFixture.java')).read_text();pre=json.loads((out/'retained-source-before-tests.json').read_text());retained={}
for n in pre['retainedMethodsExactlyUnchanged']:
 if n=='currentSource(sent)':
  sig='    private Map<String,Object> currentSource(String credentialId,boolean authenticatedCandidate,boolean sentRequest)';left=m.method(a[a.index(sig):],'currentSource');right=m.method(b[b.index(sig):],'currentSource')
 else:left=m.method(a,n);right=m.method(b,n)
 assert left==right,n;retained[n]={'declaration':right.splitlines()[0],'sha256':hashlib.sha256(right.encode()).hexdigest()}
assert retained['retired']['declaration'].startswith('    private static EnterpriseException retired(')
ctor='NativeBusinessRequestAuthority';assert m.method(a,ctor)==m.method(b,ctor);assert m.method(a,ctor).replace(ctor,'HistoricalNativeBusinessRequestScopeFixture')==m.method(h,'HistoricalNativeBusinessRequestScopeFixture')
assert a[a.index('    private final'):a.index('    public '+ctor)]==b[b.index('    private final'):b.index('    public '+ctor)]
assert a[a.index('    private final'):a.index('    public '+ctor)]==h[h.index('    private final'):h.index('    public HistoricalNativeBusinessRequestScopeFixture')]
for n in pre['historicalMethodsExactlyUnchangedExceptOverride']:assert m.method(a,n).replace('@Override public Owner','public Owner')==m.method(h,n),n
start='    private Map<String,Object> currentSource(String credentialId)';end='    /** V2 continuation observation:';assert a[a.index(start):a.index(end)]==h[h.index(start):h.index('    private Map<String,Object> authenticatedSource')]
record='    record ReplacementScope(String bindingId,String leaseId,long leaseSequence) { }';assert record in a and record in h and 'ReplacementScope' not in b
for n in ['currentCommit','authenticatedObserveCommit']:assert m.method(b,n).strip().endswith('{throw retired();}'),n
for forbidden in ['registerSynchronization','authenticatedSource','Phase.OBSERVE','requireReplacementSourceCommit']:assert forbidden not in b,forbidden
name='HistoricalNativeBusinessRequestAuthorityFixture';old=(out/'sources/original'/(test+name+'.java')).read_text();now=(root/(test+name+'.java')).read_text();unchanged=['currentAuthority','confirmTurnCommit','confirmRegisteredTurnCommit','adoptCommit','requireDispatchCommit','registeredExecutionDeadlineCommit','executionDeadlineCommit','denied']
for n in unchanged:assert m.method(old,n)==m.method(now,n),n
assert 'return historical.currentCommit(' in m.method(now,'currentCommit') and 'return historical.authenticatedObserveCommit(' in m.method(now,'authenticatedObserveCommit') and 'return historical.requireReplacementSourceCommit(' in m.method(now,'requireReplacementSourceCommit')
for name in ['HistoricalNativeCredentialReplacementIntentFixture','HistoricalDesktopCredentialReplacementServiceFixture','HistoricalDesktopReplacementKeyServiceFixture']:
 original=(out/'sources/original'/(test+name+'.java')).read_text();assert original.replace('NativeBusinessRequestAuthority','HistoricalNativeBusinessRequestScopeFixture')==(root/(test+name+'.java')).read_text(),name
frozen=json.loads((out/'backend-round1-source-seal.json').read_text());assert len(frozen)==9
for n,hsh in frozen.items():assert sha(root/n)==hsh,n
target=root/'management/backend/ruoyi-admin/target';classes=target/'classes';owner='org/dromara/web/enterprise/gateway/NativeBusinessRequestAuthority';jar=target/'ruoyi-admin.jar';p=classes/(owner+'.class')
with zipfile.ZipFile(jar) as z:
 names=z.namelist();native=[n for n in names if n.startswith('BOOT-INF/classes/'+owner) and n.endswith('.class')];assert native==['BOOT-INF/classes/'+owner+'.class'],native
 assert not list(p.parent.glob('NativeBusinessRequestAuthority$*.class'))
 fixtures=[n for n in names if 'Historical' in n and 'Fixture' in n];assert not fixtures
 assert z.read('BOOT-INF/classes/'+owner+'.class')==p.read_bytes()
 required=['gateway/NativeSessionAdmissionService','gateway/NativeSessionKeyService','gateway/NativeCredentialCleanupWorker','gateway/GatewayRequestHoldStore','gateway/NativeRequestAdmissionStore','execution/ExecutionInstanceService','execution/DesktopCredentialCleanupService']
 assert all('BOOT-INF/classes/org/dromara/web/enterprise/'+n+'.class' in names for n in required)
 dest=out/'artifacts'/(owner+'.class');dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(p.read_bytes())
full=owner.replace('/','.');decl=subprocess.check_output(['javap','-p','-classpath',str(classes),full],text=True);code=subprocess.check_output(['javap','-c','-p','-classpath',str(classes),full],text=True)
for n in ['NativeBusinessRequestAuthority-javap.txt','NativeBusinessRequestAuthority-javap-bytecode.txt']:(out/n).write_text(decl if 'bytecode' not in n else code)
assert 'registerSynchronization' not in code and 'ReplacementScope' not in decl+code and 'authenticatedSource' not in decl+code
for method in ['currentCommit','authenticatedObserveCommit']:
 segment=code[code.index(' '+method+'('):];segment=segment[segment.index('Code:'):].split('\n\n',1)[0];assert 'retired:' in segment and 'athrow' in segment and 'getfield' not in segment and 'registerSynchronization' not in segment
result={'retainedProductionMethodsExactlyUnchanged':retained,'retainedProductionMethodCount':len(retained),'productionConstructorAndSevenFieldsExactlyUnchanged':True,'historicalMethodCount':len(pre['historicalMethodsExactlyUnchangedExceptOverride'])+3,'historicalMethodBodiesExactlyUnchangedExceptOverride':True,'historicalConstructorFieldsAndReplacementScopeRecordPreservedExactly':True,'existingHistoricalActivationAdoptionAndDeadlineDelegateMethodsExactlyUnchanged':unchanged,'threeExistingHistoricalProducerClassesOnlyTypeIdentityChanged':True,'newHistoricalScopeNotAControllerOrProductionInterface':True,'allFrozenBackendSourcesMatch':True,'frozenSourceEntries':len(frozen),'productionCallbacksImmediatelyThrowWithoutDependencyAccessOrCommitHook':True,'removedAnonymousCallbackAndReplacementScopeAbsentFromCompiledClassesAndJar':True,'historicalFixtureEntriesInJar':fixtures,'compiledClassHashesMatchJar':{owner+'.class':sha(p)},'requiredCurrentAndSafetyClassesRetained':required,'jarSha256':sha(jar),'jarBootedSeparately':False,'formalAcceptance':False}
(out/'source-and-jar-proof.json').write_text(json.dumps(result,indent=2)+'\n');shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps({'retainedMethods':len(retained),'historicalMethods':result['historicalMethodCount'],'jarSha256':result['jarSha256'],'oldAnonymousAndScopeClassesAbsent':True}))
