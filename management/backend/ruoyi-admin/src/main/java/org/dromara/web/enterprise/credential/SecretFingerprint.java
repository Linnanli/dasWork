package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiJson;
import tools.jackson.databind.json.JsonMapper;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.*;
import static org.dromara.web.enterprise.credential.SecretVersionStore.*;

/** Independent inner HMAC with a fixed, explicitly versioned canonical form. No naked secret hashes. */
final class SecretFingerprint {
    static final String ALGORITHM = "HMAC_SHA256";
    static final String CANONICAL = "SECRET_FIELDS_V1";
    private final JsonMapper json;
    private final String current;
    private final Map<String, byte[]> keys;
    SecretFingerprint(JsonMapper json, String current, Map<String, byte[]> keys) {
        this.json=json; this.current=current; this.keys=keys;
    }
    Fingerprint create(Request request) { return new Fingerprint(hash(request,current,ALGORITHM,CANONICAL),current,ALGORITHM,CANONICAL); }
    void verify(Request request, Fingerprint original) {
        if (original == null || original.hash() == null || !original.hash().matches("[0-9a-f]{64}")) throw CommandDigest.unavailable();
        String actual=hash(request,original.keyId(),original.algorithm(),original.canonicalVersion());
        if (!MessageDigest.isEqual(HexFormat.of().parseHex(original.hash()),HexFormat.of().parseHex(actual))) throw CommandDigest.conflict();
    }
    private String hash(Request request,String id,String algorithm,String version) {
        if (!ALGORITHM.equals(algorithm) || !CANONICAL.equals(version) || id == null || !keys.containsKey(id)) throw CommandDigest.unavailable();
        try {
            var input=new TreeMap<String,Object>();
            input.put("instanceId",request.instanceId()); input.put("actorId",request.actorId()); input.put("commandId",request.commandId());
            input.put("providerId",request.providerId()); input.put("baseCredentialVersion",request.base()==null?null:request.base().credentialVersion());
            input.put("mutation",request.mutation().name());
            input.put("fields",request.fields().stream().map(field -> {
                var item=new TreeMap<String,Object>(); item.put("field",field.field()); item.put("action",field.action().name());
                if (field.action()==Action.REPLACE) item.put("value",field.value()); return item;
            }).toList());
            byte[] bytes=json.writeValueAsString(input).getBytes(StandardCharsets.UTF_8);
            try {
                Mac mac=Mac.getInstance("HmacSHA256"); mac.init(new SecretKeySpec(keys.get(id),"HmacSHA256"));
                return HexFormat.of().formatHex(mac.doFinal(bytes));
            } finally { Arrays.fill(bytes,(byte)0); }
        } catch (GeneralSecurityException failure) { throw CommandDigest.unavailable(); }
    }
    static Request normalize(Request request) {
        if (request==null || request.instanceId()<1 || request.actorId()<1 || request.providerId()<1 || request.credentialVersion()<1
            || request.mutation()==null || request.fields()==null || request.fields().isEmpty() || request.fields().size()>32) throw AiJson.invalid();
        String command=AiJson.uuid(request.commandId()).toString();
        if (request.base()!=null && (request.base().credentialVersion()<1 || !validRef(request.base().secretRef()))) throw AiJson.invalid();
        var fields=new TreeMap<String,Field>();
        for (Field field:request.fields()) {
            if (field==null || field.field()==null || !field.field().matches("[A-Za-z][A-Za-z0-9_]{0,63}") || field.action()==null) throw AiJson.invalid();
            Action action=field.action(); String value=field.value();
            if (action==Action.REPLACE && "apiKey".equals(field.field()) && "".equals(value)) { action=Action.KEEP; value=null; }
            if (action==Action.REPLACE) {
                if (value==null || value.isBlank() || value.length()>8192 || value.contains("***") || value.contains("•••")
                    || value.equals("[REDACTED]") || value.matches("凭据版本[0-9]+已配置")
                    || value.codePoints().anyMatch(c -> Character.isISOControl(c) || c>=0xD800 && c<=0xDFFF)) throw AiJson.invalid();
            } else if (value!=null) throw AiJson.invalid();
            if (request.mutation()==Mutation.REPLACE && action==Action.DELETE
                || request.mutation()==Mutation.DELETE_FIELDS && action!=Action.DELETE) throw AiJson.invalid();
            if (fields.putIfAbsent(field.field(),new Field(field.field(),action,value))!=null) throw AiJson.invalid();
        }
        if (request.mutation()==Mutation.REPLACE && fields.values().stream().noneMatch(field -> field.action()==Action.REPLACE)) throw AiJson.invalid();
        return new Request(request.instanceId(),request.actorId(),command,request.providerId(),request.base(),request.credentialVersion(),
            request.mutation(),List.copyOf(fields.values()));
    }
    static String reference(Request request) { return "sv1."+request.instanceId()+"."+request.commandId(); }
    static boolean validRef(String ref) { return ref!=null && ref.matches("sv1\\.[1-9][0-9]{0,18}\\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"); }
}
