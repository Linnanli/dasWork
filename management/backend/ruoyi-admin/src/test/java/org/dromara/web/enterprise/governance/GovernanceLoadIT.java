package org.dromara.web.enterprise.governance;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.AiControlService;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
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

import java.nio.file.Path;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.dromara.web.enterprise.governance.GovernanceContracts.*;
import static org.dromara.web.enterprise.governance.GovernanceFixtures.*;

/** Real service/PG/transactions. Qualification and the external Redis live-session precheck are explicit fixtures. */
@Tag("integration")
@Testcontainers
class GovernanceLoadIT {
    private static final String PASSWORD = command();
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private final AiJson json = new AiJson(JSON);
    private final EnterpriseActor admin = new EnterpriseActor(1, "fixture.admin", EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 1, EnterpriseActor.WEB);
    private final EnterpriseActor employee = new EnterpriseActor(2, "fixture.employee", EnterpriseActor.EMPLOYEE, EnterpriseActor.NORMAL, 1, EnterpriseActor.DESKTOP);
    private JdbcTemplate jdbc; private EnterpriseStore store; private GovernancePolicyService service; private EnterpriseSessions sessions;
    private GovernancePolicyCodec codec; private GovernancePublicationGate gate;
    private final AtomicReference<String> evidence = new AtomicReference<>("test-evidence-1");
    private final AtomicReference<List<String>> blocked = new AtomicReference<>(List.of());

