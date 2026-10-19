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
class GovernancePolicyIT {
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
    }
    @Test void deployedD06UsesActualIdentityDatabaseTimeAndCurrentWebAdministratorWithoutWrites() throws Exception {
        var deployed = new GovernanceExecutionLimitsService(store, executionLimits("1", 1000, Instant.now().plusSeconds(3600)));
        var current = deployed.current(admin);
        assertEquals("AVAILABLE", current.state()); assertEquals(6, current.ranges().size());
        assertEquals("fixture-workload", current.measurement().workloadRef());
        assertThrows(EnterpriseException.class, () -> deployed.current(employee));
        var desktopAdmin = new EnterpriseActor(1, "fixture.admin", EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 1, EnterpriseActor.DESKTOP);
        assertThrows(EnterpriseException.class, () -> deployed.current(desktopAdmin));
        jdbc.update("update sys_user set auth_version=2 where user_id=1");
        assertThrows(EnterpriseException.class, () -> deployed.current(admin));
        assertEquals(0, count("enterprise_command")); assertEquals(0, count("enterprise_audit"));
    }
    @Test void actualD06SourceCannotReplaceOtherSevenQualificationsAndRejectsOutOfRangeDrafts() throws Exception {
        var deployed = new GovernanceExecutionLimitsService(store, executionLimits("1", 9, Instant.now().plusSeconds(3600)));
        service = service(executionGate(deployed, false)); var draft = create(); var checked = validate(draft);
        assertEquals(8, checked.blockedReasons().size());
        assertTrue(checked.blockedReasons().contains("EXECUTION_LIMITS_TOTAL_TOOL_CALLS_OUT_OF_RANGE"));
        assertNull(preview(draft, checked).affectedClients());
        assertCode("POLICY_PUBLICATION_BLOCKED", () -> publish(draft, checked, preview(draft, checked)));
        assertEquals(0, count("enterprise_governance_published"));
    }
    @Test void changedD06InvalidatesOldValidationAndExpiredOrTighterRangesWithdrawActualPublishedDocument() throws Exception {
        var active = new GovernanceExecutionLimitsService(store, executionLimits("1", 1000, Instant.now().plusSeconds(3600)));
        service = service(executionGate(active, true)); var draft = create(); var checked = validate(draft); var plan = preview(draft, checked);
        assertTrue(checked.blockedReasons().isEmpty());
        var changed = new GovernanceExecutionLimitsService(store, executionLimits("2", 1000, Instant.now().plusSeconds(3600)));
        service = service(executionGate(changed, true));
        assertTrue(preview(draft, checked).blockedReasons().contains("VALIDATION_STALE"));
        assertCode("POLICY_PUBLICATION_BLOCKED", () -> publish(draft, checked, plan));
        assertEquals(0, count("enterprise_governance_published"));
        var fresh = validate(draft); var published = publish(draft, fresh, preview(draft, fresh));
        String session = registerSession(); assertNotNull(service.current(employee, session).targets().getFirst().document());
        var expired = new GovernanceExecutionLimitsService(store, executionLimits("2", 1000, Instant.now().minusSeconds(5)));
        service = service(executionGate(expired, true)); var withdrawn = service.current(employee, session);
        assertTrue(withdrawn.blockedReasons().contains("EXECUTION_LIMITS_EXPIRED"));
        assertNull(withdrawn.targets().getFirst().document()); assertNull(expired.current(admin).measurement());
        var tighter = new GovernanceExecutionLimitsService(store, executionLimits("3", 9, Instant.now().plusSeconds(3600)));
        service = service(executionGate(tighter, true));
        assertTrue(service.current(employee, session).blockedReasons().contains("EXECUTION_LIMITS_TOTAL_TOOL_CALLS_OUT_OF_RANGE"));
        assertNull(service.current(employee, session).targets().getFirst().document());
        assertEquals(published, service.publication(admin, draft.policyId(), published.revision()));
    }
    private GovernanceExecutionLimits executionLimits(String revision, long totalMax, Instant until) throws Exception {
        String enterprise = jdbc.queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1", String.class);
        var ranges = new TreeMap<String, GovernanceExecutionLimits.Range>();
        GovernanceExecutionLimits.FIELDS.forEach(key -> ranges.put(key, new GovernanceExecutionLimits.Range(1L, key.equals("totalToolCalls") ? totalMax : 1000L)));
        byte[] evidence = "fixture-measurement-evidence-v1\n".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        String evidenceDigest = HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(evidence));
        var input = new GovernanceExecutionLimits.Document(1, enterprise, revision, Instant.now().minusSeconds(3600).toString(), until.toString(),
            new GovernanceExecutionLimits.Measurement("fixture-evidence", evidenceDigest, Instant.now().minusSeconds(7200).toString(), "fixture-environment", "fixture-workload"),
            List.of("FILE_READ"), ranges);
        var file = java.nio.file.Files.createTempFile("governance-d06-test-", ".json");
        var evidenceFile = java.nio.file.Files.createTempFile("governance-d06-evidence-test-", ".raw");
        try {
            byte[] bytes = json.write(input).getBytes(java.nio.charset.StandardCharsets.UTF_8); java.nio.file.Files.write(file, bytes);
            java.nio.file.Files.write(evidenceFile, evidence);
            String digest = HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes));
            return GovernanceExecutionLimits.load(file.toString(), digest, evidenceFile.toString(), evidenceDigest, json);
        } finally { java.nio.file.Files.deleteIfExists(file); java.nio.file.Files.deleteIfExists(evidenceFile); }
    }
    private GovernancePublicationGate executionGate(GovernanceExecutionLimitsService deployed, boolean otherSourcesAreFixtures) {
        var configured = new ArrayList<GovernancePublicationSource>();
        if (otherSourcesAreFixtures) configured.addAll(sources(() -> "other-seven-explicit-test-fixtures", List::of).stream()
            .filter(source -> source.kind() != GovernancePublicationSource.Kind.EXECUTION_LIMITS).toList());
        configured.add(new GovernancePublicationSource() {
            public Kind kind() { return Kind.EXECUTION_LIMITS; }
            public Assessment assess(Draft draft) { return deployed.assess(draft); }
        });
        return new GovernancePublicationGate(configured, codec);
    }
    @Test void deployedD04InputsUseRealEnterpriseIdentityDatabaseTimeAndCurrentAdministrator() throws Exception {
        var directory = dataCatalog("1", "INTERNAL", Instant.now().plusSeconds(3600));
        var deployed = new GovernanceDataCatalogService(store, directory);
        var current = deployed.current(admin);
        assertEquals("AVAILABLE", current.state()); assertEquals("1", current.revision());
        assertEquals("workspace", current.resources().getFirst().sourceCategory());
        assertThrows(EnterpriseException.class, () -> deployed.current(employee));
        jdbc.update("update sys_user set auth_version=2 where user_id=1");
        assertThrows(EnterpriseException.class, () -> deployed.current(admin));
        assertEquals(0, count("enterprise_command")); assertEquals(0, count("enterprise_governance_published"));
    }
    @Test void actualD04SourcesParticipateInAtomicPublicationAndChangedMappingBlocksOldValidation() throws Exception {
        var deployed = new GovernanceDataCatalogService(store, dataCatalog("1", "INTERNAL", Instant.now().plusSeconds(3600)));
        service = service(dataGate(deployed, false));
        var base = content(); var rules = new ArrayList<>(base.rules());
        rules.set(0, new Rule("READ-ALLOW", List.of("TOOL_PRE"), Map.of("action", "FILE_READ", "resourceRef", "workspace.report", "classification", "INTERNAL", "destinationKind", "LOCAL", "destinationRef", "local.workspace"), "ALLOW", "允许读取", null));
        var draft = service.create(admin, new CreateDraft(command(), "创建", "目录引用", "", scope(), rules(base, rules, base.samples())));
        var incomplete = validate(draft); assertEquals(6, incomplete.blockedReasons().size()); assertNull(preview(draft, incomplete).affectedClients());
        assertCode("POLICY_PUBLICATION_BLOCKED", () -> publish(draft, incomplete, preview(draft, incomplete)));
        // Only these other six sources are fixtures; D04 mapping, PG identity/time and publication transactions are actual implementations.
        service = service(dataGate(deployed, true)); var checked = validate(draft); var plan = preview(draft, checked);
        assertTrue(checked.blockedReasons().isEmpty());
        var changed = new GovernanceDataCatalogService(store, dataCatalog("2", "PUBLIC", Instant.now().plusSeconds(3600)));
        service = service(dataGate(changed, true));
        assertCode("POLICY_PUBLICATION_BLOCKED", () -> publish(draft, checked, plan));
        assertTrue(validate(draft).blockedReasons().contains("CLASSIFICATIONS_MAPPING_MISMATCH"));
        assertEquals(0, count("enterprise_governance_published"));
        service = service(dataGate(deployed, true)); var fresh = validate(draft);
        assertEquals("1", publish(draft, fresh, preview(draft, fresh)).revision());
    }
    @Test void catalogExpiryNeverQualifiesExistingPolicy() throws Exception {
        var expired = new GovernanceDataCatalogService(store, dataCatalog("1", "INTERNAL", Instant.now().minusSeconds(5)));
        service = service(dataGate(expired, true)); var draft = create(); var checked = validate(draft);
        assertTrue(checked.blockedReasons().contains("CLASSIFICATIONS_CATALOG_EXPIRED"));
        assertTrue(checked.blockedReasons().contains("DESTINATIONS_CATALOG_EXPIRED"));
        assertCode("POLICY_PUBLICATION_BLOCKED", () -> publish(draft, checked, preview(draft, checked)));
        assertEquals("EXPIRED", expired.current(admin).state()); assertTrue(expired.current(admin).resources().isEmpty());
        assertEquals(0, count("enterprise_governance_published"));
    }
    private GovernanceDataCatalog dataCatalog(String revision, String classification, Instant until) throws Exception {
        String enterprise = jdbc.queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1", String.class);
        var input = new GovernanceDataCatalog.Document(1, enterprise, revision, Instant.now().minusSeconds(3600).toString(), until.toString(),
            List.of(new GovernanceDataCatalog.Category("workspace", "合成工作区")),
            List.of(new GovernanceDataCatalog.Resource("workspace.report", "合成报告", "workspace", classification, "ACTIVE")),
            List.of(new GovernanceDataCatalog.Destination("local.workspace", "合成本地出口", "LOCAL", List.of("FILE_READ"), "ACTIVE")));
        var file = java.nio.file.Files.createTempFile("governance-d04-test-", ".json");
        try {
            byte[] bytes = json.write(input).getBytes(java.nio.charset.StandardCharsets.UTF_8); java.nio.file.Files.write(file, bytes);
            String digest = HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes));
            return GovernanceDataCatalog.load(file.toString(), digest, json);
        } finally { java.nio.file.Files.deleteIfExists(file); }
    }
    private GovernancePublicationGate dataGate(GovernanceDataCatalogService deployed, boolean otherSourcesAreFixtures) {
        var configured = new ArrayList<GovernancePublicationSource>();
        if (otherSourcesAreFixtures) configured.addAll(sources(() -> "other-six-explicit-test-fixtures", List::of).stream()
            .filter(source -> source.kind() != GovernancePublicationSource.Kind.CLASSIFICATIONS && source.kind() != GovernancePublicationSource.Kind.DESTINATIONS).toList());
        for (var kind : List.of(GovernancePublicationSource.Kind.CLASSIFICATIONS, GovernancePublicationSource.Kind.DESTINATIONS)) configured.add(new GovernancePublicationSource() {
            public Kind kind() { return kind; }
            public Assessment assess(Draft draft) { return deployed.assess(kind, draft); }
        });
        return new GovernancePublicationGate(configured, codec);
    }
    @Test void repeatedConcurrentCreateKeepsOriginalSnapshotAndRejectsDifferentContent() {
        var input = new CreateDraft(command(), "创建", "规则", "", scope(), content());
        var calls = java.util.stream.IntStream.range(0, 6).mapToObj(i -> CompletableFuture.supplyAsync(() -> service.create(admin, input))).toList();
        var original = calls.getFirst().join(); calls.forEach(call -> assertEquals(original, call.join()));
        var changed = service.save(admin, original.policyId(), new SaveDraft(command(), "编辑", "1", "新名称", "", scope(), content()));
        assertEquals("2", changed.version()); assertEquals(original, service.create(admin, input));
        assertCode("COMMAND_CONFLICT", () -> service.create(admin, new CreateDraft(input.commandId(), "创建", "其他内容", "", scope(), content())));
        assertEquals(2, count("enterprise_command")); assertEquals(2, count("enterprise_audit"));
    }
    @Test void validationRunsActualSamplesAndMissingSourcesAreExplicitBlockers() {
        service = service(new GovernancePublicationGate(List.of(), codec)); var draft = create(); var validation = validate(draft);
        assertTrue(validation.issues().isEmpty()); assertTrue(validation.samples().stream().allMatch(SampleResult::passed)); assertEquals(8, validation.blockedReasons().size());
        var preview = preview(draft, validation); assertEquals(3, preview.affectedUsers()); assertNull(preview.affectedClients());
        assertCode("POLICY_PUBLICATION_BLOCKED", () -> publish(draft, validation, preview)); assertEquals(0, count("enterprise_governance_published"));
    }
    @Test void invalidDraftCanBeSavedButCannotProducePublishableValidation() {
        var base = content(); var invalid = rules(base, List.of(base.rules().getFirst(), base.rules().getFirst()), base.samples());
        var draft = service.create(admin, new CreateDraft(command(), "创建", "待修改", "", scope(), invalid)); var validation = validate(draft);
        assertTrue(validation.issues().stream().anyMatch(issue -> issue.code().equals("DUPLICATE_RULE_ID"))); assertTrue(validation.samples().isEmpty()); assertEquals("", validation.digest());
        assertCode("POLICY_PUBLICATION_BLOCKED", () -> publish(draft, validation, preview(draft, validation)));
    }
    @Test void invalidDraftPreviewReturnsBlockersWithoutUnsafeOrUnboundedRuleDifferences() {
        var original = create(); var validated = validate(original); publish(original, validated, preview(original, validated));
        var base = content();
        var invalidRules = new ArrayList<Rule>(Collections.nCopies(10_000, null));
        invalidRules.set(0, new Rule(null, List.of("TOOL_PRE"), Map.of(), "ALLOW", "缺少标识", null));
        var changed = service.save(admin, original.policyId(), new SaveDraft(command(), "无效草稿", original.version(), "待修改", "", scope(), rules(base, invalidRules, base.samples())));
        var validation = validate(changed); var preview = preview(changed, validation);
        assertTrue(preview.blockedReasons().contains("INVALID_POLICY_CONFIGURATION"));
        assertTrue(preview.addedRuleIds().isEmpty()); assertTrue(preview.changedRuleIds().isEmpty()); assertTrue(preview.removedRuleIds().isEmpty());
        assertCode("POLICY_PUBLICATION_BLOCKED", () -> publish(changed, validation, preview));
        assertEquals("1", service.get(admin, original.policyId()).currentRevision());
    }
    @Test void wrongSampleShowsActualDecisionAndBlocksPublication() {
        var base = content(); var bad = rules(base, base.rules(), List.of(new Sample("allow", facts("OUTSIDE"), "ALLOW", List.of("READ-ALLOW")), base.samples().getLast()));
        var draft = service.create(admin, new CreateDraft(command(), "创建", "错误样例", "", scope(), bad)); var validation = validate(draft);
        assertEquals("DENY", validation.samples().getFirst().actual().decision()); assertFalse(validation.samples().getFirst().passed()); assertTrue(validation.blockedReasons().contains("POLICY_SAMPLES_FAILED"));
        assertCode("POLICY_PUBLICATION_BLOCKED", () -> publish(draft, validation, preview(draft, validation)));
    }
    @Test void publishIsImmutableDeduplicatedAndBumpsEpochWithOutboxAndAudit() {
        var draft = create(); var validation = validate(draft); var preview = preview(draft, validation);
        var input = new PublishDraft(command(), "发布", draft.version(), validation.validationId(), preview.previewId());
        var calls = java.util.stream.IntStream.range(0, 6).mapToObj(i -> CompletableFuture.supplyAsync(() -> service.publish(admin, draft.policyId(), input))).toList();
        var original = calls.getFirst().join(); calls.forEach(call -> assertEquals(original, call.join()));
        assertEquals("1", original.revision()); assertEquals(validation.digest(), codec.digest(original.document())); assertEquals(1, count("enterprise_governance_published"));
        assertEquals("2", new AiControlService(jdbc).epoch()); assertEquals(1, count("enterprise_ai_control_outbox")); assertEquals("1", service.get(admin, draft.policyId()).currentRevision());
        for (String sql : List.of("update enterprise_governance_published set digest=repeat('b',64)", "delete from enterprise_governance_published", "update enterprise_governance_validation set samples='[]'::jsonb", "delete from enterprise_governance_preview", "delete from enterprise_governance_policy")) assertThrows(DataAccessException.class, () -> jdbc.execute(sql));
        var updated = service.save(admin, draft.policyId(), new SaveDraft(command(), "修改草稿", "1", "新名称", "", scope(), content()));
        assertEquals(original, service.publish(admin, draft.policyId(), input)); assertEquals(original, service.history(admin, draft.policyId(), 1, 20).items().getFirst()); assertEquals("2", updated.version());
    }
    @Test void sourceRevisionChangesRequireFreshValidationEvenWhenStillQualified() {
        var draft = create(); var validation = validate(draft); var preview = preview(draft, validation); evidence.set("test-evidence-2");
        assertCode("POLICY_PUBLICATION_BLOCKED", () -> publish(draft, validation, preview));
        var again = validate(draft); assertTrue(again.blockedReasons().isEmpty()); assertEquals("1", publish(draft, again, preview(draft, again)).revision());
    }
    @Test void sourceWithdrawalAfterPreviewCannotBeIgnoredOrOverriddenByConfirmation() {
        var draft = create(); var validation = validate(draft); var preview = preview(draft, validation); blocked.set(List.of("DESTINATION_REVOKED"));
        var error = assertThrows(EnterpriseException.class, () -> publish(draft, validation, preview)); assertEquals("POLICY_PUBLICATION_BLOCKED", error.code()); assertTrue(error.details().toString().contains("DESTINATION_REVOKED"));
        assertEquals(0, count("enterprise_governance_published")); assertEquals("1", new AiControlService(jdbc).epoch());
    }
    @Test void editsOrganizationAndOtherPublicationInvalidateOldPreview() {
        var draft = create(); var validation = validate(draft); var preview = preview(draft, validation);
        store.tx(() -> { store.lockInstance(); store.bumpOrgVersion(); return null; }); assertCode("POLICY_PUBLICATION_BLOCKED", () -> publish(draft, validation, preview));
        var fresh = validate(draft); var freshPreview = preview(draft, fresh); var other = create(); var otherV = validate(other); publish(other, otherV, preview(other, otherV));
        assertCode("POLICY_PUBLICATION_BLOCKED", () -> publish(draft, fresh, freshPreview));
        var changed = service.save(admin, draft.policyId(), new SaveDraft(command(), "编辑", draft.version(), "变化", "", scope(), content()));
        assertCode("VERSION_CONFLICT", () -> publish(draft, fresh, freshPreview)); assertEquals("2", changed.version());
    }
    @Test void copyingOldRulesCreatesDraftAndRevalidatesCurrentReferences() {
        var draft = create(); var v = validate(draft); var first = publish(draft, v, preview(draft, v));
        var copy = service.copyVersion(admin, draft.policyId(), new CopyVersion(command(), "从旧版创建", "1", draft.version()));
        assertEquals("2", copy.version()); assertEquals("1", copy.currentRevision()); assertEquals(first, service.history(admin, draft.policyId(), 1, 20).items().getFirst());
        blocked.set(List.of("ARTIFACT_SOURCE_REVOKED")); var next = validate(copy); assertTrue(next.blockedReasons().contains("ARTIFACT_SOURCE_REVOKED"));
        assertCode("POLICY_PUBLICATION_BLOCKED", () -> publish(copy, next, preview(copy, next)));
    }
    @Test void noPreviewReuseDifferentAdministratorOrChangedIdentity() {
        var draft = create(); var v = validate(draft); var preview = preview(draft, v);
        jdbc.update("insert into sys_user(user_id,user_name,nick_name,account_status) values (4,'other.admin','其他管理员','ACTIVE')"); jdbc.update("insert into sys_user_role(user_id,role_id) select 4,role_id from sys_role where role_key='ENTERPRISE_ADMIN'");
        var other = new EnterpriseActor(4, "other.admin", EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 1, EnterpriseActor.WEB);
        assertCode("POLICY_PUBLICATION_BLOCKED", () -> service.publish(other, draft.policyId(), new PublishDraft(command(), "发布", draft.version(), v.validationId(), preview.previewId())));
        jdbc.update("update sys_user set auth_version=auth_version+1 where user_id=1"); assertThrows(EnterpriseException.class, () -> publish(draft, v, preview)); assertEquals(0, count("enterprise_governance_published"));
    }
    @Test void writeFailureRollsBackPublicationPointerEpochOutboxAndCommandTogether() {
        var draft = create(); var validation = validate(draft); var preview = preview(draft, validation); int commands = count("enterprise_command");
        jdbc.execute("create function test_governance_fail_audit() returns trigger language plpgsql as $$ begin if new.action='AI_GOVERNANCE_PUBLISH' then raise exception 'injected'; end if; return new; end $$");
        jdbc.execute("create trigger test_governance_fail_audit before insert on enterprise_audit for each row execute function test_governance_fail_audit()");
        try { assertThrows(DataAccessException.class, () -> publish(draft, validation, preview)); }
        finally { jdbc.execute("drop trigger test_governance_fail_audit on enterprise_audit"); jdbc.execute("drop function test_governance_fail_audit()"); }
        assertEquals(0, count("enterprise_governance_published")); assertNull(service.get(admin, draft.policyId()).currentRevision()); assertEquals("1", new AiControlService(jdbc).epoch()); assertEquals(0, count("enterprise_ai_control_outbox")); assertEquals(commands, count("enterprise_command"));
        assertEquals("1", publish(draft, validation, preview).revision());
    }
    @Test void databaseRejectsUnqualifiedVersionInsertionAndPointerRollback() {
        service = service(new GovernancePublicationGate(List.of(), codec)); var draft = create(); var validation = validate(draft); var preview = preview(draft, validation);
        assertThrows(DataAccessException.class, () -> jdbc.update("""
            insert into enterprise_governance_published(policy_id,revision,draft_version,draft_snapshot,document,digest,validation_id,preview_id,actor_id,auth_version)
            select policy_id,1,draft_version,draft_snapshot,document,document_digest,id,?::uuid,1,1 from enterprise_governance_validation where id=?::uuid
            """, preview.previewId(), validation.validationId()));
        assertThrows(DataAccessException.class, () -> jdbc.update("update enterprise_governance_policy set current_revision=1 where id=?::uuid", draft.policyId()));
    }
    @Test void permissionsAndScopeReferencesCannotExpandExistingAuthority() {
        var draft = create();
        for (var actor : List.of(employee, new EnterpriseActor(1, "fixture.admin", EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, 1, EnterpriseActor.DESKTOP), new EnterpriseActor(1, "fixture.admin", EnterpriseActor.ADMIN, EnterpriseActor.CHANGE_PASSWORD, 1, EnterpriseActor.WEB))) {
            assertThrows(EnterpriseException.class, () -> service.get(actor, draft.policyId())); assertThrows(EnterpriseException.class, () -> service.validate(actor, draft.policyId(), new ValidateDraft(command(), "验证", "1")));
        }
        assertCode("NOT_FOUND", () -> service.create(admin, new CreateDraft(command(), "创建", "不存在的部门", "", new Scope("DEPARTMENT", "99999", List.of("FILE_READ")), content())));
        var scope = new Scope("ENTERPRISE", "1", List.of("MODEL_SEND")); var outside = service.create(admin, new CreateDraft(command(), "创建", "动作越界", "", scope, content()));
        assertTrue(validate(outside).issues().stream().anyMatch(issue -> issue.code().equals("RULE_OUTSIDE_SCOPE")));
    }
    @Test void currentUsesPublishedScopesAndAllApplicablePoliciesNeverTheEditedDraft() {
        var enterprise = create(); var e = validate(enterprise); publish(enterprise, e, preview(enterprise, e));
        var department = service.create(admin, new CreateDraft(command(), "部门规则", "部门规则", "", new Scope("DEPARTMENT", "11", List.of("FILE_READ")), content())); var d = validate(department); publish(department, d, preview(department, d));
        var other = service.create(admin, new CreateDraft(command(), "其他规则", "其他规则", "", new Scope("USER", "3", List.of("FILE_READ")), content())); var o = validate(other); publish(other, o, preview(other, o));
        assertEquals(3, preview(enterprise, validate(enterprise)).affectedUsers());
        assertEquals(1, preview(department, validate(department)).affectedUsers());
        assertEquals(1, preview(other, validate(other)).affectedUsers());
        service.save(admin, department.policyId(), new SaveDraft(command(), "编辑范围", department.version(), "改为其他用户草稿", "", new Scope("USER", "3", List.of("FILE_READ")), content()));
        String session = registerSession(); var current = service.current(employee, session); assertEquals(2, current.targets().size()); assertTrue(current.blockedReasons().isEmpty());
        assertTrue(current.targets().stream().allMatch(target -> target.document() != null)); assertEquals("4", current.policyEpoch()); assertEquals("1", current.authorizationVersion());
        blocked.set(List.of("EXECUTION_ENTRY_NOT_SUPPORTED")); var withdrawn = service.current(employee, session); assertTrue(withdrawn.blockedReasons().contains("EXECUTION_ENTRY_NOT_SUPPORTED")); assertTrue(withdrawn.targets().stream().allMatch(target -> target.document() == null));
    }
    @Test void currentCannotReuseRevokedSessionOrTreatEmptyTargetSetAsLoaded() {
        String session = registerSession(); var empty = service.current(employee, session); assertEquals(List.of("NO_PUBLISHED_POLICY"), empty.blockedReasons());
        jdbc.update("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref=?::uuid", session);
        assertThrows(EnterpriseException.class, () -> service.current(employee, session));
    }
    @Test void staleIsolationCannotCreateGovernanceFacts() {
        assertThrows(DataAccessException.class, () -> store.tx(() -> { jdbc.execute("set transaction isolation level repeatable read"); return create(); }));
        assertEquals(0, count("enterprise_governance_policy"));
    }
    @Test void expiredPreviewCannotBePublishedEvenWithAnOtherwiseCurrentValidation() {
        var draft = create(); var v = validate(draft); var original = preview(draft, v); String expired = command();
        jdbc.update("""
            insert into enterprise_governance_preview(id,policy_id,validation_id,payload,source_digest,control_version,organization_version,actor_id,auth_version,expires_at,created_at)
            select ?::uuid,policy_id,validation_id,jsonb_set(payload,'{previewId}',to_jsonb(?::text)),source_digest,control_version,organization_version,actor_id,auth_version,
                clock_timestamp()-interval '1 second',clock_timestamp()-interval '301 seconds'
            from enterprise_governance_preview where id=?::uuid
            """, expired, expired, original.previewId());
        assertCode("POLICY_PUBLICATION_BLOCKED", () -> service.publish(admin, draft.policyId(), new PublishDraft(command(), "过期预览", draft.version(), v.validationId(), expired)));
        assertEquals(0, count("enterprise_governance_published"));
    }
    @Test void globalCatalogUsesFrozenNamesScopesAndExplicitPublicationLifecycle() {
        var first = service.create(admin, new CreateDraft(command(), "创建", "Vintage%_Name", "旧名称", new Scope("DEPARTMENT", "11", List.of("FILE_READ")), content()));
        var validation = validate(first); var original = publish(first, validation, preview(first, validation));
        assertEquals(1L, service.catalog(admin, null, null, null, "CURRENT", 1, 20).total());
        assertEquals("PUBLISHED", service.catalog(admin, null, null, null, "CURRENT", 1, 20).items().getFirst().status());
        var second = service.save(admin, first.policyId(), new SaveDraft(command(), "新范围", "1", "New Name", "", new Scope("USER", "3", List.of("FILE_READ")), content()));
        assertEquals(2L, service.catalog(admin, null, null, null, "CURRENT", 1, 20).total());
        var v2 = validate(second); publish(second, v2, preview(second, v2));
        var third = service.save(admin, first.policyId(), new SaveDraft(command(), "草稿", "2", "Current Draft", "", scope(), content()));
        var current = service.catalog(admin, null, null, null, "CURRENT", 1, 20);
        assertEquals(2L, current.total()); assertEquals(Set.of("DRAFT", "PUBLISHED"), new HashSet<>(current.items().stream().map(CatalogEntry::status).toList()));
        assertEquals(3L, service.catalog(admin, null, null, null, "ALL", 1, 20).total());
        var old = service.catalog(admin, " vintage%_name ", "DEPARTMENT", "11", "SUPERSEDED", 1, 20);
        assertEquals(1L, old.total()); assertEquals("Vintage%_Name", old.items().getFirst().name());
        assertEquals("1", old.items().getFirst().revision()); assertEquals("1", old.items().getFirst().draftVersion());
        assertEquals(0L, service.catalog(admin, null, "DEPARTMENT", "11", "CURRENT", 1, 20).total());
        assertEquals(1L, service.catalog(admin, null, "USER", "3", "PUBLISHED", 1, 20).total());
        assertEquals(1L, service.catalog(admin, "3", "ENTERPRISE", "1", "DRAFT", 1, 20).total());
        assertEquals(0L, service.catalog(admin, "03", null, null, "ALL", 1, 20).total());
        assertEquals(original, service.publication(admin, first.policyId(), "1"));
        assertEquals(third.version(), service.get(admin, first.policyId()).version());
    }
    @Test void catalogFiltersTheWholeSetBeforeCountAndPagingAndTreatsSearchAsLiteralText() {
        for (int index = 0; index < 43; index++) service.create(admin, new CreateDraft(command(), "创建", index < 2 ? "Old needle " + index : "Other " + index, "", scope(), content()));
        var filtered = service.catalog(admin, "needle", null, null, "CURRENT", 1, 20);
        assertEquals(2L, filtered.total()); assertEquals(2, filtered.items().size());
        var first = service.catalog(admin, null, null, null, "DRAFT", 1, 20);
        var second = service.catalog(admin, null, null, null, "DRAFT", 2, 20);
        var third = service.catalog(admin, null, null, null, "DRAFT", 3, 20);
        var ids = new HashSet<String>();
        for (var page : List.of(first, second, third)) { assertEquals(43L, page.total()); page.items().forEach(row -> assertTrue(ids.add(row.policyId()))); }
        assertEquals(43, ids.size()); assertEquals(3, third.items().size());
        for (String literal : List.of("%", "_", "' or 1=1 --", "9007199254740993"))
            assertEquals(0L, service.catalog(admin, literal, null, null, "ALL", 1, 20).total());
        assertEquals(2L, service.catalog(admin, "needle", null, null, "DRAFT", 2, 20).total());
        assertTrue(service.catalog(admin, "needle", null, null, "DRAFT", 2, 20).items().isEmpty());
    }
    @Test void catalogAndExactPublicationRequireCurrentWebAdministratorAndStrictFilters() {
        var draft = create(); var checked = validate(draft); publish(draft, checked, preview(draft, checked));
        for (String status : List.of("", "unknown", "published", "DRAFT'"))
            assertCode("VALIDATION_ERROR", () -> service.catalog(admin, null, null, null, status, 1, 20));
        assertCode("VALIDATION_ERROR", () -> service.catalog(admin, "x".repeat(101), null, null, "CURRENT", 1, 20));
        assertCode("VALIDATION_ERROR", () -> service.catalog(admin, "x" + (char)0, null, null, "CURRENT", 1, 20));
        assertCode("VALIDATION_ERROR", () -> service.catalog(admin, null, "EVERYONE", null, "CURRENT", 1, 20));
        assertCode("VALIDATION_ERROR", () -> service.catalog(admin, null, null, "11", "CURRENT", 1, 20));
        assertCode("VALIDATION_ERROR", () -> service.catalog(admin, null, "ENTERPRISE", "2", "CURRENT", 1, 20));
        assertCode("VALIDATION_ERROR", () -> service.catalog(admin, null, "USER", "9223372036854775808", "CURRENT", 1, 20));
        assertCode("VALIDATION_ERROR", () -> service.catalog(admin, null, null, null, "CURRENT", 1, 1));
        assertCode("NOT_FOUND", () -> service.publication(admin, draft.policyId(), "9007199254740993"));
        assertCode("NOT_FOUND", () -> service.publication(admin, command(), "1"));
        for (var actor : List.of(employee, new EnterpriseActor(1,"fixture.admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.DESKTOP))) {
            assertThrows(EnterpriseException.class, () -> service.catalog(actor, null, null, null, "ALL", 1, 20));
            assertThrows(EnterpriseException.class, () -> service.publication(actor, draft.policyId(), "1"));
        }
        int commands = count("enterprise_command"), audits = count("enterprise_audit");
        service.catalog(admin, null, null, null, "ALL", 1, 20); service.publication(admin, draft.policyId(), "1");
        assertEquals(commands, count("enterprise_command")); assertEquals(audits, count("enterprise_audit"));
        jdbc.update("update sys_user set auth_version=2 where user_id=1");
        assertThrows(EnterpriseException.class, () -> service.catalog(admin, null, null, null, "ALL", 1, 20));
        assertThrows(EnterpriseException.class, () -> service.publication(admin, draft.policyId(), "1"));
    }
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
