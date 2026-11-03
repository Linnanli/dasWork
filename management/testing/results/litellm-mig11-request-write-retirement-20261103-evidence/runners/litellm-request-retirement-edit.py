from pathlib import Path
import shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-request-write-retirement-20261103-evidence';main='management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/';test='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/'
def original(name):return (out/'sources/original'/name).read_text()
def save(name,s):
 p=root/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(s)
def replace(s,a,b):
 assert s.count(a)==1,(a,s.count(a));return s.replace(a,b)
def block(s,a,b):return s[s.index(a):s.index(b)]
reg=original(main+'NativeRequestRegistrationStore.java');admit=original(main+'NativeRequestAdmissionStore.java')
for n in ['NativeRequestRegistrationStore','NativeRequestAdmissionStore','GatewayRequestRegistrationController','DesktopRequestRegistrationController','GatewayServiceConfiguration']:assert (root/main/(n+'.java')).read_text()==original(main+n+'.java')
reg_write=block(reg,'    /** Only the authenticated gateway','    /** Current gateway identity')
reg_helpers=block(reg,'    private boolean expire(','    private Snapshot snapshot(')+block(reg,'    private Registration read(','}\n')
# Capture the final helper section explicitly; no production read/discovery implementation is duplicated.
reg_helpers=block(reg,'    private boolean expire(','    private Snapshot snapshot(')+reg[reg.index('    private Registration read('):reg.rindex('}')]
reg_header=reg[:reg.index('/** V2 metadata')]+'''import static org.dromara.web.enterprise.gateway.NativeRequestRegistrationStore.*;

/** Test-only historical writes; all public reads/cancellation delegate to the current production store. */
public final class HistoricalNativeRequestRegistrationFixture {
    private final EnterpriseStore store;private final AiJson json;private final GatewayServiceIdentity identities;
    private final EnterpriseSessions sessions;private final ExecutionInstanceService instances;
    private final SecureRandom random=new SecureRandom();
    private final NativeRequestRegistrationStore current;
    public HistoricalNativeRequestRegistrationFixture(EnterpriseStore store,AiJson json,GatewayServiceIdentity identities,
        EnterpriseSessions sessions,ExecutionInstanceService instances){
        this.store=store;this.json=json;this.identities=identities;this.sessions=sessions;this.instances=instances;
        this.current=new NativeRequestRegistrationStore(store,json,identities,sessions,instances);
    }
'''
reg_delegates='''    public Registration get(GatewayServiceIdentity.Principal principal,String id){return current.get(principal,id);}
    public Snapshot snapshot(GatewayServiceIdentity.Principal principal,String id){return current.snapshot(principal,id);}
    public Snapshot desktopGet(String id){return current.desktopGet(id);}
    public List<Registration> desktopDiscover(GatewayRequestHoldStore.DiscoveryScope scope){return current.desktopDiscover(scope);}
    public List<Registration> desktopDiscover(GatewayRequestHoldStore.DiscoveryScope scope,List<String> additional){return current.desktopDiscover(scope,additional);}
    public Registration cancel(GatewayServiceIdentity.Principal principal,String id){return current.cancel(principal,id);}
'''
save(test+'HistoricalNativeRequestRegistrationFixture.java',reg_header+reg_write+reg_delegates+reg_helpers+'}\n')
new=replace(reg,reg_write,'');new=replace(new,block(reg,'    private boolean expire(','    private Registration row('),'')
new=replace(new,'import java.security.SecureRandom;\n','');new=replace(new,'import org.dromara.web.enterprise.execution.ExecutionProof;\n','');new=replace(new,'    private final SecureRandom random=new SecureRandom();\n','')
for marker in ['    private static void hash(','    private static EnterpriseException conflict(']:
 line=next(x+'\n' for x in new.splitlines() if x.startswith(marker));new=replace(new,line,'')
