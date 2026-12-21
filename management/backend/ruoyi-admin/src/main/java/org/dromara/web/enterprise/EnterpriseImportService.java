package org.dromara.web.enterprise;

import org.apache.poi.ss.usermodel.*;
import org.apache.fesod.sheet.write.handler.SheetWriteHandler;
import org.apache.fesod.sheet.write.metadata.holder.WriteSheetHolder;
import org.apache.fesod.sheet.write.metadata.holder.WriteWorkbookHolder;
import org.dromara.common.excel.utils.ExcelBuilder;
import org.dromara.common.json.utils.JsonUtils;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.FilterInputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.regex.Pattern;
import org.apache.commons.compress.archivers.zip.ZipArchiveInputStream;
import javax.xml.XMLConstants;
import javax.xml.parsers.SAXParserFactory;
import org.xml.sax.Attributes;
import org.xml.sax.helpers.DefaultHandler;

/** Optional preview followed by independent row transactions, matching template partial-success imports. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class EnterpriseImportService {
    private static final List<String> DEPARTMENT_FIELDS = List.of("code", "name", "parentCode");
    private static final List<String> PEOPLE_FIELDS = List.of("login", "name", "departmentCode", "jobNumber", "email", "phoneNumber", "gender", "remark");
    private static final Pattern CODE = Pattern.compile("[A-Za-z0-9._-]{1,64}");
    private static final Pattern LOGIN = Pattern.compile("[A-Za-z0-9._-]{4,64}");
    private static final Pattern EMAIL = Pattern.compile("[^\\s@]+@[^\\s@]+\\.[^\\s@]+");
    private final EnterpriseStore store;
    private final EnterpriseOrganizationService organization;
    private final long maxBytes;
    private final int maxRows;
    private final boolean validatedCapacity;

    public EnterpriseImportService(EnterpriseStore store, EnterpriseOrganizationService organization,
                                   @Value("${enterprise.import.max-bytes:0}") long maxBytes,
                                   @Value("${enterprise.import.max-rows:0}") int maxRows,
                                   @Value("${enterprise.import.validated:false}") boolean validatedCapacity) {
        this.store = store;
        this.organization = organization;
        this.maxBytes = maxBytes;
        this.maxRows = maxRows;
        this.validatedCapacity = validatedCapacity;
    }

    public Map<String, Object> capacity(EnterpriseActor actor) {
        actor.requireEnterpriseAdmin();
        return Map.of("configured", maxBytes > 0 && maxRows > 0, "validated", validatedCapacity,
            "maxBytes", maxBytes, "maxRows", maxRows);
    }

    public byte[] template(EnterpriseActor actor, String kind) {
        actor.requireEnterpriseAdmin();
        return workbook(kind, List.of());
    }

    public Map<String, Object> preview(EnterpriseActor actor, MultipartFile file, String kind, String mode) {
        actor.requireEnterpriseAdmin();
        requireKind(kind);
        requireMode(mode);
        if (maxBytes <= 0 || maxRows <= 0 || !validatedCapacity) {
            throw error("IMPORT_CAPACITY_UNAVAILABLE", 503, "导入容量尚未配置并完成验证，暂不能上传");
        }
        if (file == null || file.isEmpty() || file.getSize() > maxBytes) {
            throw error("IMPORT_SIZE_LIMIT", 413, "文件为空或超过公布的导入字节数上限");
        }
        String filename = Objects.toString(file.getOriginalFilename(), "");
        if (!filename.toLowerCase(Locale.ROOT).endsWith(".xlsx")) {
            throw error("IMPORT_FORMAT", 400, "仅接受 .xlsx 文件");
        }
        final byte[] bytes;
        try { bytes = file.getBytes(); }
        catch (IOException failure) { throw error("IMPORT_FORMAT", 400, "无法读取上传文件"); }
        if (bytes.length > maxBytes) throw error("IMPORT_SIZE_LIMIT", 413, "文件超过导入字节数上限");
        List<Map<String, Object>> parsed = parseWorkbook(bytes, kind, maxRows);
        return store.tx(() -> {
            Map<String, Object> instance = store.lockInstance();
            requireCurrentAdmin(actor);
            long version = EnterpriseStore.number(instance.get("organization_version"));
            List<Map<String, Object>> rows = validate(parsed, kind, mode,
                organization.departmentsSnapshot(), organization.peopleSnapshot());
            Map<String, Object> counts = counts(rows);
            String id = UUID.randomUUID().toString();
            Instant expiresAt = Instant.now().plus(30, ChronoUnit.MINUTES);
            Map<String, Object> view = new LinkedHashMap<>();
            view.put("batchId", id);
            view.put("kind", kind);
            view.put("mode", mode);
            view.put("state", ((Number) counts.get("errors")).intValue() == 0 ? "VALIDATED" : "INVALID");
            view.put("version", version);
            view.put("counts", counts);
            for (int index = 0; index < rows.size(); index++) {
                rows.get(index).put("values", parsed.get(index).get("values"));
                rows.get(index).put("parseErrors", parsed.get(index).get("errors"));
            }
            view.put("rows", rows);
            view.put("expiresAt", expiresAt.toString());
            store.jdbc().update("""
                insert into enterprise_import_batch(id,actor_id,kind,mode,state,file_hash,organization_version,preview,created_at,expires_at)
                values (?,?,?,?,?,?,?,?::jsonb,now(),?)
                """, id, actor.userId(), kind, mode, view.get("state"), digest(bytes), version,
                JsonUtils.toJsonString(view), Timestamp.from(expiresAt));
            return view;
        });
    }

    public Map<String, Object> get(EnterpriseActor actor, String batchId) {
        actor.requireEnterpriseAdmin();
        return store.tx(() -> {
            store.lockInstance(); store.requireCurrentActor(actor);
            return batchView(batch(batchId));
        });
    }

    public Map<String, Object> commit(EnterpriseActor actor, String batchId, Map<String, Object> input) {
        actor.requireEnterpriseAdmin();
        String reason = EnterpriseStore.requireReason(string(input.get("reason")));
        String commandId = string(input.get("commandId"));
        EnterpriseStore.requireCommandId(commandId);
        long expectedVersion = number(input.get("expectedVersion"), "请携带读取时的预览版本");
        Map<String, Object> batch = store.tx(() -> {
            store.lockInstance(); store.requireCurrentActor(actor);
            Map<String, Object> current = batch(batchId);
            if (!"COMMITTED".equals(current.get("state"))) {
                boolean started = "COMMITTING".equals(current.get("state")) || Boolean.TRUE.equals(store.jdbc().queryForObject(
                    "select exists(select 1 from enterprise_import_row where batch_id=?)", Boolean.class, batchId));
                if (!started && !EnterpriseStore.instant(current.get("expires_at")).isAfter(Instant.now())) throw error("IMPORT_PREVIEW_EXPIRED", 409, "导入预览已过期，请重新上传");
                if (expectedVersion != EnterpriseStore.number(current.get("organization_version"))) throw error("VERSION_CONFLICT", 409, "预览版本不匹配，请重新读取");
                if (maps(EnterpriseStore.jsonMap(current.get("preview")).get("rows")).stream().anyMatch(row -> !row.containsKey("values")
                    || !row.containsKey("parseErrors") || !Set.of("ADD", "UPDATE").contains(string(row.get("action"))))) {
                    throw error("IMPORT_PREVIEW_EXPIRED", 409, "旧版本预览缺少逐行保存信息，请重新上传");
                }
            }
            store.reserveCommand(actor, commandId, "IMPORT_COMMIT", batchId, input);
            if (!"COMMITTED".equals(current.get("state"))) {
                // Persist the start with the command claim, before any independent row can commit.
                store.jdbc().update("update enterprise_import_batch set state='COMMITTING' where id=?", batchId);
                current.put("state", "COMMITTING");
            }
            return current;
        });
        Map<String, Object> preview = EnterpriseStore.jsonMap(batch.get("preview"));
        if (!"COMMITTED".equals(batch.get("state"))) {
            var submission = organization.gatewaySubmission(actor, commandId);
            // Preserve file order: referenced parent departments must have been saved before their child row.
            for (Map<String, Object> row : maps(preview.get("rows"))) {
                int rowNumber = ((Number) row.get("rowNumber")).intValue();
                if (savedRow(batchId, rowNumber) != null) continue;
                if (!row.containsKey("values")) throw error("IMPORT_PREVIEW_EXPIRED", 409, "旧版本预览不能用于逐行导入，请重新上传");
                Map<String, Object> rowInput = Map.of("kind", batch.get("kind"), "mode", batch.get("mode"), "values", row.get("values"),
                    "parseErrors", row.get("parseErrors"), "before", row.get("before"), "reason", reason);
                try {
                    String kind = string(batch.get("kind"));
                    String mode = string(row.get("action"));
                    EnterpriseOrganizationService.Creation pending;
                    if ("ADD".equals(mode)) {
                        pending = store.tx(() -> {
                            store.lockInstance();
                            store.requireCurrentActor(actor);
                            if (savedRow(batchId, rowNumber) != null) return null;
                            var validated = validatedRow(batchId, rowNumber, row, kind);
                            if (validated == null) return null;
                            var after = new LinkedHashMap<>(map(validated.get("after")));
                            after.put("reason", reason);
                            if ("DEPARTMENTS".equals(kind)) {
                                after.put("parentId", departmentId(string(after.get("parentCode")), true));
                                return organization.prepareDepartment(actor, after);
                            }
                            after.put("departmentId", departmentId(string(after.get("departmentCode")), false));
                            return organization.preparePerson(actor, after);
                        });
                        if (pending == null) continue;
                        organization.synchronize(actor, pending);
                    } else {
                        pending = null;
                    }
                    store.command(actor, batchId + ":row:" + rowNumber, "IMPORT_ROW", batchId + ":" + rowNumber, rowInput, () -> {
                        Map<String, Object> prior = savedRow(batchId, rowNumber);
                        if (prior != null) return prior;
                        if (pending != null) {
                            return saveSuccess(batchId, rowNumber, row, pending.insert().get(), false);
                        }
                        var validated = validatedRow(batchId, rowNumber, row, kind);
                        if (validated == null) return savedRow(batchId, rowNumber);
                        Map<String, Object> after = new LinkedHashMap<>(map(validated.get("after")));
                        Map<String, Object> before = map(validated.get("before"));
                        Map<String, Object> original = map(row.get("before"));
                        if (original.isEmpty() || !Objects.equals(before.get("id"), original.get("id"))) {
                            throw error("VERSION_CONFLICT", 409, "更新目标已经变化，请重新预览");
                        }
                        long version = EnterpriseStore.number(original.get("version"));
                        after.put("reason", reason);
                        var gateway = submission == null ? null : new org.dromara.web.enterprise.integration.GatewayWriteRecovery.Submission(
                            batchId + ":row:" + rowNumber, submission.origin());
                        Map<String, Object> object;
                        if ("DEPARTMENTS".equals(kind)) {
                            after.put("parentId", departmentId(string(after.get("parentCode")), true));
                            object = gateway == null ? organization.updateDepartmentInTransaction(actor, EnterpriseStore.number(before.get("id")), after, version)
                                : organization.updateDepartmentInTransaction(actor, EnterpriseStore.number(before.get("id")), after, version, gateway);
                        } else {
                            after.put("departmentId", departmentId(string(after.get("departmentCode")), false));
                            object = gateway == null ? organization.updatePersonInTransaction(actor, EnterpriseStore.number(before.get("id")), after, version)
                                : organization.updatePersonInTransaction(actor, EnterpriseStore.number(before.get("id")), after, version, gateway);
                        }
                        boolean moved = !Objects.equals(before.get("departmentCode"), after.get("departmentCode"))
                            || !Objects.equals(before.get("parentCode"), after.get("parentCode"));
                        return saveSuccess(batchId, rowNumber, row, object, moved);
                    });
                } catch (EnterpriseException failure) {
                    if (Set.of("AUTH_REVOKED", "FORBIDDEN", "SERVICE_UNAVAILABLE", "COMMAND_VERIFICATION_UNAVAILABLE", "COMMAND_CONFLICT").contains(failure.code())) throw failure;
                    recordRowFailure(actor, batchId, rowNumber, string(row.get("object")), failure.code(), failure.getMessage());
                } catch (org.springframework.dao.DataAccessException | org.dromara.common.core.exception.ServiceException failure) {
                    recordRowFailure(actor, batchId, rowNumber, string(row.get("object")), "ROW_SAVE_FAILED", "本行保存失败，业务变更已回滚；请联系部署负责人核对");
                }
            }
        }
        // This command finalizes only the summary; it never wraps already committed business rows.
        var committed = store.command(actor, commandId, "IMPORT_COMMIT", batchId, input, () -> {
            Map<String, Object> current = batch(batchId);
            if ("COMMITTED".equals(current.get("state"))) return EnterpriseStore.jsonMap(current.get("result"));
            List<Map<String, Object>> results = rowResults(batchId);
            if (results.size() != maps(preview.get("rows")).size()) throw error("IMPORT_INCOMPLETE", 409, "还有未处理的行，请使用原编号继续提交");
            Map<String, Object> result = importOutcome(batchId, "COMMITTED", results);
            store.audit(actor, "IMPORT_COMMIT", "IMPORT_BATCH", batchId, Map.of(), Map.of("state", "COMMITTED", "counts", result.get("counts")), reason);
            store.jdbc().update("update enterprise_import_batch set state='COMMITTED',result=?::jsonb where id=?", JsonUtils.toJsonString(result), batchId);
            return result;
        });
        return maps(committed.get("rows")).stream().anyMatch(row -> row.containsKey("operationId"))
            ? store.readSnapshot(() -> importOutcome(batchId, "COMMITTED", rowResults(batchId))) : committed;
    }

    private Map<String, Object> validatedRow(String batchId, int rowNumber, Map<String, Object> row, String kind) {
        List<Map<String, Object>> errors = new ArrayList<>(maps(row.get("parseErrors")));
        // File identity conflicts cannot disappear when the batch is revalidated one row at a time.
        maps(row.get("errors")).stream().filter(failure -> Set.of("DUPLICATE_LOGIN", "DUPLICATE_DEPARTMENT_CODE").contains(failure.get("code")))
            .forEach(errors::add);
        Map<String, Object> parsed = Map.of("rowNumber", rowNumber, "values", row.get("values"), "errors", errors);
        String mode = string(row.get("action"));
        if (!Set.of("ADD", "UPDATE").contains(mode)) throw error("IMPORT_PREVIEW_EXPIRED", 409, "预览缺少保存动作，请重新上传");
        Map<String, Object> validated = validate(List.of(parsed), kind, mode, organization.departmentsSnapshot(), organization.peopleSnapshot()).getFirst();
        if (!maps(validated.get("errors")).isEmpty()) {
            Map<String, Object> result = Map.of("rowNumber", rowNumber, "object", row.get("object"), "state", "FAILED", "errors", validated.get("errors"));
            saveRow(batchId, rowNumber, result); return null;
        }
        return validated;
    }

    private Map<String, Object> saveSuccess(String batchId, int rowNumber, Map<String, Object> row,
                                             Map<String, Object> object, boolean moved) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("rowNumber", rowNumber); result.put("object", row.get("object")); result.put("state", object.containsKey("operationId") ? "PENDING" : "SAVED"); result.put("action", row.get("action"));
        result.put("moved", moved);
        result.put("errors", List.of());
        for (String key : List.of("id", "login", "code", "deliveryId", "expiresAt", "operationId")) if (object.containsKey(key)) result.put(key, object.get(key));
        saveRow(batchId, rowNumber, result); return result;
    }

    private Map<String, Object> savedRow(String batchId, int rowNumber) {
        List<String> rows = store.jdbc().queryForList("select result::text from enterprise_import_row where batch_id=? and row_number=?", String.class, batchId, rowNumber);
        return rows.isEmpty() ? null : EnterpriseStore.jsonMap(rows.getFirst());
    }

    private List<Map<String, Object>> rowResults(String batchId) {
        return store.jdbc().queryForList("""
            select r.result,o.state as operation_state,o.error_code from enterprise_import_row r
            left join enterprise_ai_operation o on o.id=(r.result->>'operationId')::uuid
            where r.batch_id=? order by r.row_number
            """, batchId).stream().map(row -> {
                var result = EnterpriseStore.jsonMap(row.get("result"));
                if (!result.containsKey("operationId")) return result;
                String state = switch (Objects.toString(row.get("operation_state"), "UNKNOWN")) {
                    case "SUCCEEDED" -> "SAVED";
                    case "FAILED" -> "FAILED_RESTORED";
                    case "ACCEPTED", "RUNNING" -> "PENDING";
                    default -> "REVIEW_REQUIRED";
                };
                result.put("state", state);
                if ("FAILED_RESTORED".equals(state) || "REVIEW_REQUIRED".equals(state)) {
                    result.put("errors", List.of(rowError(Objects.toString(row.get("error_code"), "NATIVE_RESULT_UNKNOWN"),
                        "FAILED_RESTORED".equals(state) ? "网关同步失败，已恢复本行变更" : "网关同步结果待核对")));
                }
                return result;
            }).toList();
    }

    private static Map<String, Object> importOutcome(String batchId, String state, List<Map<String, Object>> results) {
        int added = 0, updated = 0, moved = 0, failures = 0, restored = 0, pending = 0, review = 0;
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> value : results) {
            switch (string(value.get("state"))) {
                case "FAILED" -> { failures++; continue; }
                case "FAILED_RESTORED" -> { failures++; restored++; continue; }
                case "PENDING" -> { pending++; continue; }
                case "REVIEW_REQUIRED" -> { review++; continue; }
                default -> { }
            }
            if ("ADD".equals(value.get("action"))) added++; else updated++;
            if (Boolean.TRUE.equals(value.get("moved"))) moved++;
            items.add(value);
        }
        var counts = new LinkedHashMap<String, Integer>(Map.of("added", added, "updated", updated, "moved", moved, "errors", failures));
        if (restored + pending + review > 0) {
            counts.put("failedRestored", restored);
            counts.put("pending", pending);
            counts.put("reviewRequired", review);
        }
        return Map.of("batchId", batchId, "state", state, "counts", counts, "items", items, "rows", results);
    }

    private void saveRow(String batchId, int rowNumber, Map<String, Object> value) {
        store.jdbc().update("insert into enterprise_import_row(batch_id,row_number,result) values(?,?,?::jsonb) on conflict do nothing", batchId, rowNumber, JsonUtils.toJsonString(value));
    }

    private void recordRowFailure(EnterpriseActor actor, String batchId, int row, String object, String code, String message) {
        store.tx(() -> {
            store.lockInstance(); store.requireCurrentActor(actor);
            if (savedRow(batchId, row) != null) return null;
            saveRow(batchId, row, Map.of("rowNumber", row, "object", object, "state", "FAILED", "errors", List.of(rowError(code, message))));
            return null;
        });
    }

    public byte[] errorReport(EnterpriseActor actor, String batchId) {
        Map<String, Object> view = get(actor, batchId);
        StringBuilder csv = new StringBuilder("\uFEFFrowNumber,object,errorCode,message\r\n");
        List<Map<String, Object>> rows = view.get("result") == null ? maps(view.get("rows")) : maps(map(view.get("result")).get("rows"));
        for (Map<String, Object> row : rows) {
            for (Map<String, Object> failure : maps(row.get("errors"))) {
                csv.append(row.get("rowNumber")).append(',').append(csv(string(row.get("object")))).append(',')
                    .append(csv(string(failure.get("code")))).append(',').append(csv(string(failure.get("message")))).append("\r\n");
            }
        }
        return csv.toString().getBytes(StandardCharsets.UTF_8);
    }

    private Map<String, Object> batch(String id) {
        if (id == null || !id.matches("[A-Za-z0-9-]{1,128}")) throw error("NOT_FOUND", 404, "导入批次不存在");
        List<Map<String, Object>> rows = store.jdbc().queryForList("select * from enterprise_import_batch where id=?", id);
        if (rows.isEmpty()) throw error("NOT_FOUND", 404, "导入批次不存在");
        return rows.getFirst();
    }

    private Map<String, Object> batchView(Map<String, Object> batch) {
        Map<String, Object> view = new LinkedHashMap<>(EnterpriseStore.jsonMap(batch.get("preview")));
        view.put("state", batch.get("state"));
        if (batch.get("result") != null) {
            var result = EnterpriseStore.jsonMap(batch.get("result"));
            view.put("result", maps(result.get("rows")).stream().anyMatch(row -> row.containsKey("operationId"))
                ? importOutcome(string(batch.get("id")), "COMMITTED", rowResults(string(batch.get("id")))) : result);
        } else {
            String batchId = string(batch.get("id"));
            List<Map<String, Object>> results = rowResults(batchId);
            // Existing deployments may have committed rows before COMMITTING was introduced.
            if ("COMMITTING".equals(batch.get("state")) || !results.isEmpty()) {
                view.put("state", "COMMITTING");
                Map<String, Object> progress = new LinkedHashMap<>(importOutcome(batchId, "COMMITTING", results));
                progress.put("processedRows", results.size()); progress.put("totalRows", maps(view.get("rows")).size());
                view.put("progress", progress);
                Map<Integer, Map<String, Object>> byRow = new HashMap<>();
                results.forEach(row -> byRow.put(((Number) row.get("rowNumber")).intValue(), row));
                view.put("rows", maps(view.get("rows")).stream().map(row -> {
                    Map<String, Object> merged = new LinkedHashMap<>(row);
                    merged.putAll(byRow.getOrDefault(((Number) row.get("rowNumber")).intValue(), Map.of()));
                    return merged;
                }).toList());
            } else if (!EnterpriseStore.instant(batch.get("expires_at")).isAfter(Instant.now())) view.put("state", "EXPIRED");
        }
        return view;
    }

    private void requireCurrentAdmin(EnterpriseActor actor) {
        Map<String, Object> user = store.user(actor.userId());
        if (!"ACTIVE".equals(user.get("account_status")) || !actor.role().equals(user.get("role_key"))
            || actor.authVersion() != EnterpriseStore.number(user.get("auth_version"))) {
            throw error("AUTH_REVOKED", 401, "账号权限已变化，请重新登录");
        }
    }

    private Long departmentId(String code, boolean allowRoot) {
        if (code.isBlank() && allowRoot) return null;
        // Status is checked by the shared organization writer; an unchanged disabled assignment can be retained.
        List<Long> ids = store.jdbc().queryForList("select dept_id from sys_dept where dept_code=? and del_flag='0'",
            Long.class, code);
        if (ids.size() != 1) throw error("UNKNOWN_DEPARTMENT", 409, "引用部门不可用，请重新校验文件");
        return ids.getFirst();
    }

    /** Uses the original template Excel reader and listener contract. */
    static List<Map<String, Object>> parseWorkbook(byte[] bytes, String kind, int maxRows) {
        requireKind(kind);
        preflightWorkbook(bytes, kind, maxRows);
        EnterpriseImportListener listener = new EnterpriseImportListener(kind, fields(kind), maxRows);
        try (var input = new ByteArrayInputStream(bytes)) {
            ExcelBuilder.<Map<Integer, String>>read(input, null).listener(listener).autoTrim(false).doReadAll();
            if (listener.rows().isEmpty()) throw error("IMPORT_EMPTY", 400, "模板中没有数据行");
            return listener.rows();
        } catch (EnterpriseException failure) { throw failure; }
        catch (IOException | RuntimeException failure) {
            for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
                if (cause instanceof EnterpriseException business) throw business;
            }
            var wrapped = error("IMPORT_FORMAT", 400, "文件不是可读取的 .xlsx 工作簿");
            wrapped.initCause(failure); throw wrapped;
        }
    }

    /** Enforce enterprise row/decompression limits before the template reader processes the workbook. */
    private static void preflightWorkbook(byte[] bytes, String kind, int maxRows) {
        if (bytes.length < 4 || bytes[0] != 'P' || bytes[1] != 'K' || bytes[2] != 3 || bytes[3] != 4) {
            throw error("IMPORT_FORMAT", 400, "文件不是可读取的 .xlsx 工作簿");
        }
        long expandedLimit = Math.min(64L * 1024 * 1024, Math.max(2L * 1024 * 1024, (long) maxRows * 8192 + 1024 * 1024));
        long[] expanded = {0};
        int[] sheets = {0};
        try (ZipArchiveInputStream zip = new ZipArchiveInputStream(new ByteArrayInputStream(bytes))) {
            var factory = SAXParserFactory.newInstance();
            factory.setNamespaceAware(true);
            factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
            factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            factory.setFeature("http://xml.org/sax/features/external-general-entities", false);
            factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
            int entries = 0;
            org.apache.commons.compress.archivers.zip.ZipArchiveEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                if (++entries > 128) throw error("IMPORT_FORMAT", 400, "工作簿包含过多文件项");
                var bounded = new FilterInputStream(zip) {
                    private void count(int size) {
                        if (size > 0 && (expanded[0] += size) > expandedLimit) {
                            throw error("IMPORT_EXPANDED_LIMIT", 413, "工作簿解压内容超过安全容量，请使用公布的模板与行数");
                        }
                    }
                    @Override public int read() throws IOException { int value = in.read(); count(value < 0 ? 0 : 1); return value; }
                    @Override public int read(byte[] target, int offset, int length) throws IOException {
                        int size = in.read(target, offset, length); count(size); return size;
                    }
                    @Override public long skip(long requested) throws IOException {
                        byte[] chunk = new byte[8192];
                        long skipped = 0;
                        while (skipped < requested) {
                            int size = read(chunk, 0, (int) Math.min(chunk.length, requested - skipped));
                            if (size < 0) break;
                            skipped += size;
                        }
                        return skipped;
                    }
                    @Override public void close() { /* ZIP owner closes the stream after all entries. */ }
                };
                if (entry.getName().equals("xl/workbook.xml")) {
                    factory.newSAXParser().parse(bounded, new DefaultHandler() {
                        @Override public void startElement(String uri, String local, String qualified, Attributes attributes) {
                            if (!"sheet".equals(local)) return;
                            String expected = "DEPARTMENTS".equals(kind) ? "departments" : "people";
                            if (++sheets[0] != 1 || !expected.equals(attributes.getValue("name"))) {
                                throw EnterpriseImportService.error("IMPORT_SHEET", 400, "仅允许一个名为 " + expected + " 的工作表");
                            }
                        }
                    });
                } else if (entry.getName().startsWith("xl/worksheets/") && entry.getName().endsWith(".xml")) {
                    factory.newSAXParser().parse(bounded, new DefaultHandler() {
                        private int observedRows;
                        @Override public void startElement(String uri, String local, String qualified, Attributes attributes) {
                            if (!"row".equals(local)) return;
                            String supplied = attributes.getValue("r");
                            int index = supplied == null ? observedRows + 1 : Integer.parseInt(supplied);
                            if (index > maxRows + 1 || ++observedRows > maxRows + 1) {
                                throw EnterpriseImportService.error("IMPORT_ROW_LIMIT", 413, "文件超过公布的导入行数上限");
                            }
                        }
                    });
                }
                byte[] chunk = new byte[8192];
                while (bounded.read(chunk, 0, chunk.length) != -1) { /* count non-worksheet parts too */ }
            }
            if (sheets[0] != 1) throw error("IMPORT_SHEET", 400, "模板必须包含一个固定名称的工作表");
        } catch (EnterpriseException failure) { throw failure; }
        catch (Exception failure) { var wrapped = error("IMPORT_FORMAT", 400, "文件不是可读取的 .xlsx 工作簿");
            wrapped.initCause(failure); throw wrapped; }
    }

    /** Pure full-batch validation, shared by real fixtures and production previews. */
    static List<Map<String, Object>> validate(List<Map<String, Object>> parsed, String kind, String mode,
                                              List<Map<String, Object>> departments, List<Map<String, Object>> people) {
        requireKind(kind);
        requireMode(mode);
        Map<String, Map<String, Object>> departmentByCode = new LinkedHashMap<>();
        Map<Long, String> departmentCodes = new HashMap<>();
        for (Map<String, Object> department : departments) {
            String code = string(department.get("dept_code"));
            departmentByCode.put(code, department);
            departmentCodes.put(EnterpriseStore.number(department.get("dept_id")), code);
        }
        Map<String, Map<String, Object>> personByLogin = new LinkedHashMap<>();
        for (Map<String, Object> person : people) personByLogin.put(string(person.get("user_name")).toLowerCase(Locale.ROOT), person);
        Set<String> seen = new HashSet<>();
        List<Map<String, Object>> result = new ArrayList<>();
        for (Map<String, Object> parsedRow : parsed) {
            Map<String, Object> values = map(parsedRow.get("values"));
            List<Map<String, Object>> errors = new ArrayList<>(maps(parsedRow.get("errors")));
            String key = string(values.get("DEPARTMENTS".equals(kind) ? "code" : "login"));
            String normalized = "PEOPLE".equals(kind) ? key.toLowerCase(Locale.ROOT) : key;
            if (!seen.add(normalized)) errors.add(rowError("PEOPLE".equals(kind) ? "DUPLICATE_LOGIN" : "DUPLICATE_DEPARTMENT_CODE", "文件中存在重复标识"));
            Map<String, Object> existing = "PEOPLE".equals(kind) ? personByLogin.get(normalized) : departmentByCode.get(key);
            String rowMode = "UPSERT".equals(mode) ? existing == null ? "ADD" : "UPDATE" : mode;
            if ("ADD".equals(rowMode) && existing != null) errors.add(rowError("OBJECT_EXISTS", "标识已存在；禁用或已删除的标识也不能复用"));
            if ("UPDATE".equals(rowMode) && (existing == null || !"0".equals(string(existing.get("del_flag"))))) {
                errors.add(rowError("OBJECT_NOT_FOUND", "更新目标不存在或已删除"));
            }
            Map<String, Object> before = new LinkedHashMap<>();
            Map<String, Object> after = new LinkedHashMap<>();
            String name = string(values.get("name"));
            if (name.isBlank() || name.length() > 80 || hasControl(name)) errors.add(rowError("INVALID_NAME", "姓名或部门名称须为 1–80 字，不能包含控制字符"));
            after.put("name", name);
            if ("DEPARTMENTS".equals(kind)) {
                if (!CODE.matcher(key).matches()) errors.add(rowError("INVALID_DEPARTMENT_CODE", "部门代码须为 1–64 位字母、数字及 ._-"));
                after.put("code", key);
                String parent = string(values.get("parentCode"));
                if (existing != null) {
                    before.put("id", string(existing.get("dept_id")));
                    before.put("version", existing.get("version"));
                    before.put("code", key);
                    before.put("name", existing.get("dept_name"));
                    before.put("parentCode", departmentCodes.getOrDefault(nullableNumber(existing.get("parent_id")), ""));
                    if ("UPDATE".equals(rowMode) && parent.isBlank()) parent = string(before.get("parentCode"));
                }
                if ("ADD".equals(rowMode) && parent.isBlank()) {
                    parent = departments.stream().filter(row -> Objects.equals(nullableNumber(row.get("parent_id")), 0L)
                        && "0".equals(string(row.get("del_flag"))))
                        .map(row -> string(row.get("dept_code"))).findFirst().orElse("");
                }
                if (existing != null && Objects.equals(nullableNumber(existing.get("parent_id")), 0L) && !parent.isBlank()) {
                    errors.add(rowError("ROOT_DEPARTMENT_PROTECTED", "企业根部门不能移动"));
                }
                if (!parent.isBlank() && !CODE.matcher(parent).matches()) errors.add(rowError("INVALID_PARENT_CODE", "上级部门代码格式错误"));
                after.put("parentCode", parent);
            } else {
                if (!LOGIN.matcher(key).matches()) errors.add(rowError("INVALID_LOGIN", "账号须为 4–64 位字母、数字及 ._-"));
                after.put("login", existing == null ? key : string(existing.get("user_name")));
                String departmentCode = string(values.get("departmentCode"));
                Map<String, Object> department = departmentByCode.get(departmentCode);
                boolean retainedDepartment = "UPDATE".equals(rowMode) && existing != null
                    && departmentCode.equals(departmentCodes.getOrDefault(nullableNumber(existing.get("dept_id")), ""));
                if (department == null || !"0".equals(string(department.get("del_flag")))
                    || (!retainedDepartment && !availableDepartment(departmentCode, departmentByCode, departmentCodes))) {
                    errors.add(rowError("UNKNOWN_DEPARTMENT", "主部门不存在、已删除或已停用"));
                }
                after.put("departmentCode", departmentCode);
                String jobNumber = string(values.get("jobNumber"));
                String email = string(values.get("email"));
                if (existing != null) {
                    before.put("id", string(existing.get("user_id")));
                    before.put("version", existing.get("version"));
                    before.put("login", existing.get("user_name"));
                    before.put("name", existing.get("nick_name"));
                    before.put("departmentCode", departmentCodes.getOrDefault(nullableNumber(existing.get("dept_id")), ""));
                    before.put("jobNumber", string(existing.get("job_number")));
                    before.put("email", string(existing.get("email")));
                    if ("UPDATE".equals(rowMode) && jobNumber.isBlank()) jobNumber = string(before.get("jobNumber"));
                    if ("UPDATE".equals(rowMode) && email.isBlank()) email = string(before.get("email"));
                }
                if (jobNumber.length() > 64 || hasControl(jobNumber)) errors.add(rowError("INVALID_JOB_NUMBER", "工号不能超过 64 字或包含控制字符"));
                if (!email.isBlank() && (email.length() > 254 || !EMAIL.matcher(email).matches() || hasControl(email))) errors.add(rowError("INVALID_EMAIL", "联系邮箱格式错误或超过 254 字"));
                after.put("jobNumber", jobNumber);
                after.put("email", email);
                for (String field : List.of("phoneNumber", "gender", "remark")) {
                    if (values.containsKey(field) && !string(values.get(field)).isBlank()) after.put(field, string(values.get(field)));
                }
            }
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("rowNumber", parsedRow.get("rowNumber"));
            row.put("action", rowMode);
            row.put("object", key);
            row.put("before", before);
            row.put("after", after);
            row.put("errors", errors);
            result.add(row);
        }
        if ("DEPARTMENTS".equals(kind)) validateDepartmentGraph(result, departmentByCode, departmentCodes, mode);
        else validateJobNumbers(result, people);
        return result;
    }

    private static void validateDepartmentGraph(List<Map<String, Object>> rows, Map<String, Map<String, Object>> existing,
                                                 Map<Long, String> codes, String mode) {
        Map<String, String> parents = new HashMap<>();
        existing.forEach((code, department) -> {
            if ("0".equals(string(department.get("del_flag")))) parents.put(code, codes.getOrDefault(nullableNumber(department.get("parent_id")), ""));
        });
        Set<String> additions = new HashSet<>();
        for (Map<String, Object> row : rows) {
            Map<String, Object> after = map(row.get("after"));
            parents.put(string(after.get("code")), string(after.get("parentCode")));
            if ("ADD".equals(mode)) additions.add(string(after.get("code")));
        }
        for (Map<String, Object> row : rows) {
            Map<String, Object> after = map(row.get("after"));
            String code = string(after.get("code"));
            String parent = string(after.get("parentCode"));
            if (!parent.isBlank()) {
                Map<String, Object> stored = existing.get(parent);
                boolean retainedParent = "UPDATE".equals(mode) && parent.equals(string(map(row.get("before")).get("parentCode")));
                if (!additions.contains(parent) && (stored == null || !"0".equals(string(stored.get("del_flag")))
                    || (!retainedParent && !availableDepartmentGraph(parent, parents, existing, additions)))) {
                    addError(row, "UNKNOWN_DEPARTMENT", "上级部门不存在、已删除或已停用");
                }
            }
            Set<String> trail = new HashSet<>();
            String cursor = code;
            while (!cursor.isBlank() && parents.containsKey(cursor)) {
                if (!trail.add(cursor)) { addError(row, "DEPARTMENT_CYCLE", "部门关系形成循环或将子孙作为上级"); break; }
                cursor = parents.get(cursor);
            }
        }
    }

    private static boolean availableDepartmentGraph(String code, Map<String, String> parents,
                                                     Map<String, Map<String, Object>> existing, Set<String> additions) {
        Set<String> visited = new HashSet<>();
        String cursor = code;
        while (!cursor.isBlank()) {
            if (!visited.add(cursor) || !parents.containsKey(cursor)) return false;
            Map<String, Object> department = existing.get(cursor);
            if (!additions.contains(cursor) && (department == null || !"0".equals(string(department.get("del_flag")))
                || !"0".equals(string(department.get("status"))))) return false;
            cursor = parents.get(cursor);
        }
        return true;
    }

    private static boolean availableDepartment(String code, Map<String, Map<String, Object>> departments, Map<Long, String> codes) {
        Set<String> visited = new HashSet<>();
        String cursor = code;
        while (!cursor.isBlank()) {
            if (!visited.add(cursor)) return false;
            Map<String, Object> department = departments.get(cursor);
            if (department == null || !"0".equals(string(department.get("del_flag")))
                || !"0".equals(string(department.get("status")))) return false;
            long parent = nullableNumber(department.get("parent_id"));
            if (parent == 0) return true;
            cursor = codes.getOrDefault(parent, "");
            if (cursor.isBlank()) return false;
        }
        return true;
    }

    private static void validateJobNumbers(List<Map<String, Object>> rows, List<Map<String, Object>> people) {
        Map<String, String> ownerByJob = new HashMap<>();
        // Existing assignments remain reserved during updates; changing two users must not silently swap a unique identifier.
        for (Map<String, Object> person : people) {
            String job = string(person.get("job_number"));
            if (!job.isBlank()) ownerByJob.put(job, string(person.get("user_name")).toLowerCase(Locale.ROOT));
        }
        Map<String, List<Map<String, Object>>> batchJobs = new HashMap<>();
        for (Map<String, Object> row : rows) {
            Map<String, Object> after = map(row.get("after"));
            String job = string(after.get("jobNumber"));
            if (job.isBlank()) continue;
            String login = string(after.get("login")).toLowerCase(Locale.ROOT);
            String owner = ownerByJob.get(job);
            if (owner != null && !owner.equals(login)) addError(row, "DUPLICATE_JOB_NUMBER", "工号已由其他账号使用");
            batchJobs.computeIfAbsent(job, ignored -> new ArrayList<>()).add(row);
        }
        batchJobs.values().stream().filter(group -> group.size() > 1).forEach(group ->
            group.forEach(row -> addError(row, "DUPLICATE_JOB_NUMBER", "文件中存在重复工号")));
    }

    static Map<String, Object> counts(List<Map<String, Object>> rows) {
        int added = 0, updated = 0, moved = 0, errors = 0;
        for (Map<String, Object> row : rows) {
            if ("ADD".equals(row.get("action"))) added++; else updated++;
            Map<String, Object> before = map(row.get("before"));
            Map<String, Object> after = map(row.get("after"));
            if (!before.isEmpty() && (!Objects.equals(before.get("departmentCode"), after.get("departmentCode"))
                || !Objects.equals(before.get("parentCode"), after.get("parentCode")))) moved++;
            if (!maps(row.get("errors")).isEmpty()) errors++;
        }
        return Map.of("added", added, "updated", updated, "moved", moved, "errors", errors);
    }

    static byte[] workbook(String kind, List<List<String>> values) {
        requireKind(kind);
        return writeWorkbook("DEPARTMENTS".equals(kind) ? "departments" : "people", fields(kind), values);
    }

    /** Reuses template writing, column width and big-number handling for templates and filtered exports. */
    static byte[] writeWorkbook(String sheetName, List<String> labels, List<List<String>> values) {
        try (ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            ExcelBuilder.writer(Object.class).columnWidth(24).registerWriteHandler(new SheetWriteHandler() {
                @Override
                public void afterSheetCreate(WriteWorkbookHolder workbook, WriteSheetHolder sheet) {
                    CellStyle text = workbook.getWorkbook().createCellStyle();
                    text.setDataFormat(workbook.getWorkbook().createDataFormat().getFormat("@"));
                    for (int column = 0; column < labels.size(); column++) sheet.getSheet().setDefaultColumnStyle(column, text);
                    sheet.getSheet().createFreezePane(0, 1);
                }
            }).toStream(out, writer -> writer.write(new ArrayList<Object>(values),
                writer.sheetBuilder(sheetName).head(labels.stream().map(List::of).toList()).build()));
            return out.toByteArray();
        } catch (IOException | RuntimeException failure) { throw error("IMPORT_TEMPLATE_UNAVAILABLE", 503, "Excel 文件暂不可用"); }
    }

    private static List<String> fields(String kind) { return "DEPARTMENTS".equals(kind) ? DEPARTMENT_FIELDS : PEOPLE_FIELDS; }
    private static void requireKind(String kind) {
        if (!Set.of("DEPARTMENTS", "PEOPLE").contains(Objects.toString(kind, ""))) throw error("VALIDATION_ERROR", 400, "请选择部门或人员模板");
    }
    private static void requireMode(String mode) {
        if (!Set.of("ADD", "UPDATE", "UPSERT").contains(Objects.toString(mode, ""))) throw error("VALIDATION_ERROR", 400, "请显式选择新增或更新模式");
    }
    private static boolean hasControl(String value) { return value.codePoints().anyMatch(Character::isISOControl); }
    private static String string(Object value) { return Objects.toString(value, ""); }
    private static long nullableNumber(Object value) { return value == null ? 0 : EnterpriseStore.number(value); }
    private static long number(Object value, String message) {
        try { return EnterpriseStore.number(value); }
        catch (RuntimeException failure) { throw error("VALIDATION_ERROR", 400, message); }
    }
    @SuppressWarnings("unchecked") private static Map<String, Object> map(Object value) { return (Map<String, Object>) value; }
    @SuppressWarnings("unchecked") private static List<Map<String, Object>> maps(Object value) { return (List<Map<String, Object>>) value; }
    private static Map<String, Object> rowError(String code, String message) { return Map.of("code", code, "message", message); }
    private static void addError(Map<String, Object> row, String code, String message) { maps(row.get("errors")).add(rowError(code, message)); }
    private static EnterpriseException error(String code, int status, String message) { return new EnterpriseException(code, status, message); }
    private static String digest(byte[] bytes) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (java.security.GeneralSecurityException failure) { throw new IllegalStateException(failure); }
    }
    private static String csv(String value) {
        // Spreadsheet viewers must never execute a user-supplied object identifier as a formula.
        if (!value.isEmpty() && "=+-@\t\r".indexOf(value.charAt(0)) >= 0) value = "'" + value;
        return '"' + value.replace("\"", "\"\"") + '"';
    }
}
