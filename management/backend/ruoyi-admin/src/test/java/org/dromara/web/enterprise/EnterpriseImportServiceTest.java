package org.dromara.web.enterprise;

import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/** Actual OOXML fixtures; no production import route is replaced by mocked rows. */
@Tag("dev")
class EnterpriseImportServiceTest {
    @Test
    void realDepartmentFixtureCanValidateAndCycleIsReportedOnEveryAffectedRow() throws Exception {
        var valid = fixture("departments-valid.xlsx", "DEPARTMENTS");
        var rows = EnterpriseImportService.validate(valid, "DEPARTMENTS", "ADD", List.of(), List.of());
        assertEquals(0, EnterpriseImportService.counts(rows).get("errors"));
        assertEquals(2, EnterpriseImportService.counts(rows).get("added"));
        var cycle = EnterpriseImportService.validate(fixture("departments-cycle.xlsx", "DEPARTMENTS"), "DEPARTMENTS", "ADD", List.of(), List.of());
        assertEquals(2, EnterpriseImportService.counts(cycle).get("errors"));
        assertTrue(codes(cycle.getFirst()).contains("DEPARTMENT_CYCLE"));
        assertTrue(codes(cycle.getLast()).contains("DEPARTMENT_CYCLE"));
    }

    @Test
    void realPeopleFixturesPreserveZerosAndRejectDuplicateAndMissingDepartments() throws Exception {
        var valid = EnterpriseImportService.validate(fixture("people-valid.xlsx", "PEOPLE"), "PEOPLE", "ADD", departments(), List.of());
        assertEquals(0, EnterpriseImportService.counts(valid).get("errors"));
        assertEquals("0001", after(valid.getFirst()).get("login"));
        assertEquals("00123", after(valid.getFirst()).get("jobNumber"));
        var duplicate = EnterpriseImportService.validate(fixture("people-duplicate.xlsx", "PEOPLE"), "PEOPLE", "ADD", departments(), List.of());
        assertTrue(codes(duplicate.getLast()).contains("DUPLICATE_LOGIN"));
        var missing = EnterpriseImportService.validate(fixture("people-missing-department.xlsx", "PEOPLE"), "PEOPLE", "ADD", departments(), List.of());
        assertTrue(codes(missing.getFirst()).contains("UNKNOWN_DEPARTMENT"));
    }

    @Test
    void blankOptionalUpdateRetainsValuesAndDoesNotExposeOrUpdateAccountState() {
        var person = person("employee1", "00123", "old@example.test");
        var rows = validatePeople(List.of(List.of("EMPLOYEE1", "新姓名", "DA", "", "")), "UPDATE", List.of(person));
        assertEquals(0, EnterpriseImportService.counts(rows).get("errors"));
        assertEquals("employee1", after(rows.getFirst()).get("login"));
        assertEquals("00123", after(rows.getFirst()).get("jobNumber"));
        assertEquals("old@example.test", after(rows.getFirst()).get("email"));
        assertFalse(after(rows.getFirst()).containsKey("role"));
        assertFalse(after(rows.getFirst()).containsKey("state"));
        assertFalse(after(rows.getFirst()).containsKey("password"));
    }

    @Test
    void fullBatchChecksJobNumberUniquenessAndDeletedLoginCannotBeReused() {
        var first = person("employee1", "00123", "");
        first.put("del_flag", "2");
        var rows = validatePeople(List.of(List.of("employee1", "甲", "DA", "", ""),
            List.of("employee2", "乙", "DA", "00123", ""), List.of("employee3", "丙", "DA", "00123", "")), "ADD", List.of(first));
        assertTrue(codes(rows.getFirst()).contains("OBJECT_EXISTS"));
        assertTrue(codes(rows.get(1)).contains("DUPLICATE_JOB_NUMBER"));
        assertTrue(codes(rows.get(2)).contains("DUPLICATE_JOB_NUMBER"));
    }

