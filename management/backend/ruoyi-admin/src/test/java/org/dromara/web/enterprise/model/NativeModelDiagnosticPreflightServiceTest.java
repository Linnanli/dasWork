package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.gateway.NativeDiagnosticSubjectResolver;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiOperationWorker;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.dromara.web.enterprise.integration.AiOperationHandler;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.core.env.MapPropertySource;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import tools.jackson.databind.json.JsonMapper;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import static org.dromara.web.enterprise.model.NativeModelCatalogContracts.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class NativeModelDiagnosticPreflightServiceTest {
    private static final EnterpriseActor ACTOR=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,
        EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private final NativeModelCatalogService catalog=mock(NativeModelCatalogService.class);
    private final NativeModelDiagnosticPreflightService service=new NativeModelDiagnosticPreflightService(catalog);

    @Test void missingLocalConfigurationAndBudgetBlockAnOnlineCheck() {
        var price=price(null);var revision=revision();given(price,revision);
        var result=service.inspect(ACTOR,"902","1");
        assertEquals("BLOCKED",result.state());
        assertEquals("UNAVAILABLE",result.diagnosticSubject().state());
        assertTrue(result.blockedReasons().containsAll(List.of("NATIVE_MODEL_DEPLOYMENT_REFERENCE_UNAVAILABLE",
            "NATIVE_DIAGNOSTIC_CREDENTIAL_UNAVAILABLE","NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE",
            "NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED",
            "NATIVE_DIAGNOSTIC_SUITE_NOT_CONNECTED","CHECK_EXECUTOR_NOT_CONNECTED")));
        verify(catalog,times(1)).getPrice(ACTOR,"902","1");
        verify(catalog,times(1)).getRevision(ACTOR,"902","1");
    }

    @Test void runningNativeExecutorRemovesOnlyItsOwnBlocker() {
        given(price(cost()),revision());
        var dispatcher=mock(AiOperationWorker.class);
        when(dispatcher.canDispatch(AiContracts.Kind.MODEL_CHECK,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API))
            .thenReturn(true);
        var connected=new NativeModelDiagnosticPreflightService(catalog,List.of(),List.of(dispatcher),List.of());

        var result=connected.inspect(ACTOR,"902","1");

        assertFalse(result.blockedReasons().contains("CHECK_EXECUTOR_NOT_CONNECTED"));
        assertEquals("BLOCKED",result.state());
        assertTrue(result.blockedReasons().containsAll(List.of("NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED",
            "NATIVE_DIAGNOSTIC_SUITE_NOT_CONNECTED","NATIVE_DIAGNOSTIC_CREDENTIAL_UNAVAILABLE")));
    }

    @Test void stoppedOrAmbiguousDispatchersKeepTheExecutorBlocker() {
        given(price(null),revision());
        var stopped=mock(AiOperationWorker.class);
        var result=new NativeModelDiagnosticPreflightService(catalog,List.of(),List.of(stopped),List.of())
            .inspect(ACTOR,"902","1");
        assertTrue(result.blockedReasons().contains("CHECK_EXECUTOR_NOT_CONNECTED"));
        var other=mock(AiOperationWorker.class);
        var ambiguous=new NativeModelDiagnosticPreflightService(catalog,List.of(),List.of(stopped,other),List.of())
            .inspect(ACTOR,"902","1");
        assertTrue(ambiguous.blockedReasons().contains("CHECK_EXECUTOR_NOT_CONNECTED"));
        verifyNoInteractions(other);
    }

    @Test void springWiringUsesTheStartedWorkerAndClosesItsAvailabilityWithTheContext() {
        given(price(null),revision());
        var handler=mock(AiOperationHandler.class);
        when(handler.executionBackend()).thenReturn(NativeV1Contracts.ExecutionBackend.LITELLM_DB_API);
        when(handler.kinds()).thenReturn(Set.of(AiContracts.Kind.MODEL_CHECK));
        AiOperationWorker dispatcher;
        try(var context=new AnnotationConfigApplicationContext()) {
            context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("native-test",
                Map.of("enterprise.enabled","true")));
            context.registerBean(NativeModelCatalogService.class,()->catalog);
            context.registerBean(AiOperationService.class,()->new AiOperationService(null,null,null,List.of(handler)));
            context.register(AiOperationWorker.class,NativeModelDiagnosticPreflightService.class);
            context.refresh();
            dispatcher=context.getBean(AiOperationWorker.class);
            var result=context.getBean(NativeModelDiagnosticPreflightService.class).inspect(ACTOR,"902","1");
            assertFalse(result.blockedReasons().contains("CHECK_EXECUTOR_NOT_CONNECTED"));
            assertEquals("BLOCKED",result.state());
        }
        assertFalse(dispatcher.canDispatch(AiContracts.Kind.MODEL_CHECK,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API));
    }

    @Test void configuredDiagnosticSubjectFailureIsVisibleButSuccessfulReadbackStillCannotQualifyOnlineCheck() {
        given(price(null),revision());
        var subject=mock(NativeDiagnosticSubjectResolver.class);
        when(subject.configured()).thenReturn(true);
        when(subject.resolve()).thenThrow(new EnterpriseException("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE",503,"unavailable"));
        var configured=new NativeModelDiagnosticPreflightService(catalog,List.of(subject),List.of(),List.of());
        var unavailable=configured.inspect(ACTOR,"902","1");
        assertTrue(unavailable.blockedReasons().contains("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE"));
        assertNull(unavailable.diagnosticSubject().sourceSha256());
        reset(subject);when(subject.configured()).thenReturn(true);
        when(subject.resolve()).thenReturn(new NativeDiagnosticSubjectResolver.Resolution(
            new NativeV1Contracts.KeyBinding("dw-org","dw-diagnostic-user-fixed","dw-diagnostic-team-fixed",List.of("dw-root"),2,4),
            new java.math.BigDecimal("1.00"),"a".repeat(64),List.of()));
        var observed=configured.inspect(ACTOR,"902","1");
        assertEquals("BLOCKED",observed.state());
        assertTrue(observed.blockedReasons().contains("NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED"));
        assertFalse(observed.blockedReasons().contains("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE"));
        assertEquals("CURRENT_SOURCE",observed.diagnosticSubject().state());
        assertEquals("1.00",observed.diagnosticSubject().maxCheckBudgetCny());
        assertEquals("a".repeat(64),observed.diagnosticSubject().sourceSha256());
        assertEquals(64,observed.diagnosticSubject().budgetPathSha256().length());
    }

    @Test void localCnyConfigurationAndConnectedBudgetAllowDiagnosticAndRecheckAtCommit() {
        given(price(cost()),revision());
        var subject=mock(NativeDiagnosticSubjectResolver.class);
        when(subject.configured()).thenReturn(true);
        var organization=new org.dromara.web.enterprise.gateway.NativeSubjectService.Mapping(NativeV1Contracts.VERSION,
            "org-ref",NativeV1Contracts.Subject.ORGANIZATION,"1","dw-org","dw-org","b-org",null,
            java.math.BigDecimal.ONE,"2026-11-01T00:00:00Z","2026-10-18T00:00:00Z","VERIFIED","1");
        var root=new org.dromara.web.enterprise.gateway.NativeSubjectService.Mapping(NativeV1Contracts.VERSION,
            "root-ref",NativeV1Contracts.Subject.DEPARTMENT,"1","dw-root","dw-org","b-root","dw-team-root",
            null,"2026-11-01T00:00:00Z","2026-10-18T00:00:00Z","VERIFIED","1");
        var binding=new NativeV1Contracts.KeyBinding("dw-org","dw-diagnostic-user-fixed","dw-diagnostic-team-fixed",List.of("dw-root"),2,4);
        when(subject.resolve()).thenReturn(new NativeDiagnosticSubjectResolver.Resolution(binding,
            java.math.BigDecimal.ONE,"a".repeat(64),List.of(organization,root),List.of(
                new NativeDiagnosticSubjectResolver.BudgetControl("org-ref","1",null),
                new NativeDiagnosticSubjectResolver.BudgetControl("root-ref","1",null))));
        var configured=new NativeModelDiagnosticPreflightService(catalog,List.of(subject),List.of(),List.of());
        var observed=configured.inspect(ACTOR,"902","1");
        assertFalse(observed.blockedReasons().contains("NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED"));
        assertFalse(observed.blockedReasons().contains("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE"));
        assertEquals("BLOCKED",observed.state());
        assertTrue(observed.blockedReasons().containsAll(List.of("NATIVE_DIAGNOSTIC_SUITE_NOT_CONNECTED",
            "NATIVE_MODEL_DEPLOYMENT_REFERENCE_UNAVAILABLE","NATIVE_DIAGNOSTIC_CREDENTIAL_UNAVAILABLE")));

        var worker=mock(AiOperationWorker.class);
        when(worker.canDispatch(AiContracts.Kind.MODEL_CHECK,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API))
            .thenReturn(true);
        var readiness=mock(NativeDiagnosticReadinessService.class);
        var suite=new NativeDiagnosticReadinessService.Source("ready","worker","session","a".repeat(64),Instant.now().plusSeconds(60));
        when(readiness.observe(ACTOR)).thenReturn(suite);
        var deployment=new NativeModelCatalogService.DeploymentReference("deployment","dw-model-902-r1-p1","cost-digest");
        when(catalog.findDeployment(ACTOR,"902","1","1")).thenReturn(deployment);
        when(catalog.diagnosticCredentialOperation(ACTOR,"902","1","1")).thenReturn("credential-operation");
        var connected=new NativeModelDiagnosticPreflightService(catalog,List.of(subject),List.of(worker),List.of(readiness));
        var ready=connected.inspectForCommand(ACTOR,"902","1");
        assertEquals("READY",ready.view().state());
        assertEquals(List.of(),ready.view().blockedReasons());
        connected.requireCurrentSourcesCommit(ACTOR,ready);
        verify(readiness).requireCurrentCommit(ACTOR,suite);
        when(catalog.diagnosticCredentialOperation(ACTOR,"902","1","1")).thenReturn(null);
        assertEquals("NATIVE_DIAGNOSTIC_SOURCE_CHANGED",
            assertThrows(EnterpriseException.class,()->connected.requireCurrentSourcesCommit(ACTOR,ready)).code());

        when(subject.resolve()).thenThrow(new EnterpriseException("NATIVE_DIAGNOSTIC_BUDGET_UNAVAILABLE",503,"cycle changed"));
        var changed=configured.inspect(ACTOR,"902","1");
        assertTrue(changed.blockedReasons().contains("NATIVE_DIAGNOSTIC_BUDGET_UNAVAILABLE"));
        assertFalse(changed.blockedReasons().contains("NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED"));
        assertEquals("UNAVAILABLE",changed.diagnosticSubject().state());
    }

    @Test void nativeHeaderAndAdministratorAreRequiredAtPublicReadRoute() throws Exception {
        given(price(null),revision());
        var sessions=mock(EnterpriseSessions.class);
        when(sessions.requireAiAdmin()).thenReturn(ACTOR);
        var mvc=MockMvcBuilders.standaloneSetup(new NativeModelCatalogController(sessions,catalog,service,
            new AiJson(JsonMapper.builder().build()))).build();
        String path="/enterprise/ai/models/902/prices/1/diagnostic-preflight";
        mvc.perform(get(path)).andExpect(status().isNotFound());
        verifyNoInteractions(sessions);
        mvc.perform(get(path).header("X-Daswork-AI-Contract","LITELLM_NATIVE_V1"))
            .andExpect(status().isOk());
        verify(sessions).requireAiAdmin();
        verify(catalog,times(1)).getPrice(ACTOR,"902","1");
    }

    private void given(PriceView price,RevisionView revision) {
        when(catalog.getPrice(ACTOR,"902","1")).thenReturn(price);
        when(catalog.getRevision(ACTOR,"902","1")).thenReturn(revision);
    }
    private static RevisionView revision() {
        return new RevisionView(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
            "902","1","20","1","1","upstream","v1",List.of("text"),4096L,1024L,List.of(),
            "config-digest",List.of(),null,"ACKNOWLEDGED_ADOPTION_UNVERIFIED");
    }
    private static PriceView price(NativeCostObservationView cost) {
        return price(cost,"cost-digest");
    }
    private static PriceView price(NativeCostObservationView cost,String digest) {
        return new PriceView(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
            "100","902","1","1","CNY","catalog","v1","catalog-digest","DECLARED_UNVERIFIED",
            digest,List.of(),List.of(),"2025-01-01T00:00:00Z","PROVIDED_UNVERIFIED",List.of("NATIVE_CNY_SOURCE_UNVERIFIED","NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED"),cost);
    }
    private static NativeCostObservationView cost() {
        return new NativeCostObservationView("LITELLM_NATIVE_COST_SAMPLE_V1","MANAGEMENT_CHANNEL_SAMPLE",
            "catalog","v1","catalog-digest","2026-01-01T00:00:00Z",java.util.Map.of(),"cost-digest",
            true,true,List.of(),"UNVERIFIED","UNVERIFIED","2026-01-01T00:00:00Z","2026-01-01T00:00:00Z");
    }
}
