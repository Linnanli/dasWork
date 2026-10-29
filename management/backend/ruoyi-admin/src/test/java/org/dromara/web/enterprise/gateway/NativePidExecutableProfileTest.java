package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.Path;
import java.security.Signature;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeFleetFixture.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real signatures over synthetic process metadata; real procfs is covered by the opt-in Compose test. */
class NativePidExecutableProfileTest {
    @TempDir Path root;

    @Test void v2ExecutableBytesRequireTheirOwnSignatureDomainAndStrictVersion() throws Exception {
        Instant now=Instant.now();var fixture=new NativeFleetFixture(root,UUID.randomUUID().toString(),now,1);
        var trust=fixture.load();var census=fixture.census(fixture.snapshot(now.minusSeconds(3),true),now.minusSeconds(2));
        var map=fixture.pidMap(census,now.minusSeconds(1));
        var legacy=bytes(map);assertEquals(1,trust.verifyPidMap(fixture.enterprise,"fixture-collector",fixture.signPidMap(legacy),legacy,now).pidMap().schemaVersion());
        map.put("schemaVersion",2);map.put("kind",NativeHostPidMap.KIND_V2);
        @SuppressWarnings("unchecked") var container=(Map<String,Object>)((List<?>)map.get("containers")).getFirst();
        @SuppressWarnings("unchecked") var process=new LinkedHashMap<>((Map<String,Object>)((List<?>)container.get("processes")).getFirst());
        process.put("executableName","python3.13");process.put("executableSha256","a".repeat(64));
        var changedContainer=new LinkedHashMap<>(container);changedContainer.put("processes",List.of(process));map.put("containers",List.of(changedContainer));
        byte[] raw=bytes(map);String signature=sign(fixture,raw,2);
        var verified=trust.verifyPidMap(fixture.enterprise,"fixture-collector",signature,raw,now);
        assertEquals("a".repeat(64),verified.pidMap().containers().getFirst().processes().getFirst().executableSha256());
        assertArrayEquals(raw,verified.raw());
        assertThrows(EnterpriseException.class,()->trust.verifyPidMap(fixture.enterprise,"fixture-collector",sign(fixture,raw,1),raw,now));
        process.put("executableSha256","b".repeat(64));byte[] tampered=bytes(map);
        assertThrows(EnterpriseException.class,()->trust.verifyPidMap(fixture.enterprise,"fixture-collector",signature,tampered,now));
        process.remove("executableName");byte[] missing=bytes(map);
        assertThrows(EnterpriseException.class,()->trust.verifyPidMap(fixture.enterprise,"fixture-collector",sign(fixture,missing,2),missing,now));
        process.put("executableName","python3.13");map.put("schemaVersion",1);map.put("kind",NativeHostPidMap.KIND);byte[] downgrade=bytes(map);
        assertThrows(EnterpriseException.class,()->trust.verifyPidMap(fixture.enterprise,"fixture-collector",sign(fixture,downgrade,1),downgrade,now));
    }

    private static String sign(NativeFleetFixture fixture,byte[] raw,int version) throws Exception {
        var signer=Signature.getInstance("Ed25519");signer.initSign(fixture.keys.getPrivate());
        signer.update(NativeHostPidMap.signaturePayload("fixture-collector",NativeFleetCodec.hash(raw),version));
        return Base64.getEncoder().encodeToString(signer.sign());
    }
}
