package org.dromara.web.enterprise.gateway;

import cn.dev33.satoken.annotation.SaIgnore;
import org.dromara.common.core.domain.R;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.EnterpriseSessions.DesktopOrigin;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Function;

@SaIgnore @RestController @RequestMapping("/desktop/ai/mcp")
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-credential.enabled","enterprise.ai.native-management.enabled"},havingValue="true")
public final class DesktopManagedMcpController {
    private final EnterpriseSessions sessions;
    private final NativeSessionKeyService keys;
    private final ManagedMcpRepository repo;
    private final ManagedMcpGateway gateway;
    private final AiJson json;
    private final String origin;
    private final String callback;
    private final SecureRandom random=new SecureRandom();
    // Single-instance deployment. Only short-lived PKCE transactions live here, never a Key or OAuth token.
    private final Map<String,Flow> flows=new HashMap<>();
    private record Grant(long user, String server) {}
    // Guard only the commit for the same employee and server. Network I/O runs outside the monitor.
    private final Set<Grant> writing=new HashSet<>();

    private void replaceFlow(Grant grant) {
        if (writing.contains(grant)) throw new EnterpriseException("MCP_BUSY",409,"授权正在更新，请稍后再试");
        var now=Instant.now();
        flows.values().removeIf(f -> !f.phase.equals("exchanging") &&
            (!now.isBefore(f.deadline) || f.grant.equals(grant)));
    }
    private static final Base64.Encoder URL=Base64.getUrlEncoder().withoutPadding();

    public DesktopManagedMcpController(EnterpriseSessions sessions, NativeSessionKeyService keys, EnterpriseStore store,
        NativeCredentialConfiguration.ConfiguredRuntime runtime,AiJson json,
        @Value("${enterprise.ai.native-credential.inference-base-url:}") String inference,
        @Value("${enterprise.ai.mcp.public-base:}") String base) {
        this.sessions=sessions;
        this.keys=keys;
        this.repo=new ManagedMcpRepository(store);
        this.gateway=new ManagedMcpGateway(runtime.mcpTransport());
        this.json=json;
        this.origin=inference.isBlank()?"":URI.create(inference).resolve("/").toString();
        this.callback=base.replaceAll("/+$","")+"/desktop/ai/mcp/callback";
    }

    record App(String serverId,String alias,String name,boolean oauth,String status, List<ManagedMcpRepository.Binding> bindings) {}
    record Target(String serverId) {}
    record Ticket(String flowId) {}
    record Result(String status) {}

