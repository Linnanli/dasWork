package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import java.time.Instant;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

class PersonModelControllerTest {
    @Test void readRequiresOneExplicitContractAndRejectsFiltersAndWrites() throws Exception {
        var sessions=mock(EnterpriseSessions.class);var models=mock(PersonModelQueryService.class);
        var actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        when(sessions.requireActor()).thenReturn(actor);
        when(models.read(actor,"2")).thenReturn(new PersonModelContracts.View("LITELLM_NATIVE_V1","2",List.of(),List.of(),"1","1",Instant.now()));
        var mvc=MockMvcBuilders.standaloneSetup(new PersonModelController(sessions,models)).setControllerAdvice(new Faults()).build();
        assertEquals(200,mvc.perform(get("/enterprise/people/2/models").header("X-Daswork-AI-Contract","LITELLM_NATIVE_V1")).andReturn().getResponse().getStatus());
        verify(models).read(actor,"2");
        assertEquals(400,mvc.perform(get("/enterprise/people/2/models")).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(get("/enterprise/people/2/models").header("X-Daswork-AI-Contract","other")).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(get("/enterprise/people/2/models").header("X-Daswork-AI-Contract","LITELLM_NATIVE_V1","LITELLM_NATIVE_V1")).andReturn().getResponse().getStatus());
        assertEquals(400,mvc.perform(get("/enterprise/people/2/models?subjectId=1").header("X-Daswork-AI-Contract","LITELLM_NATIVE_V1")).andReturn().getResponse().getStatus());
        assertEquals(405,mvc.perform(post("/enterprise/people/2/models").header("X-Daswork-AI-Contract","LITELLM_NATIVE_V1")).andReturn().getResponse().getStatus());
        verifyNoMoreInteractions(models);
    }
    @RestControllerAdvice static class Faults {
        @ExceptionHandler(EnterpriseException.class) ResponseEntity<String> error(EnterpriseException failure) {
            return ResponseEntity.status(failure.status()).body(failure.code());
        }
    }
}
