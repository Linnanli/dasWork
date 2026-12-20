package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiJson;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.stream.Collectors;

/** Only typed MCP operations cross the pinned transport. Raw gateway replies never reach a browser. */
final class ManagedMcpGateway {
    private final LiteLlmAdminAdapter http;
    ManagedMcpGateway(LiteLlmAdminAdapter http) { this.http=http; }

    record Draft(String serverId, String name, String alias, String description, String icon, String transport,
                 String url, String auth, String secret, String clientId, List<String> scopes,
                 String issuer, String authorizationUrl, String tokenUrl, List<String> tools) {
        @Override public String toString() { return "MCP configuration [redacted]"; }
        private void oauthUrl(Map<String,Object> body, String field, String value) {
            // LiteLLM PUT preserves omitted fields. An explicitly cleared input restores discovery.
            if (value==null) return;
            if (!value.isBlank()) body.put(field,https(value));
            else if (serverId!=null) body.put(field,null);
        }
        Map<String,Object> body() {
            if (name==null || name.isBlank() || name.length()>128 || alias==null ||
                !alias.matches("[a-z][a-z0-9_]{1,63}") || !List.of("http","sse","openapi").contains(transport)
                || !List.of("none","bearer_token","oauth2").contains(auth)) throw AiJson.invalid();
            if (icon!=null && !icon.isBlank()) https(icon);
            var b=new LinkedHashMap<String,Object>();
            if (serverId!=null) b.put("server_id",AiJson.uuid(serverId).toString());
            // Keep the tool prefix stable. The gateway also stores the editable display metadata.
            b.put("mcp_info",Map.of("daswork_display_name",name,"daswork_icon",Objects.toString(icon,"")));
            b.put("server_name",alias);
            b.put("alias",alias);
            b.put("description",description);
            b.put("transport","openapi".equals(transport)?"http":transport);
            boolean openapi="openapi".equals(transport);
            b.put(openapi?"spec_path":"url",https(url));
            if (serverId!=null) b.put(openapi?"url":"spec_path",null);
            b.put("allow_all_keys",false);
            b.put("auth_type",auth);
            b.put("allowed_tools",tools==null ? List.of() : tools.stream().filter(t->!t.isBlank()).distinct().toList());
            var credentials=new HashMap<String,Object>();
            if ("bearer_token".equals(auth)) {
                if (secret==null || secret.isBlank()) throw AiJson.invalid();
                credentials.put("auth_value",secret);
            } else if ("oauth2".equals(auth)) {
                b.put("oauth2_flow","authorization_code");
                if (clientId!=null && !clientId.isBlank()) credentials.put("client_id",clientId);
                if (secret!=null && !secret.isBlank()) credentials.put("client_secret",secret);
                if (scopes!=null) credentials.put("scopes",scopes);
                oauthUrl(b,"issuer",issuer);
                oauthUrl(b,"authorization_url",authorizationUrl);
                oauthUrl(b,"token_url",tokenUrl);
            }
            b.put("credentials",credentials);
            return b;
        }
    }
    static String https(String value) {
        if (publicEndpoint(value)==null) throw AiJson.invalid();
        return value;
    }
    // Entries created directly in LiteLLM can contain credentials in the URL.
    private static String publicEndpoint(Object raw) {
        if (!(raw instanceof String value)) return null;
        try {
            var u=URI.create(value);
            if ("https".equals(u.getScheme()) && u.getHost()!=null && u.getUserInfo()==null && u.getFragment()==null
                && u.getRawQuery()==null && u.getHost().contains(".") && !u.getHost().matches("[0-9.]+"))
                return value;
        } catch (IllegalArgumentException ignored) { }
        return null;
    }
    private static EnterpriseException failed() { return new EnterpriseException("MCP_GATEWAY_FAILED",502,"连接器网关未确认操作，请核对配置和权限"); }
    private static Object read(LiteLlmAdminAdapter.Response r, boolean discard) {
        try {
            if (r.status()<200 || r.status()>=300) throw failed();
            if (discard || r.body().length==0) return Map.of();
            return NativeProtocolJson.read(r.body());
        } finally { Arrays.fill(r.body(),(byte)0); }
    }
    private Object admin(String method,String path,Object data) {
        return read(http.exchange(method,path,data==null ? null : NativeProtocolJson.write(data)),false);
    }

    private static Map<?,?> object(Object raw) {
        if (raw instanceof Map<?,?> m) return m;
        throw failed();
    }
    private static List<?> list(Object raw) {
        if (raw instanceof List<?> a) return a;
        throw failed();
    }