    private DesktopOrigin current() {
        var actor=sessions.requireDesktop();
        return sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference());
    }

    private <T> T employee(DesktopOrigin actor,Function<char[],T> operation) {
        var result=new AtomicReference<T>();
        var status=keys.useExisting(actor,(identity,key)->result.set(operation.apply(key)));
        if (status.state()!=NativeSessionKeyService.State.READY)
            throw new EnterpriseException("MCP_PAUSED",409,"会话权限暂不可用");
        return result.get();
    }
    private static String status(ManagedMcpRepository.Entry e, Map<String,ManagedMcpGateway.Credential> saved) {
        if (saved==null) return "failed";
        if (!e.oauth()) return "connected";
        if (!saved.containsKey(e.serverId())) return "disconnected";
        // Expired access tokens may be refreshed by LiteLLM at invocation time.
        return "connected";
    }

    @GetMapping public R<List<App>> directory() {
        var actor=current();
        var entries=repo.entries(actor.userId());
        if (entries.isEmpty()) return R.ok(List.of());
        Map<String,ManagedMcpGateway.Credential> saved;
        try { saved=employee(actor,gateway::credentials); }
        catch (EnterpriseException ex) {
            if (ex.status()==401 || ex.status()==403) throw ex;
            if ("MCP_PAUSED".equals(ex.code())) return R.ok(entries.stream()
                .map(e -> new App(e.serverId(),e.alias(),e.name(),e.oauth(),"paused",e.scope().bindings())).toList());
            saved=null;
        }
        final var credentials=saved;
        return R.ok(entries.stream().map(e -> new App(e.serverId(),e.alias(),e.name(),e.oauth(),status(e,credentials),e.scope().bindings())).toList());
    }

    private ManagedMcpRepository.Entry oauth(DesktopOrigin actor,String id) {
        var entry=repo.require(id,actor.userId());
        if (!entry.oauth()) throw AiJson.invalid();
        return entry;
    }

    @PostMapping("/disconnect") public R<Result> disconnect(@RequestBody String body) {
        var actor=current();
        var e=oauth(actor,json.read(body,Target.class).serverId());
        var grant=new Grant(actor.userId(),e.serverId());
        synchronized(flows) {
            replaceFlow(grant);
            writing.add(grant);
        }
        try {
            var result=employee(actor,key->{
                gateway.disconnect(key,e.serverId());
                return new Result("disconnected");
            });
            return R.ok(result);
        } finally {
            synchronized(flows) { writing.remove(grant); }
        }
    }

    private String randomId() {
        byte[] b=new byte[32];
        random.nextBytes(b);
        return URL.encodeToString(b);
    }
    private final class Flow {
        final DesktopOrigin actor;
        final Grant grant;
        final String id,alias;
        final String state=randomId(),verifier=randomId();
        final Instant deadline=Instant.now().plusSeconds(300);
        final ManagedMcpGateway.Credential previous;
        String phase="created";
        Flow(DesktopOrigin actor,ManagedMcpRepository.Entry e,ManagedMcpGateway.Credential previous) {
            this.actor=actor;
            this.grant=new Grant(actor.userId(),e.serverId());
            this.id=e.serverId();
            this.alias=e.alias();
            this.previous=previous;
        }
    }

    @PostMapping("/connect") public R<Ticket> connect(@RequestBody String body) {
        var actor=current();
        var e=oauth(actor,json.read(body,Target.class).serverId());
        ManagedMcpGateway.https(callback);
        ManagedMcpGateway.https(origin);
        var previous=employee(actor,key->gateway.credentials(key).get(e.serverId()));
        var ticket=new Ticket(randomId());
        synchronized(flows) {
            replaceFlow(new Grant(actor.userId(),e.serverId()));
            if (flows.size()>=2048) throw new EnterpriseException("MCP_BUSY",429,"授权请求过多，请稍后再试");
            flows.put(ticket.flowId,new Flow(actor,e,previous));
        }
        return R.ok(ticket);
    }

    @GetMapping("/start/{ticket}") public ResponseEntity<Void> start(@PathVariable String ticket) throws NoSuchAlgorithmException {
        synchronized(flows) {
            var f=flows.get(ticket);
            if (f==null || !f.phase.equals("created") || !Instant.now().isBefore(f.deadline)) throw AiJson.invalid();
            f.phase="authorizing";
            var challenge=URL.encodeToString(MessageDigest.getInstance("SHA-256").digest(f.verifier.getBytes(StandardCharsets.US_ASCII)));
            var query=ManagedMcpGateway.form(Map.of("state",f.state,"code_challenge",challenge,"code_challenge_method","S256",
                "response_type","code","redirect_uri",callback));
            return ResponseEntity.status(302).cacheControl(CacheControl.noStore()).header("Referrer-Policy","no-referrer")
                .location(URI.create(origin+f.alias+"/authorize?"+query)).build();
        }
    }

    @GetMapping(value="/callback",produces="text/plain;charset=UTF-8")
    public ResponseEntity<String> finish(@RequestParam String state,@RequestParam(required=false) String code,
                                         @RequestParam(required=false) String error) {
        Flow f;
        synchronized(flows) {
            f=flows.values().stream().filter(v->v.phase.equals("authorizing") && v.state.equals(state)
                && Instant.now().isBefore(v.deadline)).findFirst().orElseThrow(AiJson::invalid);
            if (!writing.add(f.grant)) throw AiJson.invalid();
            f.phase="exchanging";
        }
        String result="failed";
        try {
            if ("access_denied".equals(error)) result="cancelled";
            else if (error==null && code!=null && !code.isBlank() && code.length()<=8192) {
                var a=sessions.requireDesktopOrigin(f.actor.userId(),f.actor.authVersion(),f.actor.reference());
                oauth(a,f.id);
                employee(a,key->{gateway.exchange(key,f.id,code,f.verifier,callback,f.previous);return true;});
                result="connected";
            }
        } finally { synchronized(flows) { writing.remove(f.grant); f.phase=result; } }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).header("Referrer-Policy","no-referrer")
            .body(result.equals("connected")?"连接成功，请返回 dasCowork。":"授权未完成，请返回 dasCowork 重试。");
    }

    @PostMapping("/result") public R<Result> result(@RequestBody String body) {
        var actor=current();
        var id=json.read(body,Ticket.class).flowId;
        synchronized(flows) {
            var f=flows.get(id);
            if (f==null || actor.userId()!=f.actor.userId() || !actor.reference().equals(f.actor.reference())) throw AiJson.invalid();
            if (!f.phase.equals("exchanging") && !Instant.now().isBefore(f.deadline)) f.phase="expired";
            if (Set.of("created","authorizing","exchanging").contains(f.phase)) return R.ok(new Result("authorizing"));
            flows.remove(id);
            return R.ok(new Result(f.phase));
        }
    }
}
