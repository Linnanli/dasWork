package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** A check-scoped native Key. The check journal must claim issuance before this contract is sent. */
public final class NativeDiagnosticKeyContract {
    private NativeDiagnosticKeyContract() { }

    public record Specification(String checkId,String route,LiteLlmAdminAdapter.Protocol protocol,
                                NativeV1Contracts.KeyBinding diagnosticSubject,String suiteId,String suiteVersion,
                                int maxCalls,Instant expiresAt,BigDecimal maxBudget) {
        public Specification {
            AiJson.uuid(checkId);
            if(route==null || !route.matches("dw-model-[1-9][0-9]*-r[1-9][0-9]*-p[1-9][0-9]*")
                || protocol==null || diagnosticSubject==null || suiteId==null || !suiteId.matches("[A-Za-z0-9][A-Za-z0-9_.-]{0,63}")
                || suiteVersion==null || !suiteVersion.matches("[A-Za-z0-9][A-Za-z0-9_.-]{0,63}")
                || maxCalls<1 || maxCalls>32 || expiresAt==null || maxBudget==null || maxBudget.signum()<=0
                || maxBudget.scale()<0 || maxBudget.scale()>2 || maxBudget.precision()-maxBudget.scale()>6)throw AiJson.invalid();
        }

        public String alias(){return "dw-diagnostic-"+checkId;}
        public List<String> endpoints(){return protocol==LiteLlmAdminAdapter.Protocol.RESPONSES
            ?List.of("/responses","/v1/responses"):List.of("/chat/completions","/v1/chat/completions");}
        public Map<String,Object> metadata(){
            var value=new LinkedHashMap<String,Object>();
            value.put("dw_contract",NativeV1Contracts.VERSION);value.put("dw_key_purpose","MODEL_DIAGNOSTIC");value.put("dw_check_id",checkId);
            value.put("dw_suite_id",suiteId);value.put("dw_suite_version",suiteVersion);value.put("dw_max_calls",maxCalls);
            value.put("dw_organization_version",diagnosticSubject.organizationVersion());value.put("dw_policy_epoch",diagnosticSubject.policyEpoch());
            value.put("tags",diagnosticSubject.ancestorTags());return Collections.unmodifiableMap(value);
        }

        /** Leave the pinned transport's ten-second request window plus one second below the absolute expiry. */
        public Map<String,Object> generateBody(Instant now){
            if(now==null)throw AiJson.invalid();long seconds=Duration.between(now,expiresAt).getSeconds();
            if(seconds<12 || seconds>300)throw AiJson.invalid();
            var body=new LinkedHashMap<String,Object>();body.put("duration",(seconds-11)+"s");body.put("key_alias",alias());
            body.put("models",List.of(route));body.put("allowed_routes",endpoints());body.put("max_budget",maxBudget);
            body.put("user_id",diagnosticSubject.userId());body.put("team_id",diagnosticSubject.teamId());
            body.put("organization_id",diagnosticSubject.organizationId());body.put("tags",diagnosticSubject.ancestorTags());
            body.put("metadata",metadata());body.put("auto_rotate",false);body.put("send_invite_email",false);
            return Collections.unmodifiableMap(body);
        }
    }
}
