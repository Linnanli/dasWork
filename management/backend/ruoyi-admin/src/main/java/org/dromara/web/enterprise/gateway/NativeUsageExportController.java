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
@RequestMapping(value="/enterprise/ai/usage/exports")
public final class NativeUsageExportController {
    private final EnterpriseSessions sessions;private final NativeUsageExportService exports;private final NativeUsageCsvExportService nativeCsv;private final AiJson json;
    public NativeUsageExportController(EnterpriseSessions sessions,NativeUsageExportService exports,NativeUsageCsvExportService nativeCsv,AiJson json){this.sessions=sessions;this.exports=exports;this.nativeCsv=nativeCsv;this.json=json;}
    @PostMapping(headers="X-Daswork-AI-Contract=LITELLM_NATIVE_USAGE_V2") public ResponseEntity<byte[]> export(@RequestBody String body){
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();if(body.length()>2048)throw AiJson.invalid();
        var file=nativeCsv.read(actor,json.read(body,NativeUsageCsvApiAdapter.Request.class));
        return response(file.filename(),file.bytes());
    }
    @PostMapping(headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1") public void retired(){
        sessions.requireAiAdmin();throw new org.dromara.web.enterprise.EnterpriseException("USAGE_EXPORT_V1_RETIRED",410,"旧快照导出已停止创建，请使用原生 CSV 导出");
    }
    @GetMapping(value="/{id}",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1") public R<NativeUsageExportService.ExportView> get(@PathVariable String id){
        AiJson.query(Set.of());return R.ok(exports.get(sessions.requireAiAdmin(),id));
    }
    @GetMapping(value="/{id}/download",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1") public ResponseEntity<byte[]> download(@PathVariable String id){
        AiJson.query(Set.of());var file=exports.download(sessions.requireAiAdmin(),id);
        return response(file.view().filename(),file.bytes());
    }
    private static ResponseEntity<byte[]> response(String filename,byte[] bytes){
        return ResponseEntity.ok().header("Content-Disposition","attachment; filename="+filename)
            .header("Cache-Control","no-store").header("X-Content-Type-Options","nosniff")
            .contentType(org.springframework.http.MediaType.parseMediaType("text/csv;charset=UTF-8")).body(bytes);
    }
}
