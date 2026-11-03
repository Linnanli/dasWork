from pathlib import Path
import importlib.util,hashlib,json,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-admission-scope-retirement-20261103-evidence'
spec=importlib.util.spec_from_file_location('m','/tmp/litellm-admission-scope-methods.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
a=(out/'sources/original/management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeBusinessRequestAuthority.java').read_text();b=(root/'management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeBusinessRequestAuthority.java').read_text();h=(root/'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/HistoricalNativeBusinessRequestScopeFixture.java').read_text()
retained=['registeredExecutionDeadlineCommit','executionDeadlineCommit','sentLeaseSequenceCommit','transaction','denied','retired','confirmTurnCommit','requireDispatchCommit']
for n in retained:assert m.method(a,n)==m.method(b,n),n
sig='    private Map<String,Object> currentSource(String credentialId,boolean authenticatedCandidate,boolean sentRequest)'
assert m.method(a[a.index(sig):],'currentSource')==m.method(b[b.index(sig):],'currentSource');retained+=['currentSource(sent)']
old=['currentCommit','authenticatedObserveCommit','requireReplacementSourceCommit','authenticatedSource','current','transaction','denied']
for n in old:assert m.method(a,n).replace('@Override public Owner','public Owner')==m.method(h,n),n
start='    private Map<String,Object> currentSource(String credentialId)';end='    /** V2 continuation observation:'
assert a[a.index(start):a.index(end)]==h[h.index(start):h.index('    private Map<String,Object> authenticatedSource')]
for name in ['currentCommit','authenticatedObserveCommit']:assert '{throw retired();}' in m.method(b,name)
assert 'registerSynchronization' not in b and 'ReplacementScope' not in b and 'authenticatedSource' not in b and 'Phase.OBSERVE' not in b
q=root/'management/backend/ruoyi-admin/target/classes/org/dromara/web/enterprise/gateway/NativeBusinessRequestAuthority$ReplacementScope.class';removed=[]
if q.exists():
 dest=out/'artifacts/retired-before-recompile'/q.name;assert not dest.exists();dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(q,dest);removed.append({'path':str(q.relative_to(root)),'sha256':hashlib.sha256(q.read_bytes()).hexdigest(),'archived':str(dest.relative_to(out))});q.unlink()
(out/'retained-source-before-tests.json').write_text(json.dumps({'retainedMethodsExactlyUnchanged':retained,'historicalMethodsExactlyUnchangedExceptOverride':old,'threeHistoricalSourceOverloadsExactlyUnchanged':True,'removedStaleClassesAfterByteCopy':removed},indent=2)+'\n')
for p in [Path(__file__),Path('/tmp/litellm-admission-scope-methods.py')]:shutil.copy2(p,out/'runners'/p.name)
print('Source comparison passed:',len(retained),'retained,',len(old)+3,'historical; stale classes archived',len(removed))
