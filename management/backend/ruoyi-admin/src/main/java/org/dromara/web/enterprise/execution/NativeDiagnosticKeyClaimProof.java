package org.dromara.web.enterprise.execution;

import java.nio.charset.StandardCharsets;

/** Main signs the original delivery identity; the signature never grants a second delivery. */
public final class NativeDiagnosticKeyClaimProof {
    public static final String PROFILE = "NATIVE_DIAGNOSTIC_KEY_CLAIM_V1";
    private NativeDiagnosticKeyClaimProof() { }

    public static String path(String operationId) {
        return "/desktop/ai/native-diagnostic-keys/" + operationId + ":claim";
    }

    public static byte[] payload(NativeDiagnosticKeyDeliveryService.Delivery delivery,
                                 String instanceId, String sessionRef, String nonce) {
        return String.join("\n", PROFILE, "POST", path(delivery.operationId()),
            delivery.operationId(), delivery.checkId(), delivery.fingerprint(), delivery.expiresAt(),
            delivery.nativeExpiresAt(), instanceId, sessionRef, nonce, "")
            .getBytes(StandardCharsets.US_ASCII);
    }
}
