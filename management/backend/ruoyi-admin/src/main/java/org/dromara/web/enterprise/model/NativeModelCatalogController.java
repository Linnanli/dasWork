package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.Set;
import static org.dromara.web.enterprise.model.NativeModelCatalogContracts.*;

/** Historical model and price revisions. */
@RestController @SaIgnore
@RequestMapping("/enterprise/ai")
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeModelCatalogController {
    private final EnterpriseSessions sessions;private final NativeModelCatalogService models;private final NativeModelDiagnosticPreflightService preflight;
    public NativeModelCatalogController(EnterpriseSessions sessions,NativeModelCatalogService models,NativeModelDiagnosticPreflightService preflight){this.sessions=sessions;this.models=models;this.preflight=preflight;}
    @GetMapping(value="/models/{id}/revisions",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<AiContracts.Page<RevisionView>> revisions(@PathVariable String id,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize){
        AiJson.query(Set.of("page","pageSize"));return R.ok(models.revisions(sessions.requireAiAdmin(),id,page,pageSize));
    }
    @GetMapping(value="/models/{id}/revisions/{revision}",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
    public R<RevisionView> revision(@PathVariable String id,@PathVariable String revision){AiJson.query(Set.of());return R.ok(models.getRevision(sessions.requireAiAdmin(),id,revision));}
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
