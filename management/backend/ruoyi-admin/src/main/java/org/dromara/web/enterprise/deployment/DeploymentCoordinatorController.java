package org.dromara.web.enterprise.deployment;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.common.core.utils.ServletUtils;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import static org.dromara.web.enterprise.deployment.DeploymentCoordinatorService.*;

/** SaIgnore applies only after the dedicated physical TLS/service gate; it is never a path-only Web exemption. */
@RestController @SaIgnore @RequestMapping("/internal/ai/deployment")
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.deployment.enabled"},havingValue="true")
public final class DeploymentCoordinatorController {
    private final DeploymentCoordinatorService coordinator;private final AiJson json;private final DeploymentLoadAuthority authority;
    private final org.springframework.beans.factory.ObjectProvider<DockerPackageLoader> loader;
    private final org.springframework.beans.factory.ObjectProvider<DeploymentNodeObserver> observer;
    private final DeploymentProxyAuthority proxyAuthority;private final org.springframework.beans.factory.ObjectProvider<DeploymentProxyObserver> proxyObserver;
    private final DeploymentDeletionAuthority deletionAuthority;
    public record LoadRequest(int schemaVersion,String leaseId,long fence,ServingSetService.Target target) { }
    public record ProbeRequest(int schemaVersion,String leaseId,long fence,ServingSetService.Target target,String eventId,String evidenceRef) { }
    public record ReceiveRequest(int schemaVersion,String leaseId,long fence) { }
    public record ProxyProbeRequest(int schemaVersion,String leaseId,long fence,String eventId,String evidenceRef) { }
    public record DeleteRequest(int schemaVersion,String leaseId,long fence,ResourceReferenceService.Resource resource,String stepId) { }
    public DeploymentCoordinatorController(DeploymentCoordinatorService coordinator,AiJson json,DeploymentLoadAuthority authority,org.springframework.beans.factory.ObjectProvider<DockerPackageLoader> loader,org.springframework.beans.factory.ObjectProvider<DeploymentNodeObserver> observer,DeploymentProxyAuthority proxyAuthority,org.springframework.beans.factory.ObjectProvider<DeploymentProxyObserver> proxyObserver,DeploymentDeletionAuthority deletionAuthority){this.coordinator=coordinator;this.json=json;this.authority=authority;this.loader=loader;this.observer=observer;this.proxyAuthority=proxyAuthority;this.proxyObserver=proxyObserver;this.deletionAuthority=deletionAuthority;}
    @PostMapping("/claims") public ResponseEntity<R<Claim>> claims(@RequestBody String body) {
        AiJson.query(Set.of());var claim=coordinator.claim(principal(),read(body,ClaimsRequest.class));return claim.map(value->ResponseEntity.ok(R.ok(value))).orElseGet(()->ResponseEntity.noContent().build());
    }
    @PostMapping("/claims/{operationId}/renew") public R<DeploymentLeaseService.Lease> renew(@PathVariable String operationId,@RequestBody String body) {
        AiJson.query(Set.of());return R.ok(coordinator.renew(principal(),operationId,read(body,RenewRequest.class)));
    }
    @GetMapping("/releases/{releaseId}") public R<Projection> release(@PathVariable String releaseId) {AiJson.query(Set.of());return R.ok(coordinator.get(principal(),releaseId));}
    @PostMapping("/releases/{releaseId}/observations") public R<ServingSetService.Receipt> observe(@PathVariable String releaseId,@RequestBody String body) {
        AiJson.query(Set.of());return R.ok(coordinator.observe(principal(),releaseId,read(body,ObservationRequest.class)));
    }
    @PostMapping("/releases/{releaseId}/reconcile") public R<Reconciliation> reconcile(@PathVariable String releaseId,@RequestBody String body) {
        AiJson.query(Set.of());return R.ok(coordinator.reconcile(principal(),releaseId,read(body,ReconcileRequest.class)));
    }
    @PostMapping("/releases/{releaseId}/actions/load") public R<DockerPackageLoader.LoadedNode> load(@PathVariable String releaseId,@RequestBody String body) {
        AiJson.query(Set.of());var request=read(body,LoadRequest.class);if(request.schemaVersion()!=1) throw AiJson.invalid();
        var grant=authority.authorize(principal(),request.leaseId(),request.fence(),releaseId,request.target());
        var executor=loader.getIfAvailable();if(executor==null) throw new org.dromara.web.enterprise.EnterpriseException("DEPLOYMENT_EXECUTOR_UNAVAILABLE",503,"受控加载执行端尚未配置");
        return R.ok(executor.load(grant));
    }
    @PostMapping("/releases/{releaseId}/observations/probe") public R<DeploymentEvidenceVerifier.SignedNode> probe(@PathVariable String releaseId,@RequestBody String body) {
        AiJson.query(Set.of());var request=read(body,ProbeRequest.class);if(request.schemaVersion()!=1) throw AiJson.invalid();
        DeploymentEvidenceVerifier.uuid(request.eventId());DeploymentEvidenceVerifier.uuid(request.evidenceRef());
        var grant=authority.authorize(principal(),request.leaseId(),request.fence(),releaseId,request.target());
        var hostObserver=observer.getIfAvailable();if(hostObserver==null) throw new org.dromara.web.enterprise.EnterpriseException("NODE_OBSERVER_UNAVAILABLE",503,"独立节点观察执行端尚未配置");
        return R.ok(hostObserver.probe(grant,request.eventId(),request.evidenceRef()));
    }
    @PostMapping("/releases/{releaseId}/actions/receive") public R<DockerPackageLoader.LoadedProxy> receive(@PathVariable String releaseId,@RequestBody String body) {
        AiJson.query(Set.of());var request=read(body,ReceiveRequest.class);if(request.schemaVersion()!=1)throw AiJson.invalid();
        var grant=proxyAuthority.authorize(principal(),request.leaseId(),request.fence(),releaseId);var executor=loader.getIfAvailable();
        if(executor==null)throw new org.dromara.web.enterprise.EnterpriseException("DEPLOYMENT_EXECUTOR_UNAVAILABLE",503,"受控接收代理执行端尚未配置");
        return R.ok(executor.receive(grant));
    }
    @PostMapping("/releases/{releaseId}/observations/proxy-probe") public R<DeploymentEvidenceVerifier.SignedProxy> proxyProbe(@PathVariable String releaseId,@RequestBody String body) {
        AiJson.query(Set.of());var request=read(body,ProxyProbeRequest.class);if(request.schemaVersion()!=1)throw AiJson.invalid();
        DeploymentEvidenceVerifier.uuid(request.eventId());DeploymentEvidenceVerifier.uuid(request.evidenceRef());
        var grant=proxyAuthority.authorize(principal(),request.leaseId(),request.fence(),releaseId);var host=proxyObserver.getIfAvailable();
        if(host==null)throw new org.dromara.web.enterprise.EnterpriseException("PROXY_OBSERVER_UNAVAILABLE",503,"独立代理观察执行端尚未配置");
        return R.ok(host.probe(grant,request.eventId(),request.evidenceRef()));
    }
    @PostMapping("/resources/actions/delete") public R<DockerPackageLoader.DeletedNode> delete(@RequestBody String body) {
        AiJson.query(Set.of());var request=read(body,DeleteRequest.class);if(request.schemaVersion()!=1)throw AiJson.invalid();
        var executor=loader.getIfAvailable();if(executor==null)throw new org.dromara.web.enterprise.EnterpriseException("DEPLOYMENT_EXECUTOR_UNAVAILABLE",503,"受控删除执行端尚未配置");
        return R.ok(executor.delete(deletionAuthority.authorize(principal(),request.leaseId(),request.fence(),request.resource(),request.stepId())));
    }
    private <T>T read(String body,Class<T> type){if(body==null || body.length()>131072) throw AiJson.invalid();return json.read(body,type);}
    private static DeploymentServiceIdentity.Principal principal(){return DeploymentServiceIdentity.principal(ServletUtils.getRequest());}
}
