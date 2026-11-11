package org.dromara.web.enterprise.model;

import java.util.List;

/** Independent local authorities for a specific original report. Implementations must not perform network calls. */
public interface NativeModelQualificationEvidence {
    enum Kind { COST, SERVING_FLEET, FEES }
    /** Includes the original report hash so evidence for another check cannot be borrowed. */
    record Check(AiModelQualification.Binding binding,String checkId,String operationId,
        String effectiveCostDigest,String reportPayloadSha256) { }
    record Result(Check check,boolean verified,List<String> blockedReasons) {
        public Result {blockedReasons=List.copyOf(blockedReasons);}
    }
    Kind kind();
    Result evaluate(Check check);
    /** Read observation for background change detection, followed by locked validation before publication. */
    default Result observe(Check check) {return evaluate(check);}
}
