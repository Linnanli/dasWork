package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.gateway.NativeCostSchema;
import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.credential.NativeCredentialIntentRepository;
import org.dromara.web.enterprise.credential.NativeSecretContentHmac;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.gateway.NativeDiagnosticSubjectResolver;
import org.dromara.web.enterprise.gateway.NativeManagedConfigurationService;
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

    @Test void unconfiguredChannelsAndUnverifiedCostCannotBecomeAnOnlineCheck() {
        var price=price(null);var revision=revision();given(price,revision);
        var result=service.inspect(ACTOR,"902","1");
        assertEquals("BLOCKED",result.state());
        assertEquals("UNAVAILABLE",result.workerProjection().state());
        assertTrue(result.workerProjection().mapCaptureIds().isEmpty());
        assertEquals("UNAVAILABLE",result.diagnosticSubject().state());
        assertTrue(result.blockedReasons().containsAll(List.of("NATIVE_MANAGED_CONFIGURATION_UNAVAILABLE",
            "NATIVE_EFFECTIVE_COST_NOT_OBSERVED","NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE",
            "NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED",
            "NATIVE_DIAGNOSTIC_SUITE_NOT_CONNECTED","CHECK_EXECUTOR_NOT_CONNECTED")));
        verify(catalog,times(2)).getPrice(ACTOR,"902","1");
        verify(catalog,times(2)).getRevision(ACTOR,"902","1");
    }

    @Test void optionalNativeManagementBeanCanBeAbsent() {
        given(price(null),revision());
        var absent=new NativeModelDiagnosticPreflightService(catalog);
        var result=absent.inspect(ACTOR,"902","1");
        assertTrue(result.blockedReasons().contains("NATIVE_MANAGED_CONFIGURATION_UNAVAILABLE"));
        assertTrue(result.blockedReasons().contains("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE"));
    }

    private static NativeCredentialIntentRepository.Plan credentialPlan() {
        var intent=new NativeSecretContentHmac.Intent(1,101,java.util.UUID.randomUUID().toString(),
            java.util.UUID.randomUUID().toString(),20,1,null,"1",java.util.UUID.randomUUID().toString(),
            List.of(new NativeSecretContentHmac.FieldPlan("apiKey",NativeSecretContentHmac.Action.REPLACE)));
        return new NativeCredentialIntentRepository.Plan(intent,new NativeSecretContentHmac.Stamp("c".repeat(64),"v1",
            NativeSecretContentHmac.ALGORITHM,NativeSecretContentHmac.CANONICAL),1,"SEND_CLAIMED",1,
            java.util.UUID.randomUUID().toString(),Instant.now(),Instant.now(),"UNKNOWN",null);
    }

    @Test void runningNativeExecutorRemovesOnlyItsOwnBlocker() {
        given(price(cost()),revision());
        var dispatcher=mock(AiOperationWorker.class);
        when(dispatcher.canDispatch(AiContracts.Kind.MODEL_CHECK,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API))
            .thenReturn(true);
        var connected=new NativeModelDiagnosticPreflightService(catalog,List.of(),List.of(dispatcher),List.of(),List.of(),List.of());

        var result=connected.inspect(ACTOR,"902","1");

        assertFalse(result.blockedReasons().contains("CHECK_EXECUTOR_NOT_CONNECTED"));
        assertEquals("BLOCKED",result.state());
        assertTrue(result.blockedReasons().containsAll(List.of("NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED",
            "NATIVE_DIAGNOSTIC_SUITE_NOT_CONNECTED","NATIVE_CREDENTIAL_ADOPTION_UNVERIFIED",
            "NATIVE_CNY_SOURCE_UNVERIFIED","NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED")));
    }

    @Test void stoppedOrAmbiguousDispatchersKeepTheExecutorBlocker() {
        given(price(null),revision());
        var stopped=mock(AiOperationWorker.class);
        var result=new NativeModelDiagnosticPreflightService(catalog,List.of(),List.of(stopped),List.of(),List.of(),List.of())
            .inspect(ACTOR,"902","1");
        assertTrue(result.blockedReasons().contains("CHECK_EXECUTOR_NOT_CONNECTED"));
        var other=mock(AiOperationWorker.class);
        var ambiguous=new NativeModelDiagnosticPreflightService(catalog,List.of(),List.of(stopped,other),List.of(),List.of(),List.of())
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
        var configured=new NativeModelDiagnosticPreflightService(catalog,List.of(subject),List.of(),List.of(),List.of(),List.of());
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

    @Test void completeCurrentNativeBudgetPathRemovesOnlyTheBudgetConnectionBlocker() {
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
        var configured=new NativeModelDiagnosticPreflightService(catalog,List.of(subject),List.of(),List.of(),List.of(),List.of());
        var observed=configured.inspect(ACTOR,"902","1");
        assertFalse(observed.blockedReasons().contains("NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED"));
        assertFalse(observed.blockedReasons().contains("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE"));
        assertEquals("BLOCKED",observed.state());
        assertTrue(observed.blockedReasons().containsAll(List.of("NATIVE_DIAGNOSTIC_SUITE_NOT_CONNECTED",
            "NATIVE_MODEL_DEPLOYMENT_ADOPTION_UNVERIFIED","NATIVE_CNY_SOURCE_UNVERIFIED")));

        when(subject.resolve()).thenThrow(new EnterpriseException("NATIVE_DIAGNOSTIC_BUDGET_UNAVAILABLE",503,"cycle changed"));
        var changed=configured.inspect(ACTOR,"902","1");
        assertTrue(changed.blockedReasons().contains("NATIVE_DIAGNOSTIC_BUDGET_UNAVAILABLE"));
        assertFalse(changed.blockedReasons().contains("NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED"));
        assertEquals("UNAVAILABLE",changed.diagnosticSubject().state());
    }

    @Test void sourceChangeDuringNetworkObservationIsReported() {
        var first=price(cost());var changed=price(null);
        when(catalog.getPrice(ACTOR,"902","1")).thenReturn(first,changed);
        when(catalog.getRevision(ACTOR,"902","1")).thenReturn(revision());
        var result=service.inspect(ACTOR,"902","1");
        assertTrue(result.blockedReasons().contains("NATIVE_DIAGNOSTIC_SOURCE_CHANGED"));
        assertEquals("BLOCKED",result.state());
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
        verify(catalog,times(2)).getPrice(ACTOR,"902","1");
    }

    private final NativeManagedConfigurationService managed=mock(NativeManagedConfigurationService.class);
    private NativeModelDiagnosticPreflightService managedPreflight(java.nio.file.Path directory) throws Exception {
        var revision=NativeCnyPriceSourceTest.revision();var price=NativeCnyPriceSourceTest.price();var cost=NativeCnyPriceSourceTest.cost();
        given(price,revision);var credential=credentialPlan();String deployment=java.util.UUID.randomUUID().toString();
        when(catalog.enterpriseId(ACTOR)).thenReturn(NativeCnyPriceSourceTest.ENTERPRISE);
        when(catalog.findDeployment(ACTOR,"902","1","1")).thenReturn(
            new NativeModelCatalogService.DeploymentReference(deployment,"dw-model-902-r1-p1",cost.effectiveCostDigest()));
        when(catalog.credentialAdoptionPlan(ACTOR,"902","1","1")).thenReturn(credential);
        when(catalog.costAdoptionExpectation(ACTOR,"902","1","1")).thenReturn(cost);
        var adoption=new org.dromara.web.enterprise.gateway.NativeProcessApiAdapter.ModelAdoption(deployment,"dw-model-902-r1-p1",
            NativeV1Contracts.VERSION,"902","1","1",cost.effectiveCostDigest());
        var source=new NativeManagedConfigurationService.Observed(NativeManagedConfigurationService.PROFILE,"a".repeat(64),
            java.util.UUID.randomUUID().toString(),Instant.now(),adoption,
            org.dromara.web.enterprise.gateway.NativeProcessApiAdapter.PriceRetention.expected(),credential.stamp(),NativeCostSchema.pricingDigest(cost.pricing()));
        when(managed.observe(deployment,"902","1","1",cost.effectiveCostDigest(),credential,cost)).thenReturn(source);
        var readiness=mock(NativeDiagnosticReadinessService.class);
        when(readiness.observe(ACTOR)).thenReturn(new NativeDiagnosticReadinessService.Source(java.util.UUID.randomUUID().toString(),
            java.util.UUID.randomUUID().toString(),java.util.UUID.randomUUID().toString(),"e".repeat(64),Instant.now().plusSeconds(120)));
        var currency=NativeCnyPriceSourceTest.load(directory,NativeCnyPriceSourceTest.document(revision,price,cost,Instant.now()));
        return new NativeModelDiagnosticPreflightService(catalog,List.of(),List.of(),List.of(readiness),List.of(currency),List.of(managed));
    }

    @Test void singleManagedChannelAdoptsConfigurationWithoutFleetRecordsAndRechecksAtCommit(
        @org.junit.jupiter.api.io.TempDir java.nio.file.Path directory) throws Exception {
        var configured=managedPreflight(directory);var inspection=configured.inspectForCommand(ACTOR,"902","1");
        assertEquals("MANAGED_CHANNEL_CONFIGURATION_ADOPTED",inspection.view().workerProjection().state());
        assertNotNull(inspection.credentialSource());assertNotNull(inspection.costSource());assertNotNull(inspection.currencySource());
        assertEquals(Set.of("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE","NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED","CHECK_EXECUTOR_NOT_CONNECTED"),
            Set.copyOf(inspection.view().blockedReasons()));
        configured.requireCurrentSourcesCommit(ACTOR,inspection);verify(managed).requireCurrent(inspection.managedSource());
        doThrow(new EnterpriseException("NATIVE_MANAGED_CONFIGURATION_UNAVAILABLE",409,"changed native channel")).when(managed).requireCurrent(inspection.managedSource());
        assertEquals("NATIVE_MANAGED_CONFIGURATION_UNAVAILABLE",assertThrows(EnterpriseException.class,
            ()->configured.requireCurrentSourcesCommit(ACTOR,inspection)).code());
    }

    @Test void businessSourceChangeErasesSuccessfulSingleChannelObservation(
        @org.junit.jupiter.api.io.TempDir java.nio.file.Path directory) throws Exception {
        var configured=managedPreflight(directory);
        var price=catalog.getPrice(ACTOR,"902","1");when(catalog.getPrice(ACTOR,"902","1")).thenReturn(price,price(null));
        var inspection=configured.inspectForCommand(ACTOR,"902","1");
        assertEquals("UNAVAILABLE",inspection.view().workerProjection().state());
        assertNull(inspection.managedSource());assertNull(inspection.costSource());assertNull(inspection.credentialSource());assertNull(inspection.currencySource());
        assertTrue(inspection.view().blockedReasons().contains("NATIVE_DIAGNOSTIC_SOURCE_CHANGED"));
    }

    @Test void failedManagedReadCannotFallBackToDeclaredMetadata(
        @org.junit.jupiter.api.io.TempDir java.nio.file.Path directory) throws Exception {
        var configured=managedPreflight(directory);
        when(managed.observe(anyString(),anyString(),anyString(),anyString(),anyString(),any(),any()))
            .thenThrow(new EnterpriseException("NATIVE_MANAGED_CONFIGURATION_UNAVAILABLE",409,"unavailable native read"));
        var inspection=configured.inspectForCommand(ACTOR,"902","1");
        assertEquals("BLOCKED",inspection.view().state());assertNull(inspection.managedSource());assertNull(inspection.currencySource());
        assertTrue(inspection.view().blockedReasons().containsAll(List.of("NATIVE_MANAGED_CONFIGURATION_UNAVAILABLE",
            "NATIVE_CREDENTIAL_ADOPTION_UNVERIFIED","NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED","NATIVE_CNY_SOURCE_UNVERIFIED")));
    }

    @Test void singleChannelStillRequiresIndependentCnyAuthority(
        @org.junit.jupiter.api.io.TempDir java.nio.file.Path directory) throws Exception {
        var configured=managedPreflight(directory);var inspection=configured.inspectForCommand(ACTOR,"902","1");
        when(catalog.enterpriseId(ACTOR)).thenReturn(java.util.UUID.randomUUID().toString());
        assertEquals("NATIVE_CNY_SOURCE_UNVERIFIED",assertThrows(EnterpriseException.class,
            ()->configured.requireCurrentSourcesCommit(ACTOR,inspection)).code());
        assertNull(configured.inspectForCommand(ACTOR,"902","1").currencySource());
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
