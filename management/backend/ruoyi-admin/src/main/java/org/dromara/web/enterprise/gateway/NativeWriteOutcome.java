package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;

import java.util.List;
import java.util.Map;

/** Classifies only responses whose native contract proves rejection before mutation. */
final class NativeWriteOutcome {
    private NativeWriteOutcome() { }

    static EnterpriseException failure(LiteLlmAdminAdapter transport, LiteLlmAdminAdapter.Response response, String checkpoint) {
        var details = Map.<String, Object>of("nativeStatus", response.status(), "checkpoint", checkpoint);
        if (response.status() == 422) {
            var body = transport.decode(response.body());
            if (body.get("detail") instanceof List<?> errors && !errors.isEmpty()
                && errors.stream().allMatch(NativeWriteOutcome::requestValidation)) {
                return new EnterpriseException("NATIVE_WRITE_REJECTED_BEFORE_COMMIT", 422, "网关拒绝请求参数", details);
            }
        }
        return new EnterpriseException("NATIVE_RESULT_UNKNOWN", 503, "网关写入结果待核对", details);
    }

    private static boolean requestValidation(Object entry) {
        return entry instanceof Map<?, ?> error && error.get("type") instanceof String
            && error.get("loc") instanceof List<?> path && !path.isEmpty() && "body".equals(path.getFirst());
    }
}
