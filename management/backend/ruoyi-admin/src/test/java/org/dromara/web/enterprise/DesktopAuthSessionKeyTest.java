package org.dromara.web.enterprise;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.mock.web.*;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.request.*;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/** Login HTTP shape and private nested delivery. Native creation is a fixture, not provider acceptance. */
class DesktopAuthSessionKeyTest {
    private static final JsonMapper MAPPER = JsonMapper.builder().addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build();
    private final EnterpriseAuthService auth = mock(EnterpriseAuthService.class);
    private final EnterpriseSessions sessions = mock(EnterpriseSessions.class);
    private final NativeSessionKeyService keys = mock(NativeSessionKeyService.class);
    @SuppressWarnings("unchecked") private final ObjectProvider<NativeSessionKeyService> provider = mock(ObjectProvider.class);
    private final DesktopAuthController controller = new DesktopAuthController(auth, sessions, new AiJson(MAPPER), provider, "");
    private final EnterpriseSessions.DesktopOrigin origin = new EnterpriseSessions.DesktopOrigin(UUID.randomUUID().toString(), UUID.randomUUID().toString(), 2, 1, EnterpriseActor.NORMAL, Instant.now().plusSeconds(86400));
    private Map<String, Object> login;

    @BeforeAll static void context() { var beans = new DefaultListableBeanFactory(); beans.registerSingleton("jsonMapper", MAPPER); new SpringUtil().postProcessBeanFactory(beans); }
    @BeforeEach void fixture() {
        login = Map.of("token", UUID.randomUUID().toString(), "sessionRef", origin.reference(), "enterpriseId", origin.enterpriseId(),
            "purpose", EnterpriseActor.NORMAL, "expiresAt", origin.expiresAt().toString(),
            "user", Map.of("id", "2", "login", "employee", "name", "Employee", "role", "EMPLOYEE", "state", "ACTIVE", "version", 1));
        when(auth.desktopLogin(any(), any(), any())).thenReturn(login);
        when(provider.getIfAvailable()).thenReturn(keys);
        when(sessions.requireIssuedDesktopOrigin(origin.reference())).thenReturn(origin);
    }
    @AfterEach void clear() { RequestContextHolder.resetRequestAttributes(); }
    private MockHttpServletRequest request() {
        var request = new MockHttpServletRequest("POST", "/desktop/auth/login"); request.setRemoteAddr("127.0.0.1");
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request)); return request;
    }
    private void ready(Instant nativeExpiry) {
        doAnswer(call -> {
            char[] secret = "sk-login_fixture_key_0123456789".toCharArray();
            try { call.getArgument(1, LiteLlmAdminAdapter.KeyConsumer.class).accept(new LiteLlmAdminAdapter.NativeKey("a".repeat(64), "private-native-alias", nativeExpiry), secret); }
            finally { Arrays.fill(secret, '\0'); }
            return new NativeSessionKeyService.Status(NativeSessionKeyContract.VERSION, NativeSessionKeyService.State.READY, nativeExpiry, null);
        }).when(keys).deliver(eq(origin), any());
    }
    @Test void normalLoginImmediatelyDeliversOnlyNestedMaterialWithIndependentNativeExpiry() throws Exception {
        Instant nativeExpiry = origin.expiresAt().plusSeconds(5); ready(nativeExpiry);
        var response = new MockHttpServletResponse(); controller.login("{\"login\":\"employee\",\"password\":\"fixture\"}", request(), response);
        var data = MAPPER.readTree(response.getContentAsByteArray()).get("data"); var credential = data.get("modelCredential");
        assertEquals(login.get("token"), data.get("token").asText()); assertEquals(origin.expiresAt().toString(), data.get("expiresAt").asText());
        assertEquals(nativeExpiry.toString(), credential.get("expiresAt").asText()); assertEquals("READY", credential.get("state").asText());
        assertEquals("sk-login_fixture_key_0123456789", credential.get("key").asText()); assertNull(data.get("key"));
        assertFalse(response.getContentAsString().contains("private-native-alias")); assertNull(credential.get("fingerprint"));
        assertEquals("no-store", response.getHeader("Cache-Control")); assertEquals("nosniff", response.getHeader("X-Content-Type-Options"));
        var order = inOrder(auth, sessions, keys); order.verify(auth).desktopLogin(any(), any(), any());
        order.verify(sessions).requireIssuedDesktopOrigin(origin.reference()); order.verify(keys).deliver(eq(origin), any());
    }
    @Test void missingRuntimePendingAndNativeSetupFailurePreserveAccountSuccess() throws Exception {
        when(provider.getIfAvailable()).thenReturn(null);
        var absent = new MockHttpServletResponse(); controller.login("{}", request(), absent);
        var absentData = MAPPER.readTree(absent.getContentAsByteArray()).get("data");
        assertEquals(login.get("token"), absentData.get("token").asText()); assertEquals("UNAVAILABLE", absentData.get("modelCredential").get("state").asText());
        assertNull(absentData.get("modelCredential").get("key"));
        when(provider.getIfAvailable()).thenReturn(keys);
        when(keys.deliver(eq(origin), any())).thenReturn(new NativeSessionKeyService.Status(NativeSessionKeyContract.VERSION, NativeSessionKeyService.State.PENDING, null, "SESSION_KEY_CREATE_RESULT_UNKNOWN"));
        var pending = new MockHttpServletResponse(); controller.login("{}", request(), pending);
        assertEquals("PENDING", MAPPER.readTree(pending.getContentAsByteArray()).get("data").get("modelCredential").get("state").asText());
        when(keys.deliver(eq(origin), any())).thenThrow(new EnterpriseException("NATIVE_KEY_BINDING_UNAVAILABLE", 409, "fixture-private-details"));
        var failure = new MockHttpServletResponse(); controller.login("{}", request(), failure);
        assertEquals(200, failure.getStatus()); assertFalse(failure.getContentAsString().contains("fixture-private-details"));
        assertEquals("UNAVAILABLE", MAPPER.readTree(failure.getContentAsByteArray()).get("data").get("modelCredential").get("state").asText());
        when(keys.deliver(eq(origin), any())).thenThrow(new org.springframework.transaction.TransactionSystemException("fixture-private-pg-details"));
        var pg = new MockHttpServletResponse(); controller.login("{}", request(), pg);
        assertEquals(login.get("token"), MAPPER.readTree(pg.getContentAsByteArray()).get("data").get("token").asText());
        assertFalse(pg.getContentAsString().contains("fixture-private-pg-details"));
    }
    @Test void restrictedLoginDoesNotCreateOrExposeNativeCredentials() throws Exception {
        var restricted = new LinkedHashMap<>(login); restricted.put("purpose", "PASSWORD_CHANGE");
        when(auth.desktopLogin(any(), any(), any())).thenReturn(restricted);
        var response = new MockHttpServletResponse(); controller.login("{}", request(), response);
        assertNull(MAPPER.readTree(response.getContentAsByteArray()).get("data").get("modelCredential"));
        verifyNoInteractions(provider, keys, sessions);
    }
    @Test void passwordChangeAndOwnPasswordImmediatelyUseTheNewNormalSession() throws Exception {
        ready(origin.expiresAt().plusSeconds(5));
        when(auth.changePassword(any(), any(), any())).thenReturn(login);
        when(auth.changeOwnPassword(any(), any(), any(), anyLong())).thenReturn(login);
        request(); var changed = new MockHttpServletResponse();
        controller.changePassword("{\"password\":\"new\",\"confirmPassword\":\"new\",\"commandId\":\"" + UUID.randomUUID() + "\"}", changed);
        assertEquals("READY", MAPPER.readTree(changed.getContentAsByteArray()).get("data").get("modelCredential").get("state").asText());
        request(); var own = new MockHttpServletResponse();
        controller.ownPassword("{\"oldPassword\":\"old\",\"password\":\"new\",\"commandId\":\"" + UUID.randomUUID() + "\",\"expectedVersion\":\"1\"}", own);
        assertEquals("READY", MAPPER.readTree(own.getContentAsByteArray()).get("data").get("modelCredential").get("state").asText());
        verify(keys, times(2)).deliver(eq(origin), any());
    }
    @Test void springLoginMappingWritesTheSamePrivateContract() throws Exception {
        ready(origin.expiresAt().plusSeconds(5));
        var result = MockMvcBuilders.standaloneSetup(controller).build().perform(post("/desktop/auth/login")
            .contentType("application/json").content("{\"login\":\"employee\",\"password\":\"fixture\"}")).andReturn().getResponse();
        assertEquals(200, result.getStatus());
        assertEquals("READY", MAPPER.readTree(result.getContentAsByteArray()).get("data").get("modelCredential").get("state").asText());
    }
}
