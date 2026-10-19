package org.dromara.web.enterprise.integration;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.model.AiCatalogPolicy;
import org.dromara.web.enterprise.credential.SecretVersionStore;
import org.dromara.web.enterprise.credential.NativeProviderCredentialCapabilities;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import static org.dromara.web.enterprise.model.AiCatalogContracts.*;

/** Actual draft readiness; no probe, coordinator or qualification evidence is fabricated. */
@RestController
@RequestMapping("/enterprise/ai")
@SaIgnore
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class IntegrationStatusController {
    private final EnterpriseStore store;private final EnterpriseSessions sessions;private final AiCatalogPolicy policy;private final SecretVersionStore secrets;private final NativeProviderCredentialCapabilities nativeCredentials;
    public IntegrationStatusController(EnterpriseStore store,EnterpriseSessions sessions,AiCatalogPolicy policy,SecretVersionStore secrets,NativeProviderCredentialCapabilities nativeCredentials){this.store=store;this.sessions=sessions;this.policy=policy;this.secrets=secrets;this.nativeCredentials=nativeCredentials;}
    @GetMapping("/capabilities")
    public R<Capabilities> capabilities(){AiJson.query(Set.of());sessions.requireAiAdmin();var value=policy.capabilities(secrets.ready());
        return R.ok(new Capabilities(value.protocolProfiles(),value.credentialFields(),value.modelCapabilities(),value.pricingProfiles(),value.checkSuites(),value.limits(),value.readiness(),nativeCredentials.describe()));}
    @GetMapping("/integration-status")
    public R<IntegrationStatus> status(){
        AiJson.query(Set.of());EnterpriseActor actor=sessions.requireAiAdmin();return R.ok(store.tx(()->{
            store.lockInstance();store.requireCurrentActor(actor);
            long unresolved=store.jdbc().queryForObject("select count(*) from enterprise_ai_operation where state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED') or cleanup_state in ('PENDING','RUNNING','UNKNOWN','FAILED')",Long.class);
            return new IntegrationStatus(policy.capabilities().readiness().state(),List.of("GATEWAY_ADMISSION_NOT_CONNECTED","PRICE_ACCOUNTING_NOT_CONNECTED",
                "BODY_STORAGE_NOT_CONNECTED","NATIVE_RUNTIME_NOT_QUALIFIED"),new Coordinator("NOT_CONNECTED",null,true),List.of(),unresolved,Instant.now().toString());
        }));
    }
    @PostMapping({"/providers/{id}/enable","/models/{id}/activate","/models/{id}/checks"})
    public R<Void> onlineUnavailable(){sessions.requireAiAdmin();throw new EnterpriseException("CAPABILITY_UNAVAILABLE",503,"在线检查与启用尚未接入，请查看接入状态");}
    @GetMapping("/models/{id}/checks")
    public R<Void> checkHistoryUnavailable(){sessions.requireAiAdmin();throw new EnterpriseException("CAPABILITY_UNAVAILABLE",503,"检查报告领域尚未接入");}
    @GetMapping("/model-checks/{checkId}")
    public R<Void> checkReportUnavailable(){sessions.requireAiAdmin();throw new EnterpriseException("CAPABILITY_UNAVAILABLE",503,"检查报告领域尚未接入");}
}
