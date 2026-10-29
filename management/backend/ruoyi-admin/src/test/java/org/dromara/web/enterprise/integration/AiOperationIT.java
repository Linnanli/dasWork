package org.dromara.web.enterprise.integration;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.gateway.NativeV1Contracts.ExecutionBackend;
import org.dromara.web.enterprise.model.AiCatalogPolicy;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import java.nio.file.Path;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Real PostgreSQL acceptance/lease/rollback tests. Only external session transport is stubbed. */
@Tag("integration")
@Testcontainers
class AiOperationIT {
    private static final String PASSWORD = UUID.randomUUID().toString();
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private final EnterpriseActor actor = new EnterpriseActor(1, "fixture.admin", EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 1, EnterpriseActor.WEB);
    private final AiJson json = new AiJson(JSON);
    private final String origin = UUID.randomUUID().toString();
    private JdbcTemplate jdbc;
    private EnterpriseStore store;
    private EnterpriseSessions sessions;
    private AiOperationService operations;
    private AiImpactService impacts;
    private AiImpactService credentialImpacts;
    private final AtomicInteger performs = new AtomicInteger();
    private final AtomicInteger continuationDelay = new AtomicInteger();
    private final AiOperationHandler handler = new AiOperationHandler() {
        public ExecutionBackend executionBackend() { return ExecutionBackend.LITELLM_DB_API; }
        public Set<Kind> kinds() { return Set.of(Kind.CREDENTIAL_REPLACE); }
        public Set<String> allowedActions(AiOperationService.Snapshot op) { return Set.of("RECONCILE", "RETRY", "CLEANUP", "CANCEL"); }
        public int continuationDelaySeconds(AiOperationService.Work work, Transition transition) { return continuationDelay.get(); }
        public Transition perform(AiOperationService.Work work, LeaseControl lease) {
            assertFalse(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive());
            lease.requireCurrent(); performs.incrementAndGet();
            return new Transition(State.UNKNOWN, work.operation().phase(), CleanupState.NOT_REQUIRED, null, null, false);
        }
    };
    @Container static final GenericContainer<?> postgres = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB", "ai_operation_test").withEnv("POSTGRES_USER", "ai_operation_test").withEnv("POSTGRES_PASSWORD", PASSWORD)
        .withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()), "/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()), "/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));

    @BeforeAll static void jsonContext() {
        var beans = new DefaultListableBeanFactory(); beans.registerSingleton("jsonMapper", JSON);
        new SpringUtil().postProcessBeanFactory(beans);
    }
    @BeforeEach void setup() {
        var source = new DriverManagerDataSource("jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getMappedPort(5432) + "/ai_operation_test", "ai_operation_test", PASSWORD);
        jdbc = new JdbcTemplate(source);
        jdbc.execute("truncate enterprise_ai_provider,enterprise_ai_integration_outbox,enterprise_ai_operation,enterprise_ai_impact_item,enterprise_ai_impact_preview,enterprise_ai_origin_session,enterprise_ai_session_revocation,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,sys_user_role,sys_user restart identity cascade");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values (1,'fixture.admin','管理员','ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        jdbc.update("update enterprise_instance set organization_version=1,version=1 where id=1");
        var digest = new CommandDigest(JSON, "key", "key:" + Base64.getEncoder().encodeToString(new byte[32]));
        store = new EnterpriseStore(jdbc, new DataSourceTransactionManager(source), digest);
        store.tx(() -> {
            jdbc.update("insert into enterprise_ai_provider(id,name,current_config_version) values(42,'原生操作夹具',1)");
            jdbc.update("insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint) values(42,1,'OPENAI_CHAT_COMPLETIONS_V1','https://api.provider.test/v1')");
            return null;
        });
        sessions = spy(new EnterpriseSessions(store));
        doReturn(origin).when(sessions).aiOriginReference();
        doReturn(actor).when(sessions).requireAiOrigin(1, 1, origin);
        jdbc.update("insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity) values (?::uuid,repeat('a',64),1,1,now()+interval '8 hours',now())", origin);
        operations = new AiOperationService(store, sessions, json, List.of(handler));
        credentialImpacts = new AiImpactService(store, json, digest, List.of(new ProviderCredentialImpactSource(
            store, json, new AiCatalogPolicy("api.provider.test", "CNY"), new NativeProviderCredentialQueryService(store))));
        AiImpactSource impactSource = new AiImpactSource() {
            public Set<ImpactAction> actions() { return Set.of(ImpactAction.PROVIDER_DISABLE); }
            public Snapshot inspect(EnterpriseActor actor, PreviewRequest input) {
                String org = jdbc.queryForObject("select organization_version::text from enterprise_instance", String.class);
                return new Snapshot(new Versions(null, "1", null, "1", org, List.of()),
                    new Counts(0L, 0L, 0L, 0L, 0L, null, null, "2026-10-11T00:00:00Z"),
                    java.util.stream.IntStream.range(0, 25).mapToObj(i -> new ImpactItem(ImpactType.MODEL, String.valueOf(i + 1), "模型" + i, List.of())).toList(), List.of("NOT_CONNECTED"), List.of());
            }
        };
        impacts = new AiImpactService(store, json, digest, List.of(impactSource)); performs.set(0); continuationDelay.set(0);
    }
    @Test void concurrentAcceptanceReturnsOneReceiptOperationAndOutbox() {
        String commandId = UUID.randomUUID().toString();
        var requests = java.util.stream.IntStream.range(0, 10).mapToObj(i -> CompletableFuture.supplyAsync(() -> accept(commandId))).toList();
        var result = requests.getFirst().join(); requests.forEach(future -> assertEquals(result, future.join()));
        assertCount(1, "enterprise_ai_operation"); assertCount(1, "enterprise_ai_integration_outbox"); assertCount(1, "enterprise_command");
        assertCount(1, "enterprise_audit");
        assertEquals(result.get("operationId"), store.commandResult(actor, commandId).get("result") instanceof Map<?, ?> receipt ? receipt.get("operationId") : null);
        Map<String, Object> changed = Map.of("reason", "changed");
        assertCode("COMMAND_CONFLICT", () -> store.command(actor, commandId, "AI_NATIVE_CREDENTIAL_REPLACE", "42", changed, () -> fail("must not run")));
    }
    @Test void auditFailureRollsBackOperationOutboxAndReceiptTogether() {
        jdbc.execute("create function ai_audit_fault() returns trigger language plpgsql as $$ begin raise exception 'injected'; end; $$");
        jdbc.execute("create trigger ai_audit_fault before insert on enterprise_audit for each row execute function ai_audit_fault()");
        try { assertThrows(org.springframework.dao.DataAccessException.class, () -> accept(UUID.randomUUID().toString())); }
        finally { jdbc.execute("drop trigger ai_audit_fault on enterprise_audit; drop function ai_audit_fault()"); }
        assertCount(0, "enterprise_ai_operation"); assertCount(0, "enterprise_ai_integration_outbox"); assertCount(0, "enterprise_command");
    }
    @Test void expiredWorkerIsReconciledAndLateLeaseCannotCommit() {
        String id = accept(UUID.randomUUID().toString()).get("operationId").toString();
        var first = operations.claim(UUID.randomUUID()).orElseThrow(); assertEquals(WorkAction.EXECUTE, first.action());
        jdbc.update("update enterprise_ai_integration_outbox set lease_until=now()-interval '1 second'");
        var restarted = new AiOperationService(store, sessions, json, List.of(handler));
        var second = restarted.claim(UUID.randomUUID()).orElseThrow();
        assertEquals(WorkAction.RECONCILE, second.action()); assertTrue(second.fence() > first.fence());
        assertCode("WORK_LEASE_LOST", () -> operations.finish(first, outcome(State.SUCCEEDED, true), () -> fail("late mutation")));
        restarted.finish(second, outcome(State.UNKNOWN, false), () -> { });
        assertEquals(State.UNKNOWN, operations.get(actor, id).state());
        assertEquals("DONE", jdbc.queryForObject("select state from enterprise_ai_integration_outbox", String.class));
    }
    @Test void recoveryAndCancelUseOriginalOperationAndInvalidateEarlierWork() {
        String id = accept(UUID.randomUUID().toString()).get("operationId").toString();
        var running = operations.claim(UUID.randomUUID()).orElseThrow();
        operations.finish(running, outcome(State.UNKNOWN, false), () -> { });
        var current = operations.get(actor, id);
        assertFalse(current.allowedActions().contains("RETRY"));
        var recovery = new RecoveryRequest(UUID.randomUUID().toString(), "核对", current.version(), RecoveryAction.RECONCILE);
        assertEquals(id, operations.recover(actor, id, recovery).operationId());
        assertEquals(id, operations.recover(actor, id, recovery).operationId()); // old expectedVersion is not revalidated on replay
        var work = operations.claim(UUID.randomUUID()).orElseThrow();
        var cancelling = new CancelRequest(UUID.randomUUID().toString(), "取消", operations.get(actor, id).version());
        assertEquals(id, operations.cancel(actor, id, cancelling).operationId());
        assertCode("WORK_LEASE_LOST", () -> operations.finish(work, outcome(State.SUCCEEDED, true), () -> fail("cancelled mutation")));
        var cancelWork = operations.claim(UUID.randomUUID()).orElseThrow();
        assertEquals(WorkAction.CANCEL, cancelWork.action());
        operations.finish(cancelWork, new AiOperationHandler.Transition(State.CANCELLED, Phase.CLEANUP, CleanupState.CONFIRMED, null, null, false), () -> { });
        assertEquals(State.CANCELLED, operations.get(actor, id).state());
        assertEquals(List.of(), operations.get(actor, id).allowedActions());
        assertCount(1, "enterprise_ai_operation");
    }
    @Test void cleanupFailurePreservesSucceededBusinessAndDisallowsCancel() {
        String id = accept(UUID.randomUUID().toString()).get("operationId").toString();
        var work = operations.claim(UUID.randomUUID()).orElseThrow();
        operations.finish(work, new AiOperationHandler.Transition(State.SUCCEEDED, Phase.COMMITTING, CleanupState.PENDING,
            new OperationResult("2", "1", "2026-10-11T00:00:00Z"), null, true), () -> store.bumpOrgVersion());
        var current = operations.get(actor, id);
        assertCode("OPERATION_ALREADY_APPLIED", () -> operations.cancel(actor, id, new CancelRequest(UUID.randomUUID().toString(), "取消", current.version())));
        operations.recover(actor, id, new RecoveryRequest(UUID.randomUUID().toString(), "清理", current.version(), RecoveryAction.CLEANUP));
        // The delayed automatic cleanup was superseded by the explicitly accepted cleanup command.
        jdbc.update("update enterprise_ai_integration_outbox set next_attempt_at=now() where state='PENDING'");
        var cleanup = operations.claim(UUID.randomUUID());
        if (cleanup.isEmpty()) cleanup = operations.claim(UUID.randomUUID());
        var cleaning = cleanup.orElseThrow();
        operations.interrupted(cleaning, "DEPENDENCY_RESULT_UNKNOWN", false);
        var result = operations.get(actor, id);
        assertEquals(State.SUCCEEDED, result.state()); assertEquals(CleanupState.UNKNOWN, result.cleanupState());
        assertEquals("2", result.result().appliedVersion());
        assertEquals(2L, jdbc.queryForObject("select organization_version from enterprise_instance", Long.class));
    }
    @Test void originRevocationAndDemotionRejectBeforeLocalCommit() {
        String id = accept(UUID.randomUUID().toString()).get("operationId").toString();
        var work = operations.claim(UUID.randomUUID()).orElseThrow();
        jdbc.update("update enterprise_ai_origin_session set revoked_at=now()");
        assertThrows(EnterpriseException.class, () -> operations.finish(work, outcome(State.SUCCEEDED, true), () -> fail("revoked origin")));
        jdbc.update("update enterprise_ai_origin_session set revoked_at=null");
        jdbc.update("update sys_user set auth_version=2 where user_id=1");
        assertThrows(EnterpriseException.class, () -> operations.finish(work, outcome(State.SUCCEEDED, true), () -> fail("demoted origin")));
        assertEquals("RUNNING", jdbc.queryForObject("select state from enterprise_ai_operation where id=?::uuid", String.class, id));
    }
    @Test void previewBindsActorActionVersionsExpiryAndPaginatesRealItems() {
        var request = new PreviewRequest(ImpactAction.PROVIDER_DISABLE, "42", "1", emptyProposed());
        var preview = impacts.preview(actor, request);
        assertEquals(20, preview.samples().size());
        var page = impacts.items(actor, preview.previewId(), 2, 20, ImpactType.MODEL);
        assertEquals(25L, page.total()); assertEquals(5, page.items().size());
        store.tx(() -> { store.lockInstance(); impacts.confirm(actor, preview.previewId(), request); return null; });
        jdbc.update("update enterprise_instance set organization_version=2");
        assertCode("PREVIEW_STALE", () -> store.tx(() -> { store.lockInstance(); impacts.confirm(actor, preview.previewId(), request); return null; }));
        assertCode("PREVIEW_STALE", () -> impacts.items(actor, preview.previewId(), 1, 20, null));
        jdbc.update("update enterprise_instance set organization_version=1");
        jdbc.update("update enterprise_ai_impact_preview set expires_at=created_at+interval '1 millisecond',created_at=created_at-interval '1 hour'");
        assertCode("PREVIEW_STALE", () -> impacts.items(actor, preview.previewId(), 1, 20, null));
    }
    @Test void externalWorkerRunsAfterClaimTransactionAndUncertainResultsAreNotRetried() {
        accept(UUID.randomUUID().toString());
        var work = operations.claim(UUID.randomUUID()).orElseThrow();
        var worker = new AiOperationWorker(operations);
        try { worker.process(work); } finally { worker.close(); }
        assertEquals(1, performs.get());
        assertEquals(State.UNKNOWN, operations.get(actor, work.operation().id()).state());
        assertTrue(operations.claim(UUID.randomUUID()).isEmpty());
    }
    @Test void runningPollIsDelayedButExplicitCancelDoesNotWaitForThePoll() {
        String id = accept(UUID.randomUUID().toString()).get("operationId").toString();
        var work = operations.claim(UUID.randomUUID()).orElseThrow();
        continuationDelay.set(30);
        operations.finish(work, new AiOperationHandler.Transition(State.RUNNING, Phase.VERIFYING_NATIVE,
            CleanupState.NOT_REQUIRED, null, null, false), () -> { });
        assertTrue(operations.claim(UUID.randomUUID()).isEmpty());
        assertEquals(1, jdbc.queryForObject("""
            select count(*) from enterprise_ai_integration_outbox
            where operation_id=?::uuid and state='PENDING' and next_attempt_at>now()+interval '20 seconds'
            """, Integer.class, id));
        operations.cancel(actor, id, new CancelRequest(UUID.randomUUID().toString(), "取消等待", operations.get(actor, id).version()));
        var cancel = operations.claim(UUID.randomUUID()).orElseThrow();
        assertEquals(WorkAction.CANCEL, cancel.action());
        assertEquals(id, cancel.operation().id());
    }

    @Test void invalidContinuationDelayCannotConsumeTheCurrentLease() {
        accept(UUID.randomUUID().toString());
        var work = operations.claim(UUID.randomUUID()).orElseThrow();
        continuationDelay.set(61);
        assertThrows(IllegalStateException.class, () -> operations.finish(work, new AiOperationHandler.Transition(
            State.RUNNING, Phase.VERIFYING_NATIVE, CleanupState.NOT_REQUIRED, null, null, false), () -> fail("invalid schedule")));
        operations.requireLease(work);
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(booleans={false,true})
    void missingExecutorPreservesPendingOrExpiredWorkUntilInstalled(boolean expired) {
        String unsupported=accept(UUID.randomUUID().toString()).get("operationId").toString();
        if(expired) {
            operations.claim(UUID.randomUUID()).orElseThrow();
            jdbc.update("update enterprise_ai_integration_outbox set lease_until=now()-interval '1 second' where operation_id=?::uuid",unsupported);
        }
        var original=jdbc.queryForMap("select * from enterprise_ai_operation where id=?::uuid",unsupported);
        var event=jdbc.queryForMap("select * from enterprise_ai_integration_outbox where operation_id=?::uuid",unsupported);
        var empty=new AiOperationService(store,sessions,json,List.of());
        assertTrue(empty.claim(UUID.randomUUID()).isEmpty());
        assertEquals(original,jdbc.queryForMap("select * from enterprise_ai_operation where id=?::uuid",unsupported));
        assertEquals(event,jdbc.queryForMap("select * from enterprise_ai_integration_outbox where operation_id=?::uuid",unsupported));
        assertTrue(empty.get(actor,unsupported).allowedActions().isEmpty());
        var installed=new AiOperationService(store,sessions,json,List.of(handler));
        var work=installed.claim(UUID.randomUUID()).orElseThrow();
        assertEquals(unsupported,work.operation().id());
        assertEquals(expired?WorkAction.RECONCILE:WorkAction.EXECUTE,work.action());
        assertTrue(installed.claim(UUID.randomUUID()).isEmpty());
    }
    private Map<String, Object> accept(String commandId) {
        return store.command(actor, commandId, "AI_NATIVE_CREDENTIAL_REPLACE", "42", Map.of("reason", "测试"), () -> {
            var preview=credentialImpacts.preview(actor,NativeProviderCredentialFixture.replacementPreview("42","1",null));
            var receipt=operations.acceptNativeCredential(actor,origin,commandId,"42",
                new AiOperationService.Intent("42",null,null,null,"1","1",List.of("apiKey"),null,"1"),
                null,"测试",UUID.randomUUID().toString());
            var content=new NativeSecretContentHmac.Intent(1,actor.userId(),commandId,receipt.operationId(),42,1,null,"1",preview.previewId(),
                List.of(new NativeSecretContentHmac.FieldPlan("apiKey",NativeSecretContentHmac.Action.REPLACE)));
            String key=Base64.getEncoder().encodeToString(new byte[32]);
            var hmac=new NativeSecretContentHmac("operation-fixture","operation-fixture:"+key);
            try(var material=new NativeSecretContentHmac.Input(Map.of("apiKey","synthetic-operation-fixture".toCharArray()))) {
                new NativeCredentialIntentRepository(store,json).register(content,hmac.create(content,material),1);
            }
            // Synthetic worker lifecycle fixture starts after the external verification phase.
            jdbc.update("update enterprise_ai_operation set phase='VERIFYING_NATIVE' where id=?::uuid",receipt.operationId());
            return json.map(receipt);
        });
    }
    private static Proposed emptyProposed() { return new Proposed(null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null); }
    private static AiOperationHandler.Transition outcome(State state, boolean applies) { return new AiOperationHandler.Transition(state, Phase.COMMITTING, CleanupState.NOT_REQUIRED, null, null, applies); }
    private void assertCount(int count, String table) { assertEquals(count, jdbc.queryForObject("select count(*) from " + table, Integer.class)); }
    private static void assertCode(String code, Runnable work) { assertEquals(code, assertThrows(EnterpriseException.class, work::run).code()); }
}