    @Test
    void numericIdentifiersAndFormulaCellsAreRejectedInsteadOfLosingMeaning() throws Exception {
        byte[] original = EnterpriseImportService.workbook("PEOPLE", List.of(List.of("0001", "测试", "DA", "00123", "")));
        try (var workbook = new XSSFWorkbook(new ByteArrayInputStream(original)); var out = new ByteArrayOutputStream()) {
            var row = workbook.getSheetAt(0).getRow(1);
            row.getCell(0).setCellType(CellType.NUMERIC);
            row.getCell(0).setCellValue(1);
            row.getCell(3).setCellFormula("1+1");
            workbook.write(out);
            var parsed = EnterpriseImportService.parseWorkbook(out.toByteArray(), "PEOPLE", 100);
            assertTrue(codes(parsed.getFirst()).contains("TEXT_CELL_REQUIRED"));
            assertTrue(codes(parsed.getFirst()).contains("FORMULA_NOT_ALLOWED"));
        }
    }

    @Test
    void extraColumnsOtherSheetsAndLimitsAreRejected() throws Exception {
        byte[] extra = EnterpriseImportService.workbook("PEOPLE", List.of(List.of("0001", "测试", "DA", "", "")));
        try (var workbook = new XSSFWorkbook(new ByteArrayInputStream(extra)); var out = new ByteArrayOutputStream()) {
            workbook.getSheetAt(0).getRow(0).createCell(5).setCellValue("password");
            workbook.write(out);
            assertEquals("IMPORT_COLUMNS", assertThrows(EnterpriseException.class,
                () -> EnterpriseImportService.parseWorkbook(out.toByteArray(), "PEOPLE", 100)).code());
        }
        byte[] twoRows = EnterpriseImportService.workbook("PEOPLE", List.of(List.of("0001", "测试", "DA", "", ""), List.of("0002", "测试2", "DA", "", "")));
        assertEquals("IMPORT_ROW_LIMIT", assertThrows(EnterpriseException.class,
            () -> EnterpriseImportService.parseWorkbook(twoRows, "PEOPLE", 1)).code());
        assertEquals("IMPORT_SHEET", assertThrows(EnterpriseException.class,
            () -> EnterpriseImportService.parseWorkbook(extra, "DEPARTMENTS", 100)).code());
        assertEquals("IMPORT_FORMAT", assertThrows(EnterpriseException.class,
            () -> EnterpriseImportService.parseWorkbook("login,name".getBytes(), "PEOPLE", 100)).code());
    }

    @Test
    void hiddenSecondSheetIsRejectedAndBlankRowsKeepSourceRowNumbers() throws Exception {
        byte[] source = EnterpriseImportService.workbook("PEOPLE", List.of(List.of("zero.first", "首行", "DA", "0001", "")));
        try (var workbook = new XSSFWorkbook(new ByteArrayInputStream(source)); var out = new ByteArrayOutputStream()) {
            workbook.createSheet("hidden"); workbook.setSheetHidden(1, true); workbook.write(out);
            assertEquals("IMPORT_SHEET", assertThrows(EnterpriseException.class,
                () -> EnterpriseImportService.parseWorkbook(out.toByteArray(), "PEOPLE", 100)).code());
        }
        try (var workbook = new XSSFWorkbook(new ByteArrayInputStream(source)); var out = new ByteArrayOutputStream()) {
            var row = workbook.getSheetAt(0).createRow(4);
            String[] values = {"zero.later", "后行", "DA", "0002", ""};
            for (int column = 0; column < values.length; column++) row.createCell(column).setCellValue(values[column]);
            workbook.write(out);
            var parsed = EnterpriseImportService.parseWorkbook(out.toByteArray(), "PEOPLE", 100);
            assertEquals(List.of(2, 5), parsed.stream().map(value -> value.get("rowNumber")).toList());
            assertEquals("0002", after(EnterpriseImportService.validate(parsed, "PEOPLE", "ADD", departments(), List.of()).getLast()).get("jobNumber"));
        }
    }

