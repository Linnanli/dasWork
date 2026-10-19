package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.security.*;
import java.util.Base64;
import static org.junit.jupiter.api.Assertions.*;

class ExecutionProofTest {
    @Test void realEd25519SignatureRejectsEveryChangedCoveredByte() throws Exception {
        var pair=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();String key=Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());
        byte[] payload=ExecutionProof.payload("00000000-0000-4000-8000-000000000001","00000000-0000-4000-8000-000000000002","00000000-0000-4000-8000-000000000003","00000000-0000-4000-8000-000000000004","00000000-0000-4000-8000-000000000005",ExecutionProof.fingerprint(key),"a".repeat(64),"2026-10-13T06:00:00Z","2026-10-13T06:01:00Z");
        var signer=Signature.getInstance("Ed25519");signer.initSign(pair.getPrivate());signer.update(payload);String signature=Base64.getEncoder().encodeToString(signer.sign());
        assertDoesNotThrow(()->ExecutionProof.verify(key,payload,signature));
        for(int i=0;i<payload.length;i++){byte[] changed=payload.clone();changed[i]^=1;assertEquals("INSTANCE_PROOF_INVALID",assertThrows(EnterpriseException.class,()->ExecutionProof.verify(key,changed,signature)).code());}
        assertFalse(ExecutionProof.fingerprint(key).contains(key));
    }
    @Test void algorithmAndEncodingHaveNoFallback() throws Exception {
        var rsa=KeyPairGenerator.getInstance("RSA").generateKeyPair();
        for(String key:new String[]{"", "not-base64", Base64.getEncoder().encodeToString(rsa.getPublic().getEncoded())})
            assertEquals("INSTANCE_PROOF_INVALID",assertThrows(EnterpriseException.class,()->ExecutionProof.key(key)).code());
        var pair=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();String key=Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());
        assertThrows(EnterpriseException.class,()->ExecutionProof.key(key+"\n"));
        assertThrows(EnterpriseException.class,()->ExecutionProof.verify(key,new byte[0],""));
        assertEquals("24eac7d5b2d23073770972bb1858720ba0be50661f12a1c1958e8db765bd8b6d",ExecutionProof.bodyHash("00000000-0000-4000-8000-000000000001"));
    }
}
