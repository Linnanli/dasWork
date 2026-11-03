package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import static org.dromara.web.enterprise.model.NativeModelCatalogContracts.*;

/** Explicit native opt-in. Unknown/missing contracts never enter a legacy price or credential-volume decoder. */
@RestController @SaIgnore
@RequestMapping("/enterprise/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelCatalogController {
    private final EnterpriseSessions sessions;private final NativeModelCatalogService models;private final NativeModelDiagnosticPreflightService preflight;private final AiJson json;
    public NativeModelCatalogController(EnterpriseSessions sessions,NativeModelCatalogService models,NativeModelDiagnosticPreflightService preflight,AiJson json){this.sessions=sessions;this.models=models;this.preflight=preflight;this.json=json;}
    @PostMapping(value="/models/{id}/revisions",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<RevisionResult> addRevision(@PathVariable String id,@RequestBody String body){
        AiJson.query(Set.of());sessions.requireAiAdmin();throw new org.dromara.web.enterprise.EnterpriseException(
            "LEGACY_MODEL_MAPPING_WRITE_CLOSED",410,"旧凭据版本映射入口已关闭，请保存当前模型映射；历史仍可查询");
    }
    @PutMapping(value="/models/{id}/mapping",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<RevisionResult> saveMapping(@PathVariable String id,@RequestBody String body){
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();return R.ok(models.saveMapping(actor,sessions.aiOriginReference(),id,json.read(body,SaveMapping.class)));
    }
    @GetMapping(value="/models/{id}/mapping",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<CurrentMapping> currentMapping(@PathVariable String id){
        AiJson.query(Set.of());return R.ok(models.currentMapping(sessions.requireAiAdmin(),id));
    }
    @GetMapping(value="/models/{id}/revisions",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<AiContracts.Page<RevisionView>> revisions(@PathVariable String id,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize){
        AiJson.query(Set.of("page","pageSize"));return R.ok(models.revisions(sessions.requireAiAdmin(),id,page,pageSize));
    }
    @GetMapping(value="/models/{id}/revisions/{revision}",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<RevisionView> revision(@PathVariable String id,@PathVariable String revision){AiJson.query(Set.of());return R.ok(models.getRevision(sessions.requireAiAdmin(),id,revision));}
    @PostMapping(value="/models/{id}/prices",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public ResponseEntity<R<AiContracts.Accepted>> addPrice(@PathVariable String id,@RequestBody String body){
        AiJson.query(Set.of());sessions.requireAiAdmin();throw new org.dromara.web.enterprise.EnterpriseException(
            "LEGACY_MODEL_PRICE_WRITE_CLOSED",410,"旧价格版本登记入口已关闭，请在当前配置中保存价格；历史仍可查询");
    }
    @GetMapping(value="/models/{id}/prices",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<AiContracts.Page<PriceView>> prices(@PathVariable String id,@RequestParam(required=false) String modelRevision,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize){
        AiJson.query(Set.of("modelRevision","page","pageSize"));return R.ok(models.prices(sessions.requireAiAdmin(),id,modelRevision,page,pageSize));
    }
    @GetMapping(value="/models/{id}/prices/{priceRevision}",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<PriceView> price(@PathVariable String id,@PathVariable String priceRevision){AiJson.query(Set.of());return R.ok(models.getPrice(sessions.requireAiAdmin(),id,priceRevision));}
    @GetMapping(value="/models/{id}/prices/{priceRevision}/diagnostic-preflight",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<DiagnosticPreflight> diagnosticPreflight(@PathVariable String id,@PathVariable String priceRevision){
        AiJson.query(Set.of());return R.ok(preflight.inspect(sessions.requireAiAdmin(),id,priceRevision));
    }
}
