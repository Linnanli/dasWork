package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;
import java.util.*;

/** Native projection of Java's effective D01 result; no independent grant rules or model inference. */
public final class NativeModelAccessContract {
    private NativeModelAccessContract() { }

    /** Empty permissions block the team without writing the native unrestricted empty models array. */
    public record TeamScope(String teamId,String organizationId,List<String> routes) {
        public TeamScope {
            NativeV1Contracts.nativeId(teamId);NativeV1Contracts.nativeId(organizationId);
            if(routes==null || routes.size()>10_000)throw AiJson.invalid();
            routes.forEach(NativeModelAccessContract::route);
            routes=routes.stream().distinct().sorted().toList();
        }
        public boolean blocked(){return routes.isEmpty();}
        public Map<String,Object> updateBody(){
            var body=new LinkedHashMap<String,Object>();body.put("team_id",teamId);body.put("blocked",blocked());
            if(!blocked())body.put("models",routes);
            return Collections.unmodifiableMap(body);
        }
    }

    public static void route(String value){
        if(value==null || !value.matches("[A-Za-z0-9][A-Za-z0-9._/:-]{0,127}")
            || java.util.Set.of("all-team-models","all-proxy-models","no-default-models").contains(value)
            || value.startsWith("dw-model-") && !value.matches("dw-model-[1-9][0-9]*(-r[1-9][0-9]*-p[1-9][0-9]*)?"))throw AiJson.invalid();
    }
    static void fingerprint(String value){if(value==null || !value.matches("[0-9a-f]{64}"))throw AiJson.invalid();}
}
