package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import jakarta.servlet.FilterChain;
import org.dromara.web.enterprise.*;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockPart;
import org.springframework.web.multipart.MultipartHttpServletRequest;
import tools.jackson.databind.json.JsonMapper;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class SkillsHubUploadGateTest {
    private static final String PATH = "/enterprise/skills-hub/upload";
    private final EnterpriseSessions sessions = mock(EnterpriseSessions.class);
    private final EnterpriseGateFilter gate = new EnterpriseGateFilter(mock(EnterpriseAuthService.class), sessions);

    @BeforeAll static void json() {
        var beans = new DefaultListableBeanFactory();
        beans.registerSingleton("jsonMapper", JsonMapper.builder().build());
        new SpringUtil().postProcessBeanFactory(beans);
    }

    private MockHttpServletRequest upload() {
        var request = new MockHttpServletRequest("POST", PATH);
        request.setServletPath(PATH);
        request.setContentType("multipart/form-data; boundary=test");
        return request;
    }

    @Test void earlyParserFailuresReturnSafeBusinessErrors() throws Exception {
        for (boolean oversized : new boolean[]{true, false}) {
            var request = spy(upload());
            var chain = mock(FilterChain.class);
            var response = new MockHttpServletResponse();
            String reason = oversized ? "max file size exceeded: 10485760" : "malformed test part";
            doThrow(new IllegalStateException(reason)).when(request).getParts();
            gate.doFilter(request, response, chain);
            verifyNoInteractions(sessions, chain);
            assertEquals(oversized ? 413 : 400, response.getStatus());
            String body = response.getContentAsString();
            assertTrue(body.contains(oversized ? "FILE_TOO_LARGE" : "VALIDATION_ERROR"));
            assertTrue(body.contains(response.getHeader("X-Correlation-Id")));
            assertFalse(body.contains(reason));
        }
    }

    @Test void sameParsedUploadReachesAuthenticationAndController() throws Exception {
        var request = upload();
        byte[] data = {1, 2, 3};
        var file = spy(new MockPart("file", "test.zip", data));
        doNothing().when(file).delete();
        request.addPart(file);
        when(sessions.resolve(any())).thenReturn(new EnterpriseActor(2, "b", EnterpriseActor.EMPLOYEE,
            EnterpriseActor.NORMAL, 1, EnterpriseActor.WEB));
        var chain = mock(FilterChain.class);
        var response = new MockHttpServletResponse();
        gate.doFilter(request, response, chain);
        var parsed = org.mockito.ArgumentCaptor.forClass(MultipartHttpServletRequest.class);
        verify(sessions).resolve(parsed.capture());
        verify(chain).doFilter(same(parsed.getValue()), same(response));
        assertArrayEquals(data, parsed.getValue().getFile("file").getBytes());
        verify(file).delete();
    }
}
