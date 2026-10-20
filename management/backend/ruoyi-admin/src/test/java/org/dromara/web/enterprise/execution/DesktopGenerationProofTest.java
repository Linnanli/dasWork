package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.security.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class DesktopGenerationProofTest {
    private static final String ID="00000000-0000-4000-8000-000000000001";
    private static final DesktopGenerationProof.Selection CHOICE=new DesktopGenerationProof.Selection("2","3","4","5","6","a".repeat(64));
    @Test void realEd25519SignatureCoversOriginalTaskPathAndEveryChallengeByte() throws Exception {
        var pair=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();String key=Base64.getEncoder().encodeToString(pair.getPublic().getEncoded());
        var input=new DesktopGenerationProof.Intent(1,ID,ID,"1",ID,"thread.1","REUSE",null,CHOICE);
        byte[] payload=DesktopGenerationProof.payload(ID,DesktopGenerationProof.bodyHash(input),"b".repeat(64),"2026-10-13T06:00:00Z","2026-10-13T06:01:00Z",ID,ID,ID,ExecutionProof.fingerprint(key),ID,ID);
        var signer=Signature.getInstance("Ed25519");signer.initSign(pair.getPrivate());signer.update(payload);String signature=Base64.getEncoder().encodeToString(signer.sign());
        assertDoesNotThrow(()->ExecutionProof.verify(key,payload,signature));
        for(int i=0;i<payload.length;i++){byte[] changed=payload.clone();changed[i]^=1;assertThrows(EnterpriseException.class,()->ExecutionProof.verify(key,changed,signature));}
        assertFalse(new String(payload,java.nio.charset.StandardCharsets.US_ASCII).contains(DesktopTaskProof.PROFILE));
    }
    @Test void allLogicalFieldsChangeTheHashIncludingNullSelectionAndResumeMode() {
        var input=new DesktopGenerationProof.Intent(1,ID,ID,"1",ID,"thread.1","REUSE",null,CHOICE);String original=DesktopGenerationProof.bodyHash(input);
        String other="00000000-0000-4000-8000-000000000002";
        for(var changed:List.of(
            new DesktopGenerationProof.Intent(1,other,ID,"1",ID,"thread.1","REUSE",null,CHOICE),
            new DesktopGenerationProof.Intent(1,ID,other,"1",ID,"thread.1","REUSE",null,CHOICE),
            new DesktopGenerationProof.Intent(1,ID,ID,"2",ID,"thread.1","REUSE",null,CHOICE),
            new DesktopGenerationProof.Intent(1,ID,ID,"1",other,"thread.1","REUSE",null,CHOICE),
            new DesktopGenerationProof.Intent(1,ID,ID,"1",ID,"thread.2","REUSE",null,CHOICE),
            new DesktopGenerationProof.Intent(1,ID,ID,"1",ID,"thread.1","CLEAN",null,CHOICE),
            new DesktopGenerationProof.Intent(1,ID,ID,"1",ID,"thread.1","REUSE","1",CHOICE),
            new DesktopGenerationProof.Intent(1,ID,ID,"1",ID,"thread.1","REUSE",null,null)))assertNotEquals(original,DesktopGenerationProof.bodyHash(changed));
        for(int field=0;field<6;field++) {
            var values=new String[]{"2","3","4","5","6","a".repeat(64)};values[field]=field==5?"b".repeat(64):"9";
            var choice=new DesktopGenerationProof.Selection(values[0],values[1],values[2],values[3],values[4],values[5]);
            assertNotEquals(original,DesktopGenerationProof.bodyHash(new DesktopGenerationProof.Intent(1,ID,ID,"1",ID,"thread.1","REUSE",null,choice)));
        }
    }
    @Test void goalModeIsSignedAndOrdinaryCanonicalBytesRemainCompatible(){
        var ordinary=new DesktopGenerationProof.Intent(1,ID,ID,"1",ID,"thread.1","REUSE",null,CHOICE);
        var goal=new DesktopGenerationProof.Intent(1,ID,ID,"1",ID,"thread.1","REUSE",null,CHOICE,"GOAL");
        assertEquals("c6aef1dba9334b48463359a88373e8fe847843cd15436eafc8d0004a9f058d06",DesktopGenerationProof.bodyHash(ordinary));
        assertNotEquals(DesktopGenerationProof.bodyHash(ordinary),DesktopGenerationProof.bodyHash(goal));
        assertEquals("b04c56020915f823f6c0211e036b1426915c9a969c9decd5b8b11dedcdece778",DesktopGenerationProof.bodyHash(goal));
        for(String mode:List.of("TURN","goal",""))assertThrows(EnterpriseException.class,()->DesktopGenerationProof.normalize(new DesktopGenerationProof.Intent(1,ID,ID,"1",ID,"thread.1","REUSE",null,CHOICE,mode)));
    }
    @Test void decimalsAndThreadIdsHaveOneUnambiguousRepresentation() {
        for(String version:List.of("0","01","1.0","+1","9223372036854775807","9223372036854775808",""))assertThrows(EnterpriseException.class,()->DesktopGenerationProof.normalize(new DesktopGenerationProof.Intent(1,ID,ID,version,ID,"thread","REUSE",null,null)));
        for(String mode:List.of("reuse","UNKNOWN",""))assertThrows(EnterpriseException.class,()->DesktopGenerationProof.normalize(new DesktopGenerationProof.Intent(1,ID,ID,"1",ID,"thread",mode,null,null)));
        for(String thread:List.of("线程","thread\nnext","thread/other","a".repeat(129)))assertThrows(EnterpriseException.class,()->DesktopGenerationProof.normalize(new DesktopGenerationProof.Intent(1,ID,ID,"1",ID,thread,"REUSE",null,null)));
        var bad=new DesktopGenerationProof.Selection("1","1","1","1","1","A".repeat(64));
        assertThrows(EnterpriseException.class,()->DesktopGenerationProof.normalize(new DesktopGenerationProof.Intent(1,ID,ID,"1",ID,"thread","REUSE",null,bad)));
    }
}
