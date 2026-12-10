package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.execution.ExecutionProof;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.*;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;

import java.math.BigDecimal;
import java.nio.file.Path;
import java.security.*;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.CompletableFuture;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** Real PG migrations/guards and Ed25519 result intake; prior Main/call records are explicit fixtures. */
@Tag("integration")
@Testcontainers
abstract class NativeDiagnosticResultFixture {
    private static final String DB = "diagnostic_result", PASSWORD = uuid();
    @Container static final GenericContainer<?> postgres = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB", DB).withEnv("POSTGRES_USER", DB).withEnv("POSTGRES_PASSWORD", PASSWORD)
        .withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()), "/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()), "/docker-entrypoint-initdb.d/001-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));
    protected final AiJson json = new AiJson(JsonMapper.builder().build());
    protected JdbcTemplate jdbc;
    protected EnterpriseStore store;
    private EnterpriseSessions sessions;
    private NativeModelCheckKeyJournal keys;
    protected DesktopNativeDiagnosticResultService service;
    protected NativeDiagnosticSuiteOutcome outcome;
    private KeyPair pair;

    @BeforeEach void setup() throws Exception {
        var data = new DriverManagerDataSource("jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getMappedPort(5432) + "/" + DB, DB, PASSWORD);
        jdbc = new JdbcTemplate(data);
        jdbc.execute("truncate enterprise_ai_operation,enterprise_ai_model,enterprise_ai_provider,enterprise_ai_origin_session,enterprise_ai_desktop_session,enterprise_ai_impact_preview,enterprise_ai_control_outbox,enterprise_command,enterprise_command_claim,enterprise_audit cascade");
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values(100,0,'0','root','ROOT') on conflict do nothing");
        jdbc.update("update enterprise_instance set state='READY',root_dept_id=100 where id=1");
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status,status,del_flag) values(1,'result.admin','Admin','ACTIVE','0','0') on conflict(user_id) do update set account_status='ACTIVE',auth_version=1,status='0',del_flag='0',credential_kind=null");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN' on conflict do nothing");
        store = new EnterpriseStore(jdbc, new DataSourceTransactionManager(data), new CommandDigest(JsonMapper.builder().build(),
            "fixture", "fixture:" + Base64.getEncoder().encodeToString(new byte[32])));
        var template = NativeDiagnosticSuiteOutcomeTest.passed();
        Instant now = Instant.now().truncatedTo(ChronoUnit.MILLIS), expiry = now.plusSeconds(120);
        String time = now.toString();
        // Instant omits .000; the signed profile uses the same fixed millisecond encoding as Main.
        time = java.time.format.DateTimeFormatter.ofPattern("uuuu-MM-dd'T'HH:mm:ss.SSS'Z'").withZone(java.time.ZoneOffset.UTC).format(now);
        final String timestamp = time;
        outcome = new NativeDiagnosticSuiteOutcome(1, template.profile(), template.operationId(), template.checkId(),
            template.executionInstanceId(), template.sessionRef(), template.authenticatedKeyFingerprint(), template.suiteId(),
            template.suiteVersion(), "PASSED", template.nativeThreadId(), true, time, time, null,
            template.cases().stream().map(item -> new NativeDiagnosticSuiteOutcome.CaseOutcome(item.caseId(), item.state(),
                item.nativeTurnId(), item.holdId(), item.logicalRequestId(), item.confirmationId(), item.outputSha256(),
                item.textDeltaCount(), item.reason(), timestamp, timestamp)).toList());
        pair = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        String publicKey = Base64.getEncoder().encodeToString(pair.getPublic().getEncoded()), command = uuid(), deployment = uuid();
        store.tx(() -> {
            // Only prerequisite originals are seeded; result intake and all tested result writes retain production guards.
            jdbc.execute("set local session_replication_role=replica");
            jdbc.update("""
                insert into enterprise_ai_operation(id,origin_command_id,actor_id,actor_login,actor_auth_version,
                    origin_session_ref,kind,target_type,target_id,state,phase,intent,execution_backend)
                values(?::uuid,?,1,'result.admin',1,?::uuid,'MODEL_CHECK','MODEL',100,'RUNNING','CHECKING','{}','LITELLM_DB_API')
                """, outcome.operationId(), command, uuid());
            jdbc.update("""
                insert into enterprise_ai_native_model_check_intent(operation_id,check_id,origin_command_id,actor_id,model_id,
                    model_revision,price_revision,expected_model_version,deployment_id,config_digest,effective_cost_digest,
                    suite_id,suite_version,diagnostic_organization_id,diagnostic_user_id,diagnostic_team_id,ancestry_tags,
                    organization_version,policy_epoch,max_calls,max_budget,expires_at,diagnostic_protocol)
                values(?::uuid,?::uuid,?,1,100,1,1,1,?::uuid,repeat('c',64),repeat('e',64),'main-client-appserver','1',
                    'dw-org','dw-user','dw-team','["dw-root"]',1,1,7,0.10,?::timestamptz,'RESPONSES')
                """, outcome.operationId(), outcome.checkId(), command, deployment, expiry.toString());
            beforeKeyFixtures();
            jdbc.update("""
                insert into enterprise_ai_native_model_check_key_ack(operation_id,send_claim,fingerprint,native_expires_at)
                values(?::uuid,?::uuid,?,?::timestamptz)
                """, outcome.operationId(), uuid(), outcome.authenticatedKeyFingerprint(), expiry.toString());
            jdbc.update("""
                insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,
                    credential_generation,purpose,issued_at,expires_at)
                values(?::uuid,1,repeat('8',64),1,1,0,'NORMAL',now(),now()+interval '5 minutes')
                """, outcome.sessionRef());
            jdbc.update("""
                insert into enterprise_ai_execution_instance(id,challenge_id,session_ref,public_key,key_fingerprint,registered_at,expires_at)
                values(?::uuid,?::uuid,?::uuid,?,repeat('a',64),now(),now()+interval '5 minutes')
                """, outcome.executionInstanceId(), uuid(), outcome.sessionRef(), publicKey);
            jdbc.update("""
                insert into enterprise_ai_native_model_check_key_delivery(operation_id,check_id,fingerprint,ciphertext_hash,
                    expires_at,state,session_ref,execution_instance_id,claim_nonce,claim_started_at,consumed_at)
                values(?::uuid,?::uuid,?,repeat('9',64),now()+interval '20 seconds','CLAIMED',?::uuid,?::uuid,?::uuid,now(),now())
                """, outcome.operationId(), outcome.checkId(), outcome.authenticatedKeyFingerprint(), outcome.sessionRef(), outcome.executionInstanceId(), uuid());
            int ordinal = 0;
            for (var item : outcome.cases()) {
                if (item.holdId() == null) continue;
                jdbc.update("""
                    insert into enterprise_ai_native_model_check_request_hold(id,operation_id,service_id,gateway_id,
                        logical_request_id,authenticated_key_fingerprint,native_thread_id,native_turn_id,request_digest,expires_at)
                    values(?::uuid,?::uuid,'fixture','fixture',?::uuid,?,?,?,repeat('b',64),now()+interval '5 seconds')
                    """, item.holdId(), outcome.operationId(), item.logicalRequestId(), outcome.authenticatedKeyFingerprint(), outcome.nativeThreadId(), item.nativeTurnId());
                jdbc.update("""
                    insert into enterprise_ai_native_model_check_case_confirmation(id,operation_id,case_id,hold_id,execution_instance_id,
                        session_ref,actor_id,actor_auth_version,signature_hash)
                    values(?::uuid,?::uuid,?,?::uuid,?::uuid,?::uuid,1,1,repeat('c',64))
                    """, item.confirmationId(), outcome.operationId(), item.caseId(), item.holdId(), outcome.executionInstanceId(), outcome.sessionRef());
                jdbc.update("""
                    insert into enterprise_ai_native_model_check_call_claim(id,operation_id,case_id,logical_request_id,native_thread_id,
                        native_turn_id,authenticated_key_fingerprint,request_digest,ordinal)
                    values(?::uuid,?::uuid,?,?::uuid,?,?,?,repeat('b',64),?)
                    """, uuid(), outcome.operationId(), item.caseId(), item.logicalRequestId(), outcome.nativeThreadId(), item.nativeTurnId(), outcome.authenticatedKeyFingerprint(), ++ordinal);
            }
            return null;
        });
        sessions = mock(EnterpriseSessions.class);
        var actor = new EnterpriseActor(1, "result.admin", EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 1, EnterpriseActor.DESKTOP);
        var origin = new EnterpriseSessions.DesktopOrigin(outcome.sessionRef(), uuid(), 1, 1, EnterpriseActor.NORMAL, expiry.plusSeconds(180));
        when(sessions.requireDesktop()).thenReturn(actor); when(sessions.desktopOriginReference()).thenReturn(outcome.sessionRef());
        when(sessions.requireDesktopOrigin(1, 1, outcome.sessionRef())).thenReturn(origin);
        when(sessions.requireDesktopOriginCommit(1, 1, outcome.sessionRef())).thenReturn(origin);
        keys = mock(NativeModelCheckKeyJournal.class);
        var spec = new NativeDiagnosticKeyContract.Specification(outcome.checkId(), "dw-model-100-r1-p1", LiteLlmAdminAdapter.Protocol.RESPONSES,
            new NativeV1Contracts.KeyBinding("dw-org", "dw-user", "dw-team", List.of("dw-root"), 1, 1),
            "main-client-appserver", "1", 7, expiry, new BigDecimal("0.10"));
        var plan = new NativeModelCheckIntentRepository.Plan(outcome.operationId(), command, 1, 100, 1, 1, 1, deployment,
            "c".repeat(64), "e".repeat(64), spec, "f".repeat(64), "0".repeat(64), now.minusSeconds(5));
        when(keys.get(outcome.operationId())).thenReturn(new NativeModelCheckKeyJournal.Journal(plan, now,
            new NativeModelCheckKeyJournal.Acknowledgement(outcome.authenticatedKeyFingerprint(), expiry, now), List.of()));
        service = new DesktopNativeDiagnosticResultService(store, sessions, keys, json);
    }

    /** Subclasses may prepare earlier configuration facts before the explicit Key/call fixtures are seeded. */
    protected void beforeKeyFixtures() { }

    protected String sign(NativeDiagnosticSuiteOutcome value) throws Exception {
        var signer = Signature.getInstance("Ed25519"); signer.initSign(pair.getPrivate()); signer.update(value.payload());
        return Base64.getEncoder().encodeToString(signer.sign());
    }
    protected void insert(String body) {
        jdbc.update("""
            insert into enterprise_ai_native_model_check_result(id,operation_id,check_id,execution_instance_id,session_ref,
                actor_id,actor_auth_version,payload_sha256,signature_hash,outcome)
            values(?::uuid,?::uuid,?::uuid,?::uuid,?::uuid,1,1,?,?,?::jsonb)
            """, uuid(), outcome.operationId(), outcome.checkId(), outcome.executionInstanceId(), outcome.sessionRef(),
            ExecutionProof.hash(outcome.payload()), "0".repeat(64), body);
    }
    private static String uuid() { return UUID.randomUUID().toString(); }
}
