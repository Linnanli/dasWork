package org.dromara.web.enterprise.execution;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.Set;

/** Main-only metadata and signed one-use material channel, separate from ordinary JSON command responses. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai/native-diagnostic-keys")
@ConditionalOnProperty(name = {"enterprise.enabled", "enterprise.ai.native-credential.enabled"}, havingValue = "true")
public final class DesktopNativeDiagnosticKeyController {
    private final NativeDiagnosticKeyDeliveryService service;
    private final AiJson json;

    public DesktopNativeDiagnosticKeyController(NativeDiagnosticKeyDeliveryService service, AiJson json) {
        this.service = service;
        this.json = json;
    }

    @GetMapping("/{operationId}")
    public R<NativeDiagnosticKeyDeliveryService.Delivery> current(@PathVariable String operationId,
                                                                 @RequestParam String executionInstanceId,
                                                                 HttpServletRequest request) {
        AiJson.query(Set.of("executionInstanceId"));
        String[] instances = request.getParameterValues("executionInstanceId");
        if (instances == null || instances.length != 1 || !executionInstanceId.equals(instances[0])) throw AiJson.invalid();
        return R.ok(service.current(operationId, executionInstanceId));
    }

    @PostMapping(value = "/{operationId}:claim", consumes = "application/json")
    public void claim(@PathVariable String operationId, HttpServletRequest request,
                      HttpServletResponse response) throws IOException {
        AiJson.query(Set.of());
        if (request.getContentLengthLong() > 2048) throw AiJson.invalid();
        byte[] bytes = request.getInputStream().readNBytes(2049);
        if (bytes.length > 2048) throw AiJson.invalid();
        String body;
        try {
            body = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();
        } catch (CharacterCodingException failure) { throw AiJson.invalid(); }
        var input = json.read(body, NativeDiagnosticKeyDeliveryService.Claim.class);
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Pragma", "no-cache");
        response.setHeader("X-Content-Type-Options", "nosniff");
        service.claim(operationId, input, (metadata, key) -> {
            try {
                response.setContentType("application/json");
                DesktopCredentialController.writeClaim(json, response.getOutputStream(), operationId, metadata, key);
            } catch (IOException failure) { throw new IllegalStateException("诊断 Key 一次性交付输出失败"); }
        });
    }
}
