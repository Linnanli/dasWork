package org.dromara.web.enterprise.model;

import java.util.List;

/** Local committed qualification. Functional results alone never grant access; all independent sources must pass. */
public interface AiModelQualification {
    record Binding(String modelId,String revision,String priceRevision,String configDigest,
        String providerId,String providerConfigVersion,String credentialVersion,String providerDisableEpoch,String modelDisableEpoch) { }
    List<String> blockedReasons(Binding binding);
    /** Background change detection only; a result cannot authorize publication or execution. */
    default List<String> observeBlockedReasons(Binding binding) {return blockedReasons(binding);}
    /** Evaluate the explicitly selected check; activation must never substitute another report for this check. */
    default List<String> blockedReasons(Binding binding,String checkId) {return blockedReasons(binding);}

    /** Historical snapshots still include two placeholders for retired runtime proofs. */
    static boolean priceIncomplete(Object missing) {
        return !(missing instanceof List<?> fields) || fields.stream().anyMatch(field->!(field instanceof String)
            || !java.util.Set.of("NATIVE_CNY_SOURCE_UNVERIFIED","NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED").contains(field));
    }
}
