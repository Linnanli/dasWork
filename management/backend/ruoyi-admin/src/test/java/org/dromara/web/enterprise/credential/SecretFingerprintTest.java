package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.dromara.web.enterprise.credential.SecretVersionStore.*;
import static org.junit.jupiter.api.Assertions.*;

/** Independent golden canonical vector and fail-closed historical rules; payload values are never used as public command input. */
@Tag("dev")
class SecretFingerprintTest {
    private final byte[] key="0123456789abcdef0123456789abcdef".getBytes(StandardCharsets.UTF_8);
    private final String command="00000000-0000-0000-0000-000000000001";
    private SecretFingerprint ring() {return new SecretFingerprint(JsonMapper.builder().build(),"old",Map.of("old",key));}
    @Test void goldenVectorPreservesSecretWhitespaceAndOnlySortsControlledFields() throws Exception {
        var request=normalize(1,List.of(new Field("tenant",Action.KEEP,null),new Field("apiKey",Action.REPLACE," 中文 ")));
        String golden="{\"actorId\":7,\"baseCredentialVersion\":null,\"commandId\":\"00000000-0000-0000-0000-000000000001\",\"fields\":[{\"action\":\"REPLACE\",\"field\":\"apiKey\",\"value\":\" 中文 \"},{\"action\":\"KEEP\",\"field\":\"tenant\"}],\"instanceId\":1,\"mutation\":\"REPLACE\",\"providerId\":20}";
        Mac mac=Mac.getInstance("HmacSHA256");mac.init(new SecretKeySpec(key,"HmacSHA256"));
        assertEquals(HexFormat.of().formatHex(mac.doFinal(golden.getBytes(StandardCharsets.UTF_8))),ring().create(request).hash());
        var stamp=ring().create(request);
        ring().verify(normalize(999,List.of(new Field("apiKey",Action.REPLACE," 中文 "),new Field("tenant",Action.KEEP,null))),stamp);
        assertCode("COMMAND_CONFLICT",()->ring().verify(normalize(1,List.of(new Field("apiKey",Action.REPLACE,"中文"),new Field("tenant",Action.KEEP,null))),stamp));
    }
    @Test void oldStampVerificationDoesNotNeedCurrentWriteKeyButNeedsItsHistoricalRules() {
        var request=normalize(1,List.of(new Field("apiKey",Action.REPLACE,"secret")));var stamp=ring().create(request);
        var reader=new SecretFingerprint(JsonMapper.builder().build(),"missing",Map.of("old",key));reader.verify(request,stamp);
        assertCode("COMMAND_VERIFICATION_UNAVAILABLE",()->reader.create(request));
        assertCode("COMMAND_VERIFICATION_UNAVAILABLE",()->new SecretFingerprint(JsonMapper.builder().build(),"new",Map.of()).verify(request,stamp));
        assertCode("COMMAND_VERIFICATION_UNAVAILABLE",()->reader.verify(request,new Fingerprint(stamp.hash(),"old",stamp.algorithm(),"UNKNOWN")));
        assertCode("COMMAND_VERIFICATION_UNAVAILABLE",()->reader.verify(request,new Fingerprint(stamp.hash(),"old","OTHER",stamp.canonicalVersion())));
    }
    private Request normalize(long version,List<Field> fields) {return SecretFingerprint.normalize(new Request(1,7,command,20,null,version,Mutation.REPLACE,fields));}
    private static void assertCode(String code,Runnable action) {assertEquals(code,assertThrows(EnterpriseException.class,action::run).code());}
}