new=replace(new,'/** V2 metadata and Main proof only; versioned HTTP never interprets proof as final business admission. */','/** Retained V2 request history, discovery and cancellation; new registration/proof producers have exited. */');save(main+'NativeRequestRegistrationStore.java',new)
admit_write=block(admit,'    /** Main proof, current business checks','    /** Recover the original state')
admit_header=admit[:admit.index('/** V2 final business transaction')]+'''import org.dromara.web.enterprise.gateway.NativeRequestAdmissionStore.Result;
import org.dromara.web.enterprise.gateway.NativeRequestAdmissionStore.ExecutionDeadline;
import static org.dromara.web.enterprise.gateway.NativeRequestAdmissionStore.PROFILE;

/** Test-only historical admission producer; original reads, cancellation, completion and deadlines use production. */
public final class HistoricalNativeRequestAdmissionFixture {
    private final EnterpriseStore store;private final AiJson json;private final GatewayServiceIdentity identities;
    private final TaskExecutionLimitService limits;private final NativeBusinessRequestAuthority authority;
    private final NativeRequestAdmissionStore current;
    public HistoricalNativeRequestAdmissionFixture(EnterpriseStore store,AiJson json,GatewayServiceIdentity identities,
        TaskExecutionLimitService limits,NativeBusinessRequestAuthority authority){
        this.store=store;this.json=json;this.identities=identities;this.limits=limits;this.authority=authority;
        this.current=new NativeRequestAdmissionStore(store,json,identities,authority);
    }
'''
admit_delegates='''    public Result get(GatewayServiceIdentity.Principal principal,String id){return current.get(principal,id);}
    public Result cancel(GatewayServiceIdentity.Principal principal,String id){return current.cancel(principal,id);}
    public Result finish(GatewayServiceIdentity.Principal principal,String id,boolean transportFinished){return current.finish(principal,id,transportFinished);}
    public ExecutionDeadline executionDeadline(GatewayServiceIdentity.Principal principal,String id){return current.executionDeadline(principal,id);}
'''
save(test+'HistoricalNativeRequestAdmissionFixture.java',admit_header+admit_write+admit_delegates+admit[admit.index('    private Result result('):])
new=replace(admit,admit_write,'');new=replace(new,'import org.dromara.web.enterprise.execution.TaskExecutionLimitService;\n','');new=replace(new,'    private final TaskExecutionLimitService limits;private final NativeBusinessRequestAuthority authority;','    private final NativeBusinessRequestAuthority authority;')
new=replace(new,'        TaskExecutionLimitService limits,NativeBusinessRequestAuthority authority){','        NativeBusinessRequestAuthority authority){');new=replace(new,'this.identities=identities;this.limits=limits;this.authority=authority;','this.identities=identities;this.authority=authority;');new=replace(new,'/** V2 final business transaction; only its versioned gateway route can return the original send opportunity. */','/** Retained V2 original-state recovery and cleanup; the old final send producer has exited. */');save(main+'NativeRequestAdmissionStore.java',new)
for n in ['Gateway','Desktop']:
 name=n+'RequestRegistrationController';s=original(main+name+'.java');fixture='Historical'+name+'Fixture';s=s.replace(name,fixture).replace('NativeRequestRegistrationStore registrations','HistoricalNativeRequestRegistrationFixture registrations').replace('NativeRequestAdmissionStore admissions','HistoricalNativeRequestAdmissionFixture admissions');s=s.replace('/** Main owns discovery and proof only. The Desktop audience cannot invoke final admission or dispatch. */','/** Test-only historical HTTP protocol; excluded from production packaging. */').replace('/** Physical gateway mTLS only. Final admission is the last business operation before native dispatch. */','/** Test-only historical HTTP protocol; excluded from production packaging. */');save(test+fixture+'.java',s)