    record Configuration(String serverId, String description, String url, String transport, String auth,
                         String issuer, String authorizationUrl, String tokenUrl, List<String> scopes, Object tools,
                         String alias, String name, String icon, boolean allowAllKeys) {}
    Map<String,Configuration> configurations() {
        var configs = new LinkedHashMap<String,Configuration>();
        for (var row : list(admin("GET","/v1/mcp/server",null))) {
            var m=object(row);
            String id=(String)m.get("server_id");
            boolean spec=m.get("spec_path")!=null;
            var scopes=m.get("credentials") instanceof Map<?,?> c && c.get("scopes") instanceof List<?> values
                ? values.stream().filter(String.class::isInstance).map(String.class::cast).toList() : null;
            var info=m.get("mcp_info") instanceof Map<?,?> metadata ? metadata : Map.of();
            String alias=m.get("alias") instanceof String a && !a.isBlank() ? a : (String)m.get("server_name");
            String name=info.get("daswork_display_name") instanceof String label && !label.isBlank() && label.length()<=128 ? label : null;
            String icon=info.containsKey("daswork_icon") ? Objects.toString(publicEndpoint(info.get("daswork_icon")),"") : null;
            configs.put(id,new Configuration(id,(String)m.get("description"),publicEndpoint(m.get(spec?"spec_path":"url")),
                spec?"openapi":(String)m.get("transport"),(String)m.get("auth_type"),publicEndpoint(m.get("issuer")),
                publicEndpoint(m.get("authorization_url")),publicEndpoint(m.get("token_url")),scopes,m.get("allowed_tools"),
                alias,name,icon,Boolean.TRUE.equals(m.get("allow_all_keys"))));
        }
        return configs;
    }

    String save(Draft draft) {
        var body=draft.body();
        String expected=draft.serverId==null ? UUID.randomUUID().toString() : draft.serverId;
        body.put("server_id",expected);
        Map<?,?> m;
        try {
            m=object(admin(draft.serverId==null?"POST":"PUT","/v1/mcp/server",body));
        } catch (EnterpriseException ex) {
            // Only a new ID proves that a create succeeded. A previous version can still exist after a lost PUT.
            if (draft.serverId!=null || !"NATIVE_CREDENTIAL_RESULT_UNKNOWN".equals(ex.code())) throw ex;
            var saved=configurations().get(expected);
            if (saved==null || !draft.alias.equals(saved.alias()) || saved.allowAllKeys()) throw ex;
            return expected;
        }
        String id=AiJson.uuid((String)m.get("server_id")).toString();
        if (!expected.equals(id) || !draft.alias.equals(m.get("alias"))
            || Boolean.TRUE.equals(m.get("allow_all_keys"))) throw failed();
        return id;
    }

    List<String> test(Draft draft, boolean preview) {
        var m=object(admin("POST","/mcp-rest/test/"+(preview?"tools/list":"connection"),draft.body()));
        if (!preview) {
            if (!"ok".equals(m.get("status"))) throw failed();
            return List.of();
        }
        if (Boolean.TRUE.equals(m.get("error"))) throw failed();
        return list(m.get("tools")).stream().map(t -> (String)object(t).get("name")).distinct().sorted().toList();
    }

    void delete(String id) {
        var path="/v1/mcp/server/"+AiJson.uuid(id);
        try {
            var response=http.exchange("DELETE",path,null);
            if (response.status()==404) Arrays.fill(response.body(),(byte)0);
            else read(response,true);
        } catch (EnterpriseException ex) {
            // A timeout can arrive after LiteLLM committed the delete. Do not replay the write.
            if (!"NATIVE_CREDENTIAL_RESULT_UNKNOWN".equals(ex.code())) throw ex;
        }
        // This also reconciles a previous attempt whose read-back did not complete.
        if (configurations().containsKey(id)) throw failed();
    }

    record Credential(String connectedAt, String expiresAt) {}
    Map<String,Credential> credentials(char[] key) {
        var response=http.employeeMcp("GET","/v1/mcp/user-credentials",null,key);
        // A blocked session Key is still a valid desktop login. Do not classify it as an OAuth failure.
        if (response.status()==401 || response.status()==403) {
            Arrays.fill(response.body(),(byte)0);
            throw new EnterpriseException("MCP_PAUSED",409,"会话权限暂不可用");
        }
        var rows=list(read(response,false));
        var result=new HashMap<String,Credential>();
        for (var row:rows) {
            var m=object(row);
            if (Boolean.TRUE.equals(m.get("has_credential")))
                result.put((String)m.get("server_id"),new Credential((String)m.get("connected_at"),(String)m.get("expires_at")));
        }
        return result;
    }
    void disconnect(char[] key,String id) {
        read(http.employeeMcp("DELETE","/v1/mcp/server/"+AiJson.uuid(id)+"/oauth-user-credential",null,key),true);
        if (credentials(key).containsKey(id)) throw failed();
    }
    static String form(Map<String,String> pairs) {
        return pairs.entrySet().stream().map(e->e.getKey()+"="+URLEncoder.encode(e.getValue(),StandardCharsets.UTF_8))
            .collect(Collectors.joining("&"));
    }
    void exchange(char[] key,String id,String code,String verifier,String callback,Credential previous) {
        String payload=form(Map.of("grant_type","authorization_code","code",code,"code_verifier",verifier,"redirect_uri",callback));
        // The native token exchange persists the credential. Never decode or submit the token a second time.
        read(http.employeeMcp("POST","/v1/mcp/server/oauth/"+AiJson.uuid(id)+"/token",payload,key),true);
        var saved=credentials(key).get(id);
        if (saved==null || saved.equals(previous)) throw failed();
    }
}
