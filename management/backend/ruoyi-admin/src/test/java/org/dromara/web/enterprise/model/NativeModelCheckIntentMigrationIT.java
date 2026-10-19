package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;
import org.dromara.web.enterprise.gateway.GatewayServiceIdentity;
import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;
import org.dromara.web.enterprise.gateway.NativeDiagnosticSubjectResolver;
import org.dromara.web.enterprise.gateway.NativeSubjectService;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.integration.AiContracts;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.integration.AiOperationHandler;
import org.dromara.web.enterprise.integration.AiOperationService;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import java.nio.file.Path;
import java.time.Instant;
import java.util.UUID;
import java.util.Optional;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** V067-to-V078 check identity, Key/call claims and one-way cleanup. No inference is exercised. */
@Tag("integration")
@Testcontainers
class NativeModelCheckIntentMigrationIT {
    private static final String USER = "diagnostic_intent", PASSWORD = UUID.randomUUID().toString();
    @Container static final GenericContainer<?> POSTGRES = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB", "diagnostic_intent")
        .withEnv("POSTGRES_USER", USER)
        .withEnv("POSTGRES_PASSWORD", PASSWORD)
        .withExposedPorts(5432)
        .withCreateContainerCmdModifier(c -> c.getHostConfig().withPortBindings(
            new com.github.dockerjava.api.model.PortBinding(
                com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1", 0),
                new com.github.dockerjava.api.model.ExposedPort(5432))))
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),
            "/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));

    @Test void upgradeKeepsOriginalCheckIdentityAndClosedSendPhase() throws Exception {
        String db = "check_" + UUID.randomUUID().toString().replace("-", "");
        assertEquals(0, POSTGRES.execInContainer("createdb", "-U", USER, db).getExitCode());
        String dir = "/tmp/" + db;
        var copied = shell("mkdir -p " + dir + "/migrations && cp /opt/enterprise-database/migrate.sh " + dir
            + "/ && cp /opt/enterprise-database/migrations/V0[0-6][0-9]__*.sql " + dir + "/migrations/");
        assertEquals(0, copied.getExitCode(), copied.getStderr());
        // The pattern includes V068 and V069; withhold both until all earlier migrations have committed.
        assertEquals(0, shell("rm " + dir + "/migrations/V068__ai_native_model_check_intent.sql").getExitCode());
        assertEquals(0, shell("rm " + dir + "/migrations/V069__ai_native_model_check_key_journal.sql").getExitCode());
        migrate(db, dir);
        assertEquals("65", sql(db, "select count(*) from enterprise_schema_history"));
        String originalPhase = sql(db, "select pg_get_constraintdef(oid) from pg_constraint where conname='enterprise_ai_operation_phase'");
        assertEquals(0, shell("cp /opt/enterprise-database/migrations/V068__ai_native_model_check_intent.sql " + dir + "/migrations/").getExitCode());
        migrate(db, dir);
        migrate(db, dir);
        assertEquals("66", sql(db, "select count(*) from enterprise_schema_history"));

        String operation = UUID.randomUUID().toString(), command = UUID.randomUUID().toString();
        String session = UUID.randomUUID().toString(), check = UUID.randomUUID().toString();
        String naked = """
            begin;
            insert into enterprise_ai_provider(id,name,current_config_version) values(20,'check-fixture',1);
            insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint)
                values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1');
            insert into enterprise_ai_model(id,alias,display_name) values(100,'check-fixture','Check fixture');
            insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot)
                values(100,1,20,1,repeat('c',64),'{}');
            insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity)
                values('%s',repeat('a',64),1,1,now()+interval '5 minutes',now());
            insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result)
                values('%s',1,'AI_NATIVE_MODEL_CHECK','100',repeat('b',64),'{"operationId":"%s"}');
            insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,origin_session_ref,
                kind,target_type,target_id,phase,desired_revision,intent,execution_backend)
                values('%s','%s',1,'check-test',1,'%s','MODEL_CHECK','MODEL',100,'CHECK_DEPLOYING',1,
                '{"modelId":"100","modelRevision":"1","priceRevision":"1","checkId":"%s","baseVersion":"1"}',
                'LITELLM_DB_API');
            commit;
            """.formatted(session, command, operation, operation, command, session, check);
        var rejected = statement(db, naked);
        assertNotEquals(0, rejected.getExitCode());
        assertTrue(rejected.getStderr().contains("native operation requires its matching durable intent"), rejected.getStderr());
        assertEquals("0", sql(db, "select count(*) from enterprise_ai_operation where id='" + operation + "'"));

        String deployment = UUID.randomUUID().toString(), sourceOperation = UUID.randomUUID().toString();
        String sourceCommand = UUID.randomUUID().toString(), sourceClaim = UUID.randomUUID().toString();
        String sourceEvent = UUID.randomUUID().toString(), sourceWorker = UUID.randomUUID().toString();
        String sourceSession = UUID.randomUUID().toString();
        String seed = """
            begin;
            set local session_replication_role=replica;
            insert into enterprise_ai_provider(id,name,current_config_version) values(20,'check-source',1);
            insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint)
                values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1');
            insert into enterprise_ai_model(id,alias,display_name) values(100,'check-source','Check source');
            insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot)
                values(100,1,20,1,repeat('c',64),'{}');
            insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source)
                values(1001,100,1,1,'CNY',now(),'{}','LITELLM_NATIVE');
            insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,
                cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency)
                values(100,1,1,'%s','dw-model-100-r1-p1','check-source','1',repeat('d',64),repeat('e',64),
                '{"input_cost_per_token":0.000001}','CNY');
            insert into enterprise_ai_native_model_intent(operation_id,origin_command_id,actor_id,model_id,model_revision,
                price_revision,expected_model_version,specification_version,specification_digest,send_state,send_claim,
                sender_event_id,sender_worker_id,sender_fence,sender_operation_version,sender_command_id,sender_actor_id,
                sender_auth_version,sender_session_ref,claimed_at,write_ack_at)
                values('%s','%s',1,100,1,1,1,'NATIVE_MODEL_SPEC_V1',repeat('f',64),'SEND_CLAIMED','%s',
                '%s','%s',1,1,'%s',1,1,'%s',now(),now());
            commit;
            """.formatted(deployment, sourceOperation, sourceCommand, sourceClaim, sourceEvent, sourceWorker,
            sourceCommand, sourceSession);
        var seeded = statement(db, seed);
        assertEquals(0, seeded.getExitCode(), seeded.getStderr());

        String validOperation = UUID.randomUUID().toString(), validCommand = UUID.randomUUID().toString();
        String validSession = UUID.randomUUID().toString(), validCheck = UUID.randomUUID().toString();
        String valid = """
            begin;
            insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity)
                values('%s',repeat('1',64),1,1,now()+interval '5 minutes',now());
            insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result)
                values('%s',1,'AI_NATIVE_MODEL_CHECK','100',repeat('2',64),'{"operationId":"%s"}');
            insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,
                origin_session_ref,kind,target_type,target_id,phase,desired_revision,intent,execution_backend)
                values('%s','%s',1,'check-test',1,'%s','MODEL_CHECK','MODEL',100,'CHECK_DEPLOYING',1,
                '{"modelId":"100","modelRevision":"1","priceRevision":"1","checkId":"%s","baseVersion":"1"}',
                'LITELLM_DB_API');
            insert into enterprise_ai_native_model_check_intent(operation_id,check_id,origin_command_id,actor_id,
                model_id,model_revision,price_revision,expected_model_version,deployment_id,config_digest,
                effective_cost_digest,suite_id,suite_version,diagnostic_organization_id,diagnostic_user_id,
                diagnostic_team_id,ancestry_tags,organization_version,policy_epoch,max_calls,max_budget,expires_at)
                values('%s','%s','%s',1,100,1,1,1,'%s',repeat('c',64),repeat('e',64),
                'main-client-appserver','1','dw-org','dw-check-user','dw-check-team','["dw-root","dw-leaf"]',
                4,7,3,1.00,clock_timestamp()+interval '120 seconds');
            commit;
            """.formatted(validSession, validCommand, validOperation, validOperation, validCommand, validSession,
            validCheck, validOperation, validCheck, validCommand, deployment);
        var committed = statement(db, valid);
        assertEquals(0, committed.getExitCode(), committed.getStderr());
        assertEquals(validCheck, sql(db, "select check_id from enterprise_ai_native_model_check_intent where operation_id='" + validOperation + "'"));
        for (String migration : java.util.List.of(
            "V069__ai_native_model_check_key_journal.sql",
            "V070__ai_native_model_check_call_claim.sql",
            "V071__ai_native_model_check_protocol.sql",
            "V072__ai_native_model_check_responses_claim_guard.sql",
            "V073__ai_native_model_check_suite_guard.sql",
            "V074__ai_native_model_check_subject_source.sql",
            "V075__ai_native_model_check_budget_path.sql",
            "V076__ai_native_model_check_key_cleanup_claim.sql",
            "V077__ai_native_model_check_request_hold.sql",
            "V078__ai_native_model_check_call_hold_guard.sql")) {
            assertEquals(0, shell("cp /opt/enterprise-database/migrations/" + migration + " " + dir
                + "/migrations/").getExitCode());
            migrate(db, dir);
        }
        migrate(db, dir);
        assertEquals("76", sql(db, "select count(*) from enterprise_schema_history"));
        var dataSource = new DriverManagerDataSource("jdbc:postgresql://" + POSTGRES.getHost()
            + ":" + POSTGRES.getMappedPort(5432) + "/" + db, USER, PASSWORD);
        var store = mock(EnterpriseStore.class);
        when(store.jdbc()).thenReturn(new JdbcTemplate(dataSource));
        var repository = new NativeModelCheckIntentRepository(store, mock(EnterpriseSessions.class),
            new AiJson(JsonMapper.builder().build()));
        var plan = repository.get(validOperation);
        assertNull(plan.diagnosticSourceSha256());
        assertNull(plan.diagnosticBudgetPathSha256());
        assertEquals(validCheck, plan.diagnosticKey().checkId());
        assertEquals("dw-model-100-r1-p1", plan.diagnosticKey().route());
        assertEquals(LiteLlmAdminAdapter.Protocol.CHAT, plan.diagnosticKey().protocol());
        assertEquals(java.util.List.of("dw-root", "dw-leaf"), plan.diagnosticKey().diagnosticSubject().ancestorTags());
        assertEquals(0, plan.diagnosticKey().maxBudget().compareTo(new java.math.BigDecimal("1.00")));
        assertEquals(3, plan.diagnosticKey().maxCalls());
        assertEquals(deployment, plan.deploymentId());
        var historicalKeyClaim = statement(db, """
            insert into enterprise_ai_native_model_check_key_claim(operation_id,send_claim,sender_event_id,
                sender_worker_id,sender_fence,sender_operation_version,sender_command_id,sender_actor_id,
                sender_auth_version,sender_session_ref)
            values('%s','%s','%s','%s',1,1,'%s',1,1,'%s')
            """.formatted(validOperation, UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(),
            validCommand, validSession));
        assertNotEquals(0, historicalKeyClaim.getExitCode());
        assertTrue(historicalKeyClaim.getStderr().contains("native diagnostic Key requires pinned subject provenance"),
            historicalKeyClaim.getStderr());
        var historicalCallClaim = statement(db, """
            insert into enterprise_ai_native_model_check_call_claim(id,operation_id,case_id,logical_request_id,
                native_thread_id,native_turn_id,authenticated_key_fingerprint,request_digest,ordinal)
            values('%s','%s','historical','%s','thread-legacy','turn-legacy',repeat('5',64),repeat('6',64),1)
            """.formatted(UUID.randomUUID(), validOperation, UUID.randomUUID()));
        assertNotEquals(0, historicalCallClaim.getExitCode());
        assertTrue(historicalCallClaim.getStderr().contains("native diagnostic sends require the Responses route"),
            historicalCallClaim.getStderr());
        // Only one check may remain active for a model; finish the readback fixture first.
        sql(db, "update enterprise_ai_operation set state='SUCCEEDED' where id='" + validOperation + "'");
        assertInvalidIntent(db, deployment, "server-only", 7, "repeat('b',64)",
            "new native diagnostic intent requires pinned suite");
        assertInvalidIntent(db, deployment, "main-client-appserver", 3, "repeat('b',64)",
            "new native diagnostic intent requires pinned suite");
        assertInvalidIntent(db, deployment, "main-client-appserver", 7, "null",
            "new native check requires a pinned diagnostic budget path");
        String registeredOperation = UUID.randomUUID().toString(), registeredCommand = UUID.randomUUID().toString();
        String registeredSession = UUID.randomUUID().toString(), registeredCheck = UUID.randomUUID().toString();
        var jdbc = new JdbcTemplate(dataSource);
        var actor = new EnterpriseActor(1, "check-test", EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 1,
            EnterpriseActor.WEB);
        var registeredKey = new NativeDiagnosticKeyContract.Specification(registeredCheck,
            "dw-model-100-r1-p1", LiteLlmAdminAdapter.Protocol.RESPONSES,
            plan.diagnosticKey().diagnosticSubject(), "main-client-appserver", "1", 7,
            Instant.now().plusSeconds(120), new java.math.BigDecimal("1.00"));
        var subjectResolver=mock(NativeDiagnosticSubjectResolver.class);
        var resolvedSubject=new NativeDiagnosticSubjectResolver.Resolution(registeredKey.diagnosticSubject(),
            new java.math.BigDecimal("1.00"),"a".repeat(64),java.util.List.of());
        var writer=new NativeModelCheckIntentRepository(store,mock(EnterpriseSessions.class),
            new AiJson(JsonMapper.builder().build()),java.util.List.of(subjectResolver));
        var registeredPlan = new TransactionTemplate(new DataSourceTransactionManager(dataSource)).execute(status -> {
            jdbc.update("""
                insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity)
                    values(?::uuid,repeat('3',64),1,1,now()+interval '5 minutes',now())
                """, registeredSession);
            jdbc.update("""
                insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result)
                    values(?,1,'AI_NATIVE_MODEL_CHECK','100',repeat('4',64),?::jsonb)
                """, registeredCommand, "{\"operationId\":\"" + registeredOperation + "\"}");
            jdbc.update("""
                insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,
                    origin_session_ref,kind,target_type,target_id,phase,desired_revision,intent,execution_backend)
                    values(?::uuid,?,1,'check-test',1,?::uuid,'MODEL_CHECK','MODEL',100,'CHECK_DEPLOYING',1,?::jsonb,
                        'LITELLM_DB_API')
                """, registeredOperation, registeredCommand, registeredSession,
                "{\"modelId\":\"100\",\"modelRevision\":\"1\",\"priceRevision\":\"1\",\"checkId\":\""
                    + registeredCheck + "\",\"baseVersion\":\"1\"}");
            var chatOnly = new NativeDiagnosticKeyContract.Specification(registeredCheck,
                registeredKey.route(), LiteLlmAdminAdapter.Protocol.CHAT,
                registeredKey.diagnosticSubject(), registeredKey.suiteId(), registeredKey.suiteVersion(),
                registeredKey.maxCalls(), registeredKey.expiresAt(), registeredKey.maxBudget());
            assertThrows(org.dromara.web.enterprise.EnterpriseException.class,
                () -> writer.register(actor, registeredOperation, 100, 1, 1, 1, chatOnly,resolvedSubject));
            var unknownSuite = new NativeDiagnosticKeyContract.Specification(registeredCheck,
                registeredKey.route(), LiteLlmAdminAdapter.Protocol.RESPONSES,
                registeredKey.diagnosticSubject(), "server-only", "1", 7,
                registeredKey.expiresAt(), registeredKey.maxBudget());
            assertThrows(org.dromara.web.enterprise.EnterpriseException.class,
                () -> writer.register(actor, registeredOperation, 100, 1, 1, 1, unknownSuite,resolvedSubject));
            var underBounded = new NativeDiagnosticKeyContract.Specification(registeredCheck,
                registeredKey.route(), LiteLlmAdminAdapter.Protocol.RESPONSES,
                registeredKey.diagnosticSubject(), registeredKey.suiteId(), registeredKey.suiteVersion(), 3,
                registeredKey.expiresAt(), registeredKey.maxBudget());
            assertThrows(org.dromara.web.enterprise.EnterpriseException.class,
                () -> writer.register(actor, registeredOperation, 100, 1, 1, 1, underBounded,resolvedSubject));
            var overBudget=new NativeDiagnosticKeyContract.Specification(registeredCheck,
                registeredKey.route(),LiteLlmAdminAdapter.Protocol.RESPONSES,registeredKey.diagnosticSubject(),
                registeredKey.suiteId(),registeredKey.suiteVersion(),registeredKey.maxCalls(),
                registeredKey.expiresAt(),new java.math.BigDecimal("1.01"));
            assertThrows(org.dromara.web.enterprise.EnterpriseException.class,
                () -> writer.register(actor,registeredOperation,100,1,1,1,overBudget,resolvedSubject));
            return writer.register(actor, registeredOperation, 100, 1, 1, 1, registeredKey,resolvedSubject);
        });
        assertNotNull(registeredPlan);
        assertEquals(registeredCheck, registeredPlan.diagnosticKey().checkId());
        assertEquals("a".repeat(64),registeredPlan.diagnosticSourceSha256());
        assertEquals(resolvedSubject.budgetPathSha256(),registeredPlan.diagnosticBudgetPathSha256());
        verify(subjectResolver).requireCurrentSnapshot(resolvedSubject);
        assertEquals(LiteLlmAdminAdapter.Protocol.RESPONSES, registeredPlan.diagnosticKey().protocol());
        assertEquals(java.util.List.of("/responses", "/v1/responses"), registeredPlan.diagnosticKey().endpoints());
        assertEquals(registeredCheck, repository.get(registeredOperation).diagnosticKey().checkId());
        assertTrue(statement(db, "update enterprise_ai_native_model_check_intent set max_calls=4 where operation_id='" + validOperation + "'")
            .getStderr().contains("original native check intent is immutable"));
        assertTrue(statement(db, "update enterprise_ai_operation set intent='{}' where id='" + validOperation + "'")
            .getStderr().contains("immutable native check operation identity"));
        sql(db, "update enterprise_ai_operation set phase='CHECKING' where id='" + validOperation + "'");
        assertEquals("CHECKING", sql(db,
            "select phase from enterprise_ai_operation where id='" + validOperation + "'"));

        String rollbackDb = "check_" + UUID.randomUUID().toString().replace("-", "");
        assertEquals(0, POSTGRES.execInContainer("createdb", "-U", USER, rollbackDb).getExitCode());
        for (String migration : java.util.List.of("V069__ai_native_model_check_key_journal.sql",
            "V070__ai_native_model_check_call_claim.sql", "V071__ai_native_model_check_protocol.sql",
            "V072__ai_native_model_check_responses_claim_guard.sql",
            "V073__ai_native_model_check_suite_guard.sql",
            "V074__ai_native_model_check_subject_source.sql",
            "V075__ai_native_model_check_budget_path.sql",
            "V076__ai_native_model_check_key_cleanup_claim.sql",
            "V077__ai_native_model_check_request_hold.sql",
            "V078__ai_native_model_check_call_hold_guard.sql"))
            assertEquals(0, shell("rm " + dir + "/migrations/" + migration).getExitCode());
        assertEquals(0, shell("rm " + dir + "/migrations/V068__ai_native_model_check_intent.sql").getExitCode());
        migrate(rollbackDb, dir);
        assertEquals("65", sql(rollbackDb, "select count(*) from enterprise_schema_history"));
        assertEquals(originalPhase, sql(rollbackDb,
            "select pg_get_constraintdef(oid) from pg_constraint where conname='enterprise_ai_operation_phase'"));

        String event = UUID.randomUUID().toString(), worker = UUID.randomUUID().toString();
        sql(db, "update enterprise_ai_operation set state='RUNNING' where id='" + registeredOperation + "'");
        sql(db, """
            insert into enterprise_ai_integration_outbox(id,operation_id,aggregate_version,claimed_operation_version,
                event_type,state,lease_until,worker_id,fence)
            values('%s','%s',1,1,'EXECUTE','CLAIMED',now()+interval '5 minutes','%s',1)
            """.formatted(event, registeredOperation, worker));
        var stale = statement(db, """
            insert into enterprise_ai_native_model_check_key_claim(operation_id,send_claim,sender_event_id,
                sender_worker_id,sender_fence,sender_operation_version,sender_command_id,sender_actor_id,
                sender_auth_version,sender_session_ref)
            values('%s','%s','%s','%s',2,1,'%s',1,1,'%s')
            """.formatted(registeredOperation, UUID.randomUUID(), event, worker, registeredCommand, registeredSession));
        assertNotEquals(0, stale.getExitCode());
        assertTrue(stale.getStderr().contains("fenced authority"), stale.getStderr());
        assertEquals("0", sql(db, "select count(*) from enterprise_ai_native_model_check_key_claim"));

        var transaction = new TransactionTemplate(new DataSourceTransactionManager(dataSource));
        when(store.tx(any())).thenAnswer(call -> transaction.execute(status ->
            ((Supplier<?>) call.getArgument(0)).get()));
        when(subjectResolver.configured()).thenReturn(true);
        when(subjectResolver.resolve()).thenReturn(resolvedSubject);
        var journal = new NativeModelCheckKeyJournal(store, mock(EnterpriseSessions.class), repository,
            java.util.List.of(subjectResolver));
        var work = mock(AiOperationService.Work.class);
        var operationView = mock(AiOperationService.Snapshot.class);
        var authority = mock(AiOperationService.Authorization.class);
        when(work.operation()).thenReturn(operationView);
        when(work.authorization()).thenReturn(authority);
        when(work.eventId()).thenReturn(event);
        when(work.workerId()).thenReturn(UUID.fromString(worker));
        when(work.fence()).thenReturn(1L);
        when(work.operationVersion()).thenReturn(1L);
        when(operationView.id()).thenReturn(registeredOperation);
        when(authority.commandId()).thenReturn(registeredCommand);
        when(authority.actorId()).thenReturn(1L);
        when(authority.actorAuthVersion()).thenReturn(1L);
        when(authority.sessionRef()).thenReturn(registeredSession);
        var lease = mock(AiOperationHandler.LeaseControl.class);
        when(operationView.id()).thenReturn(validOperation);
        assertThrows(org.dromara.web.enterprise.EnterpriseException.class, () -> journal.claim(work, lease));
        when(operationView.id()).thenReturn(registeredOperation);
        when(subjectResolver.resolve()).thenReturn(new NativeDiagnosticSubjectResolver.Resolution(
            resolvedSubject.binding(),resolvedSubject.maxCheckBudgetCny(),"b".repeat(64),java.util.List.of()));
        assertEquals("NATIVE_DIAGNOSTIC_KEY_NOT_ALLOWED",
            assertThrows(org.dromara.web.enterprise.EnterpriseException.class,()->journal.claim(work,lease)).code());
        assertEquals("0", sql(db, "select count(*) from enterprise_ai_native_model_check_key_claim"));
        var changedBudgetPath=new NativeDiagnosticSubjectResolver.Resolution(resolvedSubject.binding(),
            resolvedSubject.maxCheckBudgetCny(),resolvedSubject.sourceSha256(),java.util.List.of(
                new NativeSubjectService.Mapping(NativeV1Contracts.VERSION,UUID.randomUUID().toString(),
                    NativeV1Contracts.Subject.ORGANIZATION,"1","dw-org","dw-org","b-new",null,
                    new java.math.BigDecimal("1.00"),"2026-11-01T00:00:00Z","2026-10-18T00:00:00Z","VERIFIED","1")));
        when(subjectResolver.resolve()).thenReturn(changedBudgetPath);
        assertEquals("NATIVE_DIAGNOSTIC_KEY_NOT_ALLOWED",
            assertThrows(org.dromara.web.enterprise.EnterpriseException.class,()->journal.claim(work,lease)).code());
        assertEquals("0", sql(db, "select count(*) from enterprise_ai_native_model_check_key_claim"));
        when(subjectResolver.resolve()).thenReturn(resolvedSubject);
        var claim = journal.claim(work, lease).orElseThrow();
        assertEquals(registeredCheck, claim.specification().checkId());
        when(subjectResolver.resolve()).thenThrow(new org.dromara.web.enterprise.EnterpriseException(
            "NATIVE_DIAGNOSTIC_SUBJECT_UNAVAILABLE",503,"native read failed"));
        assertEquals(Optional.empty(), journal.claim(work, lease));
        assertEquals("1", sql(db, "select count(*) from enterprise_ai_native_model_check_key_claim"));
        var key = new org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter.NativeKey(
            "5".repeat(64), registeredKey.alias(), registeredKey.expiresAt().minusSeconds(11));
        journal.acknowledge(claim, key);
        journal.acknowledge(claim, key);
        journal.observe(registeredOperation, Optional.of(new org.dromara.web.enterprise.gateway.NativeV1AdminAdapter.DiagnosticKeyObservation(
            key, new java.math.BigDecimal("1.00"), new java.math.BigDecimal("0.10"))));
        sql(db, "update enterprise_ai_operation set phase='CHECKING' where id='" + registeredOperation + "'");
        sql(db, "insert into enterprise_ai_gateway_service_identity(id,gateway_id,certificate_fingerprint) "
            + "values('diagnostic-service','diagnostic-gateway',repeat('9',64))");
        String heldRequest = UUID.randomUUID().toString(), heldId = UUID.randomUUID().toString();
        String holdInsert = """
            insert into enterprise_ai_native_model_check_request_hold(id,operation_id,service_id,gateway_id,
                logical_request_id,authenticated_key_fingerprint,native_thread_id,native_turn_id,request_digest)
            values('%s','%s','diagnostic-service','diagnostic-gateway','%s',repeat('%s',64),
                'thread-1','turn-1',repeat('6',64))
            """;
        var wrongHoldKey = statement(db, holdInsert.formatted(UUID.randomUUID(), registeredOperation,
            UUID.randomUUID(), "7"));
        assertNotEquals(0, wrongHoldKey.getExitCode());
        assertTrue(wrongHoldKey.getStderr().contains("current original Key and candidate"),
            wrongHoldKey.getStderr());
        sql(db, holdInsert.formatted(heldId, registeredOperation, heldRequest, "5"));
        assertEquals("1", sql(db, "select count(*) from enterprise_ai_native_model_check_request_hold "
            + "where logical_request_id='" + heldRequest + "' and expires_at>observed_at "
            + "and expires_at<=observed_at+interval '10 seconds'"));
        var desktopSessions = mock(EnterpriseSessions.class);
        var desktopActor = new EnterpriseActor(1, "check-test", EnterpriseActor.ADMIN,
            EnterpriseActor.NORMAL, 1, EnterpriseActor.DESKTOP);
        var desktopReference = UUID.randomUUID().toString();
        var desktopOrigin = new EnterpriseSessions.DesktopOrigin(desktopReference,
            UUID.randomUUID().toString(), 1, 1, EnterpriseActor.NORMAL, Instant.now().plusSeconds(60));
        when(desktopSessions.requireDesktop()).thenReturn(desktopActor);
        when(desktopSessions.desktopOriginReference()).thenReturn(desktopReference);
        when(desktopSessions.requireDesktopOrigin(1, 1, desktopReference)).thenReturn(desktopOrigin);
        when(desktopSessions.requireDesktopOriginCommit(1, 1, desktopReference)).thenReturn(desktopOrigin);
        var desktopRead = new DesktopNativeModelCheckHoldService(store, desktopSessions);
        var exact = desktopRead.discover(registeredOperation, "thread-1", "turn-1");
        assertEquals(heldId, exact.holds().getFirst().get("id"));
        assertFalse(exact.holds().getFirst().containsKey("maySend"));
        assertTrue(desktopRead.discover(registeredOperation, "thread-1", "other-turn").holds().isEmpty());
        assertEquals("0", sql(db, "select count(*) from enterprise_ai_native_model_check_call_claim"));
        var gatewayIdentity = mock(GatewayServiceIdentity.class);
        var gatewayPrincipal = mock(GatewayServiceIdentity.Principal.class);
        when(gatewayPrincipal.id()).thenReturn("diagnostic-service");
        when(gatewayPrincipal.gatewayId()).thenReturn("diagnostic-gateway");
        var holds = new NativeModelCheckRequestHoldStore(store, gatewayIdentity);
        var repeatedHold = holds.observe(gatewayPrincipal, "5".repeat(64), heldRequest,
            "thread-1", "turn-1", "6".repeat(64));
        assertEquals(heldId, repeatedHold.id());
        assertEquals(repeatedHold, holds.get(gatewayPrincipal, heldId));
        assertEquals("NATIVE_DIAGNOSTIC_REQUEST_HOLD_UNAVAILABLE",
            assertThrows(org.dromara.web.enterprise.EnterpriseException.class,
                () -> holds.observe(gatewayPrincipal, "5".repeat(64), heldRequest,
                    "thread-1", "turn-1", "7".repeat(64))).code());
        var changedHold = statement(db, "update enterprise_ai_native_model_check_request_hold "
            + "set request_digest=repeat('7',64) where id='" + heldId + "'");
        assertNotEquals(0, changedHold.getExitCode());
        assertTrue(changedHold.getStderr().contains("request hold is immutable"), changedHold.getStderr());
        var deletedHold = statement(db, "delete from enterprise_ai_native_model_check_request_hold "
            + "where id='" + heldId + "'");
        assertNotEquals(0, deletedHold.getExitCode());
        assertTrue(deletedHold.getStderr().contains("request hold is immutable"), deletedHold.getStderr());
        String call1 = UUID.randomUUID().toString();
        String wrongKeyRequest = UUID.randomUUID().toString();
        sql(db, holdInsert.formatted(UUID.randomUUID(), registeredOperation, wrongKeyRequest, "5"));
        var wrongKey = statement(db, """
            insert into enterprise_ai_native_model_check_call_claim(id,operation_id,case_id,logical_request_id,
                native_thread_id,native_turn_id,authenticated_key_fingerprint,request_digest,ordinal)
            values('%s','%s','chinese','%s','thread-1','turn-1',repeat('7',64),repeat('6',64),1)
            """.formatted(UUID.randomUUID(), registeredOperation, wrongKeyRequest));
        assertNotEquals(0, wrongKey.getExitCode());
        assertTrue(wrongKey.getStderr().contains("matching live gateway observation"), wrongKey.getStderr());
        String wrongDigestRequest = UUID.randomUUID().toString();
        sql(db, holdInsert.formatted(UUID.randomUUID(), registeredOperation, wrongDigestRequest, "5"));
        var wrongDigest = statement(db, """
            insert into enterprise_ai_native_model_check_call_claim(id,operation_id,case_id,logical_request_id,
                native_thread_id,native_turn_id,authenticated_key_fingerprint,request_digest,ordinal)
            values('%s','%s','chinese','%s','thread-1','turn-1',repeat('5',64),repeat('7',64),1)
            """.formatted(UUID.randomUUID(), registeredOperation, wrongDigestRequest));
        assertNotEquals(0, wrongDigest.getExitCode());
        assertTrue(wrongDigest.getStderr().contains("matching live gateway observation"),
            wrongDigest.getStderr());
        String callTemplate = """
            insert into enterprise_ai_native_model_check_call_claim(id,operation_id,case_id,logical_request_id,
                native_thread_id,native_turn_id,authenticated_key_fingerprint,request_digest,ordinal)
            values('%s','%s','%s','%s','thread-1','turn-1',repeat('5',64),repeat('6',64),%d)
            """;
        for (String rejectedCase : java.util.List.of("input_limit", "arbitrary")) {
            var rejectedCall = statement(db, callTemplate.formatted(UUID.randomUUID(), registeredOperation,
                rejectedCase, UUID.randomUUID(), 1));
            assertNotEquals(0, rejectedCall.getExitCode());
            assertTrue(rejectedCall.getStderr().contains("call case is not in pinned suite"),
                rejectedCall.getStderr());
        }
        assertEquals("0", sql(db, "select count(*) from enterprise_ai_native_model_check_call_claim"));
        var confirmation = new java.util.concurrent.atomic.AtomicBoolean(false);
        var calls = new NativeModelCheckCallJournal(store, request -> {
            if (!confirmation.get()) throw new org.dromara.web.enterprise.EnterpriseException(
                "MAIN_CONFIRMATION_MISSING", 409, "未取得当前 Main 与网关确认");
        });
        var firstRequest = new NativeModelCheckCallJournal.Request(registeredOperation, "chinese", call1,
            "thread-1", "turn-1", "5".repeat(64), "6".repeat(64));
        assertThrows(org.dromara.web.enterprise.EnterpriseException.class,
            () -> calls.recordConfirmedCall(firstRequest));
        assertTrue(calls.history(registeredOperation).isEmpty());
        confirmation.set(true);
        var missingHold = statement(db, callTemplate.formatted(UUID.randomUUID(), registeredOperation,
            "chinese", call1, 1));
        assertNotEquals(0, missingHold.getExitCode());
        assertTrue(missingHold.getStderr().contains("matching live gateway observation"),
            missingHold.getStderr());
        sql(db, holdInsert.formatted(UUID.randomUUID(), registeredOperation, call1, "5"));
        var firstCall = calls.recordConfirmedCall(firstRequest);
        assertEquals(1, firstCall.ordinal());
        assertEquals(firstRequest, firstCall.request());
        assertEquals(call1, calls.history(registeredOperation).getFirst().request().logicalRequestId());
        assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
            () -> calls.recordConfirmedCall(firstRequest));
        assertEquals(1, calls.history(registeredOperation).size());
        String repeatedCaseRequest = UUID.randomUUID().toString();
        sql(db, holdInsert.formatted(UUID.randomUUID(), registeredOperation, repeatedCaseRequest, "5"));
        var repeatedCase = statement(db, callTemplate.formatted(UUID.randomUUID(), registeredOperation,
            "chinese", repeatedCaseRequest, 2));
        assertNotEquals(0, repeatedCase.getExitCode());
        assertTrue(repeatedCase.getStderr().contains("operation_id_case_id_key"),
            repeatedCase.getStderr());
        var remainingCases = java.util.List.of("connection", "tools_request", "tools_result",
            "multi_turn_first", "multi_turn_second", "streaming");
        for (int index = 0; index < remainingCases.size(); index++) {
            String requestId = UUID.randomUUID().toString();
            sql(db, holdInsert.formatted(UUID.randomUUID(), registeredOperation, requestId, "5"));
            sql(db, callTemplate.formatted(UUID.randomUUID(), registeredOperation,
                remainingCases.get(index), requestId, index + 2));
        }
        String overLimitRequest = UUID.randomUUID().toString();
        sql(db, holdInsert.formatted(UUID.randomUUID(), registeredOperation, overLimitRequest, "5"));
        var overLimit = statement(db, callTemplate.formatted(UUID.randomUUID(), registeredOperation,
            "chinese", overLimitRequest, 8));
        assertNotEquals(0, overLimit.getExitCode());
        assertTrue(overLimit.getStderr().contains("call limit exhausted"), overLimit.getStderr());
        assertEquals("7", sql(db, "select count(*) from enterprise_ai_native_model_check_call_claim"));
        assertEquals(java.util.List.of(1, 2, 3, 4, 5, 6, 7),
            calls.history(registeredOperation).stream().map(NativeModelCheckCallJournal.Entry::ordinal).toList());
        assertTrue(statement(db, "delete from enterprise_ai_native_model_check_call_claim where operation_id='"
            + registeredOperation + "'").getStderr().contains("call claim is immutable"));
        journal.observe(registeredOperation, Optional.empty());
        journal.observeUnknown(registeredOperation);
        var afterMissing = statement(db, holdInsert.formatted(UUID.randomUUID(), registeredOperation,
            UUID.randomUUID(), "5"));
        assertNotEquals(0, afterMissing.getExitCode());
        assertTrue(afterMissing.getStderr().contains("current original Key and candidate"),
            afterMissing.getStderr());
        var recorded = journal.get(registeredOperation);
        assertNotNull(recorded.claimedAt());
        assertEquals(key.fingerprint(), recorded.acknowledgement().fingerprint());
        assertEquals(java.util.List.of("PRESENT", "MISSING", "UNKNOWN"),
            recorded.observations().stream().map(NativeModelCheckKeyJournal.Observation::visibility).toList());
        var operations = mock(AiOperationService.class);
        var operationRead = mock(AiContracts.OperationView.class);
        when(operations.get(actor, registeredOperation)).thenReturn(operationRead);
        when(operationRead.kind()).thenReturn(AiContracts.Kind.MODEL_CHECK);
        when(operationRead.executionBackend()).thenReturn(NativeV1Contracts.ExecutionBackend.LITELLM_DB_API);
        when(operationRead.targetId()).thenReturn("100");
        when(operationRead.desiredRevision()).thenReturn("1");
        when(operationRead.state()).thenReturn(AiContracts.State.RUNNING);
        when(operationRead.phase()).thenReturn(AiContracts.Phase.CHECKING);
        var read = new NativeModelCheckReadService(store, operations, journal);
        var facts = read.read(actor, registeredOperation);
        assertEquals(registeredCheck, facts.checkId());
        assertEquals("ACKNOWLEDGED", facts.keyState());
        assertEquals("UNKNOWN", facts.keyVisibility());
        assertEquals("main-client-appserver", facts.suiteId());
        assertEquals(7, facts.maxCalls());
        assertEquals(java.util.List.of("chinese", "connection", "tools_request", "tools_result",
            "multi_turn_first", "multi_turn_second", "streaming"),
            facts.callClaims().stream().map(NativeModelCheckReadService.CallClaim::caseId).toList());
        assertFalse(facts.toString().contains(key.fingerprint()));
        assertFalse(facts.toString().contains("thread-1"));
        assertFalse(facts.toString().contains("turn-1"));
        var byCheckId = read.byCheckId(actor, registeredCheck);
        assertEquals(facts.checkId(), byCheckId.checkId());
        assertEquals(facts.keyCleanupState(), byCheckId.keyCleanupState());
        assertEquals(facts.callClaims(), byCheckId.callClaims());
        var historicalOperationRead = mock(AiContracts.OperationView.class);
        when(operations.get(actor, validOperation)).thenReturn(historicalOperationRead);
        when(historicalOperationRead.kind()).thenReturn(AiContracts.Kind.MODEL_CHECK);
        when(historicalOperationRead.executionBackend()).thenReturn(NativeV1Contracts.ExecutionBackend.LITELLM_DB_API);
        when(historicalOperationRead.targetId()).thenReturn("100");
        when(historicalOperationRead.desiredRevision()).thenReturn("1");
        when(historicalOperationRead.state()).thenReturn(AiContracts.State.SUCCEEDED);
        when(historicalOperationRead.phase()).thenReturn(AiContracts.Phase.CHECKING);
        assertEquals(validCheck, read.byCheckId(actor, validCheck).checkId());
        var history = read.list(actor, "100", 1, 20);
        assertEquals(2L, history.total());
        assertEquals(java.util.Set.of(validCheck, registeredCheck),
            history.items().stream().map(NativeModelCheckReadService.View::checkId).collect(java.util.stream.Collectors.toSet()));
        assertTrue(read.list(actor, "100", 2, 20).items().isEmpty());
        assertEquals("NOT_FOUND", assertThrows(org.dromara.web.enterprise.EnterpriseException.class,
            () -> read.byCheckId(actor, UUID.randomUUID().toString())).code());
        assertEquals("VALIDATION_ERROR", assertThrows(org.dromara.web.enterprise.EnterpriseException.class,
            () -> read.list(actor, "100", 0, 20)).code());
        journal.observe(registeredOperation, Optional.of(
            new org.dromara.web.enterprise.gateway.NativeV1AdminAdapter.DiagnosticKeyObservation(
                key, new java.math.BigDecimal("1.00"), new java.math.BigDecimal("0.10"))));
        String cleanupInsert = """
            insert into enterprise_ai_native_model_check_key_cleanup_claim(
                operation_id,delete_claim,expected_fingerprint,actor_id,actor_auth_version,actor_session_ref)
            values('%s','%s',repeat('%s',64),1,1,'%s')
            """;
        var activeCleanup = statement(db, cleanupInsert.formatted(
            registeredOperation, UUID.randomUUID(), "5", registeredSession));
        assertNotEquals(0, activeCleanup.getExitCode());
        assertTrue(activeCleanup.getStderr().contains("closed call authority"), activeCleanup.getStderr());
        sql(db, "update enterprise_ai_operation set phase='CLEANUP' where id='" + registeredOperation + "'");
        var wrongCleanup = statement(db, cleanupInsert.formatted(
            registeredOperation, UUID.randomUUID(), "7", registeredSession));
        assertNotEquals(0, wrongCleanup.getExitCode());
        assertTrue(wrongCleanup.getStderr().contains("original fingerprint"), wrongCleanup.getStderr());
        String deleteClaim = UUID.randomUUID().toString();
        sql(db, cleanupInsert.formatted(registeredOperation, deleteClaim, "5", registeredSession));
        assertEquals("1", sql(db, "select count(*) from enterprise_ai_native_model_check_key_cleanup_claim"));
        assertNotEquals(0, statement(db, cleanupInsert.formatted(
            registeredOperation, UUID.randomUUID(), "5", registeredSession)).getExitCode());
        assertTrue(statement(db, "delete from enterprise_ai_native_model_check_key_cleanup_claim where operation_id='"
            + registeredOperation + "'").getStderr().contains("cleanup claim is immutable"));
        assertEquals("UNKNOWN", read.read(actor, registeredOperation).keyCleanupState());
        journal.observe(registeredOperation, Optional.empty());
        assertEquals("ABSENT_OBSERVED", read.read(actor, registeredOperation).keyCleanupState());
        assertNotNull(read.read(actor, registeredOperation).keyCleanupClaimedAt());
        verify(store, atLeastOnce()).requireCurrentActor(actor);
        verify(operations, atLeastOnce()).get(actor, registeredOperation);
        when(operationRead.desiredRevision()).thenReturn(null);
        assertEquals("NATIVE_DIAGNOSTIC_SOURCE_UNAVAILABLE",
            assertThrows(org.dromara.web.enterprise.EnterpriseException.class,
                () -> read.read(actor, registeredOperation)).code());
        assertEquals("1", sql(db, "select count(*) from enterprise_ai_native_model_check_key_ack"));
        assertTrue(statement(db, "update enterprise_ai_native_model_check_key_claim set sender_fence=3 where operation_id='"
            + registeredOperation + "'").getStderr().contains("issuance claim is immutable"));
        assertTrue(statement(db, "delete from enterprise_ai_native_model_check_key_ack where operation_id='"
            + registeredOperation + "'").getStderr().contains("Key fact is immutable"));
        sql(rollbackDb, "create index enterprise_ai_native_model_check_history on enterprise_ai_model(id)");
        assertEquals(0, shell("cp /opt/enterprise-database/migrations/V068__ai_native_model_check_intent.sql " + dir + "/migrations/").getExitCode());
        var collision = migrateResult(rollbackDb, dir);
        assertNotEquals(0, collision.getExitCode());
        assertTrue(collision.getStderr().contains("enterprise_ai_native_model_check_history"));
        assertEquals("65", sql(rollbackDb, "select count(*) from enterprise_schema_history"));
        assertEquals("f", sql(rollbackDb, "select to_regclass('enterprise_ai_native_model_check_intent') is not null"));
        assertEquals(originalPhase, sql(rollbackDb,
            "select pg_get_constraintdef(oid) from pg_constraint where conname='enterprise_ai_operation_phase'"));

        String rollbackKeyDb = "check_" + UUID.randomUUID().toString().replace("-", "");
        assertEquals(0, POSTGRES.execInContainer("createdb", "-U", USER, rollbackKeyDb).getExitCode());
        migrate(rollbackKeyDb, dir);
        assertEquals("66", sql(rollbackKeyDb, "select count(*) from enterprise_schema_history"));
        sql(rollbackKeyDb, "create index enterprise_ai_native_model_check_key_observed_at on enterprise_ai_model(id)");
        assertEquals(0, shell("cp /opt/enterprise-database/migrations/V069__ai_native_model_check_key_journal.sql "
            + dir + "/migrations/").getExitCode());
        var keyCollision = migrateResult(rollbackKeyDb, dir);
        assertNotEquals(0, keyCollision.getExitCode());
        assertTrue(keyCollision.getStderr().contains("enterprise_ai_native_model_check_key_observed_at"),
            keyCollision.getStderr());
        assertEquals("66", sql(rollbackKeyDb, "select count(*) from enterprise_schema_history"));
        assertEquals("f", sql(rollbackKeyDb,
            "select to_regclass('enterprise_ai_native_model_check_key_claim') is not null"));
        sql(rollbackKeyDb, "drop index enterprise_ai_native_model_check_key_observed_at");
        migrate(rollbackKeyDb, dir);
        assertEquals("67", sql(rollbackKeyDb, "select count(*) from enterprise_schema_history"));
        sql(rollbackKeyDb, "create index enterprise_ai_native_model_check_call_history on enterprise_ai_model(id)");
        assertEquals(0, shell("cp /opt/enterprise-database/migrations/V070__ai_native_model_check_call_claim.sql "
            + dir + "/migrations/").getExitCode());
        var callCollision = migrateResult(rollbackKeyDb, dir);
        assertNotEquals(0, callCollision.getExitCode());
        assertTrue(callCollision.getStderr().contains("enterprise_ai_native_model_check_call_history"),
            callCollision.getStderr());
        assertEquals("67", sql(rollbackKeyDb, "select count(*) from enterprise_schema_history"));
        assertEquals("f", sql(rollbackKeyDb,
            "select to_regclass('enterprise_ai_native_model_check_call_claim') is not null"));
        sql(rollbackKeyDb, "drop index enterprise_ai_native_model_check_call_history");
        migrate(rollbackKeyDb, dir);
        assertEquals("68", sql(rollbackKeyDb, "select count(*) from enterprise_schema_history"));
        sql(rollbackKeyDb, "alter table enterprise_ai_native_model_check_intent add column diagnostic_protocol text");
        assertEquals(0, shell("cp /opt/enterprise-database/migrations/V071__ai_native_model_check_protocol.sql "
            + dir + "/migrations/").getExitCode());
        var protocolCollision = migrateResult(rollbackKeyDb, dir);
        assertNotEquals(0, protocolCollision.getExitCode());
        assertTrue(protocolCollision.getStderr().contains("column \"diagnostic_protocol\"")
            && protocolCollision.getStderr().contains("already exists"),
            protocolCollision.getStderr());
        assertEquals("68", sql(rollbackKeyDb, "select count(*) from enterprise_schema_history"));
        sql(rollbackKeyDb, "alter table enterprise_ai_native_model_check_intent drop column diagnostic_protocol");
        migrate(rollbackKeyDb, dir);
        assertEquals("69", sql(rollbackKeyDb, "select count(*) from enterprise_schema_history"));
        sql(rollbackKeyDb, "alter table enterprise_ai_native_model_check_intent disable trigger enterprise_ai_native_model_check_intent_guard");
        var directChat = statement(rollbackKeyDb, """
            insert into enterprise_ai_native_model_check_intent(operation_id,diagnostic_protocol)
            values('%s','CHAT')
            """.formatted(UUID.randomUUID()));
        assertNotEquals(0, directChat.getExitCode());
        assertTrue(directChat.getStderr().contains("new native diagnostic checks require the Responses route"),
            directChat.getStderr());
        sql(rollbackKeyDb, "alter table enterprise_ai_native_model_check_intent enable trigger enterprise_ai_native_model_check_intent_guard");
    }

    @Test void signedCaseConfirmationRequiresLiveOriginalIdentities() throws Exception {
        String db = "confirm_" + UUID.randomUUID().toString().replace("-", "");
        assertEquals(0, POSTGRES.execInContainer("createdb", "-U", USER, db).getExitCode());
        String dir = "/tmp/" + db;
        var copied = shell("mkdir -p " + dir + "/migrations && cp /opt/enterprise-database/migrate.sh " + dir
            + "/ && cp /opt/enterprise-database/migrations/V0[0-7][0-9]__*.sql " + dir + "/migrations/");
        assertEquals(0, copied.getExitCode(), copied.getStderr());
        migrate(db, dir);
        assertEquals("77", sql(db, "select count(*) from enterprise_schema_history"));

        String operation = UUID.randomUUID().toString(), command = UUID.randomUUID().toString();
        String origin = UUID.randomUUID().toString(), check = UUID.randomUUID().toString();
        String holdId = UUID.randomUUID().toString(), requestId = UUID.randomUUID().toString();
        String sessionRef = UUID.randomUUID().toString(), instanceId = UUID.randomUUID().toString();
        String challengeId = UUID.randomUUID().toString();
        String deploymentId = UUID.randomUUID().toString();
        var pair = java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        String publicKey = java.util.Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());
        var seeded = statement(db, """
            begin;
            set local session_replication_role=replica;
            insert into enterprise_ai_provider(id,name,current_config_version) values(20,'confirmed-call',1);
            insert into enterprise_ai_provider_config_revision(provider_id,revision,protocol_profile_id,endpoint)
                values(20,1,'OPENAI_CHAT_COMPLETIONS_V1','https://provider.test/v1');
            insert into enterprise_ai_model(id,alias,display_name) values(100,'confirmed-call','Confirmed call');
            insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot)
                values(100,1,20,1,repeat('c',64),'{}');
            insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot,cost_source)
                values(1001,100,1,1,'CNY',now(),'{}','LITELLM_NATIVE');
            insert into enterprise_ai_native_model_revision(model_id,model_revision,price_revision,deployment_id,route,
                cost_catalog_id,cost_catalog_version,cost_catalog_digest,effective_cost_digest,effective_cost_snapshot,currency)
                values(100,1,1,'%s','dw-model-100-r1-p1','confirmed-call','1',repeat('d',64),repeat('e',64),
                '{"input_cost_per_token":0.000001}','CNY');
            insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,
                origin_session_ref,kind,target_type,target_id,state,phase,intent,execution_backend)
                values('%s','%s',1,'check-test',1,'%s','MODEL_CHECK','MODEL',100,'RUNNING','CHECKING','{}',
                    'LITELLM_DB_API');
            insert into enterprise_ai_native_model_check_intent(operation_id,check_id,origin_command_id,actor_id,
                model_id,model_revision,price_revision,expected_model_version,deployment_id,config_digest,
                effective_cost_digest,suite_id,suite_version,diagnostic_organization_id,diagnostic_user_id,
                diagnostic_team_id,ancestry_tags,organization_version,policy_epoch,max_calls,max_budget,
                expires_at,diagnostic_protocol)
                values('%s','%s','%s',1,100,1,1,1,'%s',repeat('c',64),repeat('e',64),
                    'main-client-appserver','1','dw-org','dw-user','dw-team','["dw-root"]',1,1,7,1.00,
                    clock_timestamp()+interval '5 minutes','RESPONSES');
            insert into enterprise_ai_native_model_check_key_ack(operation_id,send_claim,fingerprint,native_expires_at)
                values('%s','%s',repeat('5',64),now()+interval '5 minutes');
            insert into enterprise_ai_native_model_check_key_observation(id,operation_id,visibility,fingerprint,
                native_expires_at,native_spend)
                values('%s','%s','PRESENT',repeat('5',64),now()+interval '5 minutes',0.00);
            insert into enterprise_ai_gateway_service_identity(id,gateway_id,certificate_fingerprint)
                values('confirm-service','confirm-gateway',repeat('9',64));
            insert into enterprise_ai_native_model_check_request_hold(id,operation_id,service_id,gateway_id,
                logical_request_id,authenticated_key_fingerprint,native_thread_id,native_turn_id,request_digest,
                observed_at,expires_at)
                values('%s','%s','confirm-service','confirm-gateway','%s',repeat('5',64),
                    'thread-1','turn-1',repeat('6',64),clock_timestamp(),clock_timestamp()+interval '9 seconds');
            insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,
                credential_generation,purpose,issued_at,expires_at)
                values('%s',1,repeat('8',64),1,1,0,'NORMAL',clock_timestamp(),clock_timestamp()+interval '5 minutes');
            insert into enterprise_ai_execution_challenge(id,session_ref,request_id,execution_instance_id,
                public_key,key_fingerprint,nonce,issued_at,expires_at,consumed_at)
                values('%s','%s','%s','%s','%s',repeat('a',64),repeat('b',64),now(),
                    now()+interval '60 seconds',now());
            insert into enterprise_ai_execution_instance(id,challenge_id,session_ref,public_key,key_fingerprint,
                registered_at,expires_at)
                values('%s','%s','%s','%s',repeat('a',64),clock_timestamp(),clock_timestamp()+interval '5 minutes');
            commit;
            """.formatted(deploymentId, operation, command, origin, operation, check, command, deploymentId,
            operation, UUID.randomUUID(), UUID.randomUUID(), operation, holdId, operation, requestId, sessionRef,
            challengeId, sessionRef, UUID.randomUUID(), instanceId, publicKey,
            instanceId, challengeId, sessionRef, publicKey));
        assertEquals(0, seeded.getExitCode(), seeded.getStderr());

        String call = """
            insert into enterprise_ai_native_model_check_call_claim(id,operation_id,case_id,logical_request_id,
                native_thread_id,native_turn_id,authenticated_key_fingerprint,request_digest,ordinal)
            values('%s','%s','chinese','%s','thread-1','turn-1',repeat('5',64),repeat('6',64),1)
            """.formatted(UUID.randomUUID(), operation, requestId);
        var withoutMain = statement(db, call);
        assertNotEquals(0, withoutMain.getExitCode());
        assertTrue(withoutMain.getStderr().contains("matching current Main confirmation"), withoutMain.getStderr());
        var wrongActor = statement(db, """
            insert into enterprise_ai_native_model_check_case_confirmation(id,operation_id,case_id,hold_id,
                execution_instance_id,session_ref,actor_id,actor_auth_version,signature_hash)
            values('%s','%s','chinese','%s','%s','%s',2,1,repeat('f',64))
            """.formatted(UUID.randomUUID(), operation, holdId, instanceId, sessionRef));
        assertNotEquals(0, wrongActor.getExitCode());
        assertTrue(wrongActor.getStderr().contains("current Main and gateway identities"), wrongActor.getStderr());

        var dataSource = new DriverManagerDataSource("jdbc:postgresql://" + POSTGRES.getHost()
            + ":" + POSTGRES.getMappedPort(5432) + "/" + db, USER, PASSWORD);
        var jdbc = new JdbcTemplate(dataSource);
        var store = mock(EnterpriseStore.class);
        when(store.jdbc()).thenReturn(jdbc);
        var transaction = new TransactionTemplate(new DataSourceTransactionManager(dataSource));
        when(store.tx(any())).thenAnswer(callsite -> transaction.execute(status ->
            ((Supplier<?>) callsite.getArgument(0)).get()));
        var sessions = mock(EnterpriseSessions.class);
        var actor = new EnterpriseActor(1, "check-test", EnterpriseActor.ADMIN,
            EnterpriseActor.NORMAL, 1, EnterpriseActor.DESKTOP);
        var desktopOrigin = new EnterpriseSessions.DesktopOrigin(sessionRef, UUID.randomUUID().toString(),
            1, 1, EnterpriseActor.NORMAL, Instant.now().plusSeconds(60));
        when(sessions.requireDesktop()).thenReturn(actor);
        when(sessions.desktopOriginReference()).thenReturn(sessionRef);
        when(sessions.requireDesktopOrigin(1, 1, sessionRef)).thenReturn(desktopOrigin);
        when(sessions.requireDesktopOriginCommit(1, 1, sessionRef)).thenReturn(desktopOrigin);
        var hold = new NativeModelCheckRequestHoldStore.Hold(holdId, operation, "confirm-service",
            "confirm-gateway", requestId, "5".repeat(64), "thread-1", "turn-1", "6".repeat(64),
            EnterpriseStore.instant(jdbc.queryForMap("select observed_at from enterprise_ai_native_model_check_request_hold where id=?::uuid", holdId).get("observed_at")),
            EnterpriseStore.instant(jdbc.queryForMap("select expires_at from enterprise_ai_native_model_check_request_hold where id=?::uuid", holdId).get("expires_at")));
        var signer = java.security.Signature.getInstance("Ed25519");
        signer.initSign(pair.getPrivate());
        signer.update(NativeDiagnosticCaseConfirmationProof.payload(hold, "chinese", instanceId, sessionRef));
        String signature = java.util.Base64.getEncoder().encodeToString(signer.sign());
        var service = new DesktopNativeDiagnosticCaseConfirmationService(store, sessions);
        var confirmed = service.confirm(holdId, "chinese", instanceId, signature);
        assertEquals(holdId, confirmed.holdId());
        assertEquals(confirmed.id(), service.get(holdId).id());
        assertEquals("1", sql(db, "select count(*) from enterprise_ai_native_model_check_case_confirmation"));
        var gateway = mock(GatewayServiceIdentity.class);
        var principal = mock(GatewayServiceIdentity.Principal.class);
        when(principal.id()).thenReturn("confirm-service");
        when(principal.gatewayId()).thenReturn("confirm-gateway");
        var claimService = new NativeModelCheckGatewayClaimService(store, gateway);
        assertEquals(confirmed.id(), claimService.discover(principal, holdId).confirmation().id());
        var claimed = claimService.claim(principal, holdId);
        assertEquals("chinese", claimed.call().request().caseId());
        assertEquals(requestId, claimed.call().request().logicalRequestId());
        assertEquals(1, claimed.call().ordinal());
        assertEquals("1", sql(db, "select count(*) from enterprise_ai_native_model_check_call_claim"));
        assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
            () -> claimService.claim(principal, holdId));
        assertEquals("1", sql(db, "select count(*) from enterprise_ai_native_model_check_call_claim"));
        assertTrue(statement(db, "delete from enterprise_ai_native_model_check_case_confirmation where id='"
            + confirmed.id() + "'").getStderr().contains("confirmation is immutable"));
        var substituted = statement(db, """
            insert into enterprise_ai_native_model_check_call_claim(id,operation_id,case_id,logical_request_id,
                native_thread_id,native_turn_id,authenticated_key_fingerprint,request_digest,ordinal)
            values('%s','%s','chinese','%s','thread-1','wrong-turn',repeat('5',64),repeat('6',64),1)
            """.formatted(UUID.randomUUID(), operation, requestId));
        assertNotEquals(0, substituted.getExitCode());
        assertTrue(substituted.getStderr().contains("matching live gateway observation"), substituted.getStderr());
    }

    private void migrate(String database, String directory) throws Exception {
        var result = migrateResult(database, directory);
        assertEquals(0, result.getExitCode(), result.getStderr());
    }

    private void assertInvalidIntent(String database, String deployment, String suiteId, int maxCalls,
                                     String budgetPathSql, String expectedError)
        throws Exception {
        String operation = UUID.randomUUID().toString(), command = UUID.randomUUID().toString();
        String session = UUID.randomUUID().toString(), check = UUID.randomUUID().toString();
        String fingerprint = session.replace("-", "").repeat(2);
        var result = statement(database, """
            begin;
            insert into enterprise_ai_origin_session(ref,token_fingerprint,actor_id,auth_version,expires_at,last_activity)
                values('%s','%s',1,1,now()+interval '5 minutes',now());
            insert into enterprise_command(command_id,actor_id,command_type,target,request_hash,result)
                values('%s',1,'AI_NATIVE_MODEL_CHECK','100',repeat('2',64),'{"operationId":"%s"}');
            insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,
                origin_session_ref,kind,target_type,target_id,phase,desired_revision,intent,execution_backend)
                values('%s','%s',1,'check-test',1,'%s','MODEL_CHECK','MODEL',100,'CHECK_DEPLOYING',1,
                    '{"modelId":"100","modelRevision":"1","priceRevision":"1","checkId":"%s","baseVersion":"1"}',
                    'LITELLM_DB_API');
            insert into enterprise_ai_native_model_check_intent(operation_id,check_id,origin_command_id,actor_id,
                model_id,model_revision,price_revision,expected_model_version,deployment_id,config_digest,
                effective_cost_digest,suite_id,suite_version,diagnostic_organization_id,diagnostic_user_id,
                diagnostic_team_id,ancestry_tags,organization_version,policy_epoch,max_calls,max_budget,expires_at,
                diagnostic_source_sha256,diagnostic_budget_path_sha256,diagnostic_protocol)
                values('%s','%s','%s',1,100,1,1,1,'%s',repeat('c',64),repeat('e',64),
                    '%s','1','dw-org','dw-check-user','dw-check-team','["dw-root","dw-leaf"]',
                    4,7,%d,1.00,clock_timestamp()+interval '120 seconds',repeat('a',64),%s,'RESPONSES');
            commit;
            """.formatted(session, fingerprint, command, operation, operation, command, session, check,
            operation, check, command, deployment, suiteId, maxCalls, budgetPathSql));
        assertNotEquals(0, result.getExitCode());
        assertTrue(result.getStderr().contains(expectedError),
            result.getStderr());
        assertEquals("0", sql(database, "select count(*) from enterprise_ai_operation where id='" + operation + "'"));
    }
    private org.testcontainers.containers.Container.ExecResult migrateResult(String database, String directory) throws Exception {
        return shell("POSTGRES_HOST=/var/run/postgresql POSTGRES_USER=" + USER + " POSTGRES_DB=" + database
            + " POSTGRES_PASSWORD=" + PASSWORD + " bash " + directory + "/migrate.sh");
    }
    private String sql(String database, String query) throws Exception {
        var result = statement(database, query);
        assertEquals(0, result.getExitCode(), result.getStderr());
        return result.getStdout().strip();
    }
    private org.testcontainers.containers.Container.ExecResult statement(String database, String query) throws Exception {
        return POSTGRES.execInContainer("psql", "-X", "-At", "-v", "ON_ERROR_STOP=1", "-U", USER,
            "-d", database, "-c", query);
    }
    private org.testcontainers.containers.Container.ExecResult shell(String command) throws Exception {
        return POSTGRES.execInContainer("bash", "-c", command);
    }
}
