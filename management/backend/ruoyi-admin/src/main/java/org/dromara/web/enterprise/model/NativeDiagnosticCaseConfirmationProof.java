package org.dromara.web.enterprise.model;

import java.nio.charset.StandardCharsets;

/** Canonical signed Main claim over the immutable gateway observation, with no send capability. */
public final class NativeDiagnosticCaseConfirmationProof {
    public static final String PROFILE = "NATIVE_DIAGNOSTIC_CASE_CONFIRMATION_V1";
    private NativeDiagnosticCaseConfirmationProof() { }

    public static byte[] payload(NativeModelCheckRequestHoldStore.Hold hold, String caseId,
                                 String executionInstanceId, String sessionRef) {
        return String.join("\n", PROFILE, "POST", path(hold.id()), hold.id(), hold.operationId(), caseId,
            executionInstanceId, sessionRef, hold.serviceId(), hold.gatewayId(),
            hold.logicalRequestId(), hold.authenticatedKeyFingerprint(), hold.nativeThreadId(),
            hold.nativeTurnId(), hold.requestDigest(), hold.observedAt().toString(),
            hold.expiresAt().toString(), "").getBytes(StandardCharsets.US_ASCII);
    }

    public static String path(String holdId) {
        return "/desktop/ai/native-diagnostic-holds/" + holdId + ":confirm";
    }
}
