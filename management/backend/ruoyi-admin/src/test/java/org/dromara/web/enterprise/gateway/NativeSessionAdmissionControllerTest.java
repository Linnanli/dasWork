package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.*;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeSessionAdmissionControllerTest {
    private final AiJson json = new AiJson(JsonMapper.builder().build());
    private final NativeSessionAdmissionService service = mock(NativeSessionAdmissionService.class);
    private final GatewayServiceIdentity.Principal principal = mock(GatewayServiceIdentity.Principal.class);
    private final NativeSessionAdmissionController controller = new NativeSessionAdmissionController(service, json);
    private final String requestId = UUID.randomUUID().toString();
    private String input() { return json.write(new NativeSessionAdmissionController.Input(NativeSessionAdmissionService.CONTRACT, "a".repeat(64), requestId)); }
    private MockHttpServletRequest request(String body, boolean authenticated) {
        var request = new MockHttpServletRequest(); request.setContent(body.getBytes(StandardCharsets.UTF_8));
        if (authenticated) new GatewayServiceIdentity(null).attach(request, principal);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request)); return request;
    }
    @AfterEach void clear() { RequestContextHolder.resetRequestAttributes(); }

    @Test void bearerAndForwardedHeadersCannotSupplyThePhysicalServicePrincipal() {
        var request = request(input(), false); request.addHeader("Authorization", "Bearer fixture"); request.addHeader("X-SSL-Client-Verify", "SUCCESS");
        assertEquals("SERVICE_IDENTITY_UNTRUSTED", assertThrows(EnterpriseException.class, () -> controller.check(request)).code());
        verifyNoInteractions(service);
    }
    @Test void strictEnvelopeRejectsSelfReportedSubjectsPermitsDuplicatesAndOversize() {
        for (String field : List.of("userId", "sessionRef", "taskId", "model", "signature", "maySend", "registrationId")) {
            String extended = input().substring(0, input().length() - 1) + ",\"" + field + "\":\"forged\"}";
            assertThrows(EnterpriseException.class, () -> controller.check(request(extended, true)));
        }
        for (String body : List.of("null", "{}", "x".repeat(2049), "{\"contract\":\"x\",\"contract\":\"x\"}", "{\"contract\":7}"))
            assertThrows(EnterpriseException.class, () -> controller.check(request(body, true)));
        var malformed = request("", true); malformed.setContent(new byte[]{(byte) 0xc3, 0x28});
        assertThrows(EnterpriseException.class, () -> controller.check(malformed)); verifyNoInteractions(service);
    }
    @Test void queriesCannotChangeTheAdmissionSubject() {
        var request = request(input(), true); request.addParameter("userId", "2");
        assertThrows(EnterpriseException.class, () -> controller.check(request)); verifyNoInteractions(service);
    }
    @Test void responseIsOnlyAnObservationForTheSameRequest() throws Exception {
        var observed = new NativeSessionAdmissionService.Observation(NativeSessionAdmissionService.CONTRACT, requestId, Instant.now());
        when(service.check(principal, "a".repeat(64), requestId)).thenReturn(observed);
        assertEquals(observed, controller.check(request(input(), true)).getData());
        assertFalse(new NativeSessionAdmissionController.Input("contract", "a".repeat(64), requestId).toString().contains("a".repeat(64)));
        verify(service).check(principal, "a".repeat(64), requestId); verifyNoMoreInteractions(service);
    }
}
