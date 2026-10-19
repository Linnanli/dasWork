package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.nio.charset.StandardCharsets;
import static org.junit.jupiter.api.Assertions.*;

class DesktopGenerationLifecycleProofTest {
    private final String id="00000000-0000-4000-8000-000000000001";
    private DesktopGenerationLifecycleProof.Intent intent(String generation,String turn,String action,String result){return new DesktopGenerationLifecycleProof.Intent(1,id,id,generation,id,id,"thread",turn,action,result);}
    @Test void signedBodyAndPathBindExactGenerationAndNativeResult(){
        var stop=intent("1",null,"STOP",null);var terminal=intent("1","turn","NATIVE_TERMINAL","COMPLETED");
        assertNotEquals(DesktopGenerationLifecycleProof.bodyHash(stop),DesktopGenerationLifecycleProof.bodyHash(terminal));
        assertNotEquals(DesktopGenerationLifecycleProof.bodyHash(terminal),DesktopGenerationLifecycleProof.bodyHash(intent("2","turn","NATIVE_TERMINAL","COMPLETED")));
        assertNotEquals(DesktopGenerationLifecycleProof.bodyHash(terminal),DesktopGenerationLifecycleProof.bodyHash(intent("1","turn","NATIVE_TERMINAL","FAILED")));
        String path=DesktopGenerationLifecycleProof.path(id,"2");assertTrue(path.endsWith("/generations/2/lifecycle"));
        String payload=new String(DesktopGenerationLifecycleProof.payload(id,"2","hash","nonce","issued","expires","enterprise","session","instance","fingerprint","challenge","operation"),StandardCharsets.US_ASCII);
        assertEquals("DESKTOP_GENERATION_LIFECYCLE_V1\nPOST\n"+path+"\nhash\nnonce\nissued\nexpires\nenterprise\nsession\ninstance\nfingerprint\nchallenge\noperation\n",payload);
    }
    @Test void stopCannotAssertResultAndTerminalRequiresActualIdAndRecognizedOutcome(){
        assertThrows(EnterpriseException.class,()->DesktopGenerationLifecycleProof.normalize(intent("1",null,"STOP","COMPLETED")));
        assertThrows(EnterpriseException.class,()->DesktopGenerationLifecycleProof.normalize(intent("1",null,"NATIVE_TERMINAL","COMPLETED")));
        assertThrows(EnterpriseException.class,()->DesktopGenerationLifecycleProof.normalize(intent("1","turn","NATIVE_TERMINAL","SETTLED")));
        assertThrows(EnterpriseException.class,()->DesktopGenerationLifecycleProof.normalize(intent("1","turn\ninjection","NATIVE_TERMINAL","FAILED")));
    }
}
