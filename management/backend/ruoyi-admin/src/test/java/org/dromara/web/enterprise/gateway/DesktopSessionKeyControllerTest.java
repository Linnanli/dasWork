package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.mock.web.*;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.request.*;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class DesktopSessionKeyControllerTest {
    private static final String PATH = "/desktop/ai/session-key";
    private static final JsonMapper MAPPER = JsonMapper.builder().addModule(new org.dromara.common.json.config.JacksonConfig().registerJavaTimeModule()).build();
    private final AiJson json = new AiJson(MAPPER);
    private final EnterpriseSessions sessions = mock(EnterpriseSessions.class);
    private final NativeSessionKeyService service = mock(NativeSessionKeyService.class);
    @SuppressWarnings("unchecked") private final ObjectProvider<NativeSessionKeyService> runtime = mock(ObjectProvider.class);
    private final DesktopSessionKeyController controller = new DesktopSessionKeyController(sessions, runtime, json);
    private final EnterpriseActor actor = new EnterpriseActor(2, "employee", EnterpriseActor.EMPLOYEE, EnterpriseActor.NORMAL, 1, EnterpriseActor.DESKTOP);
    private final EnterpriseSessions.DesktopOrigin origin = new EnterpriseSessions.DesktopOrigin(UUID.randomUUID().toString(), UUID.randomUUID().toString(), 2, 1, EnterpriseActor.NORMAL, Instant.now().plusSeconds(86400));

    @BeforeAll static void beans() { var beans = new DefaultListableBeanFactory(); beans.registerSingleton("jsonMapper", MAPPER); new SpringUtil().postProcessBeanFactory(beans); }
    @BeforeEach void fixture() {
        when(runtime.getIfAvailable()).thenReturn(service); when(sessions.requireDesktop()).thenReturn(actor);
        when(sessions.desktopOriginReference()).thenReturn(origin.reference());
        when(sessions.requireDesktopOrigin(2, 1, origin.reference())).thenReturn(origin);
        when(sessions.resolve(any())).thenReturn(actor);
    }
    @AfterEach void clear() { RequestContextHolder.resetRequestAttributes(); }
    private MockHttpServletRequest request(String method, String path, String body) {
        var request = new MockHttpServletRequest(method, path); request.setServletPath(path);
        request.addHeader("X-Daswork-AI-Contract", NativeSessionKeyContract.VERSION);
        if (body != null) { request.setContentType("application/json"); request.setContent(body.getBytes(StandardCharsets.UTF_8)); }
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request)); return request;
    }

    @Test void readyResponseContainsOnlyThePrivateBoundedDeliveryAndOriginalNativeExpiry() throws Exception {
        Instant expiry = Instant.now().plusSeconds(86405); char[] material = "sk-fixture_session_key_0123456789".toCharArray();
        try {
            doAnswer(call -> {
                call.getArgument(1, LiteLlmAdminAdapter.KeyConsumer.class).accept(new LiteLlmAdminAdapter.NativeKey("a".repeat(64), "private-alias", expiry), material);
                return new NativeSessionKeyService.Status(NativeSessionKeyContract.VERSION, NativeSessionKeyService.State.READY, expiry, null);
            }).when(service).deliver(eq(origin), any());
            var response = new MockHttpServletResponse(); controller.deliver(request("POST", PATH + ":deliver", "{}"), response);
            var data = MAPPER.readTree(response.getContentAsByteArray()).get("data");
            assertEquals(new String(material), data.get("key").asText()); assertEquals(expiry.toString(), data.get("expiresAt").asText());
            assertEquals("READY", data.get("state").asText()); assertEquals(NativeSessionKeyContract.VERSION, data.get("contract").asText());
            assertNull(data.get("alias")); assertNull(data.get("fingerprint"));
            assertEquals("no-store", response.getHeader("Cache-Control")); assertEquals("no-cache", response.getHeader("Pragma"));
            assertEquals("nosniff", response.getHeader("X-Content-Type-Options"));
        } finally { Arrays.fill(material, '\0'); }
    }

    @Test void statusAndUnavailableRuntimeNeverIncludeMaterialOrStartCreation() throws Exception {
        var status = new NativeSessionKeyService.Status(NativeSessionKeyContract.VERSION, NativeSessionKeyService.State.PENDING, null, "SESSION_KEY_CREATE_RESULT_UNKNOWN");
        when(service.status(origin)).thenReturn(status);
        assertEquals(status, controller.current(request("GET", PATH, null)).getData()); verify(service, never()).deliver(any(), any());
        when(runtime.getIfAvailable()).thenReturn(null);
        var response = new MockHttpServletResponse(); controller.deliver(request("POST", PATH + ":deliver", "{}"), response);
        var data = MAPPER.readTree(response.getContentAsByteArray()).get("data");
        assertEquals("UNAVAILABLE", data.get("state").asText()); assertNull(data.get("key"));
        assertFalse(response.getContentAsString().contains("sk-"));
    }

    @Test void unknownInputsQueriesDuplicateHeadersInvalidUtf8AndWrongContractsFailBeforeServiceUse() {
        for (String body : List.of("{\"userId\":\"2\"}", "{\"duration\":86400}", "{\"model\":\"route\"}", "{\"taskId\":\"x\"}", "null", "{}{}", " ".repeat(513)))
            assertThrows(EnterpriseException.class, () -> controller.deliver(request("POST", PATH + ":deliver", body), new MockHttpServletResponse()));
        var query = request("GET", PATH, null); query.addParameter("userId", "2");
        assertThrows(EnterpriseException.class, () -> controller.current(query));
        var duplicate = request("GET", PATH, null); duplicate.addHeader("X-Daswork-AI-Contract", NativeSessionKeyContract.VERSION);
        assertThrows(EnterpriseException.class, () -> controller.current(duplicate));
        var wrong = request("GET", PATH, null); wrong.removeHeader("X-Daswork-AI-Contract"); wrong.addHeader("X-Daswork-AI-Contract", "LITELLM_NATIVE_V1");
        assertThrows(EnterpriseException.class, () -> controller.current(wrong));
        var invalid = request("POST", PATH + ":deliver", "{}"); invalid.setContent(new byte[]{(byte) 0xc3, 0x28});
        assertThrows(EnterpriseException.class, () -> controller.deliver(invalid, new MockHttpServletResponse()));
        verifyNoInteractions(service);
    }

    @Test void onlyOAuthBrowserHopsMayReachTheControllerWithoutDesktopAuthentication() throws Exception {
        var filter=new EnterpriseGateFilter(mock(EnterpriseAuthService.class), sessions);
        String root="/desktop/ai/mcp";
        for (String suffix:List.of("/start/"+"t".repeat(43),"/callback")) {
            var req=request("GET",root+suffix,null);
            var chain=mock(jakarta.servlet.FilterChain.class);
            filter.doFilter(req,new MockHttpServletResponse(),chain);
            verify(chain).doFilter(eq(req),any());
        }
        verify(sessions,never()).resolve(any());
        for (String suffix:List.of("","/connect","/result","/disconnect")) {
            var req=request(suffix.isEmpty()?"GET":"POST",root+suffix,null);
            var chain=mock(jakarta.servlet.FilterChain.class);
            filter.doFilter(req,new MockHttpServletResponse(),chain);
            verify(chain).doFilter(eq(req),any());
            verify(sessions).resolve(req);
        }
        when(sessions.resolve(any())).thenReturn(new EnterpriseActor(2,"employee",EnterpriseActor.EMPLOYEE,
            EnterpriseActor.NORMAL,1,EnterpriseActor.WEB));
        for (var route:List.of(Map.entry("GET",""),Map.entry("POST","/connect"),Map.entry("GET","/start/bad"),
            Map.entry("POST","/callback"),Map.entry("GET","/result"),Map.entry("POST","/server"))) {
            var chain=mock(jakarta.servlet.FilterChain.class);
            var response=new MockHttpServletResponse();
            filter.doFilter(request(route.getKey(),root+route.getValue(),null),response,chain);
            assertEquals(403,response.getStatus());
            verifyNoInteractions(chain);
        }
    }

    @Test void gateAllowsOnlyFixedMethodsAndRequiresNormalDesktopAudience() throws Exception {
        var filter = new EnterpriseGateFilter(mock(EnterpriseAuthService.class), sessions);
        for (var route : List.of(Map.entry("GET", PATH), Map.entry("POST", PATH + ":deliver"))) {
            var request = request(route.getKey(), route.getValue(), null); var chain = mock(jakarta.servlet.FilterChain.class);
            filter.doFilter(request, new MockHttpServletResponse(), chain); verify(chain).doFilter(eq(request), any());
        }
        for (var route : List.of(Map.entry("POST", PATH), Map.entry("GET", PATH + ":deliver"), Map.entry("PUT", PATH), Map.entry("POST", PATH + "/:deliver"), Map.entry("POST", PATH + ":replace"))) {
            var chain = mock(jakarta.servlet.FilterChain.class); var response = new MockHttpServletResponse();
            filter.doFilter(request(route.getKey(), route.getValue(), null), response, chain);
            assertEquals(403, response.getStatus()); verifyNoInteractions(chain);
        }
        for (var rejected : List.of(new EnterpriseActor(2, "employee", EnterpriseActor.EMPLOYEE, EnterpriseActor.NORMAL, 1, EnterpriseActor.WEB),
            new EnterpriseActor(2, "employee", EnterpriseActor.EMPLOYEE, EnterpriseActor.CHANGE_PASSWORD, 1, EnterpriseActor.DESKTOP))) {
            when(sessions.resolve(any())).thenReturn(rejected);
            var chain = mock(jakarta.servlet.FilterChain.class); var response = new MockHttpServletResponse();
            filter.doFilter(request("POST", PATH + ":deliver", "{}"), response, chain);
            assertEquals(403, response.getStatus()); verifyNoInteractions(chain);
        }
    }

    @Test void annotatedHttpRoutesReachTheSameValidatedCompensationService() throws Exception {
        when(service.deliver(eq(origin), any())).thenReturn(new NativeSessionKeyService.Status(NativeSessionKeyContract.VERSION, NativeSessionKeyService.State.UNAVAILABLE, null, "SESSION_KEY_SECRET_UNAVAILABLE"));
        var mvc = MockMvcBuilders.standaloneSetup(controller).addFilters(new EnterpriseGateFilter(mock(EnterpriseAuthService.class), sessions)).build();
        mvc.perform(post(PATH + ":deliver").servletPath(PATH + ":deliver").header("X-Daswork-AI-Contract", NativeSessionKeyContract.VERSION).contentType("application/json").content("{}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.data.state").value("UNAVAILABLE")).andExpect(jsonPath("$.data.key").doesNotExist());
        verify(service).deliver(eq(origin), any());
    }
}
