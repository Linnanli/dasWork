package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.*;
import java.util.*;

@SaIgnore @RestController
@RequestMapping(value="/enterprise/ai/mcp",headers="X-Daswork-AI-Contract=LITELLM_NATIVE_V1")
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-credential.enabled","enterprise.ai.native-management.enabled"},havingValue="true")
public final class ManagedMcpAdminController {
    private final EnterpriseSessions sessions;
    private final ManagedMcpGateway gateway;
    private final ManagedMcpRepository repo;
    private final NativeSessionAccessService access;
    private final AiJson json;

    public ManagedMcpAdminController(EnterpriseSessions sessions, NativeCredentialConfiguration.ConfiguredRuntime runtime,
                                     EnterpriseStore store, NativeSessionAccessService access, AiJson json) {
        this.sessions=sessions;
        this.gateway=new ManagedMcpGateway(runtime.mcpTransport());
        this.repo=new ManagedMcpRepository(store);
        this.access=access;
        this.json=json;
    }

    record Row(ManagedMcpRepository.Entry publication, ManagedMcpGateway.Configuration config) {}
    @GetMapping public R<List<Row>> list() {
        sessions.requireAiAdmin();
        var configurations=gateway.configurations();
        var publications=new LinkedHashMap<String,ManagedMcpRepository.Entry>();
        repo.entries(null).forEach(e->publications.put(e.serverId(),e));
        var rows=new ArrayList<Row>();
        for (var c : configurations.values())
            rows.add(new Row(display(c,publications.remove(c.serverId())),c));
        publications.values().forEach(e->rows.add(new Row(e,null)));
        return R.ok(rows);
    }

    private static final ManagedMcpRepository.Scope UNPUBLISHED =
        new ManagedMcpRepository.Scope(false,false,List.of(),List.of(),List.of());

    private static ManagedMcpRepository.Entry display(ManagedMcpGateway.Configuration c,ManagedMcpRepository.Entry e) {
        // Older publications predate mcp_info. An explicitly cleared icon must stay cleared.
        String alias=Objects.toString(c.alias(),c.serverId());
        return new ManagedMcpRepository.Entry(c.serverId(),alias,
            c.name()!=null ? c.name() : e!=null ? e.name() : alias,c.icon()==null && e!=null ? e.icon() : c.icon(),
            "oauth2".equals(c.auth()),e==null ? UNPUBLISHED : e.scope(),e!=null && e.syncPending());
    }

    private ManagedMcpRepository.Entry configuration(String id) {
        var c=gateway.configurations().get(id);
        if (c==null) throw new EnterpriseException("MCP_CONFIG_MISSING",409,"网关配置缺失，请刷新");
        var local=repo.publication(id).orElse(null);
        var entry=display(c,local);
        if (!entry.alias().matches("[a-z][a-z0-9_]{1,63}") || local!=null && !entry.alias().equals(local.alias()))
            throw new EnterpriseException("MCP_ALIAS_CONFLICT",409,"请核对网关服务别名");
        if (c.allowAllKeys()) throw new EnterpriseException("MCP_PUBLIC",409,"请先关闭网关的全局访问权限");
        return entry;
    }

    @PostMapping("/{mode:preview|diagnose}") public R<List<String>> test(@PathVariable String mode,@RequestBody String body) {
        sessions.requireAiAdmin();
        return R.ok(gateway.test(json.read(body,ManagedMcpGateway.Draft.class),mode.equals("preview")));
    }

    @PostMapping public synchronized R<ManagedMcpRepository.Entry> save(@RequestBody String body) {
        sessions.requireAiAdmin();
        var draft=json.read(body,ManagedMcpGateway.Draft.class);
        var current=draft.serverId()==null ? null : configuration(draft.serverId());
        if (current!=null) {
            if (current.scope().enabled() || current.syncPending() || !current.alias().equals(draft.alias()))
                throw new EnterpriseException("MCP_EDIT_CONFLICT",409,"请先停用连接器，已有别名不可更改");
        }
        String id=gateway.save(draft);
        return R.ok(new ManagedMcpRepository.Entry(id,draft.alias(),draft.name(),draft.icon(),"oauth2".equals(draft.auth()),
            current==null ? UNPUBLISHED : current.scope(),false));
    }

    @PostMapping("/{id}/publish") public synchronized R<ManagedMcpRepository.Entry> publish(@PathVariable String id,@RequestBody String body) {
        sessions.requireAiAdmin();
        var scope=json.read(body,ManagedMcpRepository.Scope.class);
        // Revocation must still work when the remote configuration has disappeared.
        var entry=scope.enabled() ? configuration(id) : repo.require(id,null);
        return R.ok(repo.publish(entry,scope,access));
    }

    @DeleteMapping("/{id}") public synchronized R<Void> remove(@PathVariable String id) {
        sessions.requireAiAdmin();
        var e=repo.publication(id).orElse(null);
        if (e!=null && e.scope().enabled()) throw new EnterpriseException("MCP_STILL_ENABLED",409,"请先停用连接器");
        if (e!=null && e.syncPending()) repo.publish(e,e.scope(),access);
        gateway.delete(id);
        if (e!=null) repo.remove(id);
        return R.ok();
    }
}
