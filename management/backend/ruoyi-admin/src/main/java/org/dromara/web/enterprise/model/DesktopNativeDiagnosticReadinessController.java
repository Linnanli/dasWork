package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;

/** Main-only non-secret readiness intake, authenticated by desktop session and its possession key. */
@SaIgnore
@RestController
@RequestMapping(NativeDiagnosticReadinessObservation.PATH)
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopNativeDiagnosticReadinessController {
    public record Input(NativeDiagnosticReadinessObservation observation,String signature) {
        @Override public String toString(){return "Input[nativeDiagnosticReadiness]";}
    }
    private final NativeDiagnosticReadinessService service;
    private final AiJson json;
    public DesktopNativeDiagnosticReadinessController(NativeDiagnosticReadinessService service,AiJson json){this.service=service;this.json=json;}
    @PostMapping(consumes="application/json")
    public R<NativeDiagnosticReadinessService.Receipt> submit(HttpServletRequest request) throws IOException {
        AiJson.query(Set.of());
        if(request.getContentLengthLong()>4096)throw AiJson.invalid();
        byte[] bytes=request.getInputStream().readNBytes(4097);
        if(bytes.length>4096)throw AiJson.invalid();
        String body;
        try {body=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString();}
        catch(CharacterCodingException invalid){throw AiJson.invalid();}
        Input input=json.read(body,Input.class);
        return R.ok(service.submit(input.observation(),input.signature()));
    }
}
