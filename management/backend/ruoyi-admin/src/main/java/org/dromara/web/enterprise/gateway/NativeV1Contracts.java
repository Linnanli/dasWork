package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;

/** Versioned management contract. Native identifiers are resolved by Java, never accepted from desktop input. */
public final class NativeV1Contracts {
    public static final String VERSION="LITELLM_NATIVE_V1", CORE="1.106.0", ENTERPRISE="0.1.76", CURRENCY="CNY";
    public static final String COMMIT="246c0e126b6ef09654af058a9f0cb966ad78c18d";
    public static final ZoneId ZONE=ZoneId.of("Asia/Shanghai");
    public enum ExecutionBackend { LEGACY_PACKAGE, LITELLM_DB_API }
    public enum CostSource { LEGACY_JAVA, LITELLM_NATIVE }
    public enum Subject { ORGANIZATION, DEPARTMENT, USER }
    public enum BudgetAction { LIMIT, REMOVE }
    public enum Presence { KNOWN, SOURCE_UNAVAILABLE, NOT_AUTHORIZED, NOT_INTEGRATED }
    private NativeV1Contracts() { }

    /** Numeric zero is a product requirement gap, including on an otherwise valid LIMIT. */
    public record BudgetChange(Subject subject,BudgetAction action,BigDecimal amount) {
        public BudgetChange {
            if(subject==null || action==null)throw AiJson.invalid();
            if(amount!=null && amount.signum()==0)throw new EnterpriseException("REQUIREMENT_GAP",422,"数值 0 的预算含义尚未确定");
            if(action==BudgetAction.LIMIT && (amount==null || amount.signum()<0 || amount.precision()-amount.scale()>20 || amount.scale()>18)
                || action==BudgetAction.REMOVE && (amount!=null || subject==Subject.ORGANIZATION))throw AiJson.invalid();
        }
    }
    public static Instant nextReset(Instant now) {
        if(now==null)throw AiJson.invalid();
        return now.atZone(ZONE).toLocalDate().withDayOfMonth(1).plusMonths(1).atStartOfDay(ZONE).toInstant();
    }
    /** Initialization is separate from adjustment; no later adjustment can send duration, reset time or spend. */
    public static Map<String,Object> budgetInitialization(String budgetId,BigDecimal amount,Subject subject,Instant now) {
        nativeId(budgetId);if(subject==null || subject==Subject.USER)throw AiJson.invalid();
        new BudgetChange(subject,amount==null?BudgetAction.REMOVE:BudgetAction.LIMIT,amount);
        var body=new LinkedHashMap<String,Object>();body.put("budget_id",budgetId);body.put("max_budget",amount);
        body.put("budget_duration","1mo");body.put("budget_reset_at",nextReset(now).toString());return Collections.unmodifiableMap(body);
    }
    public static Map<String,Object> budgetAdjustment(String nativeId,BudgetChange change) {
        nativeId(nativeId);if(change==null)throw AiJson.invalid();
        String field=switch(change.subject()){case ORGANIZATION->"organization_id";case DEPARTMENT->"name";case USER->"user_id";};
        var body=new LinkedHashMap<String,Object>();body.put(field,nativeId);body.put("max_budget",change.amount());return Collections.unmodifiableMap(body);
    }
    /** Frozen request-time ancestry, including the actual root department node, in root-to-leaf order. */
    public record KeyBinding(String organizationId,String userId,String teamId,List<String> ancestorTags,long organizationVersion,long policyEpoch) {
        public KeyBinding {
            nativeId(organizationId);nativeId(userId);nativeId(teamId);
            if(ancestorTags==null || ancestorTags.isEmpty() || organizationVersion<1 || policyEpoch<1)throw AiJson.invalid();
            ancestorTags.forEach(NativeV1Contracts::nativeId);
            ancestorTags=List.copyOf(new LinkedHashSet<>(ancestorTags));
        }
    }
    public record KeySpecification(String credentialId,String bindingId,String route,LiteLlmAdminAdapter.Protocol protocol,KeyBinding binding) {
        public KeySpecification {
            AiJson.uuid(credentialId);AiJson.uuid(bindingId);
            if(route==null || !route.matches("dw-model-[1-9][0-9]*-r[1-9][0-9]*-p[1-9][0-9]*") || protocol==null || binding==null)throw AiJson.invalid();
        }
        public String alias(){return "dw-credential-"+credentialId;}
        public List<String> endpoints(){return protocol==LiteLlmAdminAdapter.Protocol.RESPONSES?List.of("/responses","/v1/responses"):List.of("/chat/completions","/v1/chat/completions");}
        public Map<String,Object> metadata(){return Map.of("dw_contract",VERSION,"dw_credential_id",credentialId,"dw_binding_id",bindingId,
            "dw_organization_version",binding.organizationVersion(),"dw_policy_epoch",binding.policyEpoch(),"tags",binding.ancestorTags());}
        public Map<String,Object> generateBody(){
            var body=new LinkedHashMap<String,Object>();body.put("duration","300s");body.put("key_alias",alias());body.put("models",List.of(route));
            body.put("allowed_routes",endpoints());body.put("user_id",binding.userId());body.put("team_id",binding.teamId());body.put("organization_id",binding.organizationId());
            body.put("tags",binding.ancestorTags());body.put("metadata",metadata());body.put("auto_rotate",false);body.put("send_invite_email",false);
            return Collections.unmodifiableMap(body);
        }
    }
    static void nativeId(String value){if(value==null || !value.matches("[A-Za-z0-9][A-Za-z0-9_-]{0,127}"))throw AiJson.invalid();}
}
