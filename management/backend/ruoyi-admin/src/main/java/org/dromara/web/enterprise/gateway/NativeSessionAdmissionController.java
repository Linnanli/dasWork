package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.util.Set;

/** Physical mTLS only. Java derives the subject from its native-Key association. */
@SaIgnore @RestController
@ConditionalOnProperty(name={"enterprise.enabled", "enterprise.ai.gateway.enabled"}, havingValue="true")
public final class NativeSessionAdmissionController {
    private final NativeSessionAdmissionService service;
    private final AiJson json;
    public NativeSessionAdmissionController(NativeSessionAdmissionService service, AiJson json) { this.service = service; this.json = json; }

    @PostMapping(value="/enterprise/internal/ai/session-admission", consumes="application/json")
    public R<NativeSessionAdmissionService.Observation> check(HttpServletRequest request) throws IOException {
        var principal = GatewayServiceIdentity.principal(request);
        AiJson.query(Set.of());
        var body = NativeRequestProtocol.read(request, json, Input.class);
        if (!NativeSessionAdmissionService.CONTRACT.equals(body.contract())) throw AiJson.invalid();
        return R.ok(service.check(principal, body.presentedKeyFingerprint(), body.requestId()));
    }

    public record Input(String contract, String presentedKeyFingerprint, String requestId) {
        @Override public String toString() { return "NativeSessionAdmissionInput[private]"; }
    }
}
