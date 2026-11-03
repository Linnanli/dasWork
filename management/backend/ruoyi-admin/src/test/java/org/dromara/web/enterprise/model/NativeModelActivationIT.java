package org.dromara.web.enterprise.model;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.dao.DataAccessException;
import tools.jackson.databind.json.JsonMapper;

import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicReference;
import static org.dromara.web.enterprise.integration.AiContracts.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real command/preview/worker/CAS/migration path. Web authentication, qualification and native prerequisites are isolated fixtures. */
@Tag("integration")
// Original protocol/SQL tests use explicit historical fixtures; currentWorker tests use production handlers.
class NativeModelActivationIT extends NativeDiagnosticResultFixture {
    private final EnterpriseActor admin=new EnterpriseActor(1,"result.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);
    private final String origin=UUID.randomUUID().toString();
    private final AtomicReference<List<String>> qualification=new AtomicReference<>(List.of());
    private AiOperationService operations;
    private NativeModelActivationRepository intents;
    private AiOperationHandler handler;
    private HistoricalNativeModelActivationServiceFixture activations;
    private AiImpactService impacts;
    private EnterpriseSessions webSessions;

    @BeforeAll static void jsonContext() {
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JsonMapper.builder().build());
        new SpringUtil().postProcessBeanFactory(beans);
    }
    @BeforeEach void activationSetup() throws Exception {
        service.submit(outcome.operationId(),outcome,sign(outcome));
        String credentialOperation=UUID.randomUUID().toString(),credentialCommand=UUID.randomUUID().toString();
        store.tx(()->{
            // Only prerequisites are seeded. All activation commands, leases, writes and receipts use production guards.
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_instance set organization_version=1 where id=1");
            jdbc.update("update enterprise_ai_control_state set version=1,policy_epoch=1,catalog_version=1,organization_version=1 where instance_id=1");
            jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values(?::uuid,repeat('f',64),1,1,now()+interval '1 hour',now())",origin);
            jdbc.update("insert into enterprise_ai_provider(id,name,state,current_config_version) values(20,'activation-fixture','ENABLED',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://activation-fixture.invalid/v1')");
            jdbc.update("insert into enterprise_ai_model(id,alias,display_name) values(100,'activation-fixture','激活测试')");
            jdbc.update("""
                insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,
                    kind,target_type,target_id,state,phase,intent) values(?::uuid,?,1,'result.admin',1,?::uuid,'CREDENTIAL_REPLACE','PROVIDER',20,'SUCCEEDED','COMMITTING','{}')
                """,credentialOperation,credentialCommand,origin);
            jdbc.update("""
                insert into enterprise_ai_native_provider_credential(operation_id,origin_command_id,actor_id,provider_id,credential_version,
                    provider_config_version,expected_provider_version,preview_id,field_plan,content_hmac,content_key_id,content_algorithm,
                    content_canonical_version,send_state,send_claim,sender_command_id,sender_actor_id,sender_session_ref,claimed_at,write_ack_at)
                values(?::uuid,?,1,20,1,1,1,?::uuid,'[{"name":"apiKey","action":"REPLACE"}]',repeat('c',64),'fixture','HMAC_SHA256',
                    'NATIVE_SECRET_CONTENT_V1','SEND_CLAIMED',?::uuid,?,1,?::uuid,now(),now())
                """,credentialOperation,credentialCommand,UUID.randomUUID(),UUID.randomUUID(),credentialCommand,origin);
            var mapping=new AiCatalogContracts.ModelRevisionSnapshot("100","1","20","1","1","fixture","fixture",List.of("text"),
                4096L,1024L,List.of(),"c".repeat(64),List.of(),null);
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) values(100,1,20,1,repeat('c',64),?::jsonb)",json.write(mapping));
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot) values(100,100,1,1,'CNY',now()-interval '1 minute','{\"missingFields\":[]}')");
            jdbc.update("""
                insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,cost_catalog_id,
                    cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency)
                values(100,1,1,?::uuid,'dw-model-100-r1-p1','fixture','1',repeat('a',64),repeat('e',64),'{"input_cost_per_token":0.1}','CNY')
                """,jdbc.queryForObject("select deployment_id from enterprise_ai_native_model_check_intent where operation_id=?::uuid",UUID.class,outcome.operationId()));
            jdbc.update("insert into enterprise_ai_native_model_credential(model_id,model_revision,price_revision,provider_id,credential_version,credential_operation_id) values(100,1,1,20,1,?::uuid)",credentialOperation);
            jdbc.update("""
                insert into enterprise_ai_native_model_check_key_claim(operation_id,send_claim,sender_event_id,sender_worker_id,
                    sender_fence,sender_operation_version,sender_command_id,sender_actor_id,sender_auth_version,sender_session_ref)
                select a.operation_id,a.send_claim,?::uuid,?::uuid,1,1,o.origin_command_id,1,1,o.origin_session_ref
                from enterprise_ai_native_model_check_key_ack a join enterprise_ai_operation o on o.id=a.operation_id
                where a.operation_id=?::uuid
                """,UUID.randomUUID(),UUID.randomUUID(),outcome.operationId());
            jdbc.update("update enterprise_ai_operation set state='SUCCEEDED',phase='CLEANUP',cleanup_state='CONFIRMED',desired_revision=1,intent=?::jsonb where id=?::uuid",
                json.write(new AiOperationService.Intent("20","100","1","1","1","1",List.of(),outcome.checkId(),"1")),outcome.operationId());
            jdbc.update("update enterprise_ai_native_model_check_intent set qualification_binding=enterprise_ai_native_model_business_binding(model_id,model_revision,price_revision) where operation_id=?::uuid",outcome.operationId());
            return null;
        });
        webSessions=org.mockito.Mockito.spy(new EnterpriseSessions(store));
        org.mockito.Mockito.doReturn(admin).when(webSessions).requireAiOrigin(1,1,origin);
        configureQualification(binding->qualification.get());
    }

    private void configureQualification(AiModelQualification current) {
        var control=new AiControlService(jdbc);store.setOrganizationListeners(List.of(control));
        intents=new NativeModelActivationRepository(store,json,control,List.of(current));
        handler=new HistoricalModelActivationFixture(intents);operations=new AiOperationService(store,webSessions,json,List.of(handler));
        var digest=new CommandDigest(JsonMapper.builder().build(),"fixture","fixture:"+Base64.getEncoder().encodeToString(new byte[32]));
        impacts=new AiImpactService(store,json,digest,List.of(new NativeModelActivationImpactSource(intents,json)));
        activations=new HistoricalNativeModelActivationServiceFixture(store,webSessions,json,impacts,operations,intents);
    }

    @Test void currentWorkerRetiresQueuedLegacyActivationAfterOriginExpiryWithoutChangingModelOrPolicy() {
        var accepted=activations.activate(admin,origin,"100",request());
        jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",origin);
        operations=new AiOperationService(store,webSessions,json,List.of(new NativeModelActivationHandler()));tick();
        var view=operations.get(admin,accepted.operationId());assertEquals(State.FAILED,view.state());
        assertEquals("LEGACY_MODEL_ACTIVATION_RETIRED",view.error().code());assertEquals(CleanupState.NOT_REQUIRED,view.cleanupState());
        assertFalse(enabled());assertEquals(1,jdbc.queryForObject("select policy_epoch from enterprise_ai_control_state where instance_id=1",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_integration_outbox where state<>'DONE'",Integer.class));
    }
    @Test void currentWorkerPreservesCancellationOfTheOriginalQueuedActivation() {
        var accepted=activations.activate(admin,origin,"100",request());
        operations=new AiOperationService(store,webSessions,json,List.of(new NativeModelActivationHandler()));
        operations.cancel(admin,accepted.operationId(),new CancelRequest(UUID.randomUUID().toString(),"终止历史候选","1"));
        tick();tick(); // The original event is stale after cancellation; the next scheduler tick closes the cancel event.
        assertEquals(State.CANCELLED,operations.get(admin,accepted.operationId()).state());assertFalse(enabled());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
    }
    @Test void currentWorkerReconcilePreservesAnAlreadyCommittedOriginalReceiptWithoutReapplying() {
        var accepted=activations.activate(admin,origin,"100",request());tick();
        var before=jdbc.queryForMap("select * from enterprise_ai_model where id=100");
        var result=operations.get(admin,accepted.operationId()).result();
        jdbc.update("insert into enterprise_ai_integration_outbox(id,operation_id,aggregate_version,event_type) select ?::uuid,id,version,'RECONCILE' from enterprise_ai_operation where id=?::uuid",UUID.randomUUID().toString(),accepted.operationId());
        operations=new AiOperationService(store,webSessions,json,List.of(new NativeModelActivationHandler()));tick();
        assertEquals(State.SUCCEEDED,operations.get(admin,accepted.operationId()).state());assertEquals(result,operations.get(admin,accepted.operationId()).result());
        assertEquals(before,jdbc.queryForMap("select * from enterprise_ai_model where id=100"));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
    }

    @Test void productionQualificationKeepsIndependentSourcesBlockedDespiteFunctionalSuccess() {
        var current=new NativeModelQualificationService(store,json,List.of());
        observeKey("MISSING");
        assertEquals(Set.of("NATIVE_QUALIFICATION_COST_SOURCE_UNAVAILABLE","NATIVE_QUALIFICATION_FLEET_SOURCE_UNAVAILABLE"),
            new HashSet<>(current.blockedReasons(originalBinding(),outcome.checkId())));
        configureQualification(current);
        assertCode("IMPACT_BLOCKED",()->activations.activate(admin,origin,"100",request()));
        assertFalse(enabled());assertEquals(0,activationCount());
    }

    @Test void qualificationUsesTheExplicitCheckAndRequiresTheLatestPostReportCleanup() {
        var current=new NativeModelQualificationService(store,json,verifiedEvidenceFixtures());
        var binding=originalBinding();
        assertEquals(List.of("NATIVE_DIAGNOSTIC_KEY_CLEANUP_UNVERIFIED"),current.blockedReasons(binding,outcome.checkId()));
        observeKey("MISSING");
        assertEquals(List.of(),current.blockedReasons(binding,outcome.checkId()));
        assertEquals(List.of("NATIVE_ACTIVATION_CHECK_UNAVAILABLE"),current.blockedReasons(binding,UUID.randomUUID().toString()));
        observeKey("UNKNOWN");
        assertEquals(List.of("NATIVE_DIAGNOSTIC_KEY_CLEANUP_UNVERIFIED"),current.blockedReasons(binding,outcome.checkId()));
    }

    @Test void qualificationRejectsAbsenceObservedBeforeTheReportCompleted() {
        observeKey("MISSING");
        store.tx(()->{
            // Explicit observation fixture; production fact trigger assigns the actual local timestamp.
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_native_model_check_key_observation set recorded_at=?::timestamptz-interval '1 second'",outcome.completedAt());
            return null;
        });
        var current=new NativeModelQualificationService(store,json,verifiedEvidenceFixtures());
        assertEquals(List.of("NATIVE_DIAGNOSTIC_KEY_CLEANUP_UNVERIFIED"),current.blockedReasons(originalBinding(),outcome.checkId()));
    }

    @Test void qualificationRejectsMismatchedDuplicateAndUnavailableIndependentAuthorities() {
        observeKey("MISSING");var binding=originalBinding();
        var good=verifiedEvidenceFixtures();
        var mismatch=authorityFixture(NativeModelQualificationEvidence.Kind.COST,check->
            new NativeModelQualificationEvidence.Result(new NativeModelQualificationEvidence.Check(check.binding(),UUID.randomUUID().toString(),
                check.operationId(),check.effectiveCostDigest(),check.reportPayloadSha256()),true,List.of()));
        var duplicated=new ArrayList<>(good);duplicated.add(good.getFirst());
        assertEquals(List.of("NATIVE_QUALIFICATION_COST_SOURCE_UNAVAILABLE"),new NativeModelQualificationService(store,json,duplicated).blockedReasons(binding,outcome.checkId()));
        var replacements=List.of(mismatch,
            authorityFixture(NativeModelQualificationEvidence.Kind.COST,check->{throw new IllegalStateException("fixture source unavailable");}),
            authorityFixture(NativeModelQualificationEvidence.Kind.COST,check->new NativeModelQualificationEvidence.Result(check,false,List.of())),
            authorityFixture(NativeModelQualificationEvidence.Kind.COST,check->new NativeModelQualificationEvidence.Result(check,true,List.of("UNEXPECTED_BLOCKER"))),
            authorityFixture(NativeModelQualificationEvidence.Kind.COST,check->new NativeModelQualificationEvidence.Result(check,false,List.of("raw sensitive source text"))));
        for(var replacement:replacements) {
            var sources=new ArrayList<>(good);sources.set(0,replacement);
            assertEquals(List.of("NATIVE_QUALIFICATION_COST_SOURCE_UNAVAILABLE"),new NativeModelQualificationService(store,json,sources).blockedReasons(binding,outcome.checkId()));
        }
    }

    @Test void qualificationRechecksProviderEpochAndOriginalCredentialAuthority() {
        observeKey("MISSING");var binding=originalBinding();
        var current=new NativeModelQualificationService(store,json,verifiedEvidenceFixtures());
        assertTrue(current.blockedReasons(binding,outcome.checkId()).isEmpty());
        jdbc.update("update enterprise_ai_provider set disable_epoch=disable_epoch+1,version=version+1 where id=20");
        assertTrue(current.blockedReasons(binding,outcome.checkId()).contains("NATIVE_CHECK_BINDING_CHANGED"));
        jdbc.update("update enterprise_ai_operation set cancel_requested=true where kind='CREDENTIAL_REPLACE'");
        assertTrue(current.blockedReasons(binding,outcome.checkId()).contains("CREDENTIAL_NOT_CURRENT"));
    }

    @Test void qualificationRejectsTamperedOriginalReportAndIncompleteBindings() {
        observeKey("MISSING");var binding=originalBinding();
        var current=new NativeModelQualificationService(store,json,verifiedEvidenceFixtures());
        assertEquals(List.of("QUALIFICATION_UNAVAILABLE"),current.blockedReasons(null));
        assertEquals(List.of("QUALIFICATION_UNAVAILABLE"),current.blockedReasons(new AiModelQualification.Binding(
            binding.modelId(),binding.revision(),binding.priceRevision(),binding.configDigest(),binding.providerId(),
            binding.providerConfigVersion(),null,binding.providerDisableEpoch(),binding.modelDisableEpoch())));
        store.tx(()->{
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_native_model_check_result set payload_sha256=repeat('0',64) where operation_id=?::uuid",outcome.operationId());
            return null;
        });
        assertTrue(current.blockedReasons(binding,outcome.checkId()).contains("NATIVE_ACTIVATION_CHECK_NOT_PASSED"));
    }

    @Test void activationMustPassTheSelectedCheckToQualification() {
        configureQualification(new AiModelQualification() {
            public List<String> blockedReasons(Binding binding){throw new AssertionError("selected report was lost");}
            public List<String> blockedReasons(Binding binding,String checkId){assertEquals(outcome.checkId(),checkId);return List.of();}
        });
        assertTrue(intents.read(()->intents.candidate("100","1","1",outcome.checkId())).blockedReasons().isEmpty());
    }

    @Test void productionQualificationFollowsTheRealActivationReceiptAndRechecksCurrentSources() {
        observeKey("MISSING");var binding=originalBinding();
        var available=new AtomicReference<>(true);
        var sources=new ArrayList<>(verifiedEvidenceFixtures());
        sources.set(2,authorityFixture(NativeModelQualificationEvidence.Kind.FEES,check->
            new NativeModelQualificationEvidence.Result(check,available.get(),List.of())));
        var current=new NativeModelQualificationService(store,json,sources);
        assertEquals(List.of("NATIVE_QUALIFICATION_ACTIVATION_RECEIPT_UNAVAILABLE"),current.blockedReasons(binding));
        configureQualification(current);
        var accepted=activations.activate(admin,origin,"100",request());tick();
        assertEquals(State.SUCCEEDED,operations.get(admin,accepted.operationId()).state());
        assertEquals(List.of(),current.blockedReasons(binding));
        var policy=new ModelGrantPolicy(store,json,List.of(current));
        assertTrue(policy.snapshot().universe().get("100").isEmpty());
        available.set(false);
        assertEquals(List.of(),current.blockedReasons(binding));
        assertTrue(policy.snapshot().universe().get("100").isEmpty());
        available.set(true);
        jdbc.update("update enterprise_ai_provider set disable_epoch=disable_epoch+1,version=version+1 where id=20");
        assertTrue(current.blockedReasons(binding).contains("NATIVE_CHECK_BINDING_CHANGED"));
    }

    @Test void backgroundPermissionsFollowProductionQualificationWhenItsFleetAuthorityExpiresWithoutAnEpochChange() {
        observeKey("MISSING");var expires=new AtomicReference<>(java.time.Instant.now().plusSeconds(3600));
        var sources=new ArrayList<>(verifiedEvidenceFixtures());
        // The activation/report/qualification code is real; this expiring fleet authority remains an explicit fixture.
        sources.set(1,authorityFixture(NativeModelQualificationEvidence.Kind.SERVING_FLEET,check->
            new NativeModelQualificationEvidence.Result(check,java.time.Instant.now().isBefore(expires.get()),List.of())));
        var current=new NativeModelQualificationService(store,json,sources);configureQualification(current);
        var accepted=activations.activate(admin,origin,"100",request());tick();
        assertEquals(State.SUCCEEDED,operations.get(admin,accepted.operationId()).state());
        store.tx(()->{store.lockInstance();
            jdbc.update("insert into enterprise_ai_model_grant(subject_type,subject_id,allow_mode,version) values('ENTERPRISE',1,'EXPLICIT',1)");
            jdbc.update("insert into enterprise_ai_model_grant_item(subject_type,subject_id,model_id,permission) values('ENTERPRISE',1,100,'ALLOW')");
            new AiControlService(jdbc).change("GRANT_CHANGED","ENTERPRISE",1,1,true,false);return null;
        });
        var repository=new NativeModelPermissionRepository(store,json);
        var permissions=new NativeModelPermissionService(store,new ModelGrantPolicy(store,json,List.of(current)),repository);
        var allowed=permissions.calculatePending().orElseThrow();
        var enterprise=new AiGrantContracts.Subject(AiGrantContracts.SubjectType.ENTERPRISE,"1");
        assertEquals(List.of("100"),repository.desired(enterprise).orElseThrow().scope().modelIds());
        expires.set(java.time.Instant.EPOCH);
        var denied=permissions.calculatePending().orElseThrow();assertEquals(allowed.source(),denied.source());
        assertTrue(current.blockedReasons(originalBinding()).contains("NATIVE_QUALIFICATION_FLEET_SOURCE_UNAVAILABLE"));
        assertTrue(repository.desired(enterprise).orElseThrow().scope().models().isEmpty());
        assertTrue(permissions.calculatePending().isEmpty());
        expires.set(java.time.Instant.now().plusSeconds(3600));
        assertEquals(allowed.source(),permissions.calculatePending().orElseThrow().source());
        assertEquals(List.of("100"),repository.desired(enterprise).orElseThrow().scope().modelIds());
    }

    @Test void resolvedCostPlaceholdersReachActivationAndEmployeeAvailabilityWithoutRewritingTheSnapshot() {
        observeKey("MISSING");var available=new AtomicReference<>(true);
        var sources=new ArrayList<>(verifiedEvidenceFixtures());
        sources.set(0,authorityFixture(NativeModelQualificationEvidence.Kind.COST,check->
            new NativeModelQualificationEvidence.Result(check,available.get(),List.of())));
        var current=new NativeModelQualificationService(store,json,sources);
        store.tx(()->{jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_price_revision set snapshot='{\"missingFields\":[\"NATIVE_CNY_SOURCE_UNVERIFIED\",\"NATIVE_EFFECTIVE_COST_FREEZE_UNVERIFIED\"]}' where model_id=100");return null;});
        assertTrue(current.blockedReasons(originalBinding(),outcome.checkId()).isEmpty());
        configureQualification(current);
        var accepted=activations.activate(admin,origin,"100",request());tick();
        assertEquals(State.SUCCEEDED,operations.get(admin,accepted.operationId()).state());
        var policy=new ModelGrantPolicy(store,json,List.of(current));
        assertTrue(policy.snapshot().universe().get("100").isEmpty());
        assertTrue(jdbc.queryForObject("select snapshot::text from enterprise_ai_price_revision where model_id=100",String.class).contains("NATIVE_CNY_SOURCE_UNVERIFIED"));
        available.set(false);
        assertTrue(policy.snapshot().universe().get("100").stream().anyMatch(r->"PRICE_INCOMPLETE".equals(r.code())));
        available.set(true);
        store.tx(()->{jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_price_revision set snapshot='{\"missingFields\":[\"OTHER_PRICE_GAP\"]}' where model_id=100");return null;});
        assertTrue(policy.snapshot().universe().get("100").stream().anyMatch(r->"PRICE_INCOMPLETE".equals(r.code())));
    }

    @Test void reportDetailsProjectTheSameSelectedQualificationWithoutChangingTheSignedReport() {
        observeKey("MISSING");
        var current=new NativeModelQualificationService(store,json,List.of());
        var connected=new DesktopNativeDiagnosticResultService(store,webSessions,null,json,List.of(current));
        var blocked=connected.view(outcome.operationId());
        assertFalse(blocked.productionQualified());assertEquals(2,blocked.qualificationBlockedReasons().size());
        connected=new DesktopNativeDiagnosticResultService(store,webSessions,null,json,
            List.of(new NativeModelQualificationService(store,json,verifiedEvidenceFixtures())));
        var verified=connected.view(outcome.operationId());
        assertTrue(verified.productionQualified());assertTrue(verified.qualificationBlockedReasons().isEmpty());
        assertEquals("UNVERIFIED",verified.costState());assertEquals("UNKNOWN",verified.providerStopped());
        assertEquals(outcome,service.original(outcome.operationId()).outcome());
    }

    @Test void originalNativeFeeObservationsGrantOnlyTheFeeSourceAndRetainZeroAsKnown() {
        observeKey("MISSING");var source=feeSource("a".repeat(64));
        assertFalse(feesVerified(source));retainAllFees();assertTrue(feesVerified(source));
        assertEquals("0",jdbc.queryForObject("select raw_amount::text from enterprise_ai_native_model_check_fee_observation where case_id='connection'",String.class));
        var current=new NativeModelQualificationService(store,json,List.of(source));
        assertEquals(Set.of("NATIVE_QUALIFICATION_COST_SOURCE_UNAVAILABLE","NATIVE_QUALIFICATION_FLEET_SOURCE_UNAVAILABLE"),
            new HashSet<>(current.blockedReasons(originalBinding(),outcome.checkId())));
        var detail=new DesktopNativeDiagnosticResultService(store,webSessions,null,json,List.of(current)).view(outcome.operationId());
        assertFalse(detail.productionQualified());assertEquals("UNVERIFIED",detail.costState());assertEquals("UNKNOWN",detail.providerStopped());
        assertEquals(outcome,service.original(outcome.operationId()).outcome());
    }

    @Test void newerMissingUnknownOrFailedNativeFeesOverridePreviousSuccess() {
        observeKey("MISSING");var source=feeSource("a".repeat(64));retainAllFees();
        for(String state:List.of("MISSING","UNKNOWN")) {
            retainFee("connection",state,"native-connection","success");assertFalse(feesVerified(source));
            retainFee("connection","PRESENT","native-connection","success");assertTrue(feesVerified(source));
        }
        retainFee("connection","PRESENT","native-connection","failure");assertFalse(feesVerified(source));
        assertEquals(12,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_fee_observation",Integer.class));
    }

    @Test void feeSourceRequiresTheSameReportChannelAndPostCleanupRead() {
        observeKey("MISSING");retainAllFees();var source=feeSource("a".repeat(64));
        assertTrue(feesVerified(source));assertFalse(feesVerified(feeSource("b".repeat(64))));
        var check=feeCheck();
        assertFalse(source.evaluate(new NativeModelQualificationEvidence.Check(check.binding(),check.checkId(),check.operationId(),
            check.effectiveCostDigest(),"b".repeat(64))).verified());
        assertFalse(source.evaluate(new NativeModelQualificationEvidence.Check(check.binding(),UUID.randomUUID().toString(),check.operationId(),
            check.effectiveCostDigest(),check.reportPayloadSha256())).verified());
        observeKey("UNKNOWN");assertFalse(feesVerified(source));observeKey("MISSING");assertFalse(feesVerified(source));
        retainAllFees();assertTrue(feesVerified(source));
        store.tx(()->{jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_native_model_check_fee_observation set observed_at=?::timestamptz-interval '1 second'",outcome.completedAt());return null;});
        assertFalse(feesVerified(source));
    }

    @Test void nativeFeeJournalRejectsRetargetingReusedCallsMutationAndStaleReads() {
        observeKey("MISSING");retainFee("connection","PRESENT","native-connection","success");
        var journal=new NativeModelCheckFeeJournal(store,webSessions);
        assertThrows(DataAccessException.class,()->retainFee("streaming","PRESENT","native-connection","success"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_model_check_fee_observation set raw_amount=999"));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_model_check_fee_observation"));
        assertThrows(DataAccessException.class,()->jdbc.update("""
            insert into enterprise_ai_native_model_check_fee_observation select changed.*
            from enterprise_ai_native_model_check_fee_observation f cross join lateral jsonb_populate_record(
                null::enterprise_ai_native_model_check_fee_observation,to_jsonb(f)||jsonb_build_object(
                    'id',?,'report_payload_sha256',repeat('b',64),'observed_at',clock_timestamp())) changed
            """,UUID.randomUUID().toString()));
        var original=journal.begin(outcome.operationId(),"connection","a".repeat(64));
        var reading=feeReading("connection","PRESENT","native-connection","success");
        var changed=new NativeModelCheckFeeJournal.Source(original.operationId(),original.checkId(),original.caseId(),original.claimId(),
            original.ordinal(),original.logicalRequestId(),original.fingerprint(),original.deploymentId(),original.effectiveCostDigest(),
            "b".repeat(64),original.bindingJson(),original.channelDigest());
        assertCode("NATIVE_DIAGNOSTIC_SPEND_SOURCE_UNAVAILABLE",()->journal.record(admin,origin,changed,reading));
        var stale=new NativeModelCheckSpendLogReadService.Observation(reading.operationId(),reading.caseId(),reading.ordinal(),reading.state(),
            reading.nativeRequestId(),reading.rawAmount(),reading.currencyEvidence(),reading.nativeStatus(),reading.startedAt(),reading.endedAt(),
            java.time.Instant.now().minusSeconds(60).toString(),reading.source());
        assertThrows(EnterpriseException.class,()->journal.record(admin,origin,original,stale));
        var delayed=new NativeModelCheckSpendLogReadService.Observation(reading.operationId(),reading.caseId(),reading.ordinal(),reading.state(),
            reading.nativeRequestId(),reading.rawAmount(),reading.currencyEvidence(),reading.nativeStatus(),reading.startedAt(),reading.endedAt(),
            java.time.Instant.now().minusSeconds(2).toString(),reading.source());
        assertThrows(DataAccessException.class,()->journal.record(admin,origin,original,delayed));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_fee_observation",Integer.class));
    }

    @Test void feeAppendRechecksTheOriginalAdminSessionBeforeCommit() {
        var journal=new NativeModelCheckFeeJournal(store,webSessions);
        var original=journal.begin(outcome.operationId(),"connection","a".repeat(64));
        jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",origin);
        assertThrows(EnterpriseException.class,()->journal.record(admin,origin,original,feeReading("connection","PRESENT","native-connection","success")));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_fee_observation",Integer.class));
    }

    private NativeModelQualificationFeeSource feeSource(String channel) {
        var adapter=org.mockito.Mockito.mock(org.dromara.web.enterprise.gateway.NativeV1AdminAdapter.class);
        org.mockito.Mockito.when(adapter.channelDigest()).thenReturn(channel);
        var provider=new org.springframework.beans.factory.support.StaticListableBeanFactory();provider.addBean("nativeAdmin",adapter);
        return new NativeModelQualificationFeeSource(store,json,provider.getBeanProvider(org.dromara.web.enterprise.gateway.NativeV1AdminAdapter.class));
    }
    private NativeModelQualificationEvidence.Check feeCheck() {
        return new NativeModelQualificationEvidence.Check(originalBinding(),outcome.checkId(),outcome.operationId(),"e".repeat(64),
            org.dromara.web.enterprise.execution.ExecutionProof.hash(outcome.payload()));
    }
    private boolean feesVerified(NativeModelQualificationFeeSource source) {
        return store.tx(()->{store.lockInstance();return source.evaluate(feeCheck()).verified();});
    }
    private void retainAllFees() {
        for(var item:outcome.cases())if(NativeModelDiagnosticSuite.isCallCase(item.caseId()))
            retainFee(item.caseId(),"PRESENT","native-"+item.caseId(),"success");
    }
    private void retainFee(String caseId,String state,String nativeId,String status) {
        var journal=new NativeModelCheckFeeJournal(store,webSessions);
        journal.record(admin,origin,journal.begin(outcome.operationId(),caseId,"a".repeat(64)),feeReading(caseId,state,nativeId,status));
    }
    private NativeModelCheckSpendLogReadService.Observation feeReading(String caseId,String state,String nativeId,String status) {
        var item=outcome.cases().stream().filter(value->caseId.equals(value.caseId())).findFirst().orElseThrow();
        int ordinal=jdbc.queryForObject("select ordinal from enterprise_ai_native_model_check_call_claim where operation_id=?::uuid and case_id=?",Integer.class,outcome.operationId(),caseId);
        boolean present="PRESENT".equals(state);
        return new NativeModelCheckSpendLogReadService.Observation(outcome.operationId(),caseId,ordinal,state,present?nativeId:null,
            present?("connection".equals(caseId)?"0":"0.001"):null,present?"UNVERIFIED":null,present?status:null,
            present?item.startedAt():null,present?item.completedAt():null,java.time.Instant.now().toString(),"LITELLM_SPEND_LOGS_V2");
    }

    private AiModelQualification.Binding originalBinding() {
        return json.read(jdbc.queryForObject("select qualification_binding::text from enterprise_ai_native_model_check_intent where operation_id=?::uuid",String.class,outcome.operationId()),AiModelQualification.Binding.class);
    }
    private void observeKey(String visibility) {
        jdbc.update("insert into enterprise_ai_native_model_check_key_observation(id,operation_id,visibility) values(?::uuid,?::uuid,?)",UUID.randomUUID(),outcome.operationId(),visibility);
    }
    /** Source results below are explicit development fixtures, not live LiteLLM cost/fleet/fees acceptance. */
    private List<NativeModelQualificationEvidence> verifiedEvidenceFixtures() {
        return Arrays.stream(NativeModelQualificationEvidence.Kind.values()).map(kind->authorityFixture(kind,check->{
            assertEquals(outcome.checkId(),check.checkId());assertEquals(outcome.operationId(),check.operationId());
            assertEquals("e".repeat(64),check.effectiveCostDigest());
            assertEquals(org.dromara.web.enterprise.execution.ExecutionProof.hash(outcome.payload()),check.reportPayloadSha256());
            return new NativeModelQualificationEvidence.Result(check,true,List.of());
        })).toList();
    }
    private static NativeModelQualificationEvidence authorityFixture(NativeModelQualificationEvidence.Kind kind,
        java.util.function.Function<NativeModelQualificationEvidence.Check,NativeModelQualificationEvidence.Result> result) {
        return new NativeModelQualificationEvidence() {
            public Kind kind(){return kind;}
            public Result evaluate(Check check){return result.apply(check);}
        };
    }

    @Test void commandWorkerAndOriginalReceiptActivateOnceAndReplayAfterQualificationChanges() {
        var request=request();var accepted=activations.activate(admin,origin,"100",request);
        assertFalse(enabled());assertEquals(Kind.MODEL_ACTIVATE,accepted.kind());
        tick();
        var view=operations.get(admin,accepted.operationId());
        assertEquals(State.SUCCEEDED,view.state());assertEquals("2",view.result().appliedVersion());assertEquals("2",view.result().policyEpoch());
        assertTrue(enabled());assertEquals("1:1",jdbc.queryForObject("select active_revision||':'||active_price_revision from enterprise_ai_model where id=100",String.class));
        assertEquals(List.of(100L),jdbc.queryForList("select model_id from enterprise_ai_current_native_credential_binding where provider_id=20 and native_credential_name='dw-provider-20-c1'",Long.class));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_control_outbox where event_type='MODEL_ACTIVATED'",Integer.class));
        qualification.set(List.of("NATIVE_CNY_SOURCE_UNVERIFIED"));
        jdbc.update("update enterprise_ai_impact_preview set created_at=now()-interval '2 minutes',expires_at=now()-interval '1 minute'");
        assertEquals(accepted,activations.activate(admin,origin,"100",request));tick();
        assertEquals(2,jdbc.queryForObject("select version from enterprise_ai_model where id=100",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_model_grant_item",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_model_default where instance_id=1",Integer.class));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_model_activation_receipt"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_model_activation_intent set snapshot='{}'"));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_operation set intent='{}' where id=?::uuid",accepted.operationId()));
    }

    @Test void missingQualificationAndFunctionalSuccessAloneCannotActivate() {
        var disconnected=new NativeModelActivationRepository(store,json,new AiControlService(jdbc),List.of());
        var value=disconnected.read(()->disconnected.candidate("100","1","1",outcome.checkId()));
        assertTrue(value.blockedReasons().contains("QUALIFICATION_NOT_CONNECTED"));
        qualification.set(List.of("NATIVE_CNY_SOURCE_UNVERIFIED"));
        var input=request();assertCode("IMPACT_BLOCKED",()->activations.activate(admin,origin,"100",input));
        assertFalse(enabled());assertEquals(0,activationCount());
    }

    @Test void providerDisableAndReenableCannotReuseTheEarlierFunctionalReport() {
        jdbc.update("update enterprise_ai_provider set state='DISABLED',disable_epoch=disable_epoch+1,version=version+1 where id=20");
        jdbc.update("update enterprise_ai_provider set state='ENABLED',version=version+1 where id=20");
        var value=intents.read(()->intents.candidate("100","1","1",outcome.checkId()));
        assertTrue(value.blockedReasons().contains("NATIVE_CHECK_BINDING_CHANGED"));
        assertCode("IMPACT_BLOCKED",()->activations.activate(admin,origin,"100",request()));
        assertFalse(enabled());assertEquals(0,activationCount());
    }

    @Test void historicalReportWithoutFrozenBindingRemainsReadableButCannotActivate() {
        store.tx(()->{
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_native_model_check_intent set qualification_binding=null where operation_id=?::uuid",outcome.operationId());
            return null;
        });
        assertNotNull(service.view(outcome.operationId()));
        var value=intents.read(()->intents.candidate("100","1","1",outcome.checkId()));
        assertTrue(value.blockedReasons().contains("NATIVE_CHECK_BINDING_UNAVAILABLE"));
        assertCode("IMPACT_BLOCKED",()->activations.activate(admin,origin,"100",request()));
        assertFalse(enabled());
    }

    @Test void reportForAnotherNativeDeploymentCannotActivateThisCandidate() {
        store.tx(()->{
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_native_model_check_intent set deployment_id=?::uuid where operation_id=?::uuid",UUID.randomUUID(),outcome.operationId());
            return null;
        });
        var value=intents.read(()->intents.candidate("100","1","1",outcome.checkId()));
        assertTrue(value.blockedReasons().contains("NATIVE_ACTIVATION_SOURCE_CHANGED"));
        assertCode("IMPACT_BLOCKED",()->activations.activate(admin,origin,"100",request()));
        assertFalse(enabled());
    }

    @Test void workerObservationRejectsOldProviderEpochAndUnboundHistoricalIntent() {
        var repository=new NativeModelCheckIntentRepository(store,webSessions,json);
        var plan=repository.get(outcome.operationId());var lifecycle=new NativeModelCheckLifecycle(store);
        // Only the original acknowledged native model registration is a fixture; lifecycle checks are real SQL.
        store.tx(()->{
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("""
                insert into enterprise_ai_native_model_intent(operation_id,origin_command_id,actor_id,model_id,model_revision,
                    price_revision,expected_model_version,specification_version,specification_digest,send_state,send_claim,
                    sender_event_id,sender_worker_id,sender_fence,sender_operation_version,sender_command_id,sender_actor_id,
                    sender_auth_version,sender_session_ref,claimed_at,write_ack_at)
                values(?::uuid,?,1,100,1,1,1,'NATIVE_MODEL_SPEC_V1',repeat('f',64),'SEND_CLAIMED',?::uuid,
                    ?::uuid,?::uuid,1,1,?,1,1,?::uuid,now(),now())
                """,UUID.randomUUID(),UUID.randomUUID().toString(),UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID(),UUID.randomUUID().toString(),origin);
            return null;
        });
        assertTrue(lifecycle.current(plan));
        jdbc.update("update enterprise_ai_provider set disable_epoch=disable_epoch+1,version=version+1 where id=20");
        assertFalse(lifecycle.current(plan));
        store.tx(()->{
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_native_model_check_intent set qualification_binding=null where operation_id=?::uuid",outcome.operationId());
            return null;
        });
        assertFalse(lifecycle.current(plan));
    }

    @Test void bindingCaptureUsesDatabaseOwnersAndRejectsCallerSuppliedSnapshots() {
        // A small probe exercises the production trigger with the real native owners; acceptance is covered by CheckIntentIT.
        store.tx(()->{
            jdbc.execute("create temporary table native_binding_probe(model_id bigint,model_revision bigint,price_revision bigint,qualification_binding jsonb) on commit drop");
            jdbc.execute("create trigger native_binding_probe before insert on native_binding_probe for each row execute function enterprise_ai_native_check_business_binding_guard()");
            jdbc.update("insert into native_binding_probe(model_id,model_revision,price_revision) values(100,1,1)");
            assertEquals("0",jdbc.queryForObject("select qualification_binding->>'providerDisableEpoch' from native_binding_probe",String.class));
            assertEquals("1",jdbc.queryForObject("select qualification_binding->>'credentialVersion' from native_binding_probe",String.class));
            return null;
        });
        assertThrows(DataAccessException.class,()->store.tx(()->{
            jdbc.execute("create temporary table native_binding_forge(model_id bigint,model_revision bigint,price_revision bigint,qualification_binding jsonb) on commit drop");
            jdbc.execute("create trigger native_binding_forge before insert on native_binding_forge for each row execute function enterprise_ai_native_check_business_binding_guard()");
            jdbc.update("insert into native_binding_forge values(100,1,1,enterprise_ai_native_model_business_binding(100,1,1))");
            return null;
        }));
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_model_check_intent set qualification_binding='{}' where operation_id=?::uuid",outcome.operationId()));
    }

    @Test void irreversibleDispatchGuardRejectsProviderEpochChangeWithoutWaitingForTheWorker() {
        dispatchProbe();
        jdbc.update("update enterprise_ai_provider set disable_epoch=disable_epoch+1,version=version+1 where id=20");
        var rejected=assertThrows(DataAccessException.class,this::dispatchProbe);
        assertTrue(rejected.getMostSpecificCause().getMessage().contains("unchanged original business binding"));
    }

    @Test void rawReceiptCannotBypassTheOriginalReportBindingAfterProviderReenable() {
        var accepted=activations.activate(admin,origin,"100",request());var work=operations.claim(UUID.randomUUID()).orElseThrow();
        var result=handler.perform(work,lease(work)).result();
        jdbc.update("update enterprise_ai_provider set disable_epoch=disable_epoch+1,version=version+1 where id=20");
        var rejected=assertThrows(DataAccessException.class,()->jdbc.update("""
            insert into enterprise_ai_native_model_activation_receipt(operation_id,model_id,applied_model_version,policy_epoch,
                sender_event_id,sender_worker_id,sender_fence,sender_operation_version,applied_at)
            values(?::uuid,100,2,2,?::uuid,?::uuid,?,?,?::timestamptz)
            """,accepted.operationId(),work.eventId(),work.workerId(),work.fence(),work.operationVersion(),result.appliedAt()));
        assertTrue(rejected.getMostSpecificCause().getMessage().contains("unchanged original check business binding"));
        assertFalse(enabled());assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
    }

    private void dispatchProbe() {
        store.tx(()->{
            jdbc.execute("create temporary table native_dispatch_probe(operation_id uuid) on commit drop");
            jdbc.execute("create trigger native_dispatch_probe before insert on native_dispatch_probe for each row execute function enterprise_ai_native_check_dispatch_binding_guard()");
            jdbc.update("insert into native_dispatch_probe values(?::uuid)",outcome.operationId());
            return null;
        });
    }

    @Test void currentQualificationLossStopsTheOriginalOperationAndExplicitReconcileCanResumeIt() {
        var accepted=activations.activate(admin,origin,"100",request());qualification.set(List.of("NATIVE_FLEET_COMPLETENESS_UNVERIFIED"));
        tick();var blocked=operations.get(admin,accepted.operationId());
        assertEquals(State.RECOVERY_REQUIRED,blocked.state());assertFalse(enabled());
        qualification.set(List.of());
        // Recovery requires a current authenticated Web origin; its original report/candidate remain immutable.
        // The service's explicit recovery method obtains its session reference from request scope.
        var recoverySessions=webSessions;
        org.mockito.Mockito.doReturn(origin).when(recoverySessions).aiOriginReference();
        var recovery=new AiOperationService(store,recoverySessions,json,List.of(handler));
        recovery.recover(admin,accepted.operationId(),new RecoveryRequest(UUID.randomUUID().toString(),"重新核对原激活",blocked.version(),RecoveryAction.RECONCILE));
        try(var worker=new AiOperationWorker(recovery)){worker.tick();}
        assertEquals(State.SUCCEEDED,operations.get(admin,accepted.operationId()).state());assertTrue(enabled());
    }

    @Test void cancelBeforeCommitLeavesTheModelAndPolicyUnchanged() {
        var accepted=activations.activate(admin,origin,"100",request());
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_revision_retirement_dependency where dependency_type='OPERATION' and dependency_id=? and revision=1",Integer.class,accepted.operationId()));
        var cancelledSessions=webSessions;org.mockito.Mockito.doReturn(origin).when(cancelledSessions).aiOriginReference();
        var service=new AiOperationService(store,cancelledSessions,json,List.of(handler));
        service.cancel(admin,accepted.operationId(),new CancelRequest(UUID.randomUUID().toString(),"取消激活","1"));
        try(var worker=new AiOperationWorker(service)){worker.tick();worker.tick();}
        assertEquals(State.CANCELLED,service.get(admin,accepted.operationId()).state());assertFalse(enabled());
        assertEquals(1,jdbc.queryForObject("select policy_epoch from enterprise_ai_control_state",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_revision_retirement_dependency where dependency_type='OPERATION' and dependency_id=?",Integer.class,accepted.operationId()));
    }

    @Test void concurrentAcceptancesCannotCreateTwoPendingSwitches() {
        var first=request();var second=request();
        var a=CompletableFuture.supplyAsync(()->acceptOrCode(first));var b=CompletableFuture.supplyAsync(()->acceptOrCode(second));
        assertEquals(Set.of("ACCEPTED","OPERATION_IN_PROGRESS"),Set.of(a.join(),b.join()));assertEquals(1,activationCount());
        tick();assertTrue(enabled());assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
    }

    @Test void sourceChangeBetweenWorkerObservationAndCommitRollsBackEveryBusinessEffect() {
        var accepted=activations.activate(admin,origin,"100",request());var work=operations.claim(UUID.randomUUID()).orElseThrow();
        var lease=lease(work);var transition=handler.perform(work,lease);
        jdbc.update("update enterprise_ai_model set version=version+1 where id=100");
        assertThrows(EnterpriseException.class,()->operations.finish(work,transition,()->handler.commit(work,transition)));
        assertFalse(enabled());assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
        assertEquals(1,jdbc.queryForObject("select policy_epoch from enterprise_ai_control_state",Integer.class));
        assertEquals(State.RUNNING,operations.get(admin,accepted.operationId()).state());
    }

    @Test void expiredOriginCannotCommitAnAcceptedActivation() {
        var accepted=activations.activate(admin,origin,"100",request());
        jdbc.update("update enterprise_ai_origin_session set revoked_at=now() where ref=?::uuid",origin);tick();
        assertEquals(State.RECOVERY_REQUIRED,operations.get(admin,accepted.operationId()).state());assertFalse(enabled());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
    }

    @Test void providerDisableAfterAcceptanceCannotCommitAnActivation() {
        var accepted=activations.activate(admin,origin,"100",request());
        jdbc.update("update enterprise_ai_provider set state='DISABLED',disable_epoch=disable_epoch+1,version=version+1 where id=20");
        tick();
        assertEquals(State.RECOVERY_REQUIRED,operations.get(admin,accepted.operationId()).state());assertFalse(enabled());
        assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
    }

    @Test void switchingAnExistingBindingPreservesTheOldMappingAndPrice() {
        store.tx(()->{
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) select model_id,2,provider_id,provider_config_version,config_digest,snapshot from enterprise_ai_model_revision where model_id=100 and revision=1");
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot) select 101,model_id,2,2,currency,effective_at,snapshot from enterprise_ai_price_revision where model_id=100 and revision=1");
            jdbc.update("update enterprise_ai_model set active_revision=2,active_price_revision=2,enabled=true where id=100");
            return null;
        });
        String original=jdbc.queryForObject("select snapshot::text from enterprise_ai_price_revision where id=101",String.class);
        var accepted=activations.activate(admin,origin,"100",request());tick();
        assertEquals(State.SUCCEEDED,operations.get(admin,accepted.operationId()).state());
        assertEquals("1:1",jdbc.queryForObject("select active_revision||':'||active_price_revision from enterprise_ai_model where id=100",String.class));
        assertEquals(original,jdbc.queryForObject("select snapshot::text from enterprise_ai_price_revision where id=101",String.class));
        assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_model_revision where model_id=100",Integer.class));
    }

    @Test void aReceiptWithoutItsWorkerLeaseAndAtomicSwitchIsRejected() {
        var accepted=activations.activate(admin,origin,"100",request());
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_operation set state='SUCCEEDED' where id=?::uuid",accepted.operationId()));
        assertThrows(DataAccessException.class,()->jdbc.update("""
            insert into enterprise_ai_native_model_activation_receipt(operation_id,model_id,applied_model_version,policy_epoch,
                sender_event_id,sender_worker_id,sender_fence,sender_operation_version,applied_at)
            select ?::uuid,100,2,2,id,?::uuid,1,1,clock_timestamp() from enterprise_ai_integration_outbox where operation_id=?::uuid
            """,accepted.operationId(),UUID.randomUUID(),accepted.operationId()));
        assertFalse(enabled());assertEquals(State.ACCEPTED,operations.get(admin,accepted.operationId()).state());
    }

    @Test void aFailedFinalAuditRollsBackTheReceiptModelAndPolicyTogether() {
        var accepted=activations.activate(admin,origin,"100",request());var work=operations.claim(UUID.randomUUID()).orElseThrow();
        var transition=handler.perform(work,lease(work));
        jdbc.execute("create function activation_test_fail_audit() returns trigger language plpgsql as $$ begin raise exception 'injected audit failure'; end $$");
        jdbc.execute("create trigger activation_test_fail_audit before insert on enterprise_audit for each row execute function activation_test_fail_audit()");
        try {
            assertThrows(DataAccessException.class,()->operations.finish(work,transition,()->handler.commit(work,transition)));
            assertFalse(enabled());assertEquals(State.RUNNING,operations.get(admin,accepted.operationId()).state());
            assertEquals(1,jdbc.queryForObject("select policy_epoch from enterprise_ai_control_state",Integer.class));
            assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
        } finally {
            jdbc.execute("drop trigger activation_test_fail_audit on enterprise_audit");jdbc.execute("drop function activation_test_fail_audit()");
        }
    }

    @Test void changedPayloadCannotReuseTheOriginalActivationCommand() {
        var input=request();activations.activate(admin,origin,"100",input);
        var changed=new NativeModelActivationService.Request(input.contractVersion(),input.executionBackend(),input.commandId(),input.reason(),
            input.expectedVersion(),input.modelRevision(),input.priceRevision(),UUID.randomUUID().toString(),input.previewId());
        assertCode("COMMAND_CONFLICT",()->activations.activate(admin,origin,"100",changed));assertEquals(1,activationCount());
    }

    @Test void explicitRollbackRestoresOnlyTheHistoricalBindingAndReplaysItsOriginalCommand() {
        var request=rollbackFixture();
        var accepted=activations.rollback(admin,origin,"100",request);tick();
        assertEquals(State.SUCCEEDED,operations.get(admin,accepted.operationId()).state());
        assertEquals("1:1:4",jdbc.queryForObject("select active_revision||':'||active_price_revision||':'||version from enterprise_ai_model where id=100",String.class));
        assertEquals("AI_NATIVE_MODEL_ROLLBACK",jdbc.queryForObject("select command_type from enterprise_command where command_id=?",String.class,request.commandId()));
        assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_rollback_intent",Integer.class));
        assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_model_revision where model_id=100",Integer.class));
        qualification.set(List.of("CREDENTIAL_NOT_CURRENT"));
        assertEquals(accepted,activations.rollback(admin,origin,"100",request));
        assertCode("COMMAND_CONFLICT",()->activations.activate(admin,origin,"100",request));
    }

    @Test void rollbackPreviewRejectsANeverActivatedOrAlreadyCurrentVersion() {
        var never=rollbackRequest("1",outcome.checkId());
        assertCode("IMPACT_BLOCKED",()->activations.rollback(admin,origin,"100",never));assertEquals(0,activationCount());
        activations.activate(admin,origin,"100",request());tick();
        var current=rollbackRequest("2",outcome.checkId());
        assertCode("IMPACT_BLOCKED",()->activations.rollback(admin,origin,"100",current));assertEquals(1,activationCount());
    }

    @Test void rollbackRequiresItsOwnPreviewAndSharesThePendingSwitchExclusion() {
        var rollback=rollbackFixture();
        var ordinary=impacts.preview(admin,NativeModelActivationImpactSource.request("100","3","1","1",rollback.checkId()));
        var wrong=new NativeModelActivationService.Request(rollback.contractVersion(),rollback.executionBackend(),UUID.randomUUID().toString(),
            rollback.reason(),"3","1","1",rollback.checkId(),ordinary.previewId());
        assertThrows(EnterpriseException.class,()->activations.rollback(admin,origin,"100",wrong));
        var accepted=activations.rollback(admin,origin,"100",rollback);
        assertCode("OPERATION_IN_PROGRESS",()->activations.activate(admin,origin,"100",wrong));
        tick();assertEquals(State.SUCCEEDED,operations.get(admin,accepted.operationId()).state());
    }

    @Test void rollbackRechecksCurrentQualificationAndCanReconcileOnlyTheOriginalTarget() {
        var request=rollbackFixture();var accepted=activations.rollback(admin,origin,"100",request);
        qualification.set(List.of("CREDENTIAL_NOT_CURRENT"));tick();
        var blocked=operations.get(admin,accepted.operationId());assertEquals(State.RECOVERY_REQUIRED,blocked.state());
        assertEquals("2",jdbc.queryForObject("select active_revision::text from enterprise_ai_model where id=100",String.class));
        qualification.set(List.of());
        org.mockito.Mockito.doReturn(origin).when(webSessions).aiOriginReference();
        operations.recover(admin,accepted.operationId(),new RecoveryRequest(UUID.randomUUID().toString(),"重新核对原回退",blocked.version(),RecoveryAction.RECONCILE));
        tick();assertEquals(State.SUCCEEDED,operations.get(admin,accepted.operationId()).state());
        assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
    }

    @Test void rollbackHistoryIsImmutableAndCannotBeAddedToAnOrdinaryActivation() {
        var input=rollbackFixture();
        var ordinaryPreview=impacts.preview(admin,NativeModelActivationImpactSource.request("100","3","1","1",input.checkId()));
        var ordinary=new NativeModelActivationService.Request(input.contractVersion(),input.executionBackend(),UUID.randomUUID().toString(),
            input.reason(),"3","1","1",input.checkId(),ordinaryPreview.previewId());
        var accepted=activations.activate(admin,origin,"100",ordinary);
        String historical=jdbc.queryForObject("select operation_id::text from enterprise_ai_native_model_activation_receipt",String.class);
        assertThrows(DataAccessException.class,()->jdbc.update("insert into enterprise_ai_native_model_rollback_intent values(?::uuid,?::uuid,now())",accepted.operationId(),historical));
        operations.cancel(admin,accepted.operationId(),new CancelRequest(UUID.randomUUID().toString(),"取消普通激活",operations.get(admin,accepted.operationId()).version()));tick();tick();
        var rollback=activations.rollback(admin,origin,"100",input);
        assertThrows(DataAccessException.class,()->jdbc.update("update enterprise_ai_native_model_rollback_intent set historical_operation_id=operation_id where operation_id=?::uuid",rollback.operationId()));
        assertThrows(DataAccessException.class,()->jdbc.update("delete from enterprise_ai_native_model_rollback_intent where operation_id=?::uuid",rollback.operationId()));
    }

    @Test void rollbackSourceChangeAtCommitRollsBackTheReceiptAndActivePointerTogether() {
        var input=rollbackFixture();var accepted=activations.rollback(admin,origin,"100",input);
        var work=operations.claim(UUID.randomUUID()).orElseThrow();var transition=handler.perform(work,lease(work));
        jdbc.update("update enterprise_ai_model set version=version+1 where id=100");
        assertThrows(EnterpriseException.class,()->operations.finish(work,transition,()->handler.commit(work,transition)));
        assertEquals(1,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
        assertEquals(State.RUNNING,operations.get(admin,accepted.operationId()).state());
        assertEquals("2",jdbc.queryForObject("select active_revision::text from enterprise_ai_model where id=100",String.class));
    }

    @Test void concurrentRollbacksCannotAcceptTwoDifferentCommandsForTheSameModel() {
        var first=rollbackFixture();var second=rollbackRequest("3",first.checkId());
        var a=CompletableFuture.supplyAsync(()->rollbackOrCode(first));
        var b=CompletableFuture.supplyAsync(()->rollbackOrCode(second));
        assertEquals(Set.of("ACCEPTED","OPERATION_IN_PROGRESS"),Set.of(a.join(),b.join()));
        assertEquals(2,activationCount());tick();
        assertEquals(2,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_activation_receipt",Integer.class));
    }

    @Test void databaseRejectsARollbackCommandWithoutItsHistoricalIdentity() {
        var input=rollbackFixture();
        var failure=assertThrows(org.springframework.transaction.TransactionSystemException.class,()->store.command(admin,input.commandId(),"AI_NATIVE_MODEL_ROLLBACK","100",json.map(input),()->{
            var value=intents.candidate("100","1","1",input.checkId());String operation=UUID.randomUUID().toString();
            var intent=new AiOperationService.Intent(value.providerId(),"100","1","1",value.credentialVersion(),value.providerConfigVersion(),List.of(),value.checkId(),value.modelVersion());
            var accepted=operations.acceptNativeActivation(admin,origin,input.commandId(),"100",intent,value.previousRevision(),input.reason(),operation);
            intents.register(operation,input.previewId(),value);
            return json.map(accepted);
        }));
        assertTrue(failure.getMostSpecificCause().getMessage().contains("native activation or rollback requires its original committed command receipt"));
        assertEquals(1,activationCount());assertEquals(0,jdbc.queryForObject("select count(*) from enterprise_ai_native_model_rollback_intent",Integer.class));
    }

    private String rollbackOrCode(NativeModelActivationService.Request request) {
        try {activations.rollback(admin,origin,"100",request);return "ACCEPTED";}catch(EnterpriseException failure){return failure.code();}
    }

    /** Historical receipt is produced normally; the later version and fresh diagnostic sources are explicit isolated fixtures. */
    private NativeModelActivationService.Request rollbackFixture() {
        activations.activate(admin,origin,"100",request());tick();
        String freshCheck=UUID.randomUUID().toString(),freshOperation=UUID.randomUUID().toString();
        store.tx(()->{
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot) select model_id,2,provider_id,provider_config_version,config_digest,snapshot from enterprise_ai_model_revision where model_id=100 and revision=1");
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot) select 101,model_id,2,2,currency,effective_at,snapshot from enterprise_ai_price_revision where model_id=100 and revision=1");
            jdbc.update("update enterprise_ai_model set active_revision=2,active_price_revision=2,version=3 where id=100");
            jdbc.update("""
                insert into enterprise_ai_operation select (jsonb_populate_record(null::enterprise_ai_operation,to_jsonb(o)||
                    jsonb_build_object('id',?::text,'origin_command_id',?::text))).* from enterprise_ai_operation o where id=?::uuid
                """,freshOperation,UUID.randomUUID().toString(),outcome.operationId());
            jdbc.update("""
                insert into enterprise_ai_native_model_check_intent select (jsonb_populate_record(null::enterprise_ai_native_model_check_intent,to_jsonb(d)||
                    jsonb_build_object('operation_id',?::text,'check_id',?::text,'origin_command_id',?::text,'expected_model_version',3,'policy_epoch',2))).*
                    from enterprise_ai_native_model_check_intent d where operation_id=?::uuid
                """,freshOperation,freshCheck,UUID.randomUUID().toString(),outcome.operationId());
            jdbc.update("""
                insert into enterprise_ai_native_model_check_result select (jsonb_populate_record(null::enterprise_ai_native_model_check_result,to_jsonb(r)||
                    jsonb_build_object('id',?::text,'operation_id',?::text,'check_id',?::text))).*
                    from enterprise_ai_native_model_check_result r where operation_id=?::uuid
                """,UUID.randomUUID().toString(),freshOperation,freshCheck,outcome.operationId());
            return null;
        });
        return rollbackRequest("3",freshCheck);
    }
    private NativeModelActivationService.Request rollbackRequest(String expected,String check) {
        var preview=impacts.preview(admin,NativeModelActivationImpactSource.request("100",expected,"1","1",check,true));
        return new NativeModelActivationService.Request(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
            UUID.randomUUID().toString(),"显式回退到仍有资格的历史版本",expected,"1","1",check,preview.previewId());
    }

    private NativeModelActivationService.Request request() {
        var preview=impacts.preview(admin,NativeModelActivationImpactSource.request("100","1","1","1",outcome.checkId()));
        return new NativeModelActivationService.Request(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,
            UUID.randomUUID().toString(),"激活核验后的固定候选","1","1","1",outcome.checkId(),preview.previewId());
    }
    private String acceptOrCode(NativeModelActivationService.Request request) {
        try {activations.activate(admin,origin,"100",request);return "ACCEPTED";}catch(EnterpriseException failure){return failure.code();}
    }
    private void tick() {try(var worker=new AiOperationWorker(operations)){worker.tick();}}
    private boolean enabled() {return Boolean.TRUE.equals(jdbc.queryForObject("select enabled from enterprise_ai_model where id=100",Boolean.class));}
    private int activationCount() {return jdbc.queryForObject("select count(*) from enterprise_ai_operation where kind='MODEL_ACTIVATE'",Integer.class);}
    private AiOperationHandler.LeaseControl lease(AiOperationService.Work work) {return new AiOperationHandler.LeaseControl(){
        public void requireCurrent(){operations.requireLease(work);}public boolean renew(){return operations.renew(work);}
    };}
    private static void assertCode(String code,Runnable action) {assertEquals(code,assertThrows(EnterpriseException.class,action::run).code());}
}
