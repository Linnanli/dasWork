package org.dromara.web.enterprise;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.util.Map;

/** Only the enterprise gate's current actor reaches import operations. No credential export is exposed here. */
@RestController
@SaIgnore
@RequestMapping("/enterprise/imports")
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class EnterpriseImportController {
    private final EnterpriseImportService imports;
    private final EnterpriseSessions sessions;

    public EnterpriseImportController(EnterpriseImportService imports, EnterpriseSessions sessions) {
        this.imports = imports;
        this.sessions = sessions;
    }

    @GetMapping("/capacity")
    public R<Map<String, Object>> capacity() { return R.ok(imports.capacity(sessions.requireActor())); }

    @GetMapping("/template")
    public ResponseEntity<byte[]> template(@RequestParam String kind) {
        byte[] bytes = imports.template(sessions.requireActor(), kind);
        return download(bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", kind.toLowerCase() + "-template.xlsx");
    }

    @PostMapping(value = "/preview", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public R<Map<String, Object>> preview(@RequestPart("file") MultipartFile file, @RequestParam String kind, @RequestParam String mode) {
        return R.ok(imports.preview(sessions.requireActor(), file, kind, mode));
    }

    @GetMapping("/{batchId}")
    public R<Map<String, Object>> get(@PathVariable String batchId) {
        return R.ok(imports.get(sessions.requireActor(), batchId));
    }

    @PostMapping("/{batchId}/commit")
    public ResponseEntity<R<Map<String, Object>>> commit(@PathVariable String batchId, @RequestBody Map<String, Object> input) {
        var result = imports.commit(sessions.requireActor(), batchId, input);
        var counts = (Map<?, ?>) result.get("counts");
        return ResponseEntity.status(counts.get("pending") instanceof Number pending && pending.intValue() > 0 ? 202 : 200)
            .body(R.ok(result));
    }

    @GetMapping("/{batchId}/errors")
    public ResponseEntity<byte[]> errors(@PathVariable String batchId) {
        return download(imports.errorReport(sessions.requireActor(), batchId), "text/csv;charset=UTF-8", "import-errors.csv");
    }

    private ResponseEntity<byte[]> download(byte[] bytes, String type, String filename) {
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store")
            .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(filename, StandardCharsets.UTF_8).build().toString())
            .contentType(MediaType.parseMediaType(type)).body(bytes);
    }
}
