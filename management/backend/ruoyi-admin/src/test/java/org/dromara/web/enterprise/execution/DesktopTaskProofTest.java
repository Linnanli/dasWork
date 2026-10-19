package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.security.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class DesktopTaskProofTest {
    private static final String ID="00000000-0000-4000-8000-000000000001";
    @Test void realSignatureCoversEveryByteOfTaskIntentAndChallenge() throws Exception {
        var input=new DesktopTaskProof.Intent(1,ID,ID,ID,"thread.fixture-1");
        var pair=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();String key=Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());
        byte[] payload=DesktopTaskProof.payload(DesktopTaskProof.bodyHash(input),"a".repeat(64),"2026-10-13T06:00:00Z","2026-10-13T06:01:00Z",ID,ID,ID,ExecutionProof.fingerprint(key),ID,ID);
        var signer=Signature.getInstance("Ed25519");signer.initSign(pair.getPrivate());signer.update(payload);String signature=Base64.getEncoder().encodeToString(signer.sign());
        assertDoesNotThrow(()->ExecutionProof.verify(key,payload,signature));
        for(int i=0;i<payload.length;i++){byte[] changed=payload.clone();changed[i]^=1;assertThrows(EnterpriseException.class,()->ExecutionProof.verify(key,changed,signature));}
        assertNotEquals(DesktopTaskProof.bodyHash(input),DesktopTaskProof.bodyHash(new DesktopTaskProof.Intent(1,ID,ID,ID,"thread.fixture-2")));
        assertNotEquals(ExecutionProof.bodyHash(ID),DesktopTaskProof.bodyHash(input));
    }
    @Test void intentNormalizesUuidsAndRejectsAmbiguousThreadIds() {
        for(String thread:List.of("","thread with space","线程","thread\nnext","a".repeat(129),"thread/other","thread\"other"))
            assertThrows(EnterpriseException.class,()->DesktopTaskProof.normalize(new DesktopTaskProof.Intent(1,ID,ID,ID,thread)));
        assertThrows(EnterpriseException.class,()->DesktopTaskProof.normalize(new DesktopTaskProof.Intent(0,ID,ID,ID,"thread")));
        assertThrows(EnterpriseException.class,()->DesktopTaskProof.normalize(new DesktopTaskProof.Intent(1,"bad",ID,ID,"thread")));
        String mixed="abcdef00-0000-4000-8000-000000000001";
        assertEquals(DesktopTaskProof.bodyHash(new DesktopTaskProof.Intent(1,mixed,mixed,mixed,"thread")),DesktopTaskProof.bodyHash(new DesktopTaskProof.Intent(1,mixed.toUpperCase(Locale.ROOT),mixed,mixed,"thread")));
    }
}
