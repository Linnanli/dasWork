package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseException;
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
import java.util.Set;

/** Desktop Main signature and original metadata readback; no gateway send route is exposed. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai/native-diagnostic-holds")
@ConditionalOnProperty(name = {"enterprise.enabled", "enterprise.ai.gateway.enabled"}, havingValue = "true")
public final class DesktopNativeDiagnosticCaseConfirmationController {
    public record Input(int schemaVersion, String caseId, String executionInstanceId, String signature) {
        @Override public String toString() { return "Input[schemaVersion=" + schemaVersion + "]"; }
    }

    private final DesktopNativeDiagnosticCaseConfirmationService service;
    private final AiJson json;

    public DesktopNativeDiagnosticCaseConfirmationController(
        DesktopNativeDiagnosticCaseConfirmationService service, AiJson json) {
        this.service = service;
        this.json = json;
    }

    @PostMapping(value = "/{id}:confirm", consumes = "application/json")
    public R<DesktopNativeDiagnosticCaseConfirmationService.Confirmation> confirm(
        @PathVariable String id, HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());
        if (request.getContentLengthLong() > 2048) throw oversized();
        byte[] bytes = request.getInputStream().readNBytes(2049);
        if (bytes.length > 2048) throw oversized();
        String body;
        try {
            body = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();
        } catch (CharacterCodingException failure) {
            throw AiJson.invalid();
        }
        Input input = json.read(body, Input.class);
        if (input.schemaVersion() != 1) throw AiJson.invalid();
        return R.ok(service.confirm(id, input.caseId(), input.executionInstanceId(), input.signature()));
    }

    @GetMapping("/{id}/confirmation")
    public R<DesktopNativeDiagnosticCaseConfirmationService.Confirmation> get(@PathVariable String id) {
        AiJson.query(Set.of());
        return R.ok(service.get(id));
    }

    private static EnterpriseException oversized() {
        return new EnterpriseException("VALIDATION_ERROR", 413, "诊断 case 确认信封超出大小限制");
    }
}
