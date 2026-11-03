package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import java.time.*;
import java.util.*;

/** Current deployment's native endpoint check. It grants no employee authorization, budget or activation. */
public final class NativeModelHealthApiAdapter {
    public static final String MODE="LIVE_TARGETED_V1",MODE_HEADER="x-daswork-native-health-mode";
    public record Observation(NativeModelApiAdapter.ManagedIdentity identity,String commandId,String state,String errorCode,Instant observedAt) {
        public String scope(){return "MANAGEMENT_CHANNEL_ENDPOINT_CHECK";}
    }
    private final LiteLlmAdminAdapter transport;private final NativeModelApiAdapter models;private final Clock clock;
    public NativeModelHealthApiAdapter(LiteLlmAdminAdapter transport,NativeModelApiAdapter models,Clock clock){
        this.transport=Objects.requireNonNull(transport);this.models=Objects.requireNonNull(models);this.clock=Objects.requireNonNull(clock);
    }
    /** May invoke a provider through native /health. Caller must own the administrator's once-send command. */
    public Observation check(NativeModelApiAdapter.ManagedSpecification spec){
        Objects.requireNonNull(spec);models.observeManaged(spec);
        LiteLlmAdminAdapter.Response response;
        try{response=transport.exchange("GET","/health?model_id="+spec.identity().deploymentId(),null);}
        catch(EnterpriseException failure){throw unavailable();}
        String state,error;
        try{
            if(!MODE.equals(response.headers().get(MODE_HEADER)))throw unavailable();
            var body=transport.decode(response.body());
            if(!(body.get("healthy_endpoints") instanceof List<?> healthy) || !(body.get("unhealthy_endpoints") instanceof List<?> unhealthy)
                || !count(body.get("healthy_count"),healthy.size()) || !count(body.get("unhealthy_count"),unhealthy.size())
                || healthy.size()+unhealthy.size()!=1)throw unavailable();
            Object endpoint=healthy.isEmpty()?unhealthy.getFirst():healthy.getFirst();
            if(!(endpoint instanceof Map<?,?> row) || !spec.identity().deploymentId().equals(row.get("model_id")))throw unavailable();
            if(response.status()==200 && healthy.size()==1 && unhealthy.isEmpty() && !row.containsKey("error")){
                state="PASSED";error=null;
            }else if(Set.of(200,503).contains(response.status()) && healthy.isEmpty() && unhealthy.size()==1){
                state="FAILED";error="NATIVE_MODEL_ENDPOINT_UNHEALTHY";
            }else throw unavailable();
        }catch(EnterpriseException failure){throw unavailable();}
        finally{Arrays.fill(response.body(),(byte)0);}
        // A save racing the check cannot lend its old result to a different configuration.
        models.observeManaged(spec);
        return new Observation(spec.identity(),spec.commandId(),state,error,clock.instant());
    }
    private static boolean count(Object value,int expected){return (value instanceof Integer || value instanceof Long) && ((Number)value).longValue()==expected;}
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_MODEL_HEALTH_UNVERIFIED",503,"当前原生模型端点检查结果无法确认");}
}
