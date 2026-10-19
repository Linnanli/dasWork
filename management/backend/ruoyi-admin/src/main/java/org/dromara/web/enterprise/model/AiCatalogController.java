package org.dromara.web.enterprise.model;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.ResponseEntity;
import java.util.Set;
import static org.dromara.web.enterprise.model.AiCatalogContracts.*;
import static org.dromara.web.enterprise.integration.AiContracts.Page;

/** T04's strict Web catalog contracts. All reads and writes require the current administrator session. */
@RestController
@RequestMapping("/enterprise/ai")
@SaIgnore
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class AiCatalogController {
    private final EnterpriseSessions sessions; private final ProviderConfigurationService providers;
    private final ModelCatalogService models; private final AiJson json; private final ModelRetirementService retirement;
    public AiCatalogController(EnterpriseSessions sessions,ProviderConfigurationService providers,ModelCatalogService models,AiJson json,ModelRetirementService retirement){
        this.sessions=sessions;this.providers=providers;this.models=models;this.json=json;this.retirement=retirement;
    }
    @GetMapping("/providers")
    public R<Page<ProviderView>> providers(@RequestParam(required=false) String search,@RequestParam(required=false) ProviderState state,
        @RequestParam(required=false) String protocolProfileId,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize){
        AiJson.query(Set.of("search","state","protocolProfileId","page","pageSize"));
        return R.ok(providers.list(sessions.requireAiAdmin(),search,state,protocolProfileId,page,pageSize));
    }
    @GetMapping("/providers/{id}")
    public R<ProviderView> provider(@PathVariable String id){AiJson.query(Set.of());return R.ok(providers.get(sessions.requireAiAdmin(),id));}
    @GetMapping("/providers/{id}/config-revisions")
    public R<Page<ProviderConfigView>> configs(@PathVariable String id,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize){
        AiJson.query(Set.of("page","pageSize"));return R.ok(providers.configs(sessions.requireAiAdmin(),id,page,pageSize));
    }
    @PostMapping("/providers")
    public R<ProviderView> createProvider(@RequestBody String body){AiJson.query(Set.of());return R.ok(providers.create(sessions.requireAiAdmin(),json.read(body,CreateProvider.class)));}
    @PutMapping("/providers/{id}")
    public R<ProviderView> updateProvider(@PathVariable String id,@RequestBody String body){AiJson.query(Set.of());return R.ok(providers.update(sessions.requireAiAdmin(),id,json.read(body,UpdateProvider.class)));}
    @DeleteMapping("/providers/{id}")
    public R<ProviderView> deleteProvider(@PathVariable String id,@RequestBody String body){AiJson.query(Set.of());return R.ok(providers.archive(sessions.requireAiAdmin(),id,json.read(body,DeleteProvider.class)));}
    @GetMapping("/models")
    public R<Page<ModelView>> models(@RequestParam(required=false) String search,@RequestParam(required=false) String providerId,
        @RequestParam(required=false) Boolean enabled,@RequestParam(required=false) String checkStatus,@RequestParam(defaultValue="displayName") String sort,
        @RequestParam(defaultValue="asc") String order,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize){
        AiJson.query(Set.of("search","providerId","enabled","checkStatus","sort","order","page","pageSize"));
        return R.ok(models.list(sessions.requireAiAdmin(),search,providerId,enabled,checkStatus,sort,order,page,pageSize));
    }
    @GetMapping("/models/{id}")
    public R<ModelView> model(@PathVariable String id,@RequestParam(required=false) String subjectType,@RequestParam(required=false) String subjectId){
        AiJson.query(Set.of("subjectType","subjectId"));return R.ok(models.get(sessions.requireAiAdmin(),id,subjectType,subjectId));
    }
    @PostMapping("/models")
    public R<ModelView> createModel(@RequestBody String body){AiJson.query(Set.of());return R.ok(models.create(sessions.requireAiAdmin(),json.read(body,CreateModel.class)));}
    @PutMapping("/models/{id}")
    public R<ModelView> updateModel(@PathVariable String id,@RequestBody String body){AiJson.query(Set.of());return R.ok(models.update(sessions.requireAiAdmin(),id,json.read(body,UpdateModel.class)));}
    @GetMapping(value="/models/{id}/revisions",headers="!X-Daswork-AI-Contract")
    public R<Page<RevisionView>> revisions(@PathVariable String id,@RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize){
        AiJson.query(Set.of("page","pageSize"));return R.ok(models.revisions(sessions.requireAiAdmin(),id,page,pageSize));
    }
    @GetMapping(value="/models/{id}/revisions/{revision}",headers="!X-Daswork-AI-Contract")
    public R<RevisionView> revision(@PathVariable String id,@PathVariable String revision){AiJson.query(Set.of());return R.ok(models.getRevision(sessions.requireAiAdmin(),id,revision));}
    @PostMapping(value="/models/{id}/revisions",headers="!X-Daswork-AI-Contract")
    public R<RevisionResult> addRevision(@PathVariable String id,@RequestBody String body){AiJson.query(Set.of());return R.ok(models.addRevision(sessions.requireAiAdmin(),id,json.read(body,CreateRevision.class)));}
    @PostMapping("/models/{id}/revisions/{revision}/retire")
    public ResponseEntity<R<org.dromara.web.enterprise.integration.AiContracts.Accepted>> retire(@PathVariable String id,@PathVariable String revision,@RequestBody String body){
        AiJson.query(Set.of());var actor=sessions.requireAiAdmin();
        return ResponseEntity.status(202).body(R.ok(retirement.retire(actor,sessions.aiOriginReference(),id,revision,json.read(body,RetireRevision.class))));
    }
    @GetMapping(value="/models/{id}/prices",headers="!X-Daswork-AI-Contract")
    public R<Page<PriceView>> prices(@PathVariable String id,@RequestParam(required=false) String modelRevision,
        @RequestParam(defaultValue="1") int page,@RequestParam(defaultValue="20") int pageSize){
        AiJson.query(Set.of("modelRevision","page","pageSize"));return R.ok(models.prices(sessions.requireAiAdmin(),id,modelRevision,page,pageSize));
    }
    @GetMapping(value="/models/{id}/prices/{priceRevision}",headers="!X-Daswork-AI-Contract")
    public R<PriceView> price(@PathVariable String id,@PathVariable String priceRevision){AiJson.query(Set.of());return R.ok(models.getPrice(sessions.requireAiAdmin(),id,priceRevision));}
    @PostMapping(value="/models/{id}/prices",headers="!X-Daswork-AI-Contract")
    public R<PriceResult> addPrice(@PathVariable String id,@RequestBody String body){AiJson.query(Set.of());return R.ok(models.addPrice(sessions.requireAiAdmin(),id,json.read(body,CreatePrice.class)));}
}
