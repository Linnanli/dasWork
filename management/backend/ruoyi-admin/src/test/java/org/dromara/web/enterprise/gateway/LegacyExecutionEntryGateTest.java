package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.mock.web.*;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Public boundary tests; direct legacy service tests retain their original storage/cleanup scope. */
class LegacyExecutionEntryGateTest {
    static final String ID = "11111111-1111-4111-8111-111111111111";
    static final String TASK = "/desktop/ai/tasks/" + ID;
    static final List<String> DESKTOP_WRITES = List.of(
        "/desktop/ai/tasks/challenges", "/desktop/ai/tasks", TASK + "/generations/challenges", TASK + "/generations",
        TASK + "/credential-challenges", TASK + "/credentials:issue", TASK + "/credentials:claim",
        TASK + "/generations/1/credential-replacement/challenges", TASK + "/generations/1/credential-replacement",
        TASK + "/generations/1/replacement-key/challenges", TASK + "/generations/1/replacement-key:issue",
        TASK + "/generations/1/replacement-key:claim", "/desktop/ai/native-request-holds/" + ID + ":confirm",
        "/desktop/ai/native-request-registrations/" + ID + ":prove");
    static final List<String> GATEWAY_WRITES = List.of(
        "/enterprise/internal/ai/native-request-holds", "/enterprise/internal/ai/native-request-holds/" + ID + ":claim",
        "/enterprise/internal/ai/native-request-registrations", "/enterprise/internal/ai/native-request-registrations/" + ID + ":admit");
    private final EnterpriseAuthService auth = mock(EnterpriseAuthService.class);
    private final EnterpriseSessions sessions = mock(EnterpriseSessions.class);
    private final EnterpriseGateFilter filter = new EnterpriseGateFilter(auth, sessions);

    @BeforeAll static void json() {
        var beans = new DefaultListableBeanFactory(); beans.registerSingleton("jsonMapper", JsonMapper.builder().build());
        new SpringUtil().postProcessBeanFactory(beans);
    }
    @BeforeEach void normalDesktop() { actor(EnterpriseActor.DESKTOP, EnterpriseActor.NORMAL); }

