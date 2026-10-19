package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.security.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class DesktopCredentialProofTest {
    private static final String OP="00000000-0000-0000-0000-000000000001",TASK="00000000-0000-0000-0000-000000000002",INSTANCE="00000000-0000-0000-0000-000000000003",PREP="00000000-0000-0000-0000-000000000004";
    @Test void fixedCanonicalVectorAndStrictActionVersionHaveOneRepresentation() {
        var intent=new DesktopCredentialProof.Intent(1,OP,TASK,"2",INSTANCE,PREP,"ISSUE");
        assertEquals("0286c57aa0a8cf57d881c6ae47fc6d5345a5bbf4c04d93d03627ecbdd5e71de7",DesktopCredentialProof.bodyHash(intent));
        assertEquals("/desktop/ai/tasks/"+TASK+"/credentials:issue",DesktopCredentialProof.path(TASK,"ISSUE"));
        for(String value:List.of("0","01","+2","2.0","9223372036854775808"))assertThrows(EnterpriseException.class,()->DesktopCredentialProof.normalize(new DesktopCredentialProof.Intent(1,OP,TASK,value,INSTANCE,PREP,"ISSUE")));
        for(String action:List.of("issue","RENEW","CLAIM\nISSUE",""))assertThrows(EnterpriseException.class,()->DesktopCredentialProof.normalize(new DesktopCredentialProof.Intent(1,OP,TASK,"2",INSTANCE,PREP,action)));
    }
    @Test void realSignatureCannotCrossIssueClaimTaskOrChallengeBytes() throws Exception {
        var pair=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();String key=Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());
        var input=new DesktopCredentialProof.Intent(1,OP,TASK,"2",INSTANCE,PREP,"ISSUE");String hash=DesktopCredentialProof.bodyHash(input);
        byte[] payload=DesktopCredentialProof.payload("ISSUE",TASK,hash,"a".repeat(64),"2026-10-14T00:00:00Z","2026-10-14T00:01:00Z",OP,OP,INSTANCE,ExecutionProof.fingerprint(key),OP,OP);
        var signer=Signature.getInstance("Ed25519");signer.initSign(pair.getPrivate());signer.update(payload);String signature=Base64.getEncoder().encodeToString(signer.sign());
        assertDoesNotThrow(()->ExecutionProof.verify(key,payload,signature));
        for(int i=0;i<payload.length;i++){byte[] changed=payload.clone();changed[i]^=1;assertThrows(EnterpriseException.class,()->ExecutionProof.verify(key,changed,signature));}
        byte[] claim=DesktopCredentialProof.payload("CLAIM",TASK,hash,"a".repeat(64),"2026-10-14T00:00:00Z","2026-10-14T00:01:00Z",OP,OP,INSTANCE,ExecutionProof.fingerprint(key),OP,OP);
        assertThrows(EnterpriseException.class,()->ExecutionProof.verify(key,claim,signature));
    }
}
