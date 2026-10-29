package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.credential.NativeCredentialIntentRepository;
import org.dromara.web.enterprise.credential.NativeSecretContentHmac;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Duration;
import java.time.Instant;
import java.util.Objects;

/** Change-time configuration read on the pinned private management channel; no host or fleet attestation. */
public final class NativeManagedConfigurationService {
    public static final String PROFILE="NATIVE_MANAGED_CONFIGURATION_V2";
    public record Observed(String profile,String channelDigest,String runtimeId,Instant checkedAt,
        NativeProcessApiAdapter.ModelAdoption adoption,NativeProcessApiAdapter.PriceRetention priceRetention,
        NativeSecretContentHmac.Stamp credentialProof,String pricingDigest) { }
    private final EnterpriseStore store;
    private final NativeV1AdminAdapter admin;
    private final NativeProcessApiAdapter process;
    public NativeManagedConfigurationService(EnterpriseStore store,NativeV1AdminAdapter admin,NativeProcessApiAdapter process){
        this.store=store;this.admin=admin;this.process=process;
    }
    /** Two native read-only challenges share a bounded deadline; expected prices are never sent to the cost reader. */
    public Observed observe(String deployment,String model,String revision,String price,String costDigest,
        NativeCredentialIntentRepository.Plan credential,NativeWorkerChannelService.CostExpectation cost){
        if(TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Native configuration I/O must run outside PG");
        if(credential==null || cost==null || !costDigest.equals(cost.effectiveCostDigest()))throw unavailable();
        long deadline=System.nanoTime()+Duration.ofSeconds(8).toNanos();
        String channel=admin.channelDigest(),runtime=admin.teamPermissionWriterProcess();
        var secret=process.inspectCredentialWithin(runtime,deployment,credential.content(),credential.stamp().keyId(),remaining(deadline));
        var prices=process.inspectCostWithin(runtime,deployment,remaining(deadline));
        if(secret==null || prices==null || secret.model()==null || prices.model()==null
            || !credential.stamp().equals(secret.proof()) || !Objects.equals(secret.model().adoption(),prices.model().adoption())
            || secret.model().process()==null || prices.model().process()==null
            || !runtime.equals(secret.model().process().observation().processId())
            || !runtime.equals(prices.model().process().observation().processId())
            || !"ACCEPTING".equals(secret.model().process().observation().state())
            || !"ACCEPTING".equals(prices.model().process().observation().state())
            || prices.catalog()==null || !"CNY".equals(prices.declaredCurrency())
            || !NativeCostSchema.CATALOG_VERSION.equals(prices.catalog().revision())
            || !NativeCostSchema.normalize(cost.pricing()).equals(NativeCostSchema.normalize(prices.pricing()))
            || !NativeProcessApiAdapter.PriceRetention.expected().equals(prices.priceRetention())
            || !channel.equals(admin.channelDigest()))throw unavailable();
        var adopted=prices.model().adoption();
        if(adopted==null || !NativeV1Contracts.VERSION.equals(adopted.contractVersion())
            || !deployment.equals(adopted.deploymentId()) || !model.equals(adopted.modelId())
            || !revision.equals(adopted.modelRevision()) || !price.equals(adopted.priceRevision())
            || !("dw-model-"+model+"-r"+revision+"-p"+price).equals(adopted.route())
            || !costDigest.equals(adopted.effectiveCostDigest()))throw unavailable();
        remaining(deadline);
        return new Observed(PROFILE,channel,runtime,Instant.now(),adopted,prices.priceRetention(),secret.proof(),NativeCostSchema.pricingDigest(cost.pricing()));
    }
    /** Reuse the immutable check source until business/configuration changes, including a known runtime replacement. */
    public void requireCurrent(Observed source){
        if(source==null || !PROFILE.equals(source.profile()) || !admin.channelDigest().equals(source.channelDigest())
            || source.checkedAt()==null || source.checkedAt().isAfter(Instant.now())
            || !NativeProcessApiAdapter.PriceRetention.expected().equals(source.priceRetention())
            || source.adoption()==null || source.credentialProof()==null)throw unavailable();
        AiJson.uuid(source.runtimeId());
        // Existing change-time journals carry known replacements. Collector expiry never enters this comparison.
        Boolean replaced=store.jdbc().queryForObject("""
            select exists(select 1 from enterprise_ai_native_model_check_fleet_source s
                where s.contract_version='NATIVE_MANAGED_CONFIGURATION_V2'
                    and s.serving_source->>'channelDigest'=? and s.observed_at>?
                    and s.serving_source->>'runtimeId'<>?)
                or exists(select 1 from enterprise_ai_native_process_quiesce q where q.channel_digest=? and q.process_id=?::uuid)
                or exists(select 1 from enterprise_ai_native_permission_authentication a
                    where a.contract_version='NATIVE_PERMISSION_CHANGE_V2' and a.state='MATCHED'
                        and a.source->>'channelDigest'=? and a.completed_at>?
                        and a.observation->>'processId'<>?)
            """,Boolean.class,source.channelDigest(),java.sql.Timestamp.from(source.checkedAt()),source.runtimeId(),source.channelDigest(),source.runtimeId(),
            source.channelDigest(),java.sql.Timestamp.from(source.checkedAt()),source.runtimeId());
        if(Boolean.TRUE.equals(replaced))throw unavailable();
    }
    private static Duration remaining(long deadline){
        long nanos=deadline-System.nanoTime();if(nanos<=0)throw unavailable();return Duration.ofNanos(nanos);
    }
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_MANAGED_CONFIGURATION_UNAVAILABLE",409,"当前原生管理通道、模型、凭据或价格采用无法核对");}
}
