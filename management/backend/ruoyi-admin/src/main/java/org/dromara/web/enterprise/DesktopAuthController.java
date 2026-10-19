package org.dromara.web.enterprise;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Set;

/** Main-only desktop authentication contract. The gate owns audience/purpose and exact route checks. */
@SaIgnore
@RestController
@RequestMapping("/desktop/auth")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class DesktopAuthController {
    private final EnterpriseAuthService auth;
    private final EnterpriseSessions sessions;
    private final AiJson json;
    private final EnterpriseClientAddress source;

    public DesktopAuthController(EnterpriseAuthService auth, EnterpriseSessions sessions, AiJson json,
        @Value("${enterprise.trusted-proxy-hosts:}") String trustedProxyHosts) {
        this.auth=auth; this.sessions=sessions; this.json=json; this.source=new EnterpriseClientAddress(trustedProxyHosts);
    }

    @PostMapping("/login")
    public R<Map<String,Object>> login(@RequestBody String body, HttpServletRequest http) {
        Login input=read(body,Login.class);
        return R.ok(auth.desktopLogin(input.login(),input.password(),source.resolve(http.getRemoteAddr(),http.getHeader("X-Real-IP"))));
    }

    @PostMapping("/reset-login")
    public R<Map<String,Object>> resetLogin(@RequestBody String body, HttpServletRequest http) {
        ResetLogin input=read(body,ResetLogin.class);
        return R.ok(auth.desktopResetLogin(input.login(),input.code(),source.resolve(http.getRemoteAddr(),http.getHeader("X-Real-IP"))));
    }

    @GetMapping("/me")
    public R<Map<String,Object>> me() { AiJson.query(Set.of()); return R.ok(sessions.desktopMe()); }

    @PostMapping("/change-password")
    public R<Map<String,Object>> changePassword(@RequestBody String body) {
        ChangePassword input=read(body,ChangePassword.class);
        AiJson.uuid(input.commandId());
        return R.ok(auth.changePassword(input.password(),input.confirmPassword(),input.commandId()));
    }

    @PostMapping("/own-password")
    public R<Map<String,Object>> ownPassword(@RequestBody String body) {
        OwnPassword input=read(body,OwnPassword.class);
        AiJson.uuid(input.commandId());
        return R.ok(auth.changeOwnPassword(input.oldPassword(),input.password(),input.commandId(),AiJson.version(input.expectedVersion(),false)));
    }

    @PostMapping("/logout")
    public R<Map<String,Object>> logout(@RequestBody String body) {
        read(body,Empty.class); auth.logout(); return R.ok(Map.of());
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
