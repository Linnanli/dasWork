package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.nio.charset.StandardCharsets;
import static org.junit.jupiter.api.Assertions.*;

class DesktopGenerationClosureProofTest {
    private final String id="00000000-0000-4000-8000-000000000001";
    private DesktopGenerationClosureProof.Intent intent(String version,String result,int count,String digest){return new DesktopGenerationClosureProof.Intent(1,id,id,"1",version,id,id,id,"thread","turn",result,
        new DesktopGenerationClosureProof.Activity(1,"MAIN_NATIVE_TEXT_ACTIVITY_V1","thread","turn",result,count,1,digest));}
    @Test void canonicalBindsOriginalTerminalActivityVersionAndSignatureDomain(){
        var input=intent("3","COMPLETED",2,"a".repeat(64));String body=DesktopGenerationClosureProof.canonical(input);
        assertTrue(body.contains("\"expectedVersion\":\"3\""));assertTrue(body.contains("\"itemCount\":2,\"observedItemCount\":1"));
        assertNotEquals(DesktopGenerationClosureProof.bodyHash(input),DesktopGenerationClosureProof.bodyHash(intent("4","COMPLETED",2,"a".repeat(64))));
        assertNotEquals(DesktopGenerationClosureProof.bodyHash(input),DesktopGenerationClosureProof.bodyHash(intent("3","FAILED",2,"a".repeat(64))));
        assertNotEquals(DesktopGenerationClosureProof.bodyHash(input),DesktopGenerationClosureProof.bodyHash(intent("3","COMPLETED",3,"a".repeat(64))));
        assertNotEquals(DesktopGenerationClosureProof.bodyHash(input),DesktopGenerationClosureProof.bodyHash(intent("3","COMPLETED",2,"b".repeat(64))));
        String path=DesktopGenerationClosureProof.path(id,"1");String payload=new String(DesktopGenerationClosureProof.payload(id,"1","hash","nonce","issued","expires","enterprise","session","instance","fingerprint","challenge","operation"),StandardCharsets.US_ASCII);
        assertEquals("DESKTOP_GENERATION_CLOSURE_V1\nPOST\n"+path+"\nhash\nnonce\nissued\nexpires\nenterprise\nsession\ninstance\nfingerprint\nchallenge\noperation\n",payload);
        assertFalse(body.contains("signature"));assertFalse(body.contains("content"));
    }
    @Test void absentWrongOrUnboundedActivityAndOverflowNeverBecomeClosure(){
        for(var input:new DesktopGenerationClosureProof.Intent[]{intent("3","UNKNOWN",2,"a".repeat(64)),intent("3","COMPLETED",0,"a".repeat(64)),intent("3","COMPLETED",4097,"a".repeat(64)),intent("9223372036854775807","COMPLETED",2,"a".repeat(64)),intent("3","COMPLETED",2,"INVALID")})assertThrows(EnterpriseException.class,()->DesktopGenerationClosureProof.normalize(input));
        var i=intent("3","FAILED",2,"a".repeat(64));assertThrows(EnterpriseException.class,()->DesktopGenerationClosureProof.normalize(new DesktopGenerationClosureProof.Intent(1,id,id,"1","3",id,id,id,"thread","turn","COMPLETED",i.activityEvidence())));
        assertThrows(EnterpriseException.class,()->DesktopGenerationClosureProof.normalize(new DesktopGenerationClosureProof.Intent(1,id,id,"1","3",id,id,id,"thread","turn","COMPLETED",null)));
    }
}