    @Test
    void departmentUpdateRetainsBlankParentAndRejectsMoveBelowExistingDescendant() {
        var existing = new ArrayList<>(departments());
        var child = new HashMap<>(existing.getFirst());
        child.put("dept_id", 2L); child.put("dept_code", "DA1"); child.put("dept_name", "子部门"); child.put("parent_id", 1L);
        existing.add(child);
        var emptyParent = EnterpriseImportService.parseWorkbook(EnterpriseImportService.workbook("DEPARTMENTS", List.of(List.of("DA1", "子部门改名", ""))), "DEPARTMENTS", 100);
        var rows = EnterpriseImportService.validate(emptyParent, "DEPARTMENTS", "UPDATE", existing, List.of());
        assertEquals("DA", after(rows.getFirst()).get("parentCode"));
        assertEquals(0, EnterpriseImportService.counts(rows).get("errors"));
        var move = EnterpriseImportService.parseWorkbook(EnterpriseImportService.workbook("DEPARTMENTS", List.of(List.of("DA", "父部门", "DA1"))), "DEPARTMENTS", 100);
        assertTrue(codes(EnterpriseImportService.validate(move, "DEPARTMENTS", "UPDATE", existing, List.of()).getFirst()).contains("DEPARTMENT_CYCLE"));
    }

    @Test
    void disabledAncestorsPreventNewAssignmentButExistingMainDepartmentCanBeRetained() {
        var disabled = new HashMap<>(departments().getFirst());
        disabled.put("status", "1");
        var child = new HashMap<>(departments().getFirst());
        child.put("dept_id", 2L); child.put("dept_code", "DA1"); child.put("parent_id", 1L);
        var source = EnterpriseImportService.parseWorkbook(EnterpriseImportService.workbook("PEOPLE",
            List.of(List.of("employee1", "甲", "DA1", "", ""))), "PEOPLE", 100);
        var add = EnterpriseImportService.validate(source, "PEOPLE", "ADD", List.of(disabled, child), List.of());
        assertTrue(codes(add.getFirst()).contains("UNKNOWN_DEPARTMENT"));
        var existing = person("employee1", "00123", "");
        existing.put("dept_id", 2L);
        var update = EnterpriseImportService.validate(source, "PEOPLE", "UPDATE", List.of(disabled, child), List.of(existing));
        assertEquals(0, EnterpriseImportService.counts(update).get("errors"));
    }

    @Test
    void verifiedCapacityParsesOneHundredRealRowsAndRejectsTheNextRow() {
        List<List<String>> source = new ArrayList<>();
        for (int row = 0; row < 100; row++) source.add(List.of("capacity" + row, "容量验证" + row, "DA", "job" + row, ""));
        byte[] bytes = EnterpriseImportService.workbook("PEOPLE", source);
        assertTrue(bytes.length < 1_048_576);
        var parsed = EnterpriseImportService.parseWorkbook(bytes, "PEOPLE", 100);
        assertEquals(100, parsed.size());
        assertEquals(0, EnterpriseImportService.counts(EnterpriseImportService.validate(parsed, "PEOPLE", "ADD", departments(), List.of())).get("errors"));
        source.add(List.of("capacity100", "超限", "DA", "job100", ""));
        byte[] tooMany = EnterpriseImportService.workbook("PEOPLE", source);
        assertEquals("IMPORT_ROW_LIMIT", assertThrows(EnterpriseException.class,
            () -> EnterpriseImportService.parseWorkbook(tooMany, "PEOPLE", 100)).code());
    }

