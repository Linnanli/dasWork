package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.credential.NativeCredentialIntentRepository;
import org.dromara.web.enterprise.credential.NativeSecretContentHmac;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.gateway.NativeDiagnosticSubjectResolver;
import org.dromara.web.enterprise.gateway.NativeWorkerChannelService;
import org.dromara.web.enterprise.gateway.NativeWorkerIdentityService;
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
import java.time.Duration;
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

    @Test void liveMainSourceRemovesOnlySuiteBlockerAndCommitUsesTheSameObservation() {
        given(price(cost()),revision());
        when(workers.observeDeclaredWithin(Duration.ofSeconds(8)))
            .thenThrow(new EnterpriseException("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED",503,"not configured"));
        var readiness=mock(NativeDiagnosticReadinessService.class);
        var source=new NativeDiagnosticReadinessService.Source(java.util.UUID.randomUUID().toString(),
            java.util.UUID.randomUUID().toString(),java.util.UUID.randomUUID().toString(),"a".repeat(64),Instant.now().plusSeconds(60));
        when(readiness.observe(ACTOR)).thenReturn(source);
        var configured=new NativeModelDiagnosticPreflightService(catalog,List.of(workers),List.of(),List.of(),List.of(readiness));
        var inspection=configured.inspectForCommand(ACTOR,"902","1");
        assertEquals(source,inspection.suiteSource());
        assertFalse(inspection.view().blockedReasons().contains("NATIVE_DIAGNOSTIC_SUITE_NOT_CONNECTED"));
        assertFalse(inspection.view().blockedReasons().contains("NATIVE_DIAGNOSTIC_SUITE_UNAVAILABLE"));
        assertTrue(inspection.view().blockedReasons().contains("NATIVE_CNY_SOURCE_UNVERIFIED"));
        assertEquals("BLOCKED",inspection.view().state());
        assertEquals("NATIVE_DIAGNOSTIC_SOURCE_CHANGED",assertThrows(EnterpriseException.class,
            ()->configured.requireCurrentSourcesCommit(ACTOR,inspection)).code());
        verify(readiness).requireCurrentCommit(ACTOR,source);
        when(readiness.observe(ACTOR)).thenThrow(new EnterpriseException("NATIVE_DIAGNOSTIC_SUITE_UNAVAILABLE",503,"expired"));
        var unavailable=configured.inspectForCommand(ACTOR,"902","1");
        assertTrue(unavailable.view().blockedReasons().contains("NATIVE_DIAGNOSTIC_SUITE_UNAVAILABLE"));
        assertThrows(EnterpriseException.class,()->configured.requireCurrentSourcesCommit(ACTOR,unavailable));
    }

    @Test void actualConfigurationObservationRemovesOnlyLoadedConfigurationBlockersAndCommitRechecksOriginalAuthority() {
        String digest="a".repeat(64),deployment=java.util.UUID.randomUUID().toString();
        given(price(cost(),digest),revision());
        when(catalog.findDeployment(ACTOR,"902","1","1")).thenReturn(
            new NativeModelCatalogService.DeploymentReference(deployment,"dw-model-902-r1-p1",digest));
        var plan=credentialPlan();
        var expectedCost=new NativeWorkerChannelService.CostExpectation(digest,Map.of("input_cost_per_token",new java.math.BigDecimal("0.000002")));
        when(catalog.credentialAdoptionPlan(ACTOR,"902","1","1")).thenReturn(plan);
        when(catalog.costAdoptionExpectation(ACTOR,"902","1","1")).thenReturn(expectedCost);
        var channels=new NativeWorkerChannelService.Observed("manifest","trust",Instant.now(),List.of(),"UNVERIFIED");
        when(workers.observeDeclaredConfigurationWithin(deployment,"902","1","1",digest,plan,expectedCost,Duration.ofSeconds(8)))
            .thenReturn(new NativeWorkerChannelService.ModelObserved(channels,List.of()));
        var readiness=mock(NativeDiagnosticReadinessService.class);
        var source=new NativeDiagnosticReadinessService.Source(java.util.UUID.randomUUID().toString(),
            java.util.UUID.randomUUID().toString(),java.util.UUID.randomUUID().toString(),"b".repeat(64),Instant.now().plusSeconds(60));
        when(readiness.observe(ACTOR)).thenReturn(source);
        var configured=new NativeModelDiagnosticPreflightService(catalog,List.of(workers),List.of(),List.of(),List.of(readiness));
        var inspection=configured.inspectForCommand(ACTOR,"902","1");
        assertEquals(plan,inspection.credentialSource());
        assertEquals("CURRENT_DECLARED_CONFIGURATION_ADOPTED",inspection.view().workerProjection().state());
        assertEquals(expectedCost,inspection.costSource());
        assertFalse(inspection.view().blockedReasons().contains("NATIVE_CREDENTIAL_ADOPTION_UNVERIFIED"));
        assertTrue(inspection.view().blockedReasons().containsAll(List.of("NATIVE_FLEET_COMPLETENESS_UNVERIFIED",
            "NATIVE_MODEL_DEPLOYMENT_ADOPTION_UNVERIFIED","NATIVE_CNY_SOURCE_UNVERIFIED","NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED")));
        configured.requireCurrentSourcesCommit(ACTOR,inspection);
        verify(readiness).requireCurrentCommit(ACTOR,source);
        // Presence readback changes neither original material nor send authority.
        var readback=new NativeCredentialIntentRepository.Plan(plan.content(),plan.stamp(),plan.providerConfigVersion(),
            plan.sendState(),plan.version()+1,plan.sendClaim(),plan.claimedAt(),plan.writeAckAt(),"VISIBLE",Instant.now());
        when(catalog.credentialAdoptionPlan(ACTOR,"902","1","1")).thenReturn(readback);
        configured.requireCurrentSourcesCommit(ACTOR,inspection);
        when(catalog.costAdoptionExpectation(ACTOR,"902","1","1")).thenReturn(null);
        assertEquals("NATIVE_DIAGNOSTIC_SOURCE_CHANGED",assertThrows(EnterpriseException.class,
            ()->configured.requireCurrentSourcesCommit(ACTOR,inspection)).code());
        when(catalog.costAdoptionExpectation(ACTOR,"902","1","1")).thenReturn(expectedCost);
        when(catalog.credentialAdoptionPlan(ACTOR,"902","1","1")).thenReturn(null);
        assertEquals("NATIVE_DIAGNOSTIC_SOURCE_CHANGED",assertThrows(EnterpriseException.class,
            ()->configured.requireCurrentSourcesCommit(ACTOR,inspection)).code());
    }

    @Test void credentialSourceClosingDuringNativeReadErasesAdoptionEvidence() {
        String digest="a".repeat(64),deployment=java.util.UUID.randomUUID().toString();
        given(price(cost(),digest),revision());
        when(catalog.findDeployment(ACTOR,"902","1","1")).thenReturn(
            new NativeModelCatalogService.DeploymentReference(deployment,"dw-model-902-r1-p1",digest));
        var plan=credentialPlan();
        when(catalog.credentialAdoptionPlan(ACTOR,"902","1","1")).thenReturn(plan,(NativeCredentialIntentRepository.Plan)null);
        when(workers.observeDeclaredCredentialWithin(deployment,"902","1","1",digest,plan,Duration.ofSeconds(8)))
            .thenReturn(new NativeWorkerChannelService.ModelObserved(
                new NativeWorkerChannelService.Observed("manifest","trust",Instant.now(),List.of(),"UNVERIFIED"),List.of()));
        var inspection=service.inspectForCommand(ACTOR,"902","1");
        assertNull(inspection.credentialSource());
        assertEquals("UNAVAILABLE",inspection.view().workerProjection().state());
        assertTrue(inspection.view().blockedReasons().containsAll(List.of("NATIVE_DIAGNOSTIC_SOURCE_CHANGED",
            "NATIVE_CREDENTIAL_ADOPTION_UNVERIFIED")));
    }

    @Test void loadedPricesRemoveOnlyTheSampleBlockersAndSourceDriftErasesTheResult() {
        String digest="a".repeat(64),deployment=java.util.UUID.randomUUID().toString();
        given(price(null,digest),revision());
        when(catalog.findDeployment(ACTOR,"902","1","1")).thenReturn(
            new NativeModelCatalogService.DeploymentReference(deployment,"dw-model-902-r1-p1",digest));
        var cost=new NativeWorkerChannelService.CostExpectation(digest,Map.of("input_cost_per_token",new java.math.BigDecimal("0.000002")));
        when(catalog.costAdoptionExpectation(ACTOR,"902","1","1")).thenReturn(cost);
        when(workers.observeDeclaredConfigurationWithin(deployment,"902","1","1",digest,null,cost,Duration.ofSeconds(8)))
            .thenReturn(new NativeWorkerChannelService.ModelObserved(
                new NativeWorkerChannelService.Observed("manifest","trust",Instant.now(),List.of(),"UNVERIFIED"),List.of()));
        var current=service.inspectForCommand(ACTOR,"902","1");
        assertEquals("CURRENT_DECLARED_PRICING_ADOPTED",current.view().workerProjection().state());assertEquals(cost,current.costSource());
        assertFalse(current.view().blockedReasons().contains("NATIVE_EFFECTIVE_COST_NOT_OBSERVED"));
        assertTrue(current.view().blockedReasons().containsAll(List.of("NATIVE_CREDENTIAL_ADOPTION_UNVERIFIED",
            "NATIVE_CNY_SOURCE_UNVERIFIED","NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED","NATIVE_FLEET_COMPLETENESS_UNVERIFIED")));
        when(catalog.costAdoptionExpectation(ACTOR,"902","1","1")).thenReturn(cost,(NativeWorkerChannelService.CostExpectation)null);
        var changed=service.inspectForCommand(ACTOR,"902","1");
        assertNull(changed.costSource());assertEquals("UNAVAILABLE",changed.view().workerProjection().state());
        assertTrue(changed.view().blockedReasons().contains("NATIVE_DIAGNOSTIC_SOURCE_CHANGED"));
        assertTrue(changed.view().blockedReasons().contains("NATIVE_EFFECTIVE_COST_NOT_OBSERVED"));
    }

    @Test void independentPinnedCnyReviewRemovesOnlyCurrencyBlockerAndCommitRechecksItsExactSources(
        @org.junit.jupiter.api.io.TempDir java.nio.file.Path directory) throws Exception {
        var configured=configuredCny(directory);
        var inspection=configured.inspectForCommand(ACTOR,"902","1");
        assertNotNull(inspection.currencySource());
        assertFalse(inspection.view().blockedReasons().contains("NATIVE_CNY_SOURCE_UNVERIFIED"));
        assertTrue(inspection.view().blockedReasons().containsAll(List.of("NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED",
            "NATIVE_FLEET_COMPLETENESS_UNVERIFIED","NATIVE_MODEL_DEPLOYMENT_ADOPTION_UNVERIFIED")));
        assertEquals("BLOCKED",inspection.view().state());
        configured.requireCurrentSourcesCommit(ACTOR,inspection);
        var json=new AiJson(JsonMapper.builder().build());var ready=json.map(inspection.view());ready.put("state","READY");
        var missingSource=new NativeModelDiagnosticPreflightService.Inspection(json.read(json.write(ready),DiagnosticPreflight.class),
            inspection.suiteSource(),inspection.credentialSource(),inspection.costSource());
        assertEquals("NATIVE_CNY_SOURCE_UNVERIFIED",assertThrows(EnterpriseException.class,
            ()->configured.requireCurrentSourcesCommit(ACTOR,missingSource)).code());
        when(catalog.enterpriseId(ACTOR)).thenReturn(java.util.UUID.randomUUID().toString());
        assertEquals("NATIVE_CNY_SOURCE_UNVERIFIED",assertThrows(EnterpriseException.class,
            ()->configured.requireCurrentSourcesCommit(ACTOR,inspection)).code());
        var changed=configured.inspectForCommand(ACTOR,"902","1");
        assertNull(changed.currencySource());assertTrue(changed.view().blockedReasons().contains("NATIVE_CNY_SOURCE_UNVERIFIED"));
        when(catalog.enterpriseId(ACTOR)).thenReturn(NativeCnyPriceSourceTest.ENTERPRISE);
        var price=json.map(NativeCnyPriceSourceTest.price());
        price.put("sourceRefs",List.of());
        when(catalog.getPrice(ACTOR,"902","1")).thenReturn(json.read(json.write(price),PriceView.class));
        assertEquals("NATIVE_CNY_SOURCE_UNVERIFIED",assertThrows(EnterpriseException.class,
            ()->configured.requireCurrentSourcesCommit(ACTOR,inspection)).code());
    }

    @Test void pinnedReviewCannotReplaceActualLoadedPricingOrSurviveAuthorityReplacement(
        @org.junit.jupiter.api.io.TempDir java.nio.file.Path directory) throws Exception {
        var configured=configuredCny(directory);
        var inspection=configured.inspectForCommand(ACTOR,"902","1");
        var document=NativeCnyPriceSourceTest.document(NativeCnyPriceSourceTest.revision(),NativeCnyPriceSourceTest.price(),
            NativeCnyPriceSourceTest.cost(),Instant.now());document.put("revision","synthetic-review-replacement");
        var replacement=NativeCnyPriceSourceTest.load(directory,document);
        var readiness=mock(NativeDiagnosticReadinessService.class);
        var changed=new NativeModelDiagnosticPreflightService(catalog,List.of(workers),List.of(),List.of(),List.of(readiness),List.of(replacement));
        assertEquals("NATIVE_CNY_SOURCE_UNVERIFIED",assertThrows(EnterpriseException.class,
            ()->changed.requireCurrentSourcesCommit(ACTOR,inspection)).code());
        when(workers.observeDeclaredConfigurationWithin(anyString(),eq("902"),eq("1"),eq("1"),anyString(),any(),any(),any()))
            .thenThrow(new EnterpriseException("NATIVE_WORKER_CHANNELS_UNAVAILABLE",409,"no actual loaded price"));
        clearInvocations(catalog);
        var unavailable=configured.inspectForCommand(ACTOR,"902","1");
        assertNull(unavailable.currencySource());assertTrue(unavailable.view().blockedReasons().contains("NATIVE_CNY_SOURCE_UNVERIFIED"));
        verify(catalog,never()).enterpriseId(ACTOR);
    }

    private NativeModelDiagnosticPreflightService configuredCny(java.nio.file.Path directory) throws Exception {
        return configuredCny(directory,List.of());
    }
    private NativeModelDiagnosticPreflightService configuredCny(java.nio.file.Path directory,
        List<org.dromara.web.enterprise.gateway.NativeDirectIngressService> ingresses) throws Exception {
        var revision=NativeCnyPriceSourceTest.revision();var price=NativeCnyPriceSourceTest.price();var cost=NativeCnyPriceSourceTest.cost();
        given(price,revision);String deployment=java.util.UUID.randomUUID().toString();var credential=credentialPlan();
        when(catalog.enterpriseId(ACTOR)).thenReturn(NativeCnyPriceSourceTest.ENTERPRISE);
        when(catalog.findDeployment(ACTOR,"902","1","1")).thenReturn(
            new NativeModelCatalogService.DeploymentReference(deployment,"dw-model-902-r1-p1",cost.effectiveCostDigest()));
        when(catalog.credentialAdoptionPlan(ACTOR,"902","1","1")).thenReturn(credential);
        when(catalog.costAdoptionExpectation(ACTOR,"902","1","1")).thenReturn(cost);
        when(workers.observeDeclaredConfigurationWithin(deployment,"902","1","1",cost.effectiveCostDigest(),credential,cost,Duration.ofSeconds(8)))
            .thenReturn(new NativeWorkerChannelService.ModelObserved(
                new NativeWorkerChannelService.Observed("manifest","trust",Instant.now(),List.of(),"UNVERIFIED"),List.of()));
        var readiness=mock(NativeDiagnosticReadinessService.class);
        when(readiness.observe(ACTOR)).thenReturn(new NativeDiagnosticReadinessService.Source(java.util.UUID.randomUUID().toString(),
            java.util.UUID.randomUUID().toString(),java.util.UUID.randomUUID().toString(),"e".repeat(64),Instant.now().plusSeconds(120)));
        var source=NativeCnyPriceSourceTest.load(directory,NativeCnyPriceSourceTest.document(revision,price,cost,Instant.now()));
        return new NativeModelDiagnosticPreflightService(catalog,List.of(workers),List.of(),List.of(),List.of(readiness),List.of(source),ingresses);
    }

    @Test void independentDirectRouteSourceRemovesFleetGapsAndIsRecheckedAtCommit(
        @org.junit.jupiter.api.io.TempDir java.nio.file.Path directory) throws Exception {
        var ingress=mock(org.dromara.web.enterprise.gateway.NativeDirectIngressService.class);
        var configured=configuredCny(directory,List.of(ingress));var cost=NativeCnyPriceSourceTest.cost();
        var deployment=catalog.findDeployment(ACTOR,"902","1","1");
        var adoption=new org.dromara.web.enterprise.gateway.NativeProcessApiAdapter.ModelAdoption(deployment.deploymentId(),deployment.route(),
            NativeV1Contracts.VERSION,"902","1","1",cost.effectiveCostDigest());
        var worker=new NativeWorkerIdentityService.Match("process","channel","host","container","map","census",10,1,20,30,Instant.now(),"UNVERIFIED");
        Instant checked=Instant.now();
        var observed=new NativeWorkerChannelService.ModelObserved(new NativeWorkerChannelService.Observed("manifest","trust",checked,List.of(worker),"UNVERIFIED"),
            List.of(adoption),List.of(org.dromara.web.enterprise.gateway.NativeProcessApiAdapter.PriceRetention.expected()));
        when(workers.observeDeclaredConfigurationWithin(anyString(),eq("902"),eq("1"),eq("1"),anyString(),any(),any(),any())).thenReturn(observed);
        var source=new org.dromara.web.enterprise.gateway.NativeDirectIngressService.Source("capture","digest","route",worker,checked,checked.plusSeconds(60));
        when(ingress.observe(observed)).thenReturn(source);
        var result=configured.inspectForCommand(ACTOR,"902","1");assertEquals(source,result.servingSource());
        assertFalse(result.view().blockedReasons().contains("NATIVE_FLEET_COMPLETENESS_UNVERIFIED"));
        assertFalse(result.view().blockedReasons().contains("NATIVE_MODEL_DEPLOYMENT_ADOPTION_UNVERIFIED"));
        assertEquals("BLOCKED",result.view().state()); // Missing budget/executor sources still block this fixture.
        configured.requireCurrentSourcesCommit(ACTOR,result);verify(ingress).requireCurrentCommit(source);
        when(ingress.observe(observed)).thenThrow(new EnterpriseException("NATIVE_DIRECT_INGRESS_UNAVAILABLE",409,"fixture changed"));
        var missing=configured.inspectForCommand(ACTOR,"902","1");assertNull(missing.servingSource());
        assertTrue(missing.view().blockedReasons().containsAll(List.of("NATIVE_FLEET_COMPLETENESS_UNVERIFIED","NATIVE_MODEL_DEPLOYMENT_ADOPTION_UNVERIFIED")));
    }

    @Test void actualRetentionResolvesOnlyItsStoredGapAndCommitRejectsAnExpiredOrDifferentDeployment(
        @org.junit.jupiter.api.io.TempDir java.nio.file.Path directory) throws Exception {
        var configured=configuredCny(directory);var cost=NativeCnyPriceSourceTest.cost();
        var deployment=catalog.findDeployment(ACTOR,"902","1","1");
        var adoption=new org.dromara.web.enterprise.gateway.NativeProcessApiAdapter.ModelAdoption(deployment.deploymentId(),deployment.route(),
            NativeV1Contracts.VERSION,"902","1","1",cost.effectiveCostDigest());
        var match=new NativeWorkerIdentityService.Match("process","channel","host","container","map","census",10L,1,20L,30L,Instant.now(),"UNVERIFIED");
        var observed=new NativeWorkerChannelService.ModelObserved(
            new NativeWorkerChannelService.Observed("manifest","trust",Instant.now(),List.of(match),"UNVERIFIED"),List.of(adoption),
            List.of(org.dromara.web.enterprise.gateway.NativeProcessApiAdapter.PriceRetention.expected()));
        when(workers.observeDeclaredConfigurationWithin(anyString(),eq("902"),eq("1"),eq("1"),anyString(),any(),any(),any())).thenReturn(observed);
        var json=new AiJson(JsonMapper.builder().build());var price=json.map(NativeCnyPriceSourceTest.price());
        price.put("missingFields",List.of("NATIVE_CNY_SOURCE_UNVERIFIED","NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED"));
        when(catalog.getPrice(ACTOR,"902","1")).thenReturn(json.read(json.write(price),PriceView.class));
        var inspection=configured.inspectForCommand(ACTOR,"902","1");assertEquals(observed,inspection.retentionSource());
        assertFalse(inspection.view().blockedReasons().contains("NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED"));
        assertFalse(inspection.view().blockedReasons().contains("NATIVE_PRICE_INCOMPLETE"));
        assertTrue(inspection.view().blockedReasons().contains("NATIVE_FLEET_COMPLETENESS_UNVERIFIED"));
        configured.requireCurrentSourcesCommit(ACTOR,inspection);
        var old=new NativeWorkerChannelService.ModelObserved(new NativeWorkerChannelService.Observed("manifest","trust",Instant.now().minusSeconds(11),
            List.of(match),"UNVERIFIED"),List.of(adoption),observed.priceRetentions());
        var expired=new NativeModelDiagnosticPreflightService.Inspection(inspection.view(),inspection.suiteSource(),inspection.credentialSource(),
            inspection.costSource(),inspection.currencySource(),old);
        assertEquals("NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED",assertThrows(EnterpriseException.class,
            ()->configured.requireCurrentSourcesCommit(ACTOR,expired)).code());
        when(catalog.findDeployment(ACTOR,"902","1","1")).thenReturn(new NativeModelCatalogService.DeploymentReference(
            java.util.UUID.randomUUID().toString(),deployment.route(),cost.effectiveCostDigest()));
        assertEquals("NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED",assertThrows(EnterpriseException.class,
            ()->configured.requireCurrentSourcesCommit(ACTOR,inspection)).code());
        when(catalog.findDeployment(ACTOR,"902","1","1")).thenReturn(deployment);
        price.put("missingFields",List.of("OTHER_REQUIRED_FIELD"));
        when(catalog.getPrice(ACTOR,"902","1")).thenReturn(json.read(json.write(price),PriceView.class));
        assertTrue(configured.inspect(ACTOR,"902","1").blockedReasons().contains("NATIVE_PRICE_INCOMPLETE"));
    }

    @Test void unavailableProcessCostCannotFallBackToDeclaredRouterMetadata() {
        String digest="a".repeat(64),deployment=java.util.UUID.randomUUID().toString();given(price(null,digest),revision());
        when(catalog.findDeployment(ACTOR,"902","1","1")).thenReturn(
            new NativeModelCatalogService.DeploymentReference(deployment,"dw-model-902-r1-p1",digest));
        var cost=new NativeWorkerChannelService.CostExpectation(digest,Map.of("input_cost_per_token",new java.math.BigDecimal("0.000002")));
        when(catalog.costAdoptionExpectation(ACTOR,"902","1","1")).thenReturn(cost);
        when(workers.observeDeclaredConfigurationWithin(deployment,"902","1","1",digest,null,cost,Duration.ofSeconds(8)))
            .thenThrow(new EnterpriseException("NATIVE_WORKER_CHANNELS_UNAVAILABLE",409,"cost unavailable"));
        var result=service.inspectForCommand(ACTOR,"902","1");
        assertNull(result.costSource());assertTrue(result.view().blockedReasons().contains("NATIVE_EFFECTIVE_COST_NOT_OBSERVED"));
        verify(workers,never()).observeDeclaredModelWithin(anyString(),anyString(),anyString(),anyString(),anyString(),any());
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
        when(workers.observeDeclaredWithin(Duration.ofSeconds(8)))
            .thenThrow(new EnterpriseException("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED",503,"not configured"));
        var dispatcher=mock(AiOperationWorker.class);
        when(dispatcher.canDispatch(AiContracts.Kind.MODEL_CHECK,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API))
            .thenReturn(true);
        var connected=new NativeModelDiagnosticPreflightService(catalog,List.of(workers),List.of(),List.of(dispatcher));

        var result=connected.inspect(ACTOR,"902","1");

        assertFalse(result.blockedReasons().contains("CHECK_EXECUTOR_NOT_CONNECTED"));
        assertEquals("BLOCKED",result.state());
        assertTrue(result.blockedReasons().containsAll(List.of("NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED",
            "NATIVE_DIAGNOSTIC_SUITE_NOT_CONNECTED","NATIVE_CREDENTIAL_ADOPTION_UNVERIFIED",
            "NATIVE_CNY_SOURCE_UNVERIFIED","NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED")));
    }

    @Test void stoppedOrAmbiguousDispatchersKeepTheExecutorBlocker() {
        given(price(null),revision());
        when(workers.observeDeclaredWithin(Duration.ofSeconds(8)))
            .thenThrow(new EnterpriseException("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED",503,"not configured"));
        var stopped=mock(AiOperationWorker.class);
        var result=new NativeModelDiagnosticPreflightService(catalog,List.of(workers),List.of(),List.of(stopped))
            .inspect(ACTOR,"902","1");
        assertTrue(result.blockedReasons().contains("CHECK_EXECUTOR_NOT_CONNECTED"));
        var other=mock(AiOperationWorker.class);
        var ambiguous=new NativeModelDiagnosticPreflightService(catalog,List.of(workers),List.of(),List.of(stopped,other))
            .inspect(ACTOR,"902","1");
        assertTrue(ambiguous.blockedReasons().contains("CHECK_EXECUTOR_NOT_CONNECTED"));
        verifyNoInteractions(other);
    }

    @Test void springWiringUsesTheStartedWorkerAndClosesItsAvailabilityWithTheContext() {
        given(price(null),revision());
        when(workers.observeDeclaredWithin(Duration.ofSeconds(8)))
            .thenThrow(new EnterpriseException("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED",503,"not configured"));
        var handler=mock(AiOperationHandler.class);
        when(handler.executionBackend()).thenReturn(NativeV1Contracts.ExecutionBackend.LITELLM_DB_API);
        when(handler.kinds()).thenReturn(Set.of(AiContracts.Kind.MODEL_CHECK));
        AiOperationWorker dispatcher;
        try(var context=new AnnotationConfigApplicationContext()) {
            context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("native-test",
                Map.of("enterprise.enabled","true")));
            context.registerBean(NativeModelCatalogService.class,()->catalog);
            context.registerBean(NativeWorkerChannelService.class,()->workers);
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

    @Test void completeCurrentNativeBudgetPathRemovesOnlyTheBudgetConnectionBlocker() {
        given(price(cost()),revision());
        when(workers.observeDeclaredWithin(Duration.ofSeconds(8)))
            .thenThrow(new EnterpriseException("NATIVE_WORKER_CHANNELS_NOT_CONFIGURED",503,"not configured"));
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
        var configured=new NativeModelDiagnosticPreflightService(catalog,List.of(workers),List.of(subject));
        var observed=configured.inspect(ACTOR,"902","1");
        assertFalse(observed.blockedReasons().contains("NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED"));
        assertFalse(observed.blockedReasons().contains("NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE"));
        assertEquals("BLOCKED",observed.state());
        assertTrue(observed.blockedReasons().containsAll(List.of("NATIVE_DIAGNOSTIC_SUITE_NOT_CONNECTED",
            "NATIVE_FLEET_COMPLETENESS_UNVERIFIED","NATIVE_CNY_SOURCE_UNVERIFIED")));

        when(subject.resolve()).thenThrow(new EnterpriseException("NATIVE_DIAGNOSTIC_BUDGET_UNAVAILABLE",503,"cycle changed"));
        var changed=configured.inspect(ACTOR,"902","1");
        assertTrue(changed.blockedReasons().contains("NATIVE_DIAGNOSTIC_BUDGET_UNAVAILABLE"));
        assertFalse(changed.blockedReasons().contains("NATIVE_DIAGNOSTIC_BUDGET_NOT_CONNECTED"));
        assertEquals("UNAVAILABLE",changed.diagnosticSubject().state());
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
