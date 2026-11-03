package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.mock.web.*;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class DiagnosticRetirementGateTest {
    static final String ID = "11111111-1111-4111-8111-111111111111";
    static final String WEB_COMMAND = "/enterprise/ai/models/100/checks";
    static final List<Map.Entry<String, String>> DESKTOP_ENTRIES = List.of(
        Map.entry("GET", "/desktop/ai/native-diagnostic-bootstrap"),
        Map.entry("POST", "/desktop/ai/native-diagnostic-readiness"),
        Map.entry("POST", "/desktop/ai/native-diagnostic-keys/" + ID + ":claim"),
        Map.entry("POST", "/desktop/ai/native-diagnostic-holds/" + ID + ":confirm"));
    static final List<String> GATEWAY_WRITES = List.of("/enterprise/internal/ai/native-diagnostic-holds",
        "/enterprise/internal/ai/native-diagnostic-holds/" + ID + ":claim");
    private final EnterpriseAuthService auth = mock(EnterpriseAuthService.class);
    private final EnterpriseSessions sessions = mock(EnterpriseSessions.class);
    private final EnterpriseGateFilter filter = new EnterpriseGateFilter(auth, sessions);
    @BeforeAll static void json() {
        var beans = new DefaultListableBeanFactory(); beans.registerSingleton("jsonMapper", JsonMapper.builder().build());
        new SpringUtil().postProcessBeanFactory(beans);
    }
    @BeforeEach void desktop() { actor(EnterpriseActor.DESKTOP, EnterpriseActor.NORMAL, EnterpriseActor.EMPLOYEE); }
    @Test void everyNewDesktopDiagnosticEntryStopsBeforeTheController() throws Exception {
        for (var entry : DESKTOP_ENTRIES) retired(invoke(entry.getKey(), entry.getValue(), false));
    }
    @Test void desktopIdentityPurposeAndReadinessChecksStillRunBeforeRetirement() throws Exception {
        when(sessions.resolve(any())).thenThrow(new EnterpriseException("SESSION_EXPIRED", 401, "会话失效"));
        for (var entry : DESKTOP_ENTRIES) assertEquals(401, invoke(entry.getKey(), entry.getValue(), false).getStatus());
        actor(EnterpriseActor.WEB, EnterpriseActor.NORMAL, EnterpriseActor.ADMIN);
        for (var entry : DESKTOP_ENTRIES) assertEquals(403, invoke(entry.getKey(), entry.getValue(), false).getStatus());
        actor(EnterpriseActor.DESKTOP, EnterpriseActor.CHANGE_PASSWORD, EnterpriseActor.ADMIN);
        for (var entry : DESKTOP_ENTRIES) assertEquals(403, invoke(entry.getKey(), entry.getValue(), false).getStatus());
        desktop(); doThrow(new EnterpriseException("SERVICE_UNAVAILABLE", 503, "暂不可用")).when(auth).requireReady();
        for (var entry : DESKTOP_ENTRIES) assertEquals(503, invoke(entry.getKey(), entry.getValue(), false).getStatus());
    }
    @Test void onlyAnAuthorizedWebAdminReachesTheRetiredCommandResponse() throws Exception {
        assertEquals(403, invoke("POST", WEB_COMMAND, false).getStatus());
        actor(EnterpriseActor.WEB, EnterpriseActor.NORMAL, EnterpriseActor.EMPLOYEE);
        assertEquals(403, invoke("POST", WEB_COMMAND, false).getStatus());
        actor(EnterpriseActor.WEB, EnterpriseActor.CHANGE_PASSWORD, EnterpriseActor.ADMIN);
        assertEquals(403, invoke("POST", WEB_COMMAND, false).getStatus());
        actor(EnterpriseActor.WEB, EnterpriseActor.NORMAL, EnterpriseActor.ADMIN);
        retired(invoke("POST", WEB_COMMAND, false));
        for (String segment : List.of("ai", "models", "100", "checks"))
            retired(invoke("POST", WEB_COMMAND.replace("/" + segment, "/" + segment + ";retired=1"), false));
    }
    @Test void originalDiagnosticReadsAndSignedTerminalResultIntakeRemainReachable() throws Exception {
        for (String path : List.of("/desktop/ai/native-diagnostic-keys/" + ID, "/desktop/ai/native-diagnostic-holds",
            "/desktop/ai/native-diagnostic-holds/" + ID + "/confirmation", "/desktop/ai/native-diagnostic-results/" + ID))
            assertEquals(204, invoke("GET", path, false).getStatus(), path);
        assertEquals(204, invoke("POST", "/desktop/ai/native-diagnostic-results/" + ID, false).getStatus());
    }
    @Test void gatewayNewHoldsAndSendClaimsRetireAfterPhysicalAuthentication() throws Exception {
        for (String path : GATEWAY_WRITES) {
            assertEquals(503, invoke("POST", path, false).getStatus()); retired(invoke("POST", path, true));
            for (String segment : List.of("enterprise", "internal", "ai", "native-diagnostic-holds")) {
                String parameterPath = path.replace("/" + segment, "/" + segment + ";retired=1");
                retired(invoke("POST", parameterPath, true)); assertEquals(503, invoke("POST", parameterPath, false).getStatus());
            }
        }
        for (String suffix : List.of("", "/confirmation"))
            assertEquals(204, invoke("GET", "/enterprise/internal/ai/native-diagnostic-holds/" + ID + suffix, true).getStatus());
        verifyNoInteractions(auth, sessions);
    }
    @Test void currentHealthQualificationEnableSessionAndModelReadsRemainReachable() throws Exception {
        actor(EnterpriseActor.WEB, EnterpriseActor.NORMAL, EnterpriseActor.ADMIN);
        for (String path : List.of("/enterprise/ai/models/100/checks", "/enterprise/ai/models/100/configuration",
            "/enterprise/ai/models/100/configuration/health", "/enterprise/ai/models/100/configuration/qualification"))
            assertEquals(204, invoke("GET", path, false).getStatus());
        for (String path : List.of("/enterprise/ai/models/100/configuration/health", "/enterprise/ai/models/100/configuration/enable"))
            assertEquals(204, invoke("POST", path, false).getStatus());
        desktop(); assertEquals(204, invoke("GET", "/desktop/ai/session-key", false).getStatus());
        assertEquals(204, invoke("POST", "/enterprise/internal/ai/session-admission", true).getStatus());
    }
    private void actor(String audience, String purpose, String role) {
        doReturn(new EnterpriseActor(42, "fixture", role, purpose, 1, audience)).when(sessions).resolve(any());
    }
    private MockHttpServletResponse invoke(String method, String path, boolean gateway) throws Exception {
        var request = new MockHttpServletRequest(method, path); request.setServletPath(path);
        request.addHeader("Authorization", "Bearer fixture-do-not-echo"); request.addHeader("X-SSL-Client-Verify", "SUCCESS");
        request.setContent("{\"key\":\"fixture-do-not-echo\",\"maySend\":true}".getBytes(StandardCharsets.UTF_8));
        if (gateway) new GatewayServiceIdentity(null).attach(request, mock(GatewayServiceIdentity.Principal.class));
        var response = new MockHttpServletResponse(); var entered = new AtomicBoolean();
        filter.doFilter(request, response, (a, b) -> { entered.set(true); response.setStatus(204); });
        assertEquals(entered.get(), response.getStatus() == 204); assertEquals("no-store", response.getHeader("Cache-Control"));
        assertNotNull(response.getHeader("X-Correlation-Id")); return response;
    }
    private void retired(MockHttpServletResponse response) throws Exception {
        assertEquals(410, response.getStatus()); assertTrue(response.getContentAsString().contains("NATIVE_DIAGNOSTIC_EXECUTION_RETIRED"));
        assertFalse(response.getContentAsString().contains("fixture-do-not-echo")); assertFalse(response.getContentAsString().contains("maySend"));
    }
}
