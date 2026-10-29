package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.util.Set;

/** Export only a signed response from the same current Web authority; download has no token in its URL. */
@SaIgnore @RestController
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
@RequestMapping(value="/enterprise/ai/usage/exports",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
public final class NativeUsageExportController {
    private final EnterpriseSessions sessions;private final NativeUsageExportService exports;private final AiJson json;
    public NativeUsageExportController(EnterpriseSessions sessions,NativeUsageExportService exports,AiJson json){this.sessions=sessions;this.exports=exports;this.json=json;}
    @PostMapping public R<NativeUsageExportService.ExportView> create(@RequestBody String body){
        AiJson.query(Set.of());if(body.length()>262144)throw AiJson.invalid();
        return R.ok(exports.create(sessions.requireAiAdmin(),json.read(body,NativeUsageExportService.Create.class)));
    }
    @GetMapping("/{id}") public R<NativeUsageExportService.ExportView> get(@PathVariable String id){
        AiJson.query(Set.of());return R.ok(exports.get(sessions.requireAiAdmin(),id));
    }
    @GetMapping("/{id}/download") public ResponseEntity<byte[]> download(@PathVariable String id){
        AiJson.query(Set.of());var file=exports.download(sessions.requireAiAdmin(),id);
        return ResponseEntity.ok().header("Content-Disposition","attachment; filename="+file.view().filename())
            .header("Cache-Control","no-store").header("X-Content-Type-Options","nosniff")
            .contentType(org.springframework.http.MediaType.parseMediaType("text/csv;charset=UTF-8")).body(file.bytes());
    }
}
