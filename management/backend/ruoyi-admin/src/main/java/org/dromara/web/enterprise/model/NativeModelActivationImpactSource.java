package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.ArrayList;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Activation preview binds the exact candidate/report and current business control versions. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelActivationImpactSource implements AiImpactSource {
    private final NativeModelActivationRepository intents;
    private final AiJson json;
    public NativeModelActivationImpactSource(NativeModelActivationRepository intents,AiJson json) {this.intents=intents;this.json=json;}
    public Set<ImpactAction> actions() {return Set.of(ImpactAction.MODEL_ACTIVATE);}
    public Snapshot inspect(EnterpriseActor actor,PreviewRequest request) {
        actor.requireAiAdmin();
        if(request.action()!=ImpactAction.MODEL_ACTIVATE||request.proposed()==null||json.map(request.proposed()).entrySet().stream()
            .anyMatch(field->field.getValue()!=null&&!Set.of("revision","priceRevision","checkId","rollback").contains(field.getKey()))
            ||Boolean.FALSE.equals(request.proposed().rollback()))throw AiJson.invalid();
        var value=intents.candidate(request.targetId(),request.proposed().revision(),request.proposed().priceRevision(),request.proposed().checkId());
        ModelControlImpactSource.expected(value.modelVersion(),request.expectedVersion(),false);
        var blocked=new ArrayList<>(value.blockedReasons());
        boolean rollback=Boolean.TRUE.equals(request.proposed().rollback());
        if(rollback&&intents.rollbackTarget(value).isEmpty())blocked.add("NATIVE_ROLLBACK_TARGET_UNAVAILABLE");
        return new Snapshot(new Versions(value.modelVersion(),value.providerVersion(),null,value.controlVersion(),value.organizationVersion(),List.of()),
            new Counts(1L,null,null,null,null,null,null,Instant.now().toString()),
            List.of(new ImpactItem(ImpactType.MODEL,value.modelId(),"模型活动版本",List.of("ACTIVE_BINDING_WILL_CHANGE"))),
            rollback?List.of("ROLLBACK_REQUIRES_CURRENT_QUALIFICATION","ACTIVATION_DOES_NOT_GRANT_MODEL_PERMISSION","IN_FLIGHT_REQUESTS_RETAIN_ORIGINAL_IDENTITY")
                :List.of("ACTIVATION_DOES_NOT_GRANT_MODEL_PERMISSION","IN_FLIGHT_REQUESTS_RETAIN_ORIGINAL_IDENTITY"),List.copyOf(blocked));
    }
    public static PreviewRequest request(String model,String expected,String revision,String price,String check) {
        return request(model,expected,revision,price,check,false);
    }
    public static PreviewRequest request(String model,String expected,String revision,String price,String check,boolean rollback) {
        return new PreviewRequest(ImpactAction.MODEL_ACTIVATE,model,expected,new Proposed(null,null,null,null,revision,price,check,
            null,null,null,null,null,null,null,null,null,null,null,null,null,null,rollback?Boolean.TRUE:null));
    }
}
