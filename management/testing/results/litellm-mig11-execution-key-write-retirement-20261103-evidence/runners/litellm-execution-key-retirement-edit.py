from pathlib import Path
import re,json,shutil,importlib.util
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-execution-key-write-retirement-20261103-evidence';main=root/'management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise';test=root/'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise'
spec=importlib.util.spec_from_file_location('methods','/tmp/litellm-task-retirement-methods.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
renames={'GatewayCredentialService':'HistoricalGatewayCredentialFixture','GatewayBindingLeaseService':'HistoricalGatewayBindingLeaseFixture','GatewayCredentialIntentService':'HistoricalGatewayCredentialIntentFixture','DesktopCredentialService':'HistoricalDesktopCredentialServiceFixture','DesktopCredentialController':'HistoricalDesktopCredentialControllerFixture'}
def mapped(s):
 for a,b in renames.items():s=re.sub(r'\b'+a+r'\b(?!\.(?:Metadata|ReadObservation|RequestLogObservation|Lease)\b)',b,s)
 return s

def cut(s,name,doc=False):
 a,b=m.span(s,name)
 if doc:
  line=s[:a].splitlines(keepends=True)[-1] if a else ''
  if line.startswith('    /**') and line.rstrip().endswith('*/'):a-=len(line)
 return s[:a]+s[b:]

def replace(s,name,new):a,b=m.span(s,name);return s[:a]+new+s[b:]
def write_new(p,s):assert not p.exists(),p;p.write_text(s)
# Historical lease issuer. Every retained read/revoke/expire delegates to actual production.
original=(main/'gateway/GatewayBindingLeaseService.java').read_text();s=mapped(original);s=cut(s,'Lease');s=s.replace('import java.util.*;','import java.util.*;\nimport static org.dromara.web.enterprise.gateway.GatewayBindingLeaseService.Lease;')
s=s.replace('    private final EnterpriseStore store;','    private final GatewayBindingLeaseService current;\n    private final EnterpriseStore store;',1).replace('this.store=store;}','this.store=store;this.current=new GatewayBindingLeaseService(store);}',1)
for n,args,params in [('get','String leaseId','leaseId'),('revoke','String leaseId','leaseId'),('expire','String leaseId','leaseId'),('requireCurrent','String leaseId,String bindingId,String sessionRef,String executionInstanceId','leaseId,bindingId,sessionRef,executionInstanceId'),('requirePreparing','String leaseId,String bindingId,String sessionRef,String executionInstanceId','leaseId,bindingId,sessionRef,executionInstanceId')]:s=replace(s,n,f'    public Lease {n}({args})'+'{return current.'+n+'('+params+');}\n')
s=s.replace('\n    /** Internal authorized', '\n    public GatewayBindingLeaseService currentService(){return current;}\n    /** Internal authorized',1);write_new(test/'gateway/HistoricalGatewayBindingLeaseFixture.java',s)
# Historical durable intent, now entirely test-only.
s=mapped((main/'gateway/GatewayCredentialIntentService.java').read_text());write_new(test/'gateway/HistoricalGatewayCredentialIntentFixture.java',s)
# Historical network writer. Original metadata/read/cleanup contracts are owned by production.
original=(main/'gateway/GatewayCredentialService.java').read_text();s=mapped(original)
for n in ['Metadata','ReadObservation','RequestLogObservation']:s=cut(s,n)
s=s.replace('import java.util.*;','import java.util.*;\nimport static org.dromara.web.enterprise.gateway.GatewayCredentialService.Metadata;\nimport static org.dromara.web.enterprise.gateway.GatewayCredentialService.ReadObservation;\nimport static org.dromara.web.enterprise.gateway.GatewayCredentialService.RequestLogObservation;')
s=s.replace('    private final EnterpriseStore store;','    private final GatewayCredentialService current;\n    private final EnterpriseStore store;',1)
needle='this.store=store;this.leases=leases;';assert needle in s;s=s.replace(needle,'this.current=new GatewayCredentialService(store,nativeV1,deliveries,ownership);'+needle,1)
for n,typ in [('get','Metadata'),('revoke','Metadata'),('reconcile','Metadata'),('observeOriginalKey','ReadObservation'),('observeOriginalRequestLog','RequestLogObservation')]:s=replace(s,n,f'    public {typ} {n}(String id)'+'{return current.'+n+'(id);}\n')
s=s.replace('    /** Public owner supplies','    public GatewayCredentialService currentService(){return current;}\n    /** Public owner supplies',1);write_new(test/'gateway/HistoricalGatewayCredentialFixture.java',s)
# A test-only runtime extends the current read/cleanup runtime; no production interface is introduced.
write_new(test/'gateway/HistoricalNativeCredentialRuntimeFixture.java','''package org.dromara.web.enterprise.gateway;

/** Explicit legacy writer fixture; current cleanup and diagnostics always receive the production coordinator. */
@FunctionalInterface
public interface HistoricalNativeCredentialRuntimeFixture extends NativeCredentialRuntime {
    HistoricalGatewayCredentialFixture historicalCoordinator();
    @Override default GatewayCredentialService coordinator(){return historicalCoordinator().currentService();}
}
''')
# Historical Desktop owner and controller keep original writer contracts only in explicitly loaded tests.
original=(main/'execution/DesktopCredentialService.java').read_text();s=mapped(original).replace('@Service\n','').replace('@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")\n','').replace('import org.springframework.stereotype.Service;\n','').replace('import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;\n','')
s=s.replace('    private final EnterpriseStore store;','    private final DesktopCredentialService current;\n    private final EnterpriseStore store;',1);needle='this.store=store;this.sessions=sessions;';assert needle in s;s=s.replace(needle,'this.current=new DesktopCredentialService(store,sessions);'+needle,1)
s=replace(s,'operation','    public Map<String,Object> operation(String operationId){return current.operation(operationId);}\n');s=s.replace('accepted.runtime().coordinator().withCurrentAuthority','((HistoricalNativeCredentialRuntimeFixture)accepted.runtime()).historicalCoordinator().withCurrentAuthority');write_new(test/'execution/HistoricalDesktopCredentialServiceFixture.java',s)
s=mapped((main/'execution/DesktopCredentialController.java').read_text()).replace('@RestController\n','@org.springframework.boot.test.context.TestComponent\n@RestController\n',1);write_new(test/'execution/HistoricalDesktopCredentialControllerFixture.java',s)
# Reduce Desktop owner to exact original operation reads.
original=(main/'execution/DesktopCredentialService.java').read_text();s='''package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import static org.dromara.web.enterprise.execution.DesktopCredentialProof.*;

/** Original operation metadata only; task credential challenge, issue and claim producers have exited. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopCredentialService {
    private record Live(EnterpriseActor actor,EnterpriseSessions.DesktopOrigin origin){ }
    private final EnterpriseStore store;private final EnterpriseSessions sessions;
    public DesktopCredentialService(EnterpriseStore store,EnterpriseSessions sessions){this.store=store;this.sessions=sessions;}
'''
for n in ['operation','receipt','live','commit','missing']:s+=m.method(original,n)
s+='}\n';(main/'execution/DesktopCredentialService.java').write_text(s)
original=(main/'execution/DesktopCredentialController.java').read_text();s='''package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletResponse;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.*;

/** Original task credential reads; retired writes deny after Desktop authentication. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopCredentialController {
    private final DesktopCredentialService credentials;private final EnterpriseSessions sessions;
    public DesktopCredentialController(DesktopCredentialService credentials,EnterpriseSessions sessions){this.credentials=credentials;this.sessions=sessions;}
'''
for n,path in [('challenge','credential-challenges'),('issue','credentials:issue'),('claim','credentials:claim')]:s+=f'    @PostMapping("/tasks/{{taskId}}/{path}") public '+('void' if n=='claim' else 'R<?>')+f' {n}(@PathVariable String taskId,@RequestBody String body'+(',HttpServletResponse response' if n=='claim' else '')+'){AiJson.query(Set.of());sessions.requireDesktop();throw retired();}\n'
s+=m.method(original,'operation')+m.method(original,'Create')+'    private static EnterpriseException retired(){return new EnterpriseException("LEGACY_EXECUTION_WRITE_RETIRED",410,"旧执行写入口已退出，请使用当前会话 Key");}\n}\n';(main/'execution/DesktopCredentialController.java').write_text(s)
# Retain cleanup/UNKNOWN/read implementation byte-identical, remove every create/deliver/renew producer.
p=main/'gateway/GatewayCredentialService.java';s=p.read_text();a=s.index('    private final EnterpriseStore store;');b=s.index('    /** Public owner supplies',a)
s=s[:a]+'''    private final EnterpriseStore store;private final NativeV1AdminAdapter nativeV1;private final GatewayCredentialDeliveryStore deliveries;private final GatewayCredentialOwnership ownership;
    public GatewayCredentialService(EnterpriseStore store,NativeV1AdminAdapter nativeV1,GatewayCredentialDeliveryStore deliveries,GatewayCredentialOwnership ownership){this.store=store;this.nativeV1=nativeV1;this.deliveries=deliveries;this.ownership=Objects.requireNonNull(ownership);}
'''+s[b:]
for n in ['withCurrentAuthority','withReplacementAuthority','prepare','execute','finish','claim','Claim','preparing','requireReplacementAction','current','delivery','context','generate']:s=cut(s,n,True)
s=s.replace('/** Internal credential coordinator. The actual task/session/OS-instance authority must authorize calls; no Web endpoint or automatic qualification. */','/** Original credential observation, UNKNOWN reconciliation and safety cleanup only. */');p.write_text(s)
p=main/'gateway/GatewayBindingLeaseService.java';s=p.read_text()
for n in ['issue','renew','requireRenewalWindowCommit','conflict']:s=cut(s,n,True)
s=s.replace('/** PG-clock temporal ownership. The admission/execution owner must separately establish current identity, permission and runtime qualification. */','/** Original lease observation and safety revocation/expiry only; no issue or renewal producer. */');p.write_text(s)
(main/'gateway/GatewayCredentialIntentService.java').unlink()
p=main/'gateway/NativeCredentialConfiguration.java';s=p.read_text().replace('AiJson json,ObjectProvider<NativeKeyBindingResolver> bindings,GatewayCredentialOwnership ownership','AiJson json,GatewayCredentialOwnership ownership').replace('new GatewayCredentialService(store,new GatewayBindingLeaseService(store),nativeApi,copies,bindings.getIfUnique(),ownership)','new GatewayCredentialService(store,nativeApi,copies,ownership)');p.write_text(s)
# Adapt only pre-existing historical test consumers from the preserved baseline.
for name in json.loads((out/'allowed.json').read_text()):
 if '/src/test/' not in name or name.endswith('NativeRequestFixtureIsolationTest.java'):continue
 p=root/name;s=mapped(p.read_text())
 # A lambda returning the historical writer also exposes the actual production reader for current cleanup.
 s=s.replace('(NativeCredentialRuntime)()->','(HistoricalNativeCredentialRuntimeFixture)()->')
 s=s.replace('a.runtime().coordinator().withReplacementAuthority','((HistoricalNativeCredentialRuntimeFixture)a.runtime()).historicalCoordinator().withReplacementAuthority')
 # Old optional HTTP harness uses the real current runtime's private adapters only through explicit test reflection.
 s=s.replace('nativeCredentialRuntime(store,JSON,providers.getBeanProvider(NativeKeyBindingResolver.class),ownership,','nativeCredentialRuntime(store,JSON,ownership,')
 needle='Arrays.fill(encryption,(byte)0);providers.registerSingleton("runtime",runtime);'
 if needle in s:s=s.replace(needle,'''Arrays.fill(encryption,(byte)0);
                    var historicalCoordinator=new HistoricalGatewayCredentialFixture(store,new HistoricalGatewayBindingLeaseFixture(store),(NativeV1AdminAdapter)org.springframework.test.util.ReflectionTestUtils.getField(runtime,"sessionApi"),(GatewayCredentialDeliveryStore)org.springframework.test.util.ReflectionTestUtils.getField(runtime,"delivery"),keyBindings,ownership);
                    providers.registerSingleton("runtime",(HistoricalNativeCredentialRuntimeFixture)()->historicalCoordinator);''')
 p.write_text(s)
# Actual Boot package scanning excludes all nine historical HTTP fixtures.
p=test/'gateway/NativeRequestFixtureIsolationTest.java';s=p.read_text();anchor='    }\n    @TestComponent';assert anchor in s;s=s.replace(anchor,'        assertTrue(application.getBeansOfType(org.dromara.web.enterprise.execution.HistoricalDesktopCredentialControllerFixture.class).isEmpty());\n'+anchor,1)
anchor='org.dromara.web.enterprise.execution.HistoricalDesktopReplacementKeyControllerFixture.class})';assert anchor in s;s=s.replace(anchor,'org.dromara.web.enterprise.execution.HistoricalDesktopReplacementKeyControllerFixture.class,org.dromara.web.enterprise.execution.HistoricalDesktopCredentialControllerFixture.class})',1);p.write_text(s)
shutil.copy2(__file__,out/'runners'/Path(__file__).name);shutil.copy2('/tmp/litellm-task-retirement-methods.py',out/'runners/method-helper.py');print('Retired task credential, gateway create/delivery and lease issue/renew producers; explicit historical fixtures added')
