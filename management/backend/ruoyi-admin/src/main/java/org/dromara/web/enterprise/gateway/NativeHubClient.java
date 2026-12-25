package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.integration.AiContentHash;
import org.dromara.web.enterprise.integration.AiJson;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.io.ByteArrayOutputStream;
import java.util.*;
import java.util.function.Function;

import static java.nio.charset.StandardCharsets.UTF_8;

/** Native Hub transport. A submitting user never inherits the management key. */
@Component
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-management.enabled"},havingValue="true")
final class NativeHubClient {
    static final String SKILLS="/skill-hub/skills";
    static final String MARKET="/skill-hub/daswork";
    static final String PLUGINS="/skill-hub/codex-plugins";
    static final String SUBMISSIONS="/skill-hub/submissions";
    private final LiteLlmAdminAdapter transport;

    NativeHubClient(LiteLlmAdminAdapter transport) { this.transport=transport; }

    private static EnterpriseException failure(int status) {
        String message=switch(status) {
            case 400,422 -> "请检查 ZIP 结构、清单名称和版本号";
            case 403 -> "当前身份没有此操作权限";
            case 404 -> "资源不存在或已不可用";
            case 409 -> "版本或提交状态已变化，请刷新后重试";
            case 413 -> "上传包超过大小限制";
            case 429 -> "请求过于频繁或待审数量已达上限";
            default -> "插件中心服务暂不可用，请核对网关或扫描配置";
        };
        return new EnterpriseException("SKILLS_HUB_"+status,status>=400 && status<500 && status!=401?status:503,message);
    }

    private Map<String,Object> decode(LiteLlmAdminAdapter.Response response) {
        try {
            if(response.status()/100!=2) throw failure(response.status());
            return transport.decode(response.body());
        } finally { Arrays.fill(response.body(),(byte)0); }
    }

    @SuppressWarnings("unchecked")
    static Map<String,Object> object(Object value) {
        if(value instanceof Map<?,?> row) return (Map<String,Object>)row;
        throw failure(502);
    }
    static List<Map<String,Object>> rows(Object value) {
        if(value instanceof List<?> items) return items.stream().map(NativeHubClient::object).toList();
        throw failure(502);
    }

    private <T> T asMember(String user, String path, Function<char[],T> call) {
        if(!user.matches("[A-Za-z0-9_-]{1,128}")) throw AiJson.invalid();
        var account=object(decode(transport.exchange("GET","/user/info?user_id="+user,null)).get("user_info"));
        if(!user.equals(account.get("user_id")) || !"internal_user".equals(account.get("user_role"))) throw failure(403);
        String route=path.split("[?]",2)[0];
        var body=Map.of("user_id",user,"duration","1m","allowed_routes",List.of(route));
        var generated=decode(transport.exchangeForWrite("POST","/key/generate",NativeProtocolJson.write(body),"hub-member"));
        if(!(generated.get("key") instanceof String token) || !token.matches("[!-~]{16,256}")) throw failure(502);
        char[] key=token.toCharArray();
        try {
            if(!user.equals(generated.get("user_id"))) throw failure(403);
            return call.apply(key);
        } finally {
            Arrays.fill(key,'\0');
            var fingerprint=AiContentHash.sha256(token.getBytes(UTF_8));
            try {
                decode(transport.exchange("POST","/key/delete",NativeProtocolJson.write(Map.of("keys",List.of(fingerprint)))));
            } catch(EnterpriseException ex) {
                LoggerFactory.getLogger(getClass()).warn("Hub temporary user key cleanup pending expiry, code={}",ex.code());
            }
        }
    }

    Map<String,Object> request(String method, String path, Object body, String member) {
        byte[] bytes=body==null?new byte[0]:NativeProtocolJson.write(body).getBytes(UTF_8);
        Function<char[],Map<String,Object>> call=key->decode(transport.hub(method,path,bytes,"application/json",key,false));
        return member==null?call.apply(null):asMember(member,path,call);
    }

    Map<String,Object> get(String path) { return request("GET",path,null,null); }

    byte[] image(String itemId, String slot, String digest) {
        var response=transport.hubImage(MARKET+"/items/"+itemId+"/media/"+slot+"?sha256="+digest);
        if (response.status()!=200) throw failure(response.status());
        return response.body();
    }

    byte[] download(String path) {
        var response=transport.hub("GET",path,new byte[0],"application/json",null,true);
        if(response.status()!=200) throw failure(response.status());
        return response.body();
    }

    Map<String,Object> upload(String method,String path,Map<String,String> fields,byte[] file,String user) {
        String boundary=UUID.randomUUID().toString();
        var out=new ByteArrayOutputStream();
        fields.forEach((name,value)->out.writeBytes(("--"+boundary+"\r\nContent-Disposition: form-data; name=\""
            +name+"\"\r\n\r\n"+value+"\r\n").getBytes(UTF_8)));
        out.writeBytes(("--"+boundary+"\r\nContent-Disposition: form-data; name=\"file\"; filename=\"upload.zip\"\r\n"
            +"Content-Type: application/zip\r\n\r\n").getBytes(UTF_8));
        out.writeBytes(file);
        out.writeBytes(("\r\n--"+boundary+"--\r\n").getBytes(UTF_8));
        return asMember(user,path,key->decode(transport.hub(method,path,out.toByteArray(),
            "multipart/form-data; boundary="+boundary,key,false)));
    }
}
