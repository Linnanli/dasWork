package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.security.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class DesktopCredentialCleanupProofTest {
    private static final String OP="00000000-0000-0000-0000-000000000001",TASK="00000000-0000-0000-0000-000000000002",INSTANCE="00000000-0000-0000-0000-000000000003",SOURCE="00000000-0000-0000-0000-000000000004";
    @Test void canonicalCleanupFixesOriginalOperationAndNeverSignsIssueOrClaim() {
        var intent=new DesktopCredentialCleanupProof.Intent(1,OP,TASK,INSTANCE,SOURCE);
        assertEquals("{\"schemaVersion\":1,\"operationId\":\""+OP+"\",\"taskId\":\""+TASK+"\",\"executionInstanceId\":\""+INSTANCE+"\",\"credentialOperationId\":\""+SOURCE+"\"}",DesktopCredentialCleanupProof.canonical(intent));
        assertEquals("/desktop/ai/tasks/"+TASK+"/credentials:revoke",DesktopCredentialCleanupProof.path(TASK));
        assertEquals("767c1f31aeef6a1f5d0a761c9a45ed865b408390e081eabb1c9ceae0e8fa81fc",DesktopCredentialCleanupProof.bodyHash(intent));
        assertThrows(EnterpriseException.class,()->DesktopCredentialCleanupProof.normalize(new DesktopCredentialCleanupProof.Intent(2,OP,TASK,INSTANCE,SOURCE)));
        assertThrows(EnterpriseException.class,()->DesktopCredentialCleanupProof.normalize(new DesktopCredentialCleanupProof.Intent(1,OP,TASK,INSTANCE,"not-an-operation")));
    }
    @Test void realSignatureCannotRetargetSourceOrCrossProfiles() throws Exception {
        var pair=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();String key=Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());
        var intent=new DesktopCredentialCleanupProof.Intent(1,OP,TASK,INSTANCE,SOURCE);
        String hash=DesktopCredentialCleanupProof.bodyHash(intent),fingerprint=ExecutionProof.fingerprint(key);
        byte[] payload=DesktopCredentialCleanupProof.payload(TASK,hash,"a".repeat(64),"2026-10-14T00:00:00Z","2026-10-14T00:01:00Z",OP,OP,INSTANCE,fingerprint,OP,OP);
        var signer=Signature.getInstance("Ed25519");signer.initSign(pair.getPrivate());signer.update(payload);String signature=Base64.getEncoder().encodeToString(signer.sign());
        assertDoesNotThrow(()->ExecutionProof.verify(key,payload,signature));
        for(int i=0;i<payload.length;i++){byte[] changed=payload.clone();changed[i]^=1;assertThrows(EnterpriseException.class,()->ExecutionProof.verify(key,changed,signature));}
        for(String action:List.of("ISSUE","CLAIM"))assertThrows(EnterpriseException.class,()->ExecutionProof.verify(key,DesktopCredentialProof.payload(action,TASK,hash,"a".repeat(64),"2026-10-14T00:00:00Z","2026-10-14T00:01:00Z",OP,OP,INSTANCE,fingerprint,OP,OP),signature));
        var retargeted=new DesktopCredentialCleanupProof.Intent(1,OP,TASK,INSTANCE,OP);
        assertThrows(EnterpriseException.class,()->ExecutionProof.verify(key,DesktopCredentialCleanupProof.payload(TASK,DesktopCredentialCleanupProof.bodyHash(retargeted),"a".repeat(64),"2026-10-14T00:00:00Z","2026-10-14T00:01:00Z",OP,OP,INSTANCE,fingerprint,OP,OP),signature));
    }
}
