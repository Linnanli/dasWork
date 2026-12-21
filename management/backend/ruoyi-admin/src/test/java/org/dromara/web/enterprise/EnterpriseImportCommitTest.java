package org.dromara.web.enterprise;

import cn.hutool.extra.spring.SpringUtil;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Production preview/commit orchestration with isolated persistence and organization writers. */
@Tag("dev")
class EnterpriseImportCommitTest {
    private final EnterpriseActor admin = new EnterpriseActor(7L, "admin", "ENTERPRISE_ADMIN", "NORMAL", 1L);
    private final Map<String, Object> batch = new LinkedHashMap<>();
    private final Map<Integer, String> rowResults = new TreeMap<>();
    private final List<Map<String, Object>> people = new ArrayList<>();
    private final List<Map<String, Object>> departments = new ArrayList<>();
    private EnterpriseStore store;
    private EnterpriseOrganizationService organization;
    private EnterpriseImportService imports;
    private long nextId = 10;

    @BeforeAll
    static void jsonMapper() {
        var factory = new DefaultListableBeanFactory();
        factory.registerSingleton("jsonMapper", JsonMapper.builder().build());
        new SpringUtil().postProcessBeanFactory(factory);
    }

    @BeforeEach
    void prepare() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        store = mock(EnterpriseStore.class);
        organization = mock(EnterpriseOrganizationService.class);
        when(store.jdbc()).thenReturn(jdbc);
        when(store.lockInstance()).thenReturn(Map.of("organization_version", 1L));
        when(store.user(admin.userId())).thenReturn(Map.of("account_status", "ACTIVE", "role_key", admin.role(), "auth_version", 1L));
        when(store.tx(any())).thenAnswer(call -> ((Supplier<?>) call.getArgument(0)).get());
        doAnswer(call -> ((Supplier<?>) call.getArgument(5)).get()).when(store).command(any(), anyString(), anyString(), anyString(), anyMap(), any());
        when(jdbc.queryForList(anyString(), any(Object[].class))).thenAnswer(call -> {
            String sql = call.getArgument(0);
            if (sql.contains("enterprise_import_batch")) return List.of(new LinkedHashMap<>(batch));
            if (sql.contains("enterprise_import_row")) return rowResults.values().stream().map(value -> Map.of("result", value)).toList();
            throw new AssertionError(sql);
        });
        when(jdbc.queryForList(anyString(), eq(String.class), any(Object[].class))).thenAnswer(call -> {
            Object[] args = (Object[]) call.getRawArguments()[2];
            String row = rowResults.get(((Number) args[1]).intValue());
            return row == null ? List.of() : List.of(row);
        });
        when(jdbc.queryForList(anyString(), eq(Long.class), any(Object[].class))).thenReturn(List.of(1L));
        when(jdbc.queryForObject(anyString(), eq(Boolean.class), any(Object[].class))).thenAnswer(call -> !rowResults.isEmpty());
        when(jdbc.update(anyString(), any(Object[].class))).thenAnswer(call -> {
            String sql = call.getArgument(0);
            Object[] args = (Object[]) call.getRawArguments()[1];
            if (sql.startsWith("insert into enterprise_import_batch")) {
                batch.putAll(Map.of("id", args[0], "kind", args[2], "mode", args[3], "state", args[4],
                    "organization_version", args[6], "preview", args[7], "expires_at", args[8]));
            } else if (sql.startsWith("insert into enterprise_import_row")) {
                rowResults.putIfAbsent(((Number) args[1]).intValue(), (String) args[2]);
            } else if (sql.contains("set state='COMMITTING'")) batch.put("state", "COMMITTING");
            else if (sql.contains("set state='COMMITTED'")) { batch.put("state", "COMMITTED"); batch.put("result", args[0]); }
            else throw new AssertionError(sql);
            return 1;
        });
        departments.add(new HashMap<>(Map.of("dept_id", 1L, "dept_code", "DA", "dept_name", "部门", "parent_id", 0L,
            "status", "0", "del_flag", "0", "version", 1L)));
        when(organization.departmentsSnapshot()).thenAnswer(call -> List.copyOf(departments));
        when(organization.peopleSnapshot()).thenAnswer(call -> List.copyOf(people));
        when(organization.preparePerson(eq(admin), anyMap())).thenAnswer(call -> new EnterpriseOrganizationService.Creation(null, () -> create("PEOPLE", call.getArgument(1))));
        when(organization.prepareDepartment(eq(admin), anyMap())).thenAnswer(call -> new EnterpriseOrganizationService.Creation(null, () -> create("DEPARTMENTS", call.getArgument(1))));
        when(organization.updatePersonInTransaction(eq(admin), anyLong(), anyMap(), anyLong())).thenAnswer(call -> update("PEOPLE", call.getArgument(1), call.getArgument(2), call.getArgument(3)));
        when(organization.updateDepartmentInTransaction(eq(admin), anyLong(), anyMap(), anyLong())).thenAnswer(call -> update("DEPARTMENTS", call.getArgument(1), call.getArgument(2), call.getArgument(3)));
        imports = new EnterpriseImportService(store, organization, 1_048_576, 100, true);
    }

    @ParameterizedTest
    @ValueSource(strings = {"PEOPLE", "DEPARTMENTS"})
    void upsertDoesNotOverwriteObjectsCreatedAfterPreview(String kind) {
        var preview = preview(kind, "UPSERT", List.of(row(kind, "object.new", "导入旧资料")));
        var created = create(kind, input(kind, "object.new", "另一管理员新建"));
        var result = commit(preview);
        assertEquals(Map.of("added", 0, "updated", 0, "moved", 0, "errors", 1), result.get("counts"));
        assertEquals("OBJECT_EXISTS", maps(maps(result.get("rows")).getFirst().get("errors")).getFirst().get("code"));
        assertEquals("另一管理员新建", target(kind, Long.parseLong((String) created.get("id"))).get("PEOPLE".equals(kind) ? "nick_name" : "dept_name"));
        verify(organization, never()).updatePersonInTransaction(any(), anyLong(), anyMap(), anyLong());
        verify(organization, never()).updateDepartmentInTransaction(any(), anyLong(), anyMap(), anyLong());
    }

    @ParameterizedTest
    @ValueSource(strings = {"PEOPLE", "DEPARTMENTS"})
    void upsertKeepsDuplicateFileErrorsForNewObjects(String kind) {
        String second = "PEOPLE".equals(kind) ? "OBJECT.DUPE" : "object.dupe";
        var preview = preview(kind, "UPSERT", List.of(row(kind, "object.dupe", "第一行"), row(kind, second, "第二行")));
        assertEquals(1, map(preview.get("counts")).get("errors"));
        var result = commit(preview);
        assertEquals(Map.of("added", 1, "updated", 0, "moved", 0, "errors", 1), result.get("counts"));
        var failed = maps(result.get("rows")).getLast();
        assertEquals("FAILED", failed.get("state"));
        assertTrue(maps(failed.get("errors")).stream().anyMatch(error -> ("PEOPLE".equals(kind) ? "DUPLICATE_LOGIN" : "DUPLICATE_DEPARTMENT_CODE").equals(error.get("code"))));
        assertEquals("第一行", target(kind, 10L).get("PEOPLE".equals(kind) ? "nick_name" : "dept_name"));
    }

    @Test
    void existingUpsertStillUsesPreviewVersion() {
        create("PEOPLE", input("PEOPLE", "object.old", "原资料"));
        var preview = preview("PEOPLE", "UPSERT", List.of(row("PEOPLE", "object.old", "旧草稿")));
        update("PEOPLE", 10L, input("PEOPLE", "object.old", "并发修改"), 1L);
        var result = commit(preview);
        assertEquals("VERSION_CONFLICT", maps(maps(result.get("rows")).getFirst().get("errors")).getFirst().get("code"));
        assertEquals("并发修改", people.getFirst().get("nick_name"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"PEOPLE", "DEPARTMENTS"})
    void duplicateUpdatesKeepFileErrorInsteadOfOverwritingAgain(String kind) {
        create(kind, input(kind, "object.dupe", "原资料"));
        var preview = preview(kind, "UPSERT", List.of(row(kind, "object.dupe", "第一行"), row(kind, "object.dupe", "第二行")));
        var result = commit(preview);
        assertEquals(Map.of("added", 0, "updated", 1, "moved", 0, "errors", 1), result.get("counts"));
        assertEquals("PEOPLE".equals(kind) ? "DUPLICATE_LOGIN" : "DUPLICATE_DEPARTMENT_CODE", maps(maps(result.get("rows")).getLast().get("errors")).getFirst().get("code"));
        assertEquals("第一行", target(kind, 10L).get("PEOPLE".equals(kind) ? "nick_name" : "dept_name"));
    }

    @Test
    void claimedBatchCanResumeAfterExpiryEvenBeforeAnyRowCommits() {
        var preview = preview("PEOPLE", "ADD", List.of(row("PEOPLE", "object.new", "新增")));
        doThrow(new EnterpriseException("SERVICE_UNAVAILABLE", 503, "首行开始前中断")).when(store).command(any(), anyString(), anyString(), anyString(), anyMap(), any());
        assertThrows(EnterpriseException.class, () -> commit(preview));
        expire();
        var view = imports.get(admin, (String) preview.get("batchId"));
        assertEquals("COMMITTING", view.get("state")); assertEquals(0, map(view.get("progress")).get("processedRows"));
        doAnswer(call -> ((Supplier<?>) call.getArgument(5)).get()).when(store).command(any(), anyString(), anyString(), anyString(), anyMap(), any());
        assertEquals(1, map(commit(preview).get("counts")).get("added"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"COMMAND_VERIFICATION_UNAVAILABLE", "COMMAND_CONFLICT"})
    void commandVerificationFailureStopsImportWithoutRecordingAFailedRow(String code) {
        var preview = preview("PEOPLE", "ADD", List.of(row("PEOPLE", "first.new", "第一行"), row("PEOPLE", "second.new", "第二行")));
        doThrow(new EnterpriseException(code, code.equals("COMMAND_CONFLICT") ? 409 : 503, "命令核对失败"))
            .when(store).command(any(), anyString(), anyString(), anyString(), anyMap(), any());
        var failure = assertThrows(EnterpriseException.class, () -> commit(preview));
        assertEquals(code, failure.code());
        assertTrue(rowResults.isEmpty());
        assertEquals("COMMITTING", batch.get("state"));
        verify(store, times(1)).command(any(), anyString(), anyString(), anyString(), anyMap(), any());
    }

    @Test
    void interruptedBatchReportsProgressAndResumesAfterExpiry() {
        var preview = interruptAfterFirstRow();
        expire();
        var view = imports.get(admin, (String) preview.get("batchId"));
        assertEquals("COMMITTING", view.get("state"));
        var progress = map(view.get("progress"));
        assertEquals(1, progress.get("processedRows")); assertEquals(2, progress.get("totalRows"));
        assertEquals("SAVED", maps(view.get("rows")).getFirst().get("state"));
        assertFalse(maps(view.get("rows")).getLast().containsKey("state"));
        assertEquals("delivery-10", maps(progress.get("items")).getFirst().get("deliveryId"));
        when(organization.preparePerson(eq(admin), anyMap())).thenAnswer(call -> new EnterpriseOrganizationService.Creation(null, () -> create("PEOPLE", call.getArgument(1))));
        var result = commit(preview);
        assertEquals(Map.of("added", 2, "updated", 0, "moved", 0, "errors", 0), result.get("counts"));
        assertEquals(2, people.size());
        assertEquals(result, imports.get(admin, (String) preview.get("batchId")).get("result"));
        assertEquals(result, commit(preview));
        assertEquals(2, people.size());
    }

    @Test
    void oldPartialBatchWithoutCommittingStateCanAlsoResume() {
        var preview = interruptAfterFirstRow();
        batch.put("state", "VALIDATED"); expire();
        assertEquals("COMMITTING", imports.get(admin, (String) preview.get("batchId")).get("state"));
        when(organization.preparePerson(eq(admin), anyMap())).thenAnswer(call -> new EnterpriseOrganizationService.Creation(null, () -> create("PEOPLE", call.getArgument(1))));
        assertEquals(2, map(commit(preview).get("counts")).get("added"));
    }

    @Test
    void expiredUnstartedBatchCannotStart() {
        var preview = preview("PEOPLE", "ADD", List.of(row("PEOPLE", "object.new", "新增")));
        expire();
        assertEquals("EXPIRED", imports.get(admin, (String) preview.get("batchId")).get("state"));
        assertEquals("IMPORT_PREVIEW_EXPIRED", assertThrows(EnterpriseException.class, () -> commit(preview)).code());
        verify(store, never()).reserveCommand(any(), anyString(), anyString(), anyString(), anyMap());
        assertEquals("VALIDATED", batch.get("state")); assertTrue(people.isEmpty());
    }

    @Test
    void failedCommandClaimCannotMarkBatchStarted() {
        var preview = preview("PEOPLE", "ADD", List.of(row("PEOPLE", "object.new", "新增")));
        doThrow(new EnterpriseException("COMMAND_CONFLICT", 409, "编号冲突")).when(store).reserveCommand(any(), anyString(), anyString(), anyString(), anyMap());
        assertEquals("COMMAND_CONFLICT", assertThrows(EnterpriseException.class, () -> commit(preview)).code());
        assertEquals("VALIDATED", batch.get("state")); assertTrue(rowResults.isEmpty());
    }

    @Test
    void resumeAndProgressStillRequireCurrentActor() {
        var preview = interruptAfterFirstRow(); expire();
        doThrow(new EnterpriseException("AUTH_REVOKED", 401, "会话撤销")).when(store).requireCurrentActor(admin);
        assertEquals("AUTH_REVOKED", assertThrows(EnterpriseException.class, () -> imports.get(admin, (String) preview.get("batchId"))).code());
        assertEquals("AUTH_REVOKED", assertThrows(EnterpriseException.class, () -> commit(preview)).code());
        assertEquals(1, people.size());
    }

    private Map<String, Object> interruptAfterFirstRow() {
        var preview = preview("PEOPLE", "ADD", List.of(row("PEOPLE", "object.first", "第一行"), row("PEOPLE", "object.second", "第二行")));
        when(organization.preparePerson(eq(admin), argThat(value -> value != null && "object.second".equals(value.get("login")))))
            .thenThrow(new EnterpriseException("SERVICE_UNAVAILABLE", 503, "模拟提交中断"));
        assertEquals("SERVICE_UNAVAILABLE", assertThrows(EnterpriseException.class, () -> commit(preview)).code());
        assertEquals("COMMITTING", batch.get("state")); assertEquals(1, rowResults.size());
        return preview;
    }

    private Map<String, Object> preview(String kind, String mode, List<List<String>> rows) {
        byte[] workbook = EnterpriseImportService.workbook(kind, rows);
        return imports.preview(admin, new MockMultipartFile("file", "import.xlsx", "application/octet-stream", workbook), kind, mode);
    }

    private Map<String, Object> commit(Map<String, Object> preview) {
        return imports.commit(admin, (String) preview.get("batchId"), Map.of("commandId", "import-test-command", "expectedVersion", preview.get("version"), "reason", "测试导入"));
    }

    private void expire() { batch.put("expires_at", Instant.now().minusSeconds(1)); }
    private static List<String> row(String kind, String key, String name) { return "PEOPLE".equals(kind) ? List.of(key, name, "DA") : List.of(key, name, ""); }
    private static Map<String, Object> input(String kind, String key, String name) { return Map.of("PEOPLE".equals(kind) ? "login" : "code", key, "name", name, "jobNumber", "", "email", ""); }
    private Map<String, Object> target(String kind, long id) { return ("PEOPLE".equals(kind) ? people : departments).stream().filter(value -> Long.valueOf(id).equals(value.get("PEOPLE".equals(kind) ? "user_id" : "dept_id"))).findFirst().orElseThrow(); }

    private Map<String, Object> create(String kind, Map<String, Object> values) {
        long id = nextId++;
        var row = new HashMap<String, Object>(Map.of("version", 1L, "del_flag", "0"));
        if ("PEOPLE".equals(kind)) {
            row.putAll(Map.of("user_id", id, "user_name", values.get("login"), "nick_name", values.get("name"), "dept_id", 1L, "job_number", "", "email", ""));
            people.add(row);
            return Map.of("id", String.valueOf(id), "login", values.get("login"), "deliveryId", "delivery-" + id, "expiresAt", Instant.now().plusSeconds(3600).toString());
        }
        row.putAll(Map.of("dept_id", id, "dept_code", values.get("code"), "dept_name", values.get("name"), "parent_id", 0L, "status", "0"));
        departments.add(row); return Map.of("id", String.valueOf(id), "code", values.get("code"));
    }

    private Map<String, Object> update(String kind, long id, Map<String, Object> values, long expectedVersion) {
        var row = target(kind, id);
        if (((Number) row.get("version")).longValue() != expectedVersion) throw new EnterpriseException("VERSION_CONFLICT", 409, "版本变化");
        row.put("PEOPLE".equals(kind) ? "nick_name" : "dept_name", values.get("name")); row.put("version", expectedVersion + 1);
        return Map.of("id", String.valueOf(id));
    }

    @SuppressWarnings("unchecked") private static Map<String, Object> map(Object value) { return (Map<String, Object>) value; }
    @SuppressWarnings("unchecked") private static List<Map<String, Object>> maps(Object value) { return (List<Map<String, Object>>) value; }
}
