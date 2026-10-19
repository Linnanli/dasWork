package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.gateway.NativeDiagnosticSubjectResolver;
import org.dromara.web.enterprise.gateway.NativeWorkerChannelService;
import org.dromara.web.enterprise.gateway.NativeWorkerIdentityService;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import tools.jackson.databind.json.JsonMapper;
import java.time.Instant;
import java.time.Duration;
import java.util.List;
import static org.dromara.web.enterprise.model.NativeModelCatalogContracts.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class NativeModelDiagnosticPreflightServiceTest {
    private static final EnterpriseActor ACTOR=new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,
        EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private final NativeModelCatalogService catalog=mock(NativeModelCatalogService.class);
    private final NativeWorkerChannelService workers=mock(NativeWorkerChannelService.class);
    private final NativeModelDiagnosticPreflightService service=new NativeModelDiagnosticPreflightService(catalog,List.of(workers));

    @Test void unconfiguredChannelsAndUnverifiedCostCannotBecomeAnOnlineCheck() {
        var price=price(null);var revision=revision();given(price,revision);
        when(workers.observeDeclaredWithin(Duration.ofSeconds(8))).thenThrow(new EnterpriseException("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED",503,"not configured"));
        var result=service.inspect(ACTOR,"902","1");
        assertEquals("BLOCKED",result.state());
        assertEquals("UNAVAILABLE",result.workerProjection().state());
        assertTrue(result.workerProjection().mapCaptureIds().isEmpty());
        assertEquals("UNAVAILABLE",result.diagnosticSubject().state());
        assertTrue(result.blockedReasons().containsAll(List.of("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED",
            "NATIVE_EFFECTIVE_COST_NOT_OBSERVED","NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE",
            "NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED",
            "NATIVE_DIAGNOSTIC_SUITE_NOT_CONNECTED","CHECK_EXECUTOR_NOT_CONNECTED")));
        verify(catalog,times(2)).getPrice(ACTOR,"902","1");
        verify(catalog,times(2)).getRevision(ACTOR,"902","1");
    }

    @Test void optionalNativeManagementBeanCanBeAbsent() {
        given(price(null),revision());
        var absent=new NativeModelDiagnosticPreflightService(catalog,List.of());
        var result=absent.inspect(ACTOR,"902","1");
        assertTrue(result.blockedReasons().contains("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED"));
        assertTrue(result.blockedReasons().contains("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE"));
        verifyNoInteractions(workers);
    }

    @Test void configuredDiagnosticSubjectFailureIsVisibleButSuccessfulReadbackStillCannotQualifyOnlineCheck() {
        given(price(null),revision());
        when(workers.observeDeclaredWithin(Duration.ofSeconds(8)))
            .thenThrow(new EnterpriseException("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED",503,"not configured"));
        var subject=mock(NativeDiagnosticSubjectResolver.class);
        when(subject.configured()).thenReturn(true);
        when(subject.resolve()).thenThrow(new EnterpriseException("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE",503,"unavailable"));
        var configured=new NativeModelDiagnosticPreflightService(catalog,List.of(workers),List.of(subject));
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

    @Test void currentDeclaredWorkerChannelIsNotModelAdoptionOrCurrencyQualification() {
        given(price(cost()),revision());
        var match=new NativeWorkerIdentityService.Match("process","channel","host","container","map","census",
            10L,1,20L,30L,Instant.now(),"UNVERIFIED");
        when(workers.observeDeclaredWithin(Duration.ofSeconds(8))).thenReturn(new NativeWorkerChannelService.Observed("manifest","trust",Instant.now(),
            List.of(match),"UNVERIFIED"));
        var result=service.inspect(ACTOR,"902","1");
        assertEquals("CURRENT_DECLARED",result.workerProjection().state());
        assertEquals(1,result.workerProjection().declaredContainerProcesses());
        assertEquals("manifest",result.workerProjection().manifestSha256());
        assertEquals("trust",result.workerProjection().trustSha256());
        assertEquals(List.of("map"),result.workerProjection().mapCaptureIds());
        assertEquals(List.of("census"),result.workerProjection().censusCaptureIds());
        assertTrue(result.blockedReasons().containsAll(List.of("NATIVE_CNY_SOURCE_UNVERIFIED",
            "NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED","NATIVE_MODEL_DEPLOYMENT_ADOPTION_UNVERIFIED")));
        assertFalse(result.blockedReasons().contains("NATIVE_COST_RATES_MISMATCH"));
        assertEquals("BLOCKED",result.state());
    }

    @Test void declaredRouterAdoptionIsVisibleButFullFleetAndDiagnosticGatesRemainBlocked() {
        String costDigest="d".repeat(64),deployment="818de71b-9d74-47f9-a22c-5bdcf27ba617";
        given(price(cost(),costDigest),revision());
        when(catalog.findDeployment(ACTOR,"902","1","1")).thenReturn(
            new NativeModelCatalogService.DeploymentReference(deployment,"dw-model-902-r1-p1",costDigest));
        var match=new NativeWorkerIdentityService.Match("process","channel","host","container","map","census",
            10L,1,20L,30L,Instant.now(),"UNVERIFIED");
        var channels=new NativeWorkerChannelService.Observed("manifest","trust",Instant.now(),List.of(match),"UNVERIFIED");
        var adoption=new org.dromara.web.enterprise.gateway.NativeProcessApiAdapter.ModelAdoption(
            deployment,"dw-model-902-r1-p1","LITELLM_NATIVE_V1","902","1","1",costDigest);
        when(workers.observeDeclaredModelWithin(deployment,"902","1","1",costDigest,Duration.ofSeconds(8)))
            .thenReturn(new NativeWorkerChannelService.ModelObserved(channels,List.of(adoption)));
        var result=service.inspect(ACTOR,"902","1");
        assertEquals("CURRENT_DECLARED_MODEL_ADOPTED",result.workerProjection().state());
        assertEquals(1,result.workerProjection().declaredContainerProcesses());
        assertEquals(List.of("map"),result.workerProjection().mapCaptureIds());
        assertEquals(List.of("census"),result.workerProjection().censusCaptureIds());
        assertEquals("BLOCKED",result.state());
        assertTrue(result.blockedReasons().containsAll(List.of("NATIVE_FLEET_COMPLETENESS_UNVERIFIED",
            "NATIVE_MODEL_DEPLOYMENT_ADOPTION_UNVERIFIED","NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED",
            "NATIVE_DIAGNOSTIC_SUITE_NOT_CONNECTED","CHECK_EXECUTOR_NOT_CONNECTED")));
    }

    @Test void modelInspectionFailureNeverPromotesTheProjection() {
        String costDigest="d".repeat(64),deployment="818de71b-9d74-47f9-a22c-5bdcf27ba617";
        given(price(cost(),costDigest),revision());
        when(catalog.findDeployment(ACTOR,"902","1","1")).thenReturn(
            new NativeModelCatalogService.DeploymentReference(deployment,"dw-model-902-r1-p1",costDigest));
        when(workers.observeDeclaredModelWithin(deployment,"902","1","1",costDigest,Duration.ofSeconds(8)))
            .thenThrow(new EnterpriseException("NATIVE_WORKER_CHANNELS_UNAVAILABLE",409,"unavailable"));
        var result=service.inspect(ACTOR,"902","1");
        assertEquals("UNAVAILABLE",result.workerProjection().state());
        assertTrue(result.workerProjection().censusCaptureIds().isEmpty());
        assertTrue(result.blockedReasons().contains("NATIVE_WORKER_CHANNELS_UNAVAILABLE"));
    }

    @Test void sourceChangeDuringNetworkObservationIsReported() {
        var first=price(cost());var changed=price(null);
        when(catalog.getPrice(ACTOR,"902","1")).thenReturn(first,changed);
        when(catalog.getRevision(ACTOR,"902","1")).thenReturn(revision());
        when(workers.observeDeclaredWithin(Duration.ofSeconds(8))).thenThrow(new EnterpriseException("NATIVE_WORKER_CHANNELS_UNAVAILABLE",409,"unavailable"));
        var result=service.inspect(ACTOR,"902","1");
        assertTrue(result.blockedReasons().contains("NATIVE_DIAGNOSTIC_SOURCE_CHANGED"));
        assertEquals("BLOCKED",result.state());
    }

    @Test void changedBusinessSourceErasesSuccessfulWorkerEvidenceFromTheCurrentView() {
        var first=price(cost());
        when(catalog.getPrice(ACTOR,"902","1")).thenReturn(first,price(null));
        when(catalog.getRevision(ACTOR,"902","1")).thenReturn(revision());
        var match=new NativeWorkerIdentityService.Match("process","channel","host","container","map","census",
            10L,1,20L,30L,Instant.now(),"UNVERIFIED");
        when(workers.observeDeclaredWithin(Duration.ofSeconds(8))).thenReturn(
            new NativeWorkerChannelService.Observed("manifest","trust",Instant.now(),List.of(match),"UNVERIFIED"));

        var result=service.inspect(ACTOR,"902","1");

        assertTrue(result.blockedReasons().contains("NATIVE_DIAGNOSTIC_SOURCE_CHANGED"));
        assertEquals("UNAVAILABLE",result.workerProjection().state());
        assertNull(result.workerProjection().manifestSha256());
        assertTrue(result.workerProjection().mapCaptureIds().isEmpty());
    }

    @Test void nativeHeaderAndAdministratorAreRequiredAtPublicReadRoute() throws Exception {
        given(price(null),revision());
        when(workers.observeDeclaredWithin(Duration.ofSeconds(8))).thenThrow(new EnterpriseException("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED",503,"not configured"));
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
        verify(catalog,times(2)).getPrice(ACTOR,"902","1");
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
            digest,List.of(),List.of(),"2025-01-01T00:00:00Z","PROVIDED_UNVERIFIED",List.of(),cost);
    }
    private static NativeCostObservationView cost() {
        return new NativeCostObservationView("LITELLM_NATIVE_COST_SAMPLE_V1","MANAGEMENT_CHANNEL_SAMPLE",
            "catalog","v1","catalog-digest","2026-01-01T00:00:00Z",java.util.Map.of(),"cost-digest",
            true,true,List.of(),"UNVERIFIED","UNVERIFIED","2026-01-01T00:00:00Z","2026-01-01T00:00:00Z");
    }
}