    @Test void everyOldDesktopWriteStopsBeforeTheControllerAndNeverEchoesItsInput() throws Exception {
        for (String role : List.of(EnterpriseActor.EMPLOYEE, EnterpriseActor.ADMIN)) {
            when(sessions.resolve(any())).thenReturn(new EnterpriseActor(42, "fixture", role, EnterpriseActor.NORMAL, 1, EnterpriseActor.DESKTOP));
            for (String path : DESKTOP_WRITES) retired(invoke("POST", path, false));
        }
    }
    @Test void authenticationReadinessAudienceAndPurposeStillPrecedeRetirement() throws Exception {
        when(sessions.resolve(any())).thenThrow(new EnterpriseException("SESSION_EXPIRED", 401, "会话已失效"));
        for (String path : DESKTOP_WRITES) assertEquals(401, invoke("POST", path, false).getStatus());
        actor(EnterpriseActor.WEB, EnterpriseActor.NORMAL);
        for (String path : DESKTOP_WRITES) assertEquals(403, invoke("POST", path, false).getStatus());
        actor(EnterpriseActor.DESKTOP, EnterpriseActor.CHANGE_PASSWORD);
        for (String path : DESKTOP_WRITES) assertEquals(403, invoke("POST", path, false).getStatus());
        normalDesktop(); doThrow(new EnterpriseException("SERVICE_UNAVAILABLE", 503, "暂时无法核验")).when(auth).requireReady();
        for (String path : DESKTOP_WRITES) assertEquals(503, invoke("POST", path, false).getStatus());
    }
    @Test void desktopUnknownResultReadsAndExactCredentialCleanupRemainReachable() throws Exception {
        for (String path : List.of(TASK, TASK + "/execution-deadline", "/desktop/ai/operations/" + ID,
            "/desktop/ai/credential-operations/" + ID, "/desktop/ai/credential-cleanups/" + ID,
            "/desktop/ai/credential-replacements/" + ID, "/desktop/ai/replacement-key-operations/" + ID,
            "/desktop/ai/native-request-holds", "/desktop/ai/native-request-holds/" + ID,
            "/desktop/ai/native-request-registrations", "/desktop/ai/native-request-registrations/" + ID))
            assertEquals(204, invoke("GET", path, false).getStatus(), path);
        for (String path : List.of(TASK + "/credential-cleanup-challenges", TASK + "/credentials:revoke"))
            assertEquals(204, invoke("POST", path, false).getStatus(), path);
    }
    @Test void currentSessionIdentityKeyBootstrapAndCatalogRemainReachable() throws Exception {
        for (String path : List.of("/desktop/ai/session-key", "/desktop/ai/native-bootstrap-config", "/desktop/ai/models",
            "/desktop/ai/instances/" + ID, "/desktop/auth/me")) assertEquals(204, invoke("GET", path, false).getStatus(), path);
        for (String path : List.of("/desktop/ai/session-key:deliver", "/desktop/ai/instances/challenges",
            "/desktop/ai/instances/registrations", "/desktop/auth/logout")) assertEquals(204, invoke("POST", path, false).getStatus(), path);
    }
    @Test void oldGatewayWritesRetireOnlyAfterThePhysicalIdentityBoundary() throws Exception {
        for (String path : GATEWAY_WRITES) {
            assertEquals(503, invoke("POST", path, false).getStatus(), path);
            retired(invoke("POST", path, true));
            retired(invoke("POST", path.replace("native-request-holds", "native-request-holds;retired=1")
                .replace("native-request-registrations", "native-request-registrations;retired=1"), true));
        }
        verifyNoInteractions(auth, sessions);
    }
    @Test void gatewayOriginalReadsFinishCancelAndCurrentSessionCheckRemainReachable() throws Exception {
        for (String resource : List.of("native-request-holds", "native-request-registrations")) {
            String base = "/enterprise/internal/ai/" + resource + "/" + ID;
            for (String suffix : List.of("", "/execution-deadline")) assertEquals(204, invoke("GET", base + suffix, true).getStatus());
            for (String suffix : List.of(":cancel", ":finish")) assertEquals(204, invoke("POST", base + suffix, true).getStatus());
        }
        assertEquals(204, invoke("POST", "/enterprise/internal/ai/native-request-holds/" + ID + ":authentication-failed", true).getStatus());
        assertEquals(204, invoke("POST", "/enterprise/internal/ai/native-request-holds/credential-authentication-failed", true).getStatus());
        assertEquals(204, invoke("POST", "/enterprise/internal/ai/session-admission", true).getStatus());
        verifyNoInteractions(auth, sessions);
    }
    @Test void unsupportedMethodsAndLookalikeDesktopPathsStayClosed() throws Exception {
        for (String method : List.of("PUT", "PATCH", "DELETE"))
            assertEquals(403, invoke(method, TASK + "/credentials:issue", false).getStatus());
        for (String path : List.of(TASK + "/credentials:issue/extra", TASK + "/generations/0/replacement-key:issue",
            TASK + "/generations/1/replacement-key:claim/extra", "/desktop/ai/native-request-holds/" + ID + ":claim"))
            assertEquals(403, invoke("POST", path, false).getStatus(), path);
    }
    private void actor(String audience, String purpose) {
        doReturn(new EnterpriseActor(42, "fixture", EnterpriseActor.EMPLOYEE, purpose, 1, audience)).when(sessions).resolve(any());
    }
    private MockHttpServletResponse invoke(String method, String path, boolean gatewayPrincipal) throws Exception {
        var request = new MockHttpServletRequest(method, path); request.setServletPath(path);
        request.setContent("{\"secret\":\"fixture-do-not-echo\",\"maySend\":true}".getBytes(StandardCharsets.UTF_8));
        request.addHeader("Authorization", "Bearer fixture-do-not-echo"); request.addHeader("X-SSL-Client-Verify", "SUCCESS");
        if (gatewayPrincipal) new GatewayServiceIdentity(null).attach(request, mock(GatewayServiceIdentity.Principal.class));
        var response = new MockHttpServletResponse(); var entered = new AtomicBoolean();
        filter.doFilter(request, response, (a, b) -> { entered.set(true); response.setStatus(204); });
        assertEquals(entered.get(), response.getStatus() == 204, path);
        assertEquals("no-store", response.getHeader("Cache-Control")); assertNotNull(response.getHeader("X-Correlation-Id"));
        return response;
    }
    private void retired(MockHttpServletResponse response) throws Exception {
        assertEquals(410, response.getStatus()); assertTrue(response.getContentAsString().contains("LEGACY_EXECUTION_WRITE_RETIRED"));
        assertFalse(response.getContentAsString().contains("fixture-do-not-echo")); assertFalse(response.getContentAsString().contains("maySend"));
    }
}
