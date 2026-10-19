package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeV1Contracts.*;

/** Frozen native ownership only. Runtime qualification, model grants and dispatch remain the execution owner's responsibility. */
public final class NativeExecutionKeyContext {
    public static final String LEGACY="LEGACY_PACKAGE_V1";
    public record Snapshot(long userId,long modelId,long modelRevision,long priceRevision,String route,KeyBinding binding) { }
    private final EnterpriseStore store;private final NativeKeyBindingResolver resolver;
    public NativeExecutionKeyContext(EnterpriseStore store,NativeKeyBindingResolver resolver){this.store=Objects.requireNonNull(store);this.resolver=resolver;}
    /** Native mapping or native price never falls back to the legacy route. Caller holds the enterprise/control lock. */
    public Snapshot freeze(String bindingId){
        if(!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Native Key context requires a short transaction");
        var rows=store.jdbc().queryForList("""
            select b.model_id,b.model_revision,b.purpose,t.subject_type,t.subject_id,m.active_revision,m.active_price_revision,
                coalesce(p.price_revision,m.active_price_revision) price_revision,pr.cost_source,n.route,
                exists(select 1 from enterprise_ai_native_model_mapping v where v.model_id=b.model_id and v.model_revision=b.model_revision) native_mapping,
                exists(select 1 from enterprise_ai_native_model_credential c join enterprise_ai_native_provider_credential s on s.operation_id=c.credential_operation_id
                    join enterprise_ai_operation o on o.id=s.operation_id join enterprise_ai_provider provider on provider.id=s.provider_id
                    where (c.model_id,c.model_revision,c.price_revision)=(n.model_id,n.model_revision,n.price_revision)
                    and s.send_state='SEND_CLAIMED' and s.write_ack_at is not null and not o.cancel_requested and o.state not in ('FAILED','CANCELLED')
                    and provider.state<>'ARCHIVED' and not exists(select 1 from enterprise_ai_native_credential_reference_fence f
                        where f.provider_id=s.provider_id and f.credential_version=s.credential_version)) native_credential_available
            from enterprise_ai_binding b join enterprise_ai_task t on t.id=b.task_id join enterprise_ai_model m on m.id=b.model_id
            left join enterprise_ai_generation_preparation p on p.binding_id=b.id
            left join enterprise_ai_price_revision pr on pr.model_id=b.model_id and pr.model_revision=b.model_revision
                and pr.revision=coalesce(p.price_revision,m.active_price_revision)
            left join enterprise_ai_native_model_revision n on (n.model_id,n.model_revision,n.price_revision)=(pr.model_id,pr.model_revision,pr.revision)
            where b.id=?::uuid
            """,bindingId);
        if(rows.size()!=1)throw unavailable();var row=rows.getFirst();
        if(!Boolean.TRUE.equals(row.get("native_mapping")) && !"LITELLM_NATIVE".equals(row.get("cost_source")))return null;
        if(resolver==null || !"BUSINESS".equals(row.get("purpose")) || !"USER".equals(row.get("subject_type"))
            || !"LITELLM_NATIVE".equals(row.get("cost_source")) || row.get("route")==null || !Boolean.TRUE.equals(row.get("native_credential_available"))
            || !Objects.equals(row.get("active_revision"),row.get("model_revision"))
            || !Objects.equals(row.get("active_price_revision"),row.get("price_revision")))throw unavailable();
        final long user;try{user=Long.parseLong(row.get("subject_id").toString());}catch(RuntimeException invalid){throw unavailable();}
        return new Snapshot(user,number(row,"model_id"),number(row,"model_revision"),number(row,"price_revision"),row.get("route").toString(),resolver.resolve(user));
    }
    /** New use requires current ownership. Cleanup always uses the original snapshot even after this check fails. */
    public void requireCurrent(Map<String,Object> row){
        if(!isNative(row))return;
        var current=freeze(row.get("binding_id").toString());
        if(current==null || current.userId()!=number(row,"native_user_id") || current.modelId()!=number(row,"native_model_id")
            || current.modelRevision()!=number(row,"native_model_revision") || current.priceRevision()!=number(row,"native_price_revision")
            || !current.route().equals(row.get("route")) || !current.binding().equals(binding(row)))throw unavailable();
    }
    public static boolean isNative(Map<String,Object> row){
        Object version=row.get("contract_version");if(VERSION.equals(version))return true;if(LEGACY.equals(version))return false;throw unavailable();
    }
    public static KeySpecification specification(Map<String,Object> row){
        if(!isNative(row))throw unavailable();
        return new KeySpecification(row.get("id").toString(),row.get("binding_id").toString(),row.get("route").toString(),
            LiteLlmAdminAdapter.Protocol.valueOf(row.get("protocol").toString()),binding(row));
    }
    private static KeyBinding binding(Map<String,Object> row){try{return NativeProtocolJson.read(row.get("native_binding").toString(),KeyBinding.class);}catch(RuntimeException invalid){throw unavailable();}}
    private static long number(Map<String,Object> row,String key){return EnterpriseStore.number(row.get(key));}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_KEY_BINDING_UNAVAILABLE",409,"原生 Key 预算归属或模型价格版本无法核验");}
}
