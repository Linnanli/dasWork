package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;
import org.dromara.web.enterprise.gateway.NativeV1AdminAdapter;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiOperationHandler;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import java.math.BigDecimal;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import static org.dromara.web.enterprise.integration.AiContracts.*;
import static org.dromara.web.enterprise.model.NativeModelCheckKeyCleanupWorker.Outcome.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Real V010 guards and immutable deletion claims; only original parent fixtures and native HTTP are synthetic. */
@Tag("integration")
@Testcontainers
class NativeModelCheckWorkerCleanupIT {
    private static final String DB = "check_worker_cleanup", PASSWORD = UUID.randomUUID().toString();
    @Container static final GenericContainer<?> POSTGRES = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB", DB).withEnv("POSTGRES_USER", DB).withEnv("POSTGRES_PASSWORD", PASSWORD)
        .withExposedPorts(5432)
        .withLabel("com.daswork.test-run", System.getProperty("daswork.test.run-id", "diagnostic-retirement-it"))
        .withCreateContainerCmdModifier(cmd -> cmd.getHostConfig().withPortBindings(
            new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIp("127.0.0.1"),
                new com.github.dockerjava.api.model.ExposedPort(5432))))
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()), "/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()), "/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));
    private JdbcTemplate jdbc;
    private EnterpriseStore store;
    private NativeModelCheckKeyJournal keys;
    private NativeModelCheckKeyCleanupJournal claims;
    private NativeDiagnosticKeyContract.Specification specification;
    private AiOperationService.Work work;
    private final AiOperationHandler.LeaseControl lease = mock(AiOperationHandler.LeaseControl.class);
    private String operation, origin;
    private final String fingerprint = "a".repeat(64);
    private Instant expiry;

    @org.junit.jupiter.api.BeforeAll static void json() {
        var beans = new org.springframework.beans.factory.support.DefaultListableBeanFactory();
        beans.registerSingleton("jsonMapper", JsonMapper.builder().build());
        new cn.hutool.extra.spring.SpringUtil().postProcessBeanFactory(beans);
    }

    @BeforeEach void setup() {
        var source = new DriverManagerDataSource("jdbc:postgresql://" + POSTGRES.getHost() + ":" + POSTGRES.getMappedPort(5432) + "/" + DB, DB, PASSWORD);
        jdbc = new JdbcTemplate(source);
        jdbc.execute("truncate enterprise_ai_operation,enterprise_command,enterprise_ai_origin_session restart identity cascade");
        store = new EnterpriseStore(jdbc, new DataSourceTransactionManager(source), new CommandDigest(JsonMapper.builder().build(),
            "worker-fixture", "worker-fixture:" + Base64.getEncoder().encodeToString(new byte[32])));
        operation = UUID.randomUUID().toString(); origin = UUID.randomUUID().toString();
        String command = UUID.randomUUID().toString(), check = UUID.randomUUID().toString();
        String event = UUID.randomUUID().toString(), sendClaim = UUID.randomUUID().toString();
        UUID workerId = UUID.randomUUID();
        expiry = Instant.now().plusSeconds(120);
        store.tx(() -> {
            // Only the pre-existing original check/key/receipt is seeded. All tested cleanup writes run with guards enabled.
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("""
                insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity)
                values(?::uuid,repeat('b',64),1,1,now()-interval '1 second',now()-interval '5 minutes')
                """, origin);
            jdbc.update("""
                insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result)
                values(?,1,'AI_NATIVE_MODEL_CHECK','100',repeat('c',64),jsonb_build_object('operationId',?::text))
                """, command, operation);
            jdbc.update("""
                insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,
                    kind,target_type,target_id,version,state,phase,intent,execution_backend)
                values(?::uuid,?,1,'worker.fixture',1,?::uuid,'MODEL_CHECK','MODEL',100,2,'RUNNING','CLEANUP','{}','LITELLM_DB_API')
                """, operation, command, origin);
            jdbc.update("""
                insert into enterprise_ai_integration_outbox(id,operation_id,aggregate_version,event_type,state,worker_id,fence,
                    claimed_operation_version,lease_until)
                values(?::uuid,?::uuid,1,'CLEANUP','CLAIMED',?::uuid,1,2,now()+interval '30 seconds')
                """, event, operation, workerId);
            jdbc.update("""
                insert into enterprise_ai_native_model_check_intent(operation_id,check_id,origin_command_id,actor_id,model_id,
                    model_revision,price_revision,expected_model_version,deployment_id,config_digest,effective_cost_digest,
                    suite_id,suite_version,diagnostic_organization_id,diagnostic_user_id,diagnostic_team_id,ancestry_tags,
                    organization_version,policy_epoch,max_calls,max_budget,expires_at,diagnostic_protocol)
                values(?::uuid,?::uuid,?,1,100,1,1,1,?::uuid,repeat('d',64),repeat('e',64),'main-client-appserver','1',
                    'dw-org','dw-diagnostic-user','dw-diagnostic-team','["dw-root"]',1,1,7,0.10,now()+interval '130 seconds','RESPONSES')
                """, operation, check, command, UUID.randomUUID().toString());
            jdbc.update("""
                insert into enterprise_ai_native_model_check_key_claim(operation_id,send_claim,sender_event_id,sender_worker_id,
                    sender_fence,sender_operation_version,sender_command_id,sender_actor_id,sender_auth_version,sender_session_ref)
                values(?::uuid,?::uuid,?::uuid,?::uuid,1,2,?,1,1,?::uuid)
                """, operation, sendClaim, event, workerId, command, origin);
            jdbc.update("""
                insert into enterprise_ai_native_model_check_key_ack(operation_id,send_claim,fingerprint,native_expires_at)
                values(?::uuid,?::uuid,?,?::timestamptz)
                """, operation, sendClaim, fingerprint, expiry.toString());
            jdbc.update("""
                insert into enterprise_ai_native_model_check_key_observation(id,operation_id,visibility,fingerprint,native_expires_at,native_spend)
                values(?::uuid,?::uuid,'PRESENT',?,?::timestamptz,0)
                """, UUID.randomUUID().toString(), operation, fingerprint, expiry.toString());
            return null;
        });
        specification = new NativeDiagnosticKeyContract.Specification(check, "dw-model-100-r1-p1", LiteLlmAdminAdapter.Protocol.RESPONSES,
            new NativeV1Contracts.KeyBinding("dw-org", "dw-diagnostic-user", "dw-diagnostic-team", List.of("dw-root"), 1, 1),
            NativeModelDiagnosticSuite.ID, NativeModelDiagnosticSuite.VERSION, 7, expiry.plusSeconds(10), new BigDecimal("0.10"));
        var intent = mock(NativeModelCheckIntentRepository.class);
        var plan = new NativeModelCheckIntentRepository.Plan(operation, command, 1, 100, 1, 1, 1, UUID.randomUUID().toString(),
            "d".repeat(64), "e".repeat(64), specification, "f".repeat(64), "0".repeat(64), Instant.now());
        when(intent.get(operation)).thenReturn(plan);
        keys = new NativeModelCheckKeyJournal(store, mock(EnterpriseSessions.class), intent);
        claims = new NativeModelCheckKeyCleanupJournal(store, mock(EnterpriseSessions.class));
        var snapshot = new AiOperationService.Snapshot(operation, command, 1, "worker.fixture", 1, origin, Kind.MODEL_CHECK,
            TargetType.MODEL, "100", 2, State.RUNNING, Phase.CLEANUP, CleanupState.PENDING, false, null, null,
            "1", null, "NATIVE_DIAGNOSTIC_EXPIRED", Instant.now(), Instant.now(), NativeV1Contracts.ExecutionBackend.LITELLM_DB_API);
        work = new AiOperationService.Work(event, workerId, 1, 2, WorkAction.CLEANUP, snapshot, null);
    }

    @Test void expiredOriginCanOnlyClaimOriginalClosedKeyOnce() {
        assertTrue(claims.claim(work, lease, fingerprint));
        assertFalse(claims.claim(work, lease, fingerprint));
        assertEquals(origin, jdbc.queryForObject("select actor_session_ref::text from enterprise_ai_native_model_check_key_cleanup_claim", String.class));
        assertEquals(work.eventId(), jdbc.queryForObject("select sender_event_id::text from enterprise_ai_native_model_check_key_cleanup_claim", String.class));
        assertThrows(DataAccessException.class, () -> jdbc.update("delete from enterprise_ai_native_model_check_key_cleanup_claim"));
    }

    @Test void concurrentClaimsLeaveOneDestructiveOpportunity() {
        var first = CompletableFuture.supplyAsync(() -> claims.claim(work, lease, fingerprint));
        var second = CompletableFuture.supplyAsync(() -> claims.claim(work, lease, fingerprint));
        assertNotEquals(first.join(), second.join());
        assertEquals(1, jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_key_cleanup_claim", Integer.class));
    }

    @Test void expiredOrForgedLeaseAndChangedFingerprintAreRejected() {
        var forged = new AiOperationService.Work(work.eventId(), work.workerId(), 2, 2, work.action(), work.operation(), null);
        assertThrows(DataAccessException.class, () -> claims.claim(forged, lease, fingerprint));
        assertThrows(DataAccessException.class, () -> claims.claim(work, lease, "b".repeat(64)));
        jdbc.update("update enterprise_ai_integration_outbox set lease_until=now()-interval '1 second'");
        assertThrows(DataAccessException.class, () -> claims.claim(work, lease, fingerprint));
    }

    @Test void openCallAuthorityAndStaleObservationsCannotAuthorizeDeletion() {
        jdbc.update("update enterprise_ai_operation set phase='CHECKING'");
        assertThrows(DataAccessException.class, () -> claims.claim(work, lease, fingerprint));
        jdbc.update("update enterprise_ai_operation set phase='CLEANUP'");
        store.tx(() -> {
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("update enterprise_ai_native_model_check_key_observation set recorded_at=now()-interval '30 seconds'");
            return null;
        });
        assertThrows(DataAccessException.class, () -> claims.claim(work, lease, fingerprint));
    }

    @Test void originalReceiptAndCompleteSenderAreRequired() {
        jdbc.update("update enterprise_command set result='{}'");
        assertThrows(DataAccessException.class, () -> claims.claim(work, lease, fingerprint));
        assertThrows(DataAccessException.class, () -> jdbc.update("""
            insert into enterprise_ai_native_model_check_key_cleanup_claim(operation_id,delete_claim,expected_fingerprint,
                actor_id,actor_auth_version,actor_session_ref,sender_event_id,sender_worker_id)
            values(?::uuid,?::uuid,?,1,1,?::uuid,?::uuid,?::uuid)
            """, operation, UUID.randomUUID().toString(), fingerprint, origin, work.eventId(), work.workerId()));
    }

    @Test void queuedUnclaimedDiagnosticClosesAndCommitsWithoutGeneratingAKeyEvenAfterOriginExpiry() {
        retireThroughRealOutbox(false, true);
    }
    @Test void alreadyAcknowledgedDiagnosticClosesBeforeDeletingOnlyItsOriginalKey() {
        retireThroughRealOutbox(true, true);
    }
    @Test void aLostOriginalGenerateAckStaysUnknownAndCannotAuthorizeDeletionOrGeneration() {
        retireThroughRealOutbox(true, false);
    }
    private void retireThroughRealOutbox(boolean claimed, boolean acknowledged) {
        store.tx(() -> {
            // Seed the pre-retirement state only. Claim/close/cleanup/final commits below use all real PG guards.
            jdbc.execute("set local session_replication_role=replica");
            if (!claimed) {
                jdbc.update("delete from enterprise_ai_native_model_check_key_observation");
                jdbc.update("delete from enterprise_ai_native_model_check_key_ack");
                jdbc.update("delete from enterprise_ai_native_model_check_key_claim");
            } else if (!acknowledged) jdbc.update("delete from enterprise_ai_native_model_check_key_ack");
            jdbc.update("update enterprise_ai_operation set phase=?,cleanup_state='PENDING',error_code=null", claimed ? "CHECKING" : "CHECK_DEPLOYING");
            jdbc.update("update enterprise_ai_integration_outbox set state='PENDING',event_type='EXECUTE',aggregate_version=2,worker_id=null,lease_until=null");
            return null;
        });
        var admin = mock(NativeV1AdminAdapter.class);
        var dependencies = new org.springframework.beans.factory.support.DefaultListableBeanFactory();
        dependencies.registerSingleton("nativeAdmin", admin);
        if (claimed) {
            var present = Optional.of(new NativeV1AdminAdapter.DiagnosticKeyObservation(
                new LiteLlmAdminAdapter.NativeKey(fingerprint, specification.alias(), expiry), new BigDecimal("0.10"), BigDecimal.ZERO));
            when(admin.observeDiagnostic(specification)).thenReturn(acknowledged ? present : Optional.empty());
            if (acknowledged) when(admin.deleteDiagnostic(specification, fingerprint)).thenReturn(true);
        }
        var results = mock(DesktopNativeDiagnosticResultService.class);
        var handler = new NativeModelCheckHandler(new NativeModelCheckKeyCleanupWorker(keys, claims,
            dependencies.getBeanProvider(NativeV1AdminAdapter.class)), results);
        var operations = new AiOperationService(store, mock(EnterpriseSessions.class), new AiJson(JsonMapper.builder().build()), List.of(handler));
        var queued = operations.claim(UUID.randomUUID()).orElseThrow();
        assertFalse(handler.requiresOrigin(queued));
        var close = handler.perform(queued, realLease(operations, queued));
        operations.finish(queued, close, () -> { });
        assertEquals("CLEANUP", jdbc.queryForObject("select phase from enterprise_ai_operation", String.class));
        assertEquals("NATIVE_DIAGNOSTIC_EXECUTION_RETIRED", jdbc.queryForObject("select error_code from enterprise_ai_operation", String.class));
        verifyNoInteractions(admin);
        var closing = operations.claim(UUID.randomUUID()).orElseThrow();
        var finalState = handler.perform(closing, realLease(operations, closing));
        operations.finish(closing, finalState, () -> { });
        assertEquals(claimed && !acknowledged ? "UNKNOWN" : "FAILED", jdbc.queryForObject("select state from enterprise_ai_operation", String.class));
        assertEquals(!claimed ? "NOT_REQUIRED" : acknowledged ? "CONFIRMED" : "UNKNOWN", jdbc.queryForObject("select cleanup_state from enterprise_ai_operation", String.class));
        assertFalse(finalState.appliesBusiness());
        assertEquals(claimed && acknowledged ? 1 : 0, jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_key_cleanup_claim", Integer.class));
        verify(admin, never()).generateDiagnostic(any(), any());
        if (claimed && acknowledged) verify(admin).deleteDiagnostic(specification, fingerprint);
        else verify(admin, never()).deleteDiagnostic(any(), anyString());
    }
    private AiOperationHandler.LeaseControl realLease(AiOperationService operations, AiOperationService.Work current) {
        return new AiOperationHandler.LeaseControl() {
            public void requireCurrent() { operations.requireLease(current); }
            public boolean renew() { return operations.renew(current); }
        };
    }

    @Test void lostDeleteReplyAndRestartOnlyObserveOriginalKey() {
        var admin = mock(NativeV1AdminAdapter.class);
        @SuppressWarnings("unchecked") ObjectProvider<NativeV1AdminAdapter> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(admin);
        var present = Optional.of(new NativeV1AdminAdapter.DiagnosticKeyObservation(
            new LiteLlmAdminAdapter.NativeKey(fingerprint, specification.alias(), expiry), new BigDecimal("0.10"), BigDecimal.ZERO));
        when(admin.observeDiagnostic(specification)).thenReturn(present);
        when(admin.deleteDiagnostic(specification, fingerprint)).thenThrow(new IllegalStateException("lost reply"));
        assertEquals(UNKNOWN, new NativeModelCheckKeyCleanupWorker(keys, claims, provider).cleanup(work, lease));
        var restartedClaims = new NativeModelCheckKeyCleanupJournal(store, mock(EnterpriseSessions.class));
        assertEquals(UNKNOWN, new NativeModelCheckKeyCleanupWorker(keys, restartedClaims, provider).cleanup(work, lease));
        when(admin.observeDiagnostic(specification)).thenReturn(Optional.empty());
        assertEquals(CONFIRMED, new NativeModelCheckKeyCleanupWorker(keys, restartedClaims, provider).cleanup(work, lease));
        verify(admin, times(1)).deleteDiagnostic(specification, fingerprint);
        assertEquals(1, jdbc.queryForObject("select count(*) from enterprise_ai_native_model_check_key_cleanup_claim", Integer.class));
    }
}
