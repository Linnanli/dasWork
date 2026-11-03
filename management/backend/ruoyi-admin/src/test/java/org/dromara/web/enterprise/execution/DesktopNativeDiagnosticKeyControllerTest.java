package org.dromara.web.enterprise.execution;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.mock.web.*;
import org.springframework.web.context.request.*;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class DesktopNativeDiagnosticKeyControllerTest {
    private final NativeDiagnosticKeyDeliveryService service = mock(NativeDiagnosticKeyDeliveryService.class);
    private final AiJson json = new AiJson(JsonMapper.builder().build());
    private final DesktopNativeDiagnosticKeyController controller = new DesktopNativeDiagnosticKeyController(service, json);
    private final String operation = UUID.randomUUID().toString(), instance = UUID.randomUUID().toString();
    private final String path = "/desktop/ai/native-diagnostic-keys/" + operation;
    @BeforeAll static void beans() {
        var beans = new DefaultListableBeanFactory(); beans.registerSingleton("jsonMapper", JsonMapper.builder().build());
        new SpringUtil().postProcessBeanFactory(beans);
    }
    @AfterEach void clear() { RequestContextHolder.resetRequestAttributes(); }
    private MockHttpServletRequest request(String method, String target, String body) {
        var request = new MockHttpServletRequest(method, target); request.setServletPath(target);
        if (body != null) { request.setContentType("application/json"); request.setContent(body.getBytes(StandardCharsets.UTF_8)); }
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request)); return request;
    }

    @Test void materialHasOnlyTheBoundedNoCacheWriter() throws Exception {
        char[] key = "sk-diagnosticabcdefghijklmnopqrstuvwxyz".toCharArray();
        try {
            doAnswer(call -> {
                ((LiteLlmAdminAdapter.KeyConsumer) call.getArgument(2)).accept(
                    new LiteLlmAdminAdapter.NativeKey("a".repeat(64), "diagnostic", Instant.now().plusSeconds(120)), key);
                return null;
            }).when(service).claim(eq(operation), any(), any());
            var request = request("POST", path + ":claim", json.write(new NativeDiagnosticKeyDeliveryService.Claim(
                1, instance, UUID.randomUUID().toString(), Base64.getEncoder().encodeToString(new byte[64]))));
            var response = new MockHttpServletResponse(); controller.claim(operation, request, response);
            assertEquals("no-store", response.getHeader("Cache-Control"));
            assertEquals("no-cache", response.getHeader("Pragma"));
            assertEquals("nosniff", response.getHeader("X-Content-Type-Options"));
            assertEquals("application/json", response.getContentType());
            assertTrue(response.getContentAsString().contains("\"key\":\"sk-diagnostic"));
            assertFalse(response.getContentAsString().contains("\"alias\""));
        } finally { Arrays.fill(key, '\0'); }
    }

    @Test void malformedOversizedAndExtraFieldsNeverReachTheClaimService() {
        for (String body : List.of("{\"schemaVersion\":1,\"key\":\"forbidden\"}", " ".repeat(2049))) {
            var request = request("POST", path + ":claim", body);
            assertThrows(EnterpriseException.class, () -> controller.claim(operation, request, new MockHttpServletResponse()));
        }
        var request = request("GET", path, null); request.addParameter("executionInstanceId", instance, instance);
        assertThrows(EnterpriseException.class, () -> controller.current(operation, instance, request));
        verifyNoInteractions(service);
    }

    @Test void gateKeepsOriginalMetadataButRejectsNewKeyDelivery() throws Exception {
        var sessions = mock(EnterpriseSessions.class);
        when(sessions.resolve(any())).thenReturn(new EnterpriseActor(17, "admin", EnterpriseActor.ADMIN,
            EnterpriseActor.NORMAL, 4, EnterpriseActor.DESKTOP));
        var filter = new EnterpriseGateFilter(mock(EnterpriseAuthService.class), sessions);
        for (var allowed : List.of(Map.entry("GET", path))) {
            var request = request(allowed.getKey(), allowed.getValue(), null);
            var chain = mock(jakarta.servlet.FilterChain.class);
            filter.doFilter(request, new MockHttpServletResponse(), chain); verify(chain).doFilter(eq(request), any());
        }
        var retired = new MockHttpServletResponse();
        var retiredChain = mock(jakarta.servlet.FilterChain.class);
        filter.doFilter(request("POST", path + ":claim", null), retired, retiredChain);
        assertEquals(410, retired.getStatus()); verifyNoInteractions(retiredChain);
        for (var denied : List.of(Map.entry("POST", path), Map.entry("GET", path + ":claim"),
            Map.entry("GET", "/desktop/ai/native-diagnostic-keys/" + "-".repeat(36)), Map.entry("POST", path + ":retry"))) {
            var chain = mock(jakarta.servlet.FilterChain.class); var response = new MockHttpServletResponse();
            filter.doFilter(request(denied.getKey(), denied.getValue(), null), response, chain);
            assertEquals(403, response.getStatus()); verifyNoInteractions(chain);
        }
    }
}
