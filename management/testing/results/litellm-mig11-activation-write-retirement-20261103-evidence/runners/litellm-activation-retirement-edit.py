from pathlib import Path
import re,shutil,importlib.util
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-activation-write-retirement-20261103-evidence';main=root/'management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise';test=root/'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise'
spec=importlib.util.spec_from_file_location('methods','/tmp/litellm-task-retirement-methods.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def replace_method(s,name,new):a,b=m.span(s,name);return s[:a]+new+s[b:]
old=(main/'gateway/NativeBusinessRequestAuthority.java').read_text();turn=(main/'execution/NativeTurnActivationService.java').read_text()
fixture=turn.replace('NativeTurnActivationService','HistoricalNativeTurnActivationFixture').replace('@Service\n','').replace('@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")\n','').replace('import org.springframework.stereotype.Service;\n','').replace('import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;\n','');fixture=fixture.replace('/** Internal activation owner, called after the store verifies the Main signature. Supplies no HTTP, process or logical-request authority. */','/** Explicit historical activation fixture. Never a Spring bean or production send authority. */')
p=test/'execution/HistoricalNativeTurnActivationFixture.java';assert not p.exists();p.write_text(fixture)
header=old[:old.index('/** First-phase')]
body='''/** Historical confirmation/adoption only; current scope and original deadline reads delegate production. */
public final class HistoricalNativeBusinessRequestAuthorityFixture implements Authority {
    private final EnterpriseStore store;private final HistoricalNativeTurnActivationFixture activation;private final AiJson json;
    private final org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService permissions;
    private final NativeBusinessRequestAuthority current;
    public HistoricalNativeBusinessRequestAuthorityFixture(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,
        ExecutionAdmissionPolicy admission,DesktopModelCatalogService catalog,TaskExecutionLimitService limits,
        HistoricalNativeTurnActivationFixture activation,AiJson json){this(store,sessions,instances,admission,catalog,limits,activation,json,null);}
    public HistoricalNativeBusinessRequestAuthorityFixture(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,
        ExecutionAdmissionPolicy admission,DesktopModelCatalogService catalog,TaskExecutionLimitService limits,
        HistoricalNativeTurnActivationFixture activation,AiJson json,org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService permissions){
        this.store=store;this.activation=activation;this.json=json;this.permissions=permissions;
        this.current=new NativeBusinessRequestAuthority(store,sessions,instances,admission,catalog,limits,json);
    }
    NativeBusinessRequestAuthority currentAuthority(){return current;}
    @Override public Owner currentCommit(String credentialId,String logicalRequestId,Phase phase){return current.currentCommit(credentialId,logicalRequestId,phase);}
    @Override public Owner authenticatedObserveCommit(String credentialId,String logicalRequestId){return current.authenticatedObserveCommit(credentialId,logicalRequestId);}
'''
for name in ['confirmTurnCommit','confirmRegisteredTurnCommit','adoptCommit','requireDispatchCommit']:body+=m.method(old,name)
body+='''    NativeBusinessRequestAuthority.ReplacementScope requireReplacementSourceCommit(String credentialId,long expectedLeaseSequence){return current.requireReplacementSourceCommit(credentialId,expectedLeaseSequence);}
    NativeRequestAdmissionStore.ExecutionDeadline registeredExecutionDeadlineCommit(Hold original){return current.registeredExecutionDeadlineCommit(original);}
    @Override public ExecutionDeadline executionDeadlineCommit(Hold original){return current.executionDeadlineCommit(original);}
'''+m.method(old,'denied')+'}\n'
p=test/'gateway/HistoricalNativeBusinessRequestAuthorityFixture.java';assert not p.exists();p.write_text(header+body)
s=old.replace("/** First-phase business admission. Main's registered signing key proves possession, never OS/process provenance. */","/** Original business scope and sent-request deadlines only; legacy activation/adoption producers have exited. */")
s=s.replace('private final TaskExecutionLimitService limits;private final NativeTurnActivationService activation;private final AiJson json;','private final TaskExecutionLimitService limits;private final AiJson json;').replace('    private final org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService permissions;\n','')
a=s.index('    public NativeBusinessRequestAuthority(');b=s.index('    /** The authenticated gateway',a)
s=s[:a]+'''    public NativeBusinessRequestAuthority(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,
        ExecutionAdmissionPolicy admission,DesktopModelCatalogService catalog,TaskExecutionLimitService limits,AiJson json){
        this.store=store;this.sessions=sessions;this.instances=instances;this.admission=admission;this.catalog=catalog;this.limits=limits;this.json=json;
    }
'''+s[b:]
s=replace_method(s,'confirmTurnCommit','    @Override public void confirmTurnCommit(Hold original){throw retired();}\n')
s=replace_method(s,'confirmRegisteredTurnCommit','');s=replace_method(s,'adoptCommit','')
s=replace_method(s,'requireDispatchCommit','    @Override public void requireDispatchCommit(Hold original){throw retired();}\n')
s=s.replace('/** The store verifies the retained Main signature before this atomic real-turn activation. */','/** Retained protocol callback is closed; it cannot activate, adopt or withdraw any Key. */').replace('    /** Only the V2 final admission owner materializes this confirmed fact; no second confirm/claim transaction. */\n','').replace('/** Activation rechecks the frozen preparation, actual turn and task-wide limits before the single send claim. */','/** Retained protocol callback cannot grant a dispatch or register a commit hook. */')
s=s[:-2]+'    private static EnterpriseException retired(){return new EnterpriseException("LEGACY_EXECUTION_WRITE_RETIRED",410,"旧执行写入口已退出，请使用当前会话 Key");}\n}\n'
(main/'gateway/NativeBusinessRequestAuthority.java').write_text(s)
p=main/'gateway/GatewayServiceConfiguration.java';s=p.read_text();s=replace_method(s,'nativeBusinessRequestAuthority','''    NativeBusinessRequestAuthority nativeBusinessRequestAuthority(EnterpriseStore store,EnterpriseSessions sessions,ExecutionInstanceService instances,
        ExecutionAdmissionPolicy admission,DesktopModelCatalogService catalog,TaskExecutionLimitService limits,AiJson json){
        return new NativeBusinessRequestAuthority(store,sessions,instances,admission,catalog,limits,json);
    }
''');p.write_text(s)
(main/'execution/NativeTurnActivationService.java').unlink()
p=test/'gateway/NativeTurnActivationIT.java';s=p.read_text().replace('NativeTurnActivationService','HistoricalNativeTurnActivationFixture').replace('new NativeBusinessRequestAuthority(', 'new HistoricalNativeBusinessRequestAuthorityFixture(').replace('private NativeBusinessRequestAuthority businessAuthority()', 'private HistoricalNativeBusinessRequestAuthorityFixture businessAuthority()');s=s.replace('store,businessAuthority(),new GatewayBindingLeaseService','store,businessAuthority().currentAuthority(),new GatewayBindingLeaseService').replace('registerSingleton("authority",businessAuthority())','registerSingleton("authority",businessAuthority().currentAuthority())').replace('registerSingleton("authority",authority)','registerSingleton("authority",authority.currentAuthority())');p.write_text(s)
p=test/'gateway/HistoricalNativeRequestAdmissionFixture.java';s=p.read_text().replace('NativeBusinessRequestAuthority authority','HistoricalNativeBusinessRequestAuthorityFixture authority').replace('new NativeRequestAdmissionStore(store,json,identities,authority)','new NativeRequestAdmissionStore(store,json,identities,authority.currentAuthority())');p.write_text(s)
p=test/'gateway/NativeDiagnosticWorkbenchEmployee.java';s=p.read_text().replace('new NativeTurnActivationService(', 'new HistoricalNativeTurnActivationFixture(').replace('new NativeBusinessRequestAuthority(', 'new HistoricalNativeBusinessRequestAuthorityFixture(').replace('limits,(NativeBusinessRequestAuthority)authority.get())','limits,(HistoricalNativeBusinessRequestAuthorityFixture)authority.get())').replace('registerSingleton("authority",authority.get())','registerSingleton("authority",((HistoricalNativeBusinessRequestAuthorityFixture)authority.get()).currentAuthority())').replace('store,(NativeBusinessRequestAuthority)authority.get(),new GatewayBindingLeaseService','store,((HistoricalNativeBusinessRequestAuthorityFixture)authority.get()).currentAuthority(),new GatewayBindingLeaseService');p.write_text(s)
shutil.copy2(__file__,out/'runners'/Path(__file__).name);shutil.copy2('/tmp/litellm-task-retirement-methods.py',out/'runners/method-helper.py');print('Production producers removed; historical fixture adapters written')