name='GatewayRequestRegistrationController.java';s=original(main+name)
a=block(s,'        AiJson.query(Set.of());var principal=GatewayServiceIdentity.principal(request);var input=NativeRequestProtocol.read(request,json,Registration.class);','    }\n    @GetMapping');s=replace(s,a,'        AiJson.query(Set.of());GatewayServiceIdentity.principal(request);throw legacyWriteRetired();\n')
a=block(s,'        AiJson.query(Set.of());var principal=GatewayServiceIdentity.principal(request);control(request);\n        return R.ok(NativeRequestProtocol.admission(admissions.admit','    }\n    @PostMapping(value="/{id}:cancel"');s=replace(s,a,'        AiJson.query(Set.of());GatewayServiceIdentity.principal(request);throw legacyWriteRetired();\n')
s=s[:s.rindex('}')]+'''    private static org.dromara.web.enterprise.EnterpriseException legacyWriteRetired() {
        return new org.dromara.web.enterprise.EnterpriseException("LEGACY_EXECUTION_WRITE_RETIRED",410,"旧任务凭据与请求准入已停止写入，请更新客户端使用当前会话链路");
    }
}
''';s=replace(s,'/** Physical gateway mTLS only. Final admission is the last business operation before native dispatch. */','/** Physical gateway mTLS history and cleanup; old register/admit endpoints remain explicitly closed. */');save(main+name,s)
name='DesktopRequestRegistrationController.java';s=original(main+name);s=replace(s,'import java.io.IOException;\n','import org.dromara.web.enterprise.EnterpriseSessions;\nimport org.dromara.web.enterprise.EnterpriseException;\n');s=replace(s,'    private final NativeRequestRegistrationStore registrations;private final AiJson json;','    private final NativeRequestRegistrationStore registrations;private final EnterpriseSessions sessions;');s=replace(s,'    public DesktopRequestRegistrationController(NativeRequestRegistrationStore registrations,AiJson json){this.registrations=registrations;this.json=json;}','    public DesktopRequestRegistrationController(NativeRequestRegistrationStore registrations,EnterpriseSessions sessions){this.registrations=registrations;this.sessions=sessions;}')
a=s[s.index('    @PostMapping(value="/{id}:prove"'):s.rindex('}')];s=replace(s,a,'''    @PostMapping(value="/{id}:prove",consumes="application/json") public R<Map<String,Object>> prove(@PathVariable String id,HttpServletRequest request) {
        AiJson.query(Set.of());sessions.requireDesktop();
        throw new EnterpriseException("LEGACY_EXECUTION_WRITE_RETIRED",410,"旧任务凭据与请求准入已停止写入，请更新客户端使用当前会话链路");
    }
''');s=replace(s,'/** Main owns discovery and proof only. The Desktop audience cannot invoke final admission or dispatch. */','/** Desktop history/discovery only; the old per-request proof write remains explicitly closed. */');save(main+name,s)
name='GatewayServiceConfiguration.java';s=original(main+name);s=replace(s,'TaskExecutionLimitService limits,NativeBusinessRequestAuthority authority){return new NativeRequestAdmissionStore(store,json,identities,limits,authority);}','NativeBusinessRequestAuthority authority){return new NativeRequestAdmissionStore(store,json,identities,authority);}');save(main+name,s)
# Historical harnesses construct old facts, while their read/cleanup calls use current stores through fixture delegation.
for name in ['NativeTurnActivationIT.java','NativeDiagnosticWorkbenchEmployee.java']:
 s=original(test+name)
 for typ,fixture in [('NativeRequestRegistrationStore','HistoricalNativeRequestRegistrationFixture'),('NativeRequestAdmissionStore','HistoricalNativeRequestAdmissionFixture')]:
  s=s.replace('new '+typ+'(', 'new '+fixture+'(').replace(typ+' ',fixture+' ')
 if name=='NativeTurnActivationIT.java':
  s=s.replace('GatewayRequestRegistrationController.class','HistoricalGatewayRequestRegistrationControllerFixture.class').replace('new DesktopRequestRegistrationController(','new HistoricalDesktopRequestRegistrationControllerFixture(')
 else:s=s.replace('DesktopRequestRegistrationController.class','HistoricalDesktopRequestRegistrationControllerFixture.class')
 save(test+name,s)
name='NativeDiagnosticWorkbenchRuntime.java';s=original(test+name);s=s.replace('GatewayRequestRegistrationController.class','HistoricalGatewayRequestRegistrationControllerFixture.class').replace('new GatewayRequestRegistrationController(','new HistoricalGatewayRequestRegistrationControllerFixture(');save(test+name,s)
name='NativeDiagnosticJdbcObservation.java';s=original(test+name);s=s.replace('caller.contains("NativeRequestAdmissionStore.admit:")','caller.contains("HistoricalNativeRequestAdmissionFixture.admit:")');s=s.replace('||caller.contains("NativeRequestAdmissionStore.")))','||caller.contains("NativeRequestAdmissionStore.")||caller.contains("HistoricalNativeRequestRegistrationFixture.")||caller.contains("HistoricalNativeRequestAdmissionFixture.")))');save(test+name,s)
(out/'runners').mkdir(exist_ok=True);shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print('Retired register/prove/admit production methods; preserved read/cleanup implementation and test-only historical producers.')