    @Test
    void unverifiedCapacityBlocksUploadsAndByteLimitIsInclusive() {
        var actor = new EnterpriseActor(1L, "admin", "ENTERPRISE_ADMIN", "NORMAL", 1L);
        var unverified = new EnterpriseImportService(null, null, 1_048_576, 100, false);
        var oneByte = new MockMultipartFile("file", "people.xlsx", "application/octet-stream", new byte[] {1});
        assertEquals("IMPORT_CAPACITY_UNAVAILABLE", assertThrows(EnterpriseException.class,
            () -> unverified.preview(actor, oneByte, "PEOPLE", "ADD")).code());
        var configured = new EnterpriseImportService(null, null, 1_048_576, 100, true);
        var larger = new MockMultipartFile("file", "people.xlsx", "application/octet-stream", new byte[1_048_577]);
        assertEquals("IMPORT_SIZE_LIMIT", assertThrows(EnterpriseException.class,
            () -> configured.preview(actor, larger, "PEOPLE", "ADD")).code());
        var atLimit = new MockMultipartFile("file", "people.xlsx", "application/octet-stream", new byte[1_048_576]);
        // An exact-limit malformed file reaches format validation; the bytes bound does not truncate or reject it.
        assertEquals("IMPORT_FORMAT", assertThrows(EnterpriseException.class,
            () -> configured.preview(actor, atLimit, "PEOPLE", "ADD")).code());
    }

    @Test
    void templateWriterKeepsChineseHeadersAndLongIdentifiersAsText() throws Exception {
        byte[] bytes = EnterpriseImportService.writeWorkbook("人员", List.of("用户编号", "用户名称"),
            List.of(List.of("1761000000000000100", "0001")));
        try (var workbook = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
            var sheet = workbook.getSheetAt(0);
            assertEquals("用户编号", sheet.getRow(0).getCell(0).getStringCellValue());
            assertEquals(CellType.STRING, sheet.getRow(1).getCell(0).getCellType());
            assertEquals("1761000000000000100", sheet.getRow(1).getCell(0).getStringCellValue());
            assertEquals("0001", sheet.getRow(1).getCell(1).getStringCellValue());
            assertTrue(sheet.getPaneInformation().isFreezePane());
        }
    }

    private static List<Map<String, Object>> fixture(String name, String kind) throws Exception {
        Path fixtures = Path.of("management", "testing", "fixtures", "import");
        Path dir = Path.of(System.getProperty("user.dir")).toAbsolutePath();
        while (dir != null && !Files.isDirectory(dir.resolve(fixtures))) {
            dir = dir.getParent();
        }
        assertNotNull(dir, "无法定位仓库固定 XLSX 文件");
        return EnterpriseImportService.parseWorkbook(Files.readAllBytes(dir.resolve(fixtures).resolve(name)), kind, 100);
    }

    private static List<Map<String, Object>> departments() {
        return List.of(new HashMap<>(Map.of("dept_id", 1L, "dept_code", "DA", "dept_name", "产品部", "parent_id", 0L,
            "status", "0", "del_flag", "0", "version", 1L)));
    }

    private static Map<String, Object> person(String login, String job, String email) {
        return new HashMap<>(Map.of("user_id", 10L, "user_name", login, "nick_name", "原姓名", "dept_id", 1L,
            "job_number", job, "email", email, "del_flag", "0", "version", 1L, "account_status", "DISABLED", "role", "EMPLOYEE"));
    }

    private static List<Map<String, Object>> validatePeople(List<List<String>> values, String mode, List<Map<String, Object>> people) {
        return EnterpriseImportService.validate(EnterpriseImportService.parseWorkbook(EnterpriseImportService.workbook("PEOPLE", values), "PEOPLE", 100),
            "PEOPLE", mode, departments(), people);
    }

    @SuppressWarnings("unchecked") private static Map<String, Object> after(Map<String, Object> row) { return (Map<String, Object>) row.get("after"); }
    @SuppressWarnings("unchecked") private static List<String> codes(Map<String, Object> row) {
        return ((List<Map<String, Object>>) row.get("errors")).stream().map(error -> (String) error.get("code")).toList();
    }
}