    @Container static final GenericContainer<?> postgres = new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB", "governance_test").withEnv("POSTGRES_USER", "governance_test").withEnv("POSTGRES_PASSWORD", PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()), "/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()), "/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2));

    private org.dromara.web.enterprise.execution.ExecutionInstanceService identities;
    private GovernanceLoadService feedback; private GovernanceLoadCodec loadCodec;
    private java.security.KeyPair pair; private EnterpriseSessions.DesktopOrigin origin; private String instance;
    @BeforeAll static void context() { var beans = new DefaultListableBeanFactory(); beans.registerSingleton("jsonMapper", JSON); new SpringUtil().postProcessBeanFactory(beans); }
    @BeforeEach void setup() {
        var source = new DriverManagerDataSource("jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getMappedPort(5432) + "/governance_test", "governance_test", PASSWORD);
        jdbc = new JdbcTemplate(source);
        jdbc.execute("truncate enterprise_governance_policy,enterprise_ai_desktop_session,enterprise_ai_control_outbox,enterprise_command,enterprise_command_claim,enterprise_audit,sys_oper_log,sys_user_role,sys_user,sys_dept restart identity cascade");
        jdbc.update("insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code) values (10,0,'0','企业','ROOT'),(11,10,'0,10','部门','A'),(12,11,'0,10,11','子部门','B'),(20,10,'0,10','其他部门','C')");
        jdbc.update("insert into sys_user(user_id,dept_id,user_name,nick_name,account_status) values (1,10,'fixture.admin','管理员','ACTIVE'),(2,12,'fixture.employee','员工','ACTIVE'),(3,20,'fixture.other','其他员工','ACTIVE')");
        jdbc.update("insert into sys_user_role(user_id,role_id) select 1,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        jdbc.update("insert into sys_user_role(user_id,role_id) select u,role_id from sys_role cross join unnest(array[2,3]) u where role_key='EMPLOYEE'");
        jdbc.update("update enterprise_instance set state='READY',first_admin_id=1,root_dept_id=10,organization_version=1,version=1 where id=1");
        jdbc.update("update enterprise_ai_control_state set version=1,policy_epoch=1,catalog_version=1,organization_version=1 where instance_id=1");
        var digest = new CommandDigest(JSON, "key", "key:" + Base64.getEncoder().encodeToString(new byte[32]));
        store = new EnterpriseStore(jdbc, new DataSourceTransactionManager(source), digest); store.setOrganizationListeners(List.of(new AiControlService(jdbc)));
        codec = new GovernancePolicyCodec(json); evidence.set("test-evidence-1"); blocked.set(List.of());
        gate = new GovernancePublicationGate(sources(evidence::get, blocked::get), codec); sessions = spy(new EnterpriseSessions(store));
        service = service(gate);
        loadCodec = new GovernanceLoadCodec(json, codec); identities = new org.dromara.web.enterprise.execution.ExecutionInstanceService(store, sessions);
        feedback = new GovernanceLoadService(store, sessions, identities, service, loadCodec, json);
        String ref = registerSession(); origin = sessions.requireDesktopOrigin(2, 1, ref);
        doReturn(employee).when(sessions).requireDesktop(); doReturn(ref).when(sessions).desktopOriginReference();
        try {
            pair = java.security.KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
            var challenge = identities.challenge(command(), Base64.getEncoder().encodeToString(pair.getPublic().getEncoded()));
            var payload = org.dromara.web.enterprise.execution.ExecutionProof.payload(challenge.get("challengeId").toString(), challenge.get("requestId").toString(), challenge.get("executionInstanceId").toString(), ref, origin.enterpriseId(), challenge.get("keyFingerprint").toString(), challenge.get("nonce").toString(), challenge.get("issuedAt").toString(), challenge.get("expiresAt").toString());
            instance = identities.register(challenge.get("challengeId").toString(), sign(payload)).get("executionInstanceId").toString();
        } catch (Exception failure) { throw new RuntimeException(failure); }
    }
    @Test void actualRegisteredIdentityStoresCurrentLoadedMetadataAndOriginalReceipt() {
        var report = loaded("1"); var first = send(report); assertTrue(first.currentLoadedAtReceipt()); assertEquals(first, send(report));
        assertEquals(1, count("enterprise_governance_load_report"));
        var listed = feedback.list(admin, 1, 20); assertEquals("UNKNOWN", listed.inventoryCoverage()); assertEquals(1, listed.observedInstances().total());
        var row = listed.observedInstances().items().getFirst(); assertEquals("CURRENT_LOADED", row.alignment()); assertEquals(report.status(), row.reported());
        assertEquals(first, row.receipt()); assertEquals("PG_BUSINESS_RECORD_CURRENT", row.sourceState());
    }
    @Test void currentVersionsAndQualificationAreRecheckedWithoutRewritingOriginalReceipt() {
        var report = loaded("1"); var receipt = send(report); blocked.set(List.of("ENTRY_COVERAGE_UNAVAILABLE"));
        assertEquals(receipt, send(report)); assertEquals("STALE", feedback.list(admin, 1, 20).observedInstances().items().getFirst().alignment());
        var next = signed("2", report.status()); assertFalse(send(next).currentLoadedAtReceipt());
        blocked.set(List.of()); store.tx(() -> { store.lockInstance(); store.bumpOrgVersion(); return null; });
        assertFalse(send(signed("3", report.status())).currentLoadedAtReceipt());
        assertEquals("STALE", feedback.list(admin, 1, 20).observedInstances().items().getFirst().alignment());
    }
    @Test void missingTargetsOldDigestAndExpiredAuthorityCannotBecomeCurrentLoaded() {
        var report = loaded("1"); var status = report.status(); var target = status.targets().getFirst();
        var wrong = new GovernanceLoadContracts.Target("LOADED", target.policyId(), target.revision(), "b".repeat(64), null);
        assertFalse(send(signed("1", new GovernanceLoadContracts.Status("LOADED", status.authority(), List.of(wrong), List.of()))).currentLoadedAtReceipt());
        var authority = status.authority(); var expired = new GovernanceLoadContracts.Authority(authority.enterpriseId(), authority.subjectId(), authority.sessionRef(), authority.authorizationVersion(), authority.policyEpoch(), authority.controlVersion(), authority.organizationVersion(), Instant.now().minusSeconds(1).toString());
        assertFalse(send(signed("2", new GovernanceLoadContracts.Status("LOADED", expired, status.targets(), List.of()))).currentLoadedAtReceipt());
        var second = create(); var validation = validate(second); publish(second, validation, preview(second, validation));
        assertFalse(send(signed("3", status)).currentLoadedAtReceipt());
    }
    @Test void higherSequenceWinsConcurrentArrivalAndConflictingOrOlderReportsCannotOverwrite() {
        var status = new GovernanceLoadContracts.Status("FAILED", null, List.of(), List.of("POLICY_LOAD_FAILED"));
        var reports = java.util.stream.IntStream.rangeClosed(1, 8).mapToObj(i -> signed(Integer.toString(i), status)).toList();
        var calls = reports.stream().map(report -> CompletableFuture.runAsync(() -> { try { send(report); } catch (EnterpriseException conflict) { assertEquals("POLICY_LOAD_REPORT_CONFLICT", conflict.code()); } })).toList();
        calls.forEach(CompletableFuture::join); assertEquals("8", jdbc.queryForObject("select sequence::text from enterprise_governance_load_report", String.class));
        var last = send(reports.getLast()); assertEquals(last, send(reports.getLast()));
        assertCode("POLICY_LOAD_REPORT_CONFLICT", () -> send(reports.getFirst()));
        assertCode("POLICY_LOAD_REPORT_CONFLICT", () -> send(signed("8", new GovernanceLoadContracts.Status("UNLOADED", null, List.of(), List.of()))));
    }
    @Test void wrongSignatureAudienceOwnerAndRevokedSourcesCannotPersist() {
        var original = signed("1", new GovernanceLoadContracts.Status("LOADING", null, List.of(), List.of()));
        assertThrows(EnterpriseException.class, () -> send(new GovernanceLoadContracts.Report(1, instance, "2", original.status(), original.signature())));
        assertThrows(EnterpriseException.class, () -> feedback.report(admin, origin.reference(), original));
        doReturn(origin).when(sessions).requireDesktopOrigin(3, 1, origin.reference());
        assertThrows(EnterpriseException.class, () -> feedback.report(new EnterpriseActor(3, "fixture.other", EnterpriseActor.EMPLOYEE, EnterpriseActor.NORMAL, 1, EnterpriseActor.DESKTOP), origin.reference(), original));
        jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid", origin.reference());
        assertThrows(EnterpriseException.class, () -> send(original)); assertEquals(0, count("enterprise_governance_load_report"));
        assertEquals("SOURCE_UNAVAILABLE", feedback.list(admin, 1, 20).observedInstances().items().getFirst().alignment());
    }
    @Test void databaseRejectsSequenceRollbackOwnerRebindingAndStaleIsolation() {
        var report = loaded("1"); send(report);
        for (var sql : List.of("update enterprise_governance_load_report set sequence=sequence-1", "update enterprise_governance_load_report set actor_id=3,sequence=sequence+1", "delete from enterprise_governance_load_report")) assertThrows(DataAccessException.class, () -> jdbc.execute(sql));
        assertThrows(DataAccessException.class, () -> store.tx(() -> { jdbc.execute("set transaction isolation level repeatable read"); return send(signed("2", report.status())); }));
        assertEquals("1", jdbc.queryForObject("select sequence::text from enterprise_governance_load_report", String.class));
    }
    @Test void lateWriteFailureRollsBackPreviousStateAndRetryPreservesExactlyOneLatestRow() {
        var report = loaded("1"); var first = send(report); var next = signed("2", report.status());
        jdbc.execute("create function test_load_fail() returns trigger language plpgsql as $$ begin raise exception 'injected'; end $$");
        jdbc.execute("create trigger test_load_fail after update on enterprise_governance_load_report for each row execute function test_load_fail()");
        try { assertThrows(DataAccessException.class, () -> send(next)); }
        finally { jdbc.execute("drop trigger test_load_fail on enterprise_governance_load_report"); jdbc.execute("drop function test_load_fail()"); }
        assertEquals(first, send(report)); assertEquals("2", send(next).sequence()); assertEquals(1, count("enterprise_governance_load_report"));
    }
    @Test void unreportedInstancesStayVisibleAndNoProductionQualificationIsInvented() {
        var row = feedback.list(admin, 1, 20).observedInstances().items().getFirst(); assertEquals("NEVER_REPORTED", row.alignment()); assertNull(row.reported()); assertNull(row.receipt());
        service = service(new GovernancePublicationGate(List.of(), codec)); feedback = new GovernanceLoadService(store, sessions, identities, service, loadCodec, json);
        var draft = create(); assertEquals(8, validate(draft).blockedReasons().size());
        var failed = signed("1", new GovernanceLoadContracts.Status("FAILED", null, List.of(), List.of("POLICY_LOAD_FAILED")));
        assertFalse(send(failed).currentLoadedAtReceipt()); assertEquals("REPORTED_FAILED", feedback.list(admin, 1, 20).observedInstances().items().getFirst().alignment());
        assertThrows(EnterpriseException.class, () -> feedback.list(employee, 1, 20));
    }
    private GovernanceLoadContracts.Report loaded(String sequence) {
        var draft = create(); var validation = validate(draft); publish(draft, validation, preview(draft, validation));
        var current = service.current(employee, origin.reference());
        var authority = new GovernanceLoadContracts.Authority(current.enterpriseId(), current.subjectId(), current.sessionRef(), current.authorizationVersion(), current.policyEpoch(), current.controlVersion(), current.organizationVersion(), current.expiresAt());
        return signed(sequence, new GovernanceLoadContracts.Status("LOADED", authority, current.targets().stream().map(target -> new GovernanceLoadContracts.Target("LOADED", target.policyId(), target.revision(), target.digest(), null)).toList(), List.of()));
    }
    private GovernanceLoadContracts.Report signed(String sequence, GovernanceLoadContracts.Status status) {
        var unsigned = new GovernanceLoadContracts.Report(1, instance, sequence, status, null);
        return new GovernanceLoadContracts.Report(1, instance, sequence, status, sign(loadCodec.payload(unsigned, origin, org.dromara.web.enterprise.execution.ExecutionProof.fingerprint(Base64.getEncoder().encodeToString(pair.getPublic().getEncoded())))));
    }
    private String sign(byte[] payload) { try { var signer = java.security.Signature.getInstance("Ed25519"); signer.initSign(pair.getPrivate()); signer.update(payload); return Base64.getEncoder().encodeToString(signer.sign()); } catch (Exception failure) { throw new RuntimeException(failure); } }
    private GovernanceLoadContracts.Receipt send(GovernanceLoadContracts.Report report) { return feedback.report(employee, origin.reference(), report); }
    private String registerSession() {
        String reference = command(); String enterprise = jdbc.queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1", String.class);
        jdbc.update("insert into enterprise_ai_desktop_session(ref,instance_id,token_fingerprint,actor_id,auth_version,credential_generation,purpose,issued_at,expires_at) values (?::uuid,1,?,2,1,0,'NORMAL',clock_timestamp(),clock_timestamp()+interval '1 hour')", reference, "a".repeat(64));
        doReturn(new EnterpriseSessions.DesktopOrigin(reference, enterprise, 2, 1, EnterpriseActor.NORMAL, Instant.now().plusSeconds(3600))).when(sessions).requireDesktopOrigin(2, 1, reference);
        return reference;
    }
    private GovernancePolicyService service(GovernancePublicationGate source) { return new GovernancePolicyService(store, json, codec, source, new AiControlService(jdbc), sessions); }
    private Draft create() { return service.create(admin, new CreateDraft(command(), "创建", "合成策略", "公开合成用例", scope(), content())); }
    private Validation validate(Draft draft) { return service.validate(admin, draft.policyId(), new ValidateDraft(command(), "验证", draft.version())); }
    private Preview preview(Draft draft, Validation validation) { return service.preview(admin, draft.policyId(), new PreviewDraft(draft.version(), validation.validationId())); }
    private Published publish(Draft draft, Validation validation, Preview preview) { return service.publish(admin, draft.policyId(), new PublishDraft(command(), "发布", draft.version(), validation.validationId(), preview.previewId())); }
    private int count(String table) { return jdbc.queryForObject("select count(*) from " + table, Integer.class); }
    private static void assertCode(String code, Runnable work) { assertEquals(code, assertThrows(EnterpriseException.class, work::run).code()); }
}
