package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

class NativeModelActivationControllerTest {
    @Test void activationAndRollbackRequireExplicitNativeContractAndRejectUnknownOrSecretFields() throws Exception {
        var actor=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
        var sessions=mock(EnterpriseSessions.class);var service=mock(NativeModelActivationService.class);
        when(sessions.requireAiAdmin()).thenReturn(actor);when(sessions.aiOriginReference()).thenReturn("origin");
        var json=new AiJson(JsonMapper.builder().build());
        var input=new NativeModelActivationService.Request(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
            UUID.randomUUID().toString(),"明确恢复固定候选","3","1","1",UUID.randomUUID().toString(),UUID.randomUUID().toString());
        var accepted=new AiContracts.Accepted(input.commandId(),UUID.randomUUID().toString(),AiContracts.Kind.MODEL_ACTIVATE,
            "100",AiContracts.State.ACCEPTED,Instant.now().toString(),2, AiContracts.TargetType.MODEL);
        when(service.activate(actor,"origin","100",input)).thenReturn(accepted);
        when(service.rollback(actor,"origin","100",input)).thenReturn(accepted);
        var mvc=MockMvcBuilders.standaloneSetup(new NativeModelActivationController(sessions,service,json)).setControllerAdvice(new Faults()).build();
        String body=json.write(input);
        for(String action:new String[]{"activate","rollback"}) {
            String path="/enterprise/ai/models/100/"+action;
            assertEquals(202,mvc.perform(post(path).header("X-Daswork-AI-Contract",NativeV1Contracts.VERSION).contentType(MediaType.APPLICATION_JSON).content(body)).andReturn().getResponse().getStatus());
            assertEquals(404,mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content(body)).andReturn().getResponse().getStatus());
            assertEquals(400,mvc.perform(post(path+"?bypass=true").header("X-Daswork-AI-Contract",NativeV1Contracts.VERSION).contentType(MediaType.APPLICATION_JSON).content(body)).andReturn().getResponse().getStatus());
            assertEquals(400,mvc.perform(post(path).header("X-Daswork-AI-Contract",NativeV1Contracts.VERSION).contentType(MediaType.APPLICATION_JSON)
                .content(body.substring(0,body.length()-1)+",\"apiKey\":\"forbidden\"}")).andReturn().getResponse().getStatus());
        }
        verify(service).activate(actor,"origin","100",input);verify(service).rollback(actor,"origin","100",input);verifyNoMoreInteractions(service);
    }
    @RestControllerAdvice static class Faults {
        @ExceptionHandler(EnterpriseException.class) ResponseEntity<String> error(EnterpriseException value) {
            return ResponseEntity.status(value.status()).body(value.code());
        }
    }
}
