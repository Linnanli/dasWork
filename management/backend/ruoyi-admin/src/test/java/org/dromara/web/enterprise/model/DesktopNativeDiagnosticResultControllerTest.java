package org.dromara.web.enterprise.model;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.mock.web.*;
import org.springframework.web.context.request.*;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class DesktopNativeDiagnosticResultControllerTest {
    private final DesktopNativeDiagnosticResultService service = mock(DesktopNativeDiagnosticResultService.class);
    private final AiJson json = new AiJson(JsonMapper.builder().build());
    private final DesktopNativeDiagnosticResultController controller = new DesktopNativeDiagnosticResultController(service, json);
    private final String operation = UUID.randomUUID().toString(), path = NativeDiagnosticSuiteOutcome.path(operation);
    @BeforeAll static void beans() {
        var beans = new DefaultListableBeanFactory(); beans.registerSingleton("jsonMapper", JsonMapper.builder().build());
        new SpringUtil().postProcessBeanFactory(beans);
    }
    @AfterEach void clear() { RequestContextHolder.resetRequestAttributes(); }
    private MockHttpServletRequest request(String method, String body) {
        var request = new MockHttpServletRequest(method, path); request.setServletPath(path);
        request.setContentType("application/json");
        if (body != null) request.setContent(body.getBytes(StandardCharsets.UTF_8));
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request)); return request;
    }

    @Test void validEnvelopeUsesOnlyTheResultService() throws Exception {
        var outcome = NativeDiagnosticSuiteOutcomeTest.passed();
        String signature = Base64.getEncoder().encodeToString(new byte[64]);
        controller.submit(operation, request("POST", json.write(new DesktopNativeDiagnosticResultController.Input(outcome, signature))));
        verify(service).submit(operation, outcome, signature);
        controller.get(operation); verify(service).get(operation);
    }

    @Test void oversizedInvalidUtf8DuplicateExtraFieldsAndQueryNeverReachService() {
        for (String body : List.of(" ".repeat(32769), "{\"outcome\":null,\"signature\":null,\"key\":\"forbidden\"}",
            "{\"signature\":\"a\",\"signature\":\"b\"}")) {
            var request = request("POST", body);
            assertThrows(EnterpriseException.class, () -> controller.submit(operation, request));
        }
        var invalid = request("POST", null); invalid.setContent(new byte[]{(byte) 0xc3, 0x28});
        assertThrows(EnterpriseException.class, () -> controller.submit(operation, invalid));
        request("GET", null).addParameter("retry", "true");
        assertThrows(EnterpriseException.class, () -> controller.get(operation));
        verifyNoInteractions(service);
    }

    @Test void gateAdmitsOnlyCanonicalDesktopGetAndPost() throws Exception {
        var sessions = mock(EnterpriseSessions.class);
        when(sessions.resolve(any())).thenReturn(new EnterpriseActor(1, "admin", EnterpriseActor.ADMIN,
            EnterpriseActor.NORMAL, 1, EnterpriseActor.DESKTOP));
        var filter = new EnterpriseGateFilter(mock(EnterpriseAuthService.class), sessions);
        for (String method : List.of("GET", "POST")) {
            var request = request(method, null); var chain = mock(jakarta.servlet.FilterChain.class);
            filter.doFilter(request, new MockHttpServletResponse(), chain); verify(chain).doFilter(eq(request), any());
        }
        for (var target : List.of(Map.entry("DELETE", path), Map.entry("POST", path + ":retry"),
            Map.entry("GET", "/desktop/ai/native-diagnostic-results/" + "-".repeat(36)))) {
            var request = request(target.getKey(), null); request.setServletPath(target.getValue());
            var response = new MockHttpServletResponse(); var chain = mock(jakarta.servlet.FilterChain.class);
            filter.doFilter(request, response, chain); assertEquals(403, response.getStatus()); verifyNoInteractions(chain);
        }
    }
}
