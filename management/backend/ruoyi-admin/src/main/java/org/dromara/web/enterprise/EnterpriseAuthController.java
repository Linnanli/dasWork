package org.dromara.web.enterprise;

import cn.dev33.satoken.annotation.SaIgnore;
import jakarta.servlet.http.HttpServletRequest;
import org.dromara.common.core.domain.R;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/** Public auth entrypoints; the enterprise gate, not template permissions, owns authentication. */
@SaIgnore
@RestController
@RequestMapping("/enterprise")
public class EnterpriseAuthController {
    private final ObjectProvider<EnterpriseAuthService> auth;
    private final ObjectProvider<EnterpriseSessions> sessions;
    private final ObjectProvider<CredentialDeliveryService> deliveries;
    private final ObjectProvider<EnterpriseStore> store;
    private final EnterpriseClientAddress source;

    public EnterpriseAuthController(ObjectProvider<EnterpriseAuthService> auth, ObjectProvider<EnterpriseSessions> sessions,
                                    ObjectProvider<CredentialDeliveryService> deliveries, ObjectProvider<EnterpriseStore> store,
                                    @Value("${enterprise.trusted-proxy-hosts:}") String trustedProxyHosts) {
        this.auth = auth; this.sessions = sessions; this.deliveries = deliveries; this.store = store;
        this.source = new EnterpriseClientAddress(trustedProxyHosts);
    }

    @GetMapping("/setup/status")
    public R<Map<String, Object>> setupStatus() {
        EnterpriseAuthService service = auth.getIfAvailable();
        return R.ok(service == null ? Map.of("mode", "TEMPLATE", "state", "READY") : service.setupStatus());
    }

    @PostMapping("/setup")
    public R<Map<String, Object>> setup(@RequestBody Setup request) {
        return R.ok(service().initialize(request.enterpriseName(), request.login(), request.name(), request.password(), request.confirmPassword(), request.commandId()));
    }

    @PostMapping("/auth/login")
    public R<Map<String, Object>> login(@RequestBody Login request, HttpServletRequest http) {
        return R.ok(service().login(request.login(), request.password(), source.resolve(http.getRemoteAddr(), http.getHeader("X-Real-IP"))));
    }

    @PostMapping("/auth/reset-login")
    public R<Map<String, Object>> resetLogin(@RequestBody ResetLogin request, HttpServletRequest http) {
        return R.ok(service().resetLogin(request.login(), request.code(), source.resolve(http.getRemoteAddr(), http.getHeader("X-Real-IP"))));
    }

    @GetMapping("/auth/me") public R<Map<String, Object>> me() { return R.ok(sessionService().me()); }
    @PostMapping("/auth/activity") public R<Map<String, Object>> activity() { sessionService().activity(); return R.ok(Map.of()); }
    @PostMapping("/auth/logout") public R<Map<String, Object>> logout() { service().logout(); return R.ok(Map.of()); }

    @PostMapping("/auth/change-password")
    public R<Map<String, Object>> change(@RequestBody ChangePassword request) {
        return R.ok(service().changePassword(request.password(), request.confirmPassword(), request.commandId()));
    }

    @PostMapping("/auth/own-password")
    public R<Map<String, Object>> ownPassword(@RequestBody OwnPassword request) {
        return R.ok(service().changeOwnPassword(request.oldPassword(), request.password(), request.commandId(), request.expectedVersion()));
    }

    @PostMapping("/people/{id}/unlock")
    public R<Map<String, Object>> unlock(@PathVariable long id, @RequestBody Map<String, Object> input) {
        return R.ok(service().unlock(id, input));
    }

    @PostMapping("/people/{id}/credentials")
    public R<Map<String, Object>> issue(@PathVariable long id, @RequestBody IssueCredential request) {
        return R.ok(service().issueCredential(id, request.kind(), request.expectedVersion(), request.commandId(), request.reason()));
    }

    @PostMapping("/deliveries/{id}/claim")
    public R<Map<String, Object>> claim(@PathVariable String id) {
        return R.ok(deliveryService().claim(sessionService().requireActor(), id));
    }

    @GetMapping("/deliveries/{id}")
    public R<Map<String, Object>> delivery(@PathVariable String id) {
        return R.ok(deliveryService().status(sessionService().requireActor(), id));
    }

    @GetMapping("/commands/{id}")
    public R<Map<String, Object>> command(@PathVariable String id) {
        EnterpriseStore service = store.getIfAvailable();
        if (service == null) throw disabled();
        return R.ok(service.commandResult(sessionService().requireActor(), id));
    }

    private EnterpriseAuthService service() { EnterpriseAuthService value = auth.getIfAvailable(); if (value == null) throw disabled(); return value; }
    private EnterpriseSessions sessionService() { EnterpriseSessions value = sessions.getIfAvailable(); if (value == null) throw disabled(); return value; }
    private CredentialDeliveryService deliveryService() { CredentialDeliveryService value = deliveries.getIfAvailable(); if (value == null) throw disabled(); return value; }
    private static EnterpriseException disabled() { return new EnterpriseException("ENTERPRISE_MODE_DISABLED", 404, "此部署尚未启用企业业务模式"); }

    public record Setup(String enterpriseName, String login, String name, String password, String confirmPassword, String commandId) { }
    public record Login(String login, String password) { }
    public record ResetLogin(String login, String code) { }
    public record ChangePassword(String password, String confirmPassword, String commandId) { }
    public record OwnPassword(String oldPassword, String password, String commandId, long expectedVersion) { }
    public record IssueCredential(String kind, long expectedVersion, String commandId, String reason) { }
}
