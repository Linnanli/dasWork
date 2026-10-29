package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

class NativeUsageExportControllerTest {
    @Test void nativeHeaderStrictBodyQueryAndWebAuthorityAreRequired() throws Exception {
        var actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        var sessions=mock(EnterpriseSessions.class);when(sessions.requireAiAdmin()).thenReturn(actor);var exports=mock(NativeUsageExportService.class);
        var mvc=MockMvcBuilders.standaloneSetup(new NativeUsageExportController(sessions,exports,new AiJson(JsonMapper.builder().build())))
            .setControllerAdvice(new NativeUsageReadControllerTest.Faults()).build();
        String root="/enterprise/ai/usage/exports",id=java.util.UUID.randomUUID().toString(),h="X-Daswork-AI-Contract",v="LITELLM_NATIVE_V1";
        assertEquals(404,mvc.perform(get(root+"/"+id)).andReturn().getResponse().getStatus());
        assertEquals(200,mvc.perform(get(root+"/"+id).header(h,v)).andReturn().getResponse().getStatus());verify(exports).get(actor,id);
        for(String body:new String[]{"{\"extra\":true}","{\"contractVersion\":\"x\",\"contractVersion\":\"x\"}","{} {}"})
            assertEquals(400,mvc.perform(post(root).header(h,v).contentType("application/json").content(body)).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(get(root+"/"+id+"?token=not-allowed").header(h,v)).andReturn().getResponse().getStatus());
        when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"fixture"));
        assertEquals(403,mvc.perform(get(root+"/"+id+"/download").header(h,v)).andReturn().getResponse().getStatus());verifyNoMoreInteractions(exports);
    }
}
