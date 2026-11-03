package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.time.Instant;
import java.util.*;

/** Local eligibility after explicit enable; no network, D01 recursion, legacy diagnostic or fee prerequisite. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeCurrentModelEligibility {
    private final EnterpriseStore store;private final AiJson json;private final NativeCurrentModelQualificationService qualification;private final NativeCnyPriceSource cny;
    public NativeCurrentModelEligibility(EnterpriseStore store,AiJson json,NativeCurrentModelQualificationService qualification,NativeCnyPriceSource cny){
        this.store=store;this.json=json;this.qualification=qualification;this.cny=cny;
    }
    public List<String> blockedReasons(long model){return store.readSnapshot(()->evaluate(model));}
    private List<String> evaluate(long model){
        var current=qualification.snapshot(model);var reasons=new LinkedHashSet<>(current.blockers());
        var rows=store.jdbc().queryForList("""
            select a.*,m.active_revision,m.active_price_revision from enterprise_ai_model m join enterprise_ai_native_current_activation a
                on a.model_id=m.id and a.command_id=m.current_native_activation_command_id where m.id=?
            """,model);
        if(rows.size()!=1){reasons.add("NATIVE_CURRENT_ENABLE_REQUIRED");return List.copyOf(reasons);}
        var receipt=rows.getFirst();
        if(!"CONFIRMED".equals(receipt.get("state")))reasons.add("NATIVE_CURRENT_ENABLE_UNCONFIRMED");
        if(!matches(current,receipt))reasons.add("NATIVE_CURRENT_ENABLE_SOURCE_CHANGED");
        try{cny.requireCurrent(json.read(receipt.get("cny_proof").toString(),NativeCnyPriceSource.CurrentSource.class),Instant.now());}
        catch(EnterpriseException unavailable){reasons.add("NATIVE_CNY_SOURCE_UNVERIFIED");}
        return List.copyOf(reasons);
    }
    static boolean matches(NativeCurrentModelQualificationService.Snapshot current,Map<String,Object> receipt){
        var source=current.source();
        return source!=null && source.command().equals(receipt.get("configuration_command_id")) && source.mapping()==EnterpriseStore.number(receipt.get("mapping_revision"))
            && source.provider()==EnterpriseStore.number(receipt.get("provider_id")) && source.credentialGeneration()==EnterpriseStore.number(receipt.get("credential_generation"))
            && current.providerConfigVersion().equals(receipt.get("provider_config_version").toString())
            && current.providerDisableEpoch()==EnterpriseStore.number(receipt.get("provider_disable_epoch")) && current.modelDisableEpoch()==EnterpriseStore.number(receipt.get("model_disable_epoch"))
            && Objects.equals(receipt.get("mapping_revision"),receipt.get("active_revision")) && receipt.get("active_price_revision")==null;
    }

}
