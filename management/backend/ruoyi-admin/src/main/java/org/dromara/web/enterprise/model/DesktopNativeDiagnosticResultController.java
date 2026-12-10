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
import java.nio.charset.CodingErrorAction;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.util.Set;

/** Bounded Main-only result intake. The envelope contains no Key, provider config or model body. */
@SaIgnore
@RestController
@RequestMapping("/desktop/ai/native-diagnostic-results")
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public final class DesktopNativeDiagnosticResultController {
    public record Input(NativeDiagnosticSuiteOutcome outcome, String signature) {
        @Override public String toString() { return "Input[nativeDiagnosticResult]"; }
    }
    private final DesktopNativeDiagnosticResultService service;
    private final AiJson json;
    public DesktopNativeDiagnosticResultController(DesktopNativeDiagnosticResultService service, AiJson json) {
        this.service=service; this.json=json;
    }
    @PostMapping(value="/{operationId}",consumes="application/json")
    public R<DesktopNativeDiagnosticResultService.Receipt> submit(@PathVariable String operationId,
                                                               HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());
        if (request.getContentLengthLong()>32768) throw oversized();
        byte[] bytes=request.getInputStream().readNBytes(32769);
        if (bytes.length>32768) throw oversized();
        String body;
        try { body=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString(); }
        catch (CharacterCodingException invalid) { throw AiJson.invalid(); }
        Input input=json.read(body,Input.class);
        return R.ok(service.submit(operationId,input.outcome(),input.signature()));
    }
    @GetMapping("/{operationId}")
    public R<DesktopNativeDiagnosticResultService.Receipt> get(@PathVariable String operationId) {
        AiJson.query(Set.of());
        return R.ok(service.get(operationId));
    }
    private static EnterpriseException oversized() {
        return new EnterpriseException("VALIDATION_ERROR",413,"诊断结果信封超出大小限制");
    }
}
