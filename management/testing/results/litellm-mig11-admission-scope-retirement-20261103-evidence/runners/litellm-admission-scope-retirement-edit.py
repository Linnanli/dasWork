from pathlib import Path
import importlib.util,hashlib,json,re,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-admission-scope-retirement-20261103-evidence'
main='management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/';test='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/'
spec=importlib.util.spec_from_file_location('methods','/tmp/litellm-task-retirement-methods.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def remove(s,name):
 a,b=m.span(s,name);prefix=s[:a]
 if prefix.rstrip().endswith('*/'):
  i=prefix.rfind('    /**');assert i>=0;prefix=prefix[:i]
 return prefix+s[b:]
original=(root/(main+'NativeBusinessRequestAuthority.java')).read_text();edits={}
s=original.replace('/** Original business scope and sent-request deadlines only; legacy activation/adoption producers have exited. */','/** Original sent-request deadlines only; legacy scope, activation and dispatch callbacks reject new work. */')
for name in ['currentCommit','authenticatedObserveCommit']:
 a,b=m.span(s,name);line=s[a:s.index('\n',a)].split('{',1)[0];s=s[:a]+line+'{throw retired();}\n'+s[b:]
s=s.replace('    /** The authenticated gateway allocates one ID per actual HTTP request; caller metadata grants no authority. */','    /** Retired scope callback cannot allocate or authorize another original request. */').replace('    /** An already claimed candidate may be held only after actual native authentication. */','    /** Retired authentication observation cannot register a commit hook or create a scope. */')
a=s.index('    record ReplacementScope(');b=s.index('    private Map<String,Object> currentSource(String credentialId,boolean authenticatedCandidate,boolean sentRequest)');s=s[:a]+s[b:]
for name in ['authenticatedSource','current']:s=remove(s,name)
edits[main+'NativeBusinessRequestAuthority.java']=s
historical=original
for name in ['confirmTurnCommit','requireDispatchCommit','registeredExecutionDeadlineCommit','executionDeadlineCommit','sentLeaseSequenceCommit','retired']:historical=remove(historical,name)
historical=historical.replace('NativeBusinessRequestAuthority','HistoricalNativeBusinessRequestScopeFixture').replace(' implements Authority','').replace('@Override public Owner','public Owner').replace('/** Original business scope and sent-request deadlines only; legacy activation/adoption producers have exited. */','/** Explicit historical request-scope construction only; current sent-deadline reads remain in production. */')
name=test+'HistoricalNativeBusinessRequestScopeFixture.java';assert not (root/name).exists();edits[name]=historical
name=test+'HistoricalNativeBusinessRequestAuthorityFixture.java';s=(root/name).read_text();s=s.replace('/** Historical confirmation/adoption only; current scope and original deadline reads delegate production. */','/** Historical scope/confirmation/adoption only; original sent-deadline reads delegate production. */')
s=s.replace('    private final NativeBusinessRequestAuthority current;','    private final NativeBusinessRequestAuthority current;\n    private final HistoricalNativeBusinessRequestScopeFixture historical;')
s=s.replace('this.current=new NativeBusinessRequestAuthority(store,sessions,instances,admission,catalog,limits,json);','this.current=new NativeBusinessRequestAuthority(store,sessions,instances,admission,catalog,limits,json);\n        this.historical=new HistoricalNativeBusinessRequestScopeFixture(store,sessions,instances,admission,catalog,limits,json);')
s=s.replace('    NativeBusinessRequestAuthority currentAuthority(){return current;}','    NativeBusinessRequestAuthority currentAuthority(){return current;}\n    HistoricalNativeBusinessRequestScopeFixture historicalScope(){return historical;}')
s=s.replace('return current.currentCommit(','return historical.currentCommit(').replace('return current.authenticatedObserveCommit(','return historical.authenticatedObserveCommit(').replace('NativeBusinessRequestAuthority.ReplacementScope requireReplacementSourceCommit','HistoricalNativeBusinessRequestScopeFixture.ReplacementScope requireReplacementSourceCommit').replace('return current.requireReplacementSourceCommit(','return historical.requireReplacementSourceCommit(');edits[name]=s
for basename in ['HistoricalNativeCredentialReplacementIntentFixture','HistoricalDesktopCredentialReplacementServiceFixture','HistoricalDesktopReplacementKeyServiceFixture']:
 name=test+basename+'.java';s=(root/name).read_text();assert 'NativeBusinessRequestAuthority' in s;s=s.replace('NativeBusinessRequestAuthority','HistoricalNativeBusinessRequestScopeFixture');edits[name]=s
name=test+'NativeDiagnosticWorkbenchEmployee.java';s=(root/name).read_text();assert s.count('.currentAuthority()')==2;s=s.replace('.currentAuthority()','.historicalScope()').replace('getBeanProvider(NativeBusinessRequestAuthority.class)','getBeanProvider(HistoricalNativeBusinessRequestScopeFixture.class)');edits[name]=s
name=test+'NativeTurnActivationIT.java';s=(root/name).read_text()
for a,b in [('businessAuthority().currentAuthority()','businessAuthority().historicalScope()'),('beans.registerSingleton("authority",authority.currentAuthority())','beans.registerSingleton("authority",authority.historicalScope())'),('new HistoricalNativeCredentialReplacementIntentFixture(store,authority.currentAuthority(),','new HistoricalNativeCredentialReplacementIntentFixture(store,authority.historicalScope(),'),('getBeanProvider(NativeBusinessRequestAuthority.class)','getBeanProvider(HistoricalNativeBusinessRequestScopeFixture.class)')]:
 assert a in s,a;s=s.replace(a,b)
needle='        var after=store.tx(()->current.executionDeadlineCommit(original));assertEquals(deadline.expiresAt(),after.expiresAt());assertFalse(after.maySend());for(String table:tables)assertEquals(before.get(table),all(table),table);';assert s.count(needle)==1
extra='''        for(Phase phase:Phase.values()){
            var denied=assertThrows(EnterpriseException.class,()->store.tx(()->current.currentCommit(original.owner().credentialId(),uuid(),phase)));assertEquals(410,denied.status());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",denied.code());
        }
        var observationDenied=assertThrows(EnterpriseException.class,()->store.tx(()->current.authenticatedObserveCommit(original.owner().credentialId(),uuid())));assertEquals(410,observationDenied.status());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",observationDenied.code());
'''
s=s.replace(needle,extra+needle);edits[name]=s
name=test+'LegacyAdmissionScopeRetirementTest.java';assert not (root/name).exists();edits[name]='''package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.DesktopModelCatalogService;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.dromara.web.enterprise.gateway.GatewayRequestHoldStore.Phase;

@Tag("unit")
class LegacyAdmissionScopeRetirementTest {
    private final EnterpriseStore store=mock(EnterpriseStore.class);
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final ExecutionInstanceService instances=mock(ExecutionInstanceService.class);
    private final ExecutionAdmissionPolicy admission=mock(ExecutionAdmissionPolicy.class);
    private final DesktopModelCatalogService catalog=mock(DesktopModelCatalogService.class);
    private final TaskExecutionLimitService limits=mock(TaskExecutionLimitService.class);
    private final AiJson json=mock(AiJson.class);
    private final NativeBusinessRequestAuthority current=new NativeBusinessRequestAuthority(store,sessions,instances,admission,catalog,limits,json);
    @AfterEach void noDependencyAccess(){verifyNoInteractions(store,sessions,instances,admission,catalog,limits,json);}
    @ParameterizedTest @EnumSource(Phase.class)
    void originalScopeCannotBeCreatedOrRefreshedForAnyPhase(Phase phase){
        assertRetired(()->current.currentCommit(UUID.randomUUID().toString(),UUID.randomUUID().toString(),phase));
        assertRetired(()->current.currentCommit(null,null,phase));
    }
    @Test void authenticatedObservationCannotRegisterACommitCallbackOrInspectSource(){
        assertRetired(()->current.authenticatedObserveCommit(UUID.randomUUID().toString(),UUID.randomUUID().toString()));
        assertRetired(()->current.authenticatedObserveCommit(null,null));
    }
    private static void assertRetired(org.junit.jupiter.api.function.Executable call){var failure=assertThrows(EnterpriseException.class,call);assertEquals(410,failure.status());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",failure.code());}
}
'''
base=json.loads((out/'baseline.json').read_text())
for n in edits:
 if n in base:assert hashlib.sha256((root/n).read_bytes()).hexdigest()==base[n],n
for n,s in edits.items():(root/n).write_text(s)
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(json.dumps({'modifiedExistingJava':sum(n in base for n in edits),'newTestFiles':sum(n not in base for n in edits),'newProductionInterfacesOrState':False}))
