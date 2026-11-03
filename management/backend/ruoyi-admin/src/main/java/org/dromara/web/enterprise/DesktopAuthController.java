package org.dromara.web.enterprise;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.gateway.NativeKeyResponse;
import org.dromara.web.enterprise.gateway.NativeSessionKeyContract;
import org.dromara.web.enterprise.gateway.NativeSessionKeyService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;

/** Main-only desktop authentication contract. The gate owns audience/purpose and exact route checks. */
@SaIgnore
@RestController
@RequestMapping("/desktop/auth")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class DesktopAuthController {
    private static final Logger LOG = LoggerFactory.getLogger(DesktopAuthController.class);
    private final EnterpriseAuthService auth;
    private final EnterpriseSessions sessions;
    private final AiJson json;
    private final EnterpriseClientAddress source;
    private final ObjectProvider<NativeSessionKeyService> keys;

    public DesktopAuthController(EnterpriseAuthService auth, EnterpriseSessions sessions, AiJson json,
        ObjectProvider<NativeSessionKeyService> keys,
        @Value("${enterprise.trusted-proxy-hosts:}") String trustedProxyHosts) {
        this.auth=auth; this.sessions=sessions; this.json=json; this.keys=keys; this.source=new EnterpriseClientAddress(trustedProxyHosts);
    }

    @PostMapping("/login")
    public void login(@RequestBody String body, HttpServletRequest http, HttpServletResponse response) throws IOException {
        Login input=read(body,Login.class);
        issued(auth.desktopLogin(input.login(),input.password(),source.resolve(http.getRemoteAddr(),http.getHeader("X-Real-IP"))), response);
    }

    @PostMapping("/reset-login")
    public R<Map<String,Object>> resetLogin(@RequestBody String body, HttpServletRequest http) {
        ResetLogin input=read(body,ResetLogin.class);
        return R.ok(auth.desktopResetLogin(input.login(),input.code(),source.resolve(http.getRemoteAddr(),http.getHeader("X-Real-IP"))));
    }

    @GetMapping("/me")
    public R<Map<String,Object>> me() { AiJson.query(Set.of()); return R.ok(sessions.desktopMe()); }

    @PostMapping("/change-password")
    public void changePassword(@RequestBody String body, HttpServletResponse response) throws IOException {
        ChangePassword input=read(body,ChangePassword.class);
        AiJson.uuid(input.commandId());
        issued(auth.changePassword(input.password(),input.confirmPassword(),input.commandId()), response);
    }

    @PostMapping("/own-password")
    public void ownPassword(@RequestBody String body, HttpServletResponse response) throws IOException {
        OwnPassword input=read(body,OwnPassword.class);
        AiJson.uuid(input.commandId());
        issued(auth.changeOwnPassword(input.oldPassword(),input.password(),input.commandId(),AiJson.version(input.expectedVersion(),false)), response);
    }

    @PostMapping("/logout")
    public R<Map<String,Object>> logout(@RequestBody String body) {
        read(body,Empty.class); auth.logout(); return R.ok(Map.of());
    }

    /** Identity issuance has committed. Model setup failure does not undo a successful account login. */
    private void issued(Map<String, Object> login, HttpServletResponse response) throws IOException {
        response.setHeader("Cache-Control", "no-store"); response.setHeader("Pragma", "no-cache");
        response.setHeader("X-Content-Type-Options", "nosniff"); response.setContentType("application/json");
        if (!EnterpriseActor.NORMAL.equals(login.get("purpose"))) {
            response.getOutputStream().write(json.write(R.ok(login)).getBytes(StandardCharsets.UTF_8));
            return;
        }
        var written = new AtomicBoolean();
        NativeSessionKeyService.Status status;
        try {
            var service = keys.getIfAvailable();
            if (service == null) status = unavailable("NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE");
            else {
                var origin = sessions.requireIssuedDesktopOrigin(login.get("sessionRef").toString());
                status = service.deliver(origin, (metadata, material) -> {
                    try {
                        NativeKeyResponse.writeLogin(json, response.getOutputStream(), login,
                            Map.of("contract", NativeSessionKeyContract.VERSION, "state", "READY", "expiresAt", metadata.expiresAt().toString()), material);
                        written.set(true);
                    } catch (IOException failure) { throw new UncheckedIOException("登录会话 Key 交付输出失败", failure); }
                });
            }
        } catch (EnterpriseException failure) {
            LOG.warn("Session Key checkpoint=LOGIN_DELIVERY sessionRef={} code={}", login.get("sessionRef"), failure.code());
            status = unavailable(failure.code());
        } catch (org.springframework.dao.DataAccessException | org.springframework.transaction.TransactionException failure) {
            LOG.warn("Session Key checkpoint=LOGIN_ASSOCIATION sessionRef={} category={}", login.get("sessionRef"), failure.getClass().getSimpleName());
            status = unavailable("SESSION_KEY_ASSOCIATION_UNAVAILABLE");
        }
        if (!written.get()) {
            var fields = new LinkedHashMap<>(login); fields.put("modelCredential", status);
            response.getOutputStream().write(json.write(R.ok(fields)).getBytes(StandardCharsets.UTF_8));
        }
    }
    private static NativeSessionKeyService.Status unavailable(String reason) {
        return new NativeSessionKeyService.Status(NativeSessionKeyContract.VERSION, NativeSessionKeyService.State.UNAVAILABLE, null, reason);
    }

    private <T>T read(String body, Class<T> type) {
        AiJson.query(Set.of());
        if(body.getBytes(StandardCharsets.UTF_8).length>8192) throw AiJson.invalid();
        return json.read(body,type);
    }

    public record Login(String login,String password) { @Override public String toString(){return "Login[redacted]";} }
    public record ResetLogin(String login,String code) { @Override public String toString(){return "ResetLogin[redacted]";} }
    public record ChangePassword(String password,String confirmPassword,String commandId) { @Override public String toString(){return "ChangePassword[redacted]";} }
    public record OwnPassword(String oldPassword,String password,String commandId,String expectedVersion) { @Override public String toString(){return "OwnPassword[redacted]";} }
    public record Empty() { }
}
