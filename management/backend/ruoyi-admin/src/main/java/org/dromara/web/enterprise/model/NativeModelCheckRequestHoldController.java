package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.gateway.GatewayServiceIdentity;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/** Gateway mTLS only. Observation and discovery cannot grant a send; claim consumes one slot. */
@SaIgnore
@RestController
@RequestMapping("/enterprise/internal/ai/native-diagnostic-holds")
@ConditionalOnProperty(name = {"enterprise.enabled", "enterprise.ai.gateway.enabled"}, havingValue = "true")
public final class NativeModelCheckRequestHoldController {
    public record Observation(int schemaVersion, String authenticatedKeyFingerprint,
                              String logicalRequestId, String nativeThreadId,
                              String nativeTurnId, String requestDigest) {
        @Override public String toString() { return "Observation[schemaVersion=" + schemaVersion + "]"; }
    }
    public record Control(int schemaVersion) { }

    private final NativeModelCheckRequestHoldStore holds;
    private final NativeModelCheckGatewayClaimService claims;
    private final AiJson json;

    public NativeModelCheckRequestHoldController(NativeModelCheckRequestHoldStore holds,
                                                 NativeModelCheckGatewayClaimService claims, AiJson json) {
        this.holds = holds;
        this.claims = claims;
        this.json = json;
    }

    @PostMapping(consumes = "application/json")
    public R<Map<String, Object>> observe(HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());
        var principal = GatewayServiceIdentity.principal(request);
        var input = read(request, Observation.class);
        if (input.schemaVersion() != 1) throw AiJson.invalid();
        return R.ok(view(holds.observe(principal, input.authenticatedKeyFingerprint(),
            input.logicalRequestId(), input.nativeThreadId(), input.nativeTurnId(), input.requestDigest())));
    }

    @GetMapping("/{id}")
    public R<Map<String, Object>> get(@PathVariable String id, HttpServletRequest request) {
        AiJson.query(Set.of());
        return R.ok(view(holds.get(GatewayServiceIdentity.principal(request), id)));
    }

    @GetMapping("/{id}/confirmation")
    public R<Map<String, Object>> confirmation(@PathVariable String id, HttpServletRequest request) {
        AiJson.query(Set.of());
        var original = claims.discover(GatewayServiceIdentity.principal(request), id);
        var response = new LinkedHashMap<String, Object>();
        response.put("schemaVersion", 1);
        response.put("profile", "NATIVE_DIAGNOSTIC_CONFIRMATION_DISCOVERY_V1");
        response.put("confirmation", original.confirmation());
        return R.ok(response);
    }

    @PostMapping(value = "/{id}:claim", consumes = "application/json")
    public R<Map<String, Object>> claim(@PathVariable String id, HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());
        if (read(request, Control.class).schemaVersion() != 1) throw AiJson.invalid();
        var claimed = claims.claim(GatewayServiceIdentity.principal(request), id);
        var response = new LinkedHashMap<String, Object>();
        response.put("schemaVersion", 1);
        response.put("profile", "NATIVE_DIAGNOSTIC_SEND_CLAIM_V1");
        response.put("original", view(claimed.original().hold()));
        response.put("confirmation", claimed.original().confirmation());
        response.put("claimId", claimed.call().id());
        response.put("ordinal", claimed.call().ordinal());
        response.put("claimedAt", claimed.call().claimedAt().toString());
        response.put("maySend", true);
        return R.ok(response);
    }

    private <T> T read(HttpServletRequest request, Class<T> type) throws IOException {
        if (request.getContentLengthLong() > 2048) throw oversized();
        byte[] bytes = request.getInputStream().readNBytes(2049);
        if (bytes.length > 2048) throw oversized();
        String text;
        try {
            text = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();
        } catch (CharacterCodingException failure) {
            throw AiJson.invalid();
        }
        return json.read(text, type);
    }

    static Map<String, Object> view(NativeModelCheckRequestHoldStore.Hold hold) {
        var out = new LinkedHashMap<String, Object>();
        out.put("schemaVersion", 1);
        out.put("profile", "NATIVE_DIAGNOSTIC_REQUEST_OBSERVATION_V1");
        out.put("id", hold.id());
        out.put("operationId", hold.operationId());
        out.put("serviceId", hold.serviceId());
        out.put("gatewayId", hold.gatewayId());
        out.put("logicalRequestId", hold.logicalRequestId());
        out.put("authenticatedKeyFingerprint", hold.authenticatedKeyFingerprint());
        out.put("nativeThreadId", hold.nativeThreadId());
        out.put("nativeTurnId", hold.nativeTurnId());
        out.put("requestDigest", hold.requestDigest());
        out.put("observedAt", hold.observedAt().toString());
        out.put("expiresAt", hold.expiresAt().toString());
        return out;
    }

    private static EnterpriseException oversized() {
        return new EnterpriseException("VALIDATION_ERROR", 413, "诊断请求观察信封超出大小限制");
    }
}
