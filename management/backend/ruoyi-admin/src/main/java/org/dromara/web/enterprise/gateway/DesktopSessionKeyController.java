package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;

/** Authenticated Main compensation channel. No caller-selected user, model, deadline, task or creation identity. */
@SaIgnore @RestController @RequestMapping("/desktop/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopSessionKeyController {
    private final EnterpriseSessions sessions;
    private final ObjectProvider<NativeSessionKeyService> runtime;
    private final AiJson json;

    public DesktopSessionKeyController(EnterpriseSessions sessions, ObjectProvider<NativeSessionKeyService> runtime, AiJson json) {
        this.sessions = sessions; this.runtime = runtime; this.json = json;
    }

    @GetMapping("/session-key")
    public R<NativeSessionKeyService.Status> current(HttpServletRequest request) {
        contract(request); var origin = origin(); var service = runtime.getIfAvailable();
        return R.ok(service == null ? unavailable() : service.status(origin));
    }

    @PostMapping(value="/session-key:deliver",consumes="application/json")
    public void deliver(HttpServletRequest request, HttpServletResponse response) throws IOException {
        contract(request);
        if (request.getContentLengthLong() > 512) throw AiJson.invalid();
        byte[] input = request.getInputStream().readNBytes(513);
        if (input.length > 512) throw AiJson.invalid();
        try {
            String body = StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(input)).toString();
            json.read(body, Empty.class);
        } catch (CharacterCodingException failure) { throw AiJson.invalid(); }
        var origin = origin(); var service = runtime.getIfAvailable();
        response.setHeader("Cache-Control", "no-store"); response.setHeader("Pragma", "no-cache");
        response.setHeader("X-Content-Type-Options", "nosniff"); response.setContentType("application/json");
        var written = new AtomicBoolean();
        var status = service == null ? unavailable() : service.deliver(origin, (metadata, material) -> {
            try {
                NativeKeyResponse.write(json, response.getOutputStream(), Map.of("contract", NativeSessionKeyContract.VERSION,
                    "state", "READY", "expiresAt", metadata.expiresAt().toString()), material);
                written.set(true);
            } catch (IOException failure) { throw new UncheckedIOException("会话 Key 交付输出失败", failure); }
        });
        if (!written.get()) response.getOutputStream().write(json.write(R.ok(status)).getBytes(StandardCharsets.UTF_8));
    }

    private EnterpriseSessions.DesktopOrigin origin() {
        var actor = sessions.requireDesktop();
        return sessions.requireDesktopOrigin(actor.userId(), actor.authVersion(), sessions.desktopOriginReference());
    }
    private static void contract(HttpServletRequest request) {
        AiJson.query(Set.of());
        var headers = request.getHeaders("X-Daswork-AI-Contract");
        if (headers == null || !headers.hasMoreElements() || !NativeSessionKeyContract.VERSION.equals(headers.nextElement()) || headers.hasMoreElements())
            throw new EnterpriseException("AI_CONTRACT_REQUIRED", 400, "请提供会话 Key 合同版本");
    }
    private static NativeSessionKeyService.Status unavailable() {
        return new NativeSessionKeyService.Status(NativeSessionKeyContract.VERSION, NativeSessionKeyService.State.UNAVAILABLE, null, "NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE");
    }
    public record Empty() { }
}
