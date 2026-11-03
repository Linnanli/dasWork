package org.dromara.web.enterprise.execution;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseAuthService;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseGateFilter;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.GatewayCredentialOwnership;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.model.NativeModelCheckIntentRepository;
import org.dromara.web.enterprise.model.NativeModelCheckKeyJournal;
import org.dromara.web.enterprise.model.NativeModelDiagnosticSuite;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import tools.jackson.databind.json.JsonMapper;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class DesktopNativeDiagnosticBootstrapTest {
    @BeforeAll static void beans() {
        var factory=new DefaultListableBeanFactory();
        factory.registerSingleton("jsonMapper",JsonMapper.builder().build());
        new SpringUtil().postProcessBeanFactory(factory);
    }
    @AfterEach void clear() { RequestContextHolder.resetRequestAttributes(); }

    private final EnterpriseStore store=mock(EnterpriseStore.class);
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final ExecutionInstanceService instances=mock(ExecutionInstanceService.class);
    private final GatewayCredentialOwnership ownership=mock(GatewayCredentialOwnership.class);
    private final NativeModelCheckKeyJournal keys=mock(NativeModelCheckKeyJournal.class);
    private final JdbcTemplate jdbc=mock(JdbcTemplate.class);
    private final DesktopNativeDiagnosticBootstrapService service=new DesktopNativeDiagnosticBootstrapService(
        store,sessions,instances,ownership,keys,"https://gateway.example.test/v1");
    private final EnterpriseActor actor=new EnterpriseActor(17,"admin",EnterpriseActor.ADMIN,
        EnterpriseActor.NORMAL,4,EnterpriseActor.DESKTOP);
    private final String operationId=UUID.randomUUID().toString();
    private final String instanceId=UUID.randomUUID().toString();
    private final String reference=UUID.randomUUID().toString();
    private final String checkId=UUID.randomUUID().toString();
    private final String fingerprint="a".repeat(64);

    private void live(Instant now,Instant observationTime) {
        var origin=new EnterpriseSessions.DesktopOrigin(reference,UUID.randomUUID().toString(),
            actor.userId(),actor.authVersion(),EnterpriseActor.NORMAL,now.plusSeconds(180));
        when(sessions.requireDesktop()).thenReturn(actor);
        when(sessions.desktopOriginReference()).thenReturn(reference);
        when(sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),reference)).thenReturn(origin);
        when(sessions.requireDesktopOriginCommit(actor.userId(),actor.authVersion(),reference)).thenReturn(origin);
        when(store.jdbc()).thenReturn(jdbc);
        doAnswer(call->((Supplier<?>)call.getArgument(0)).get()).when(store).tx(any());
        var subject=new NativeV1Contracts.KeyBinding("dw-org","dw-user","dw-team",List.of("dw-tag"),1,1);
        var spec=new NativeDiagnosticKeyContract.Specification(checkId,"dw-model-100-r1-p1",
            LiteLlmAdminAdapter.Protocol.RESPONSES,subject,NativeModelDiagnosticSuite.ID,
            NativeModelDiagnosticSuite.VERSION,7,now.plusSeconds(120),new BigDecimal("1.00"));
        var plan=new NativeModelCheckIntentRepository.Plan(operationId,UUID.randomUUID().toString(),17,100,
            1,1,1,UUID.randomUUID().toString(),"b".repeat(64),"c".repeat(64),spec,
            "d".repeat(64),"e".repeat(64),now.minusSeconds(5));
        var ack=new NativeModelCheckKeyJournal.Acknowledgement(fingerprint,now.plusSeconds(110),now.minusSeconds(3));
        var observed=new NativeModelCheckKeyJournal.Observation("PRESENT",fingerprint,ack.nativeExpiresAt(),
            new BigDecimal("0.10"),observationTime);
        when(keys.get(operationId)).thenReturn(new NativeModelCheckKeyJournal.Journal(plan,now.minusSeconds(4),
            ack,List.of(observed)));
        when(jdbc.queryForList(contains("from enterprise_ai_execution_instance"),eq(instanceId),eq(reference)))
            .thenReturn(List.of(Map.of("key_fingerprint","f".repeat(64),"expires_at",Timestamp.from(now.plusSeconds(100)))));
        when(jdbc.queryForObject("select clock_timestamp()",Timestamp.class)).thenReturn(Timestamp.from(now));
        when(jdbc.queryForList(contains("from enterprise_ai_operation o"),eq(operationId),eq(17L),eq(4L),eq(17L),
            eq(checkId),eq(spec.route()),eq(fingerprint))).thenReturn(List.of(Map.of("present",1)));
        when(ownership.bootstrapGatewayCommit()).thenReturn(new GatewayCredentialOwnership.BootstrapGateway("service","gateway"));
    }

    @Test void currentSourcesReturnOnlyNonSecretFixedDiagnosticConfiguration() {
        Instant now=Instant.now();live(now,now.minusSeconds(2));
        var value=service.current(new DesktopNativeDiagnosticBootstrapService.Input(1,operationId,instanceId));
        assertEquals(DesktopNativeDiagnosticBootstrapService.PROFILE,value.get("profile"));
        assertEquals(operationId,value.get("operationId"));
        assertEquals(checkId,value.get("checkId"));
        assertEquals(fingerprint,value.get("authenticatedKeyFingerprint"));
        assertEquals("service",value.get("serviceId"));
        assertEquals("gateway",value.get("gatewayId"));
        assertEquals("https://gateway.example.test/v1",value.get("inferenceBaseUrl"));
        assertFalse(value.containsKey("key"));assertFalse(value.containsKey("maySend"));
        verify(instances).requireCurrentProofCommit(17L,4L,reference,instanceId);
        var query=org.mockito.ArgumentCaptor.forClass(String.class);
        verify(jdbc).queryForList(query.capture(),eq(operationId),eq(17L),eq(4L),eq(17L),eq(checkId),
            eq("dw-model-100-r1-p1"),eq(fingerprint));
        for(String guard:List.of("o.state='RUNNING'","o.phase='CHECKING'","not o.cancel_requested",
            "o.target_type='MODEL'","o.target_id=i.model_id","i.actor_id=?",
            "m.version=i.expected_model_version","r.retired_at is null","n.route=?",
            "observed.visibility='PRESENT'","observed.native_spend<i.max_budget",
            "observed.recorded_at<=clock_timestamp()",
            "enterprise_ai_native_credential c",
            "enterprise_ai_native_model_check_key_cleanup_claim"))assertTrue(query.getValue().contains(guard),guard);
    }

    @Test void staleKeyObservationAndMissingCurrentCandidateFailClosed() {
        Instant now=Instant.now();live(now,now.minusSeconds(12));
        var input=new DesktopNativeDiagnosticBootstrapService.Input(1,operationId,instanceId);
        assertEquals("NATIVE_DIAGNOSTIC_BOOTSTRAP_UNAVAILABLE",
            assertThrows(EnterpriseException.class,()->service.current(input)).code());
        live(now,now.minusSeconds(2));
        when(jdbc.queryForList(contains("from enterprise_ai_operation o"),eq(operationId),eq(17L),eq(4L),
            eq(17L),eq(checkId),eq("dw-model-100-r1-p1"),eq(fingerprint))).thenReturn(List.of());
        assertEquals("NATIVE_DIAGNOSTIC_BOOTSTRAP_UNAVAILABLE",
            assertThrows(EnterpriseException.class,()->service.current(input)).code());
    }

    @Test void exactControllerQueryAndDesktopGateRejectCallerSelectedConnectionFields() throws Exception {
        var controller=new DesktopNativeDiagnosticBootstrapController(service);
        var fields=new LinkedHashMap<String,String>();
        fields.put("schemaVersion","1");fields.put("operationId",operationId);fields.put("executionInstanceId",instanceId);
        var request=new MockHttpServletRequest("GET","/desktop/ai/native-diagnostic-bootstrap");
        fields.forEach(request::addParameter);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
        var withUrl=new LinkedHashMap<>(fields);withUrl.put("inferenceBaseUrl","https://other.example/v1");
        assertThrows(EnterpriseException.class,()->controller.current(withUrl,request));
        request.addParameter("operationId",UUID.randomUUID().toString());
        assertThrows(EnterpriseException.class,()->controller.current(fields,request));
        var filter=new EnterpriseGateFilter(mock(EnterpriseAuthService.class),sessions);
        when(sessions.resolve(any())).thenReturn(actor);
        String path="/desktop/ai/native-diagnostic-bootstrap";
        var accepted=new MockHttpServletRequest("GET",path);accepted.setServletPath(path);
        var response=new MockHttpServletResponse();
        var chain=mock(jakarta.servlet.FilterChain.class);
        filter.doFilter(accepted,response,chain);assertEquals(410,response.getStatus());verifyNoInteractions(chain);
        var denied=new MockHttpServletRequest("POST",path);denied.setServletPath(path);
        var deniedResponse=new MockHttpServletResponse();
        filter.doFilter(denied,deniedResponse,chain);
        assertEquals(403,deniedResponse.getStatus());
        verifyNoMoreInteractions(chain);
    }
}
