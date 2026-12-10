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
    @Test void v2OnlyAcceptsClosedBusinessFiltersAndReturnsOriginalFileWithSafeHeaders() throws Exception {
        var actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        var sessions=mock(EnterpriseSessions.class);when(sessions.requireAiAdmin()).thenReturn(actor);var nativeCsv=mock(NativeUsageCsvExportService.class);
        var request=new NativeUsageCsvApiAdapter.Request(NativeUsageCsvApiAdapter.VERSION,"2026-10-01","2026-10-22","daily");
        byte[] bytes="native fixture\r\n".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        when(nativeCsv.read(actor,request)).thenReturn(new NativeUsageCsvApiAdapter.File(request.filename(),bytes,0));
        var mvc=MockMvcBuilders.standaloneSetup(new NativeUsageExportController(sessions,mock(NativeUsageExportService.class),nativeCsv,new AiJson(JsonMapper.builder().build())))
            .setControllerAdvice(new NativeUsageReadControllerTest.Faults()).build();
        String root="/enterprise/ai/usage/exports",h="X-Daswork-AI-Contract",v=NativeUsageCsvApiAdapter.VERSION;
        String body="{\"contractVersion\":\""+v+"\",\"startDate\":\"2026-10-01\",\"endDate\":\"2026-10-22\",\"grouping\":\"daily\"}";
        var reply=mvc.perform(post(root).header(h,v).contentType("application/json").content(body)).andReturn().getResponse();
        assertEquals(200,reply.getStatus());assertArrayEquals(bytes,reply.getContentAsByteArray());
        assertEquals("no-store",reply.getHeader("Cache-Control"));assertEquals("nosniff",reply.getHeader("X-Content-Type-Options"));
        assertEquals("attachment; filename="+request.filename(),reply.getHeader("Content-Disposition"));
        for(String bad:java.util.List.of(body.replace("daily","daily_with_keys"),body.replace("daily","daily_with_users"),body.replace("2026-10-01","2026-09-01"),
            body.replace("}",",\"organization_ids\":\"foreign\"}"),body.replace("}",",\"snapshot\":{}}"),body.replace("}",",\"grouping\":\"daily\"}")))
            assertEquals(400,mvc.perform(post(root).header(h,v).contentType("application/json").content(bad)).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(post(root+"?key=foreign").header(h,v).contentType("application/json").content(body)).andReturn().getResponse().getStatus());
        verify(nativeCsv).read(actor,request);verifyNoMoreInteractions(nativeCsv);
    }
    @Test void nativeHeaderStrictBodyQueryAndWebAuthorityAreRequired() throws Exception {
        var actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        var sessions=mock(EnterpriseSessions.class);when(sessions.requireAiAdmin()).thenReturn(actor);var exports=mock(NativeUsageExportService.class);
        var mvc=MockMvcBuilders.standaloneSetup(new NativeUsageExportController(sessions,exports,mock(NativeUsageCsvExportService.class),new AiJson(JsonMapper.builder().build())))
            .setControllerAdvice(new NativeUsageReadControllerTest.Faults()).build();
        String root="/enterprise/ai/usage/exports",id=java.util.UUID.randomUUID().toString(),h="X-Daswork-AI-Contract",v="LITELLM_NATIVE_V1";
        assertEquals(404,mvc.perform(get(root+"/"+id)).andReturn().getResponse().getStatus());
        assertEquals(200,mvc.perform(get(root+"/"+id).header(h,v)).andReturn().getResponse().getStatus());verify(exports).get(actor,id);
        for(String body:new String[]{"{\"extra\":true}","{\"contractVersion\":\"x\",\"contractVersion\":\"x\"}","{} {}"})
            assertEquals(410,mvc.perform(post(root).header(h,v).contentType("application/json").content(body)).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(get(root+"/"+id+"?token=not-allowed").header(h,v)).andReturn().getResponse().getStatus());
        when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"fixture"));
        assertEquals(403,mvc.perform(get(root+"/"+id+"/download").header(h,v)).andReturn().getResponse().getStatus());verifyNoMoreInteractions(exports);
    }
}
