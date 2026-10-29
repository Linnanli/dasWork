package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

class NativeUsageReadControllerTest {
    @Test void datesOnlyNativeHeaderAndCurrentWebAdminAreRequired() throws Exception {
        var actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        var sessions=mock(EnterpriseSessions.class);when(sessions.requireAiAdmin()).thenReturn(actor);
        var reads=mock(NativeUsageReadService.class);
        var mvc=MockMvcBuilders.standaloneSetup(new NativeUsageReadController(sessions,reads)).setControllerAdvice(new Faults()).build();
        String path="/enterprise/ai/overview?startDate=2026-10-01&endDate=2026-10-22",header="X-Daswork-AI-Contract",version="LITELLM_NATIVE_V1";
        assertEquals(200,mvc.perform(get(path).header(header,version)).andReturn().getResponse().getStatus());
        verify(reads).read(actor,new NativeUsageContracts.Range("2026-10-01","2026-10-22"));
        assertEquals(404,mvc.perform(get(path)).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(get(path+"&organization_ids=other").header(header,version)).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(get(path.replace("2026-10-01","2026-09-01")).header(header,version)).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(get(path.replace("2026-10-22","2026-02-30")).header(header,version)).andReturn().getResponse().getStatus());
        assertEquals(405,mvc.perform(post(path).header(header,version)).andReturn().getResponse().getStatus());
        when(sessions.requireAiAdmin()).thenThrow(new EnterpriseException("FORBIDDEN",403,"fixture"));
        assertEquals(403,mvc.perform(get(path).header(header,version)).andReturn().getResponse().getStatus());
        verifyNoMoreInteractions(reads);
    }
    @RestControllerAdvice static class Faults {
        @ExceptionHandler(EnterpriseException.class) ResponseEntity<String> failure(EnterpriseException e){return ResponseEntity.status(e.status()).body(e.code());}
    }
}
