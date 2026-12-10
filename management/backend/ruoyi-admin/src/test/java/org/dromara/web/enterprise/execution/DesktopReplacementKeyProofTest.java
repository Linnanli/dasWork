package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.nio.charset.StandardCharsets;
import static org.junit.jupiter.api.Assertions.*;

class DesktopReplacementKeyProofTest {
    private static final String ID="12345678-1234-1234-1234-123456789abc";
    private static DesktopReplacementKeyProof.Intent intent(String action,String sequence){return new DesktopReplacementKeyProof.Intent(1,ID,ID,"1",ID,ID,"3",sequence,action);}
    @Test void canonicalBindsOriginalReplacementActionAndActualLeaseSequence(){
        String expected="{\"schemaVersion\":1,\"operationId\":\""+ID+"\",\"taskId\":\""+ID+"\",\"generation\":\"1\",\"replacementOperationId\":\""+ID+"\",\"executionInstanceId\":\""+ID+"\",\"expectedVersion\":\"3\",\"expectedLeaseSequence\":\"2\",\"action\":\"ISSUE\"}";
        assertEquals(expected,DesktopReplacementKeyProof.canonical(intent("ISSUE","2")));
        assertNotEquals(DesktopReplacementKeyProof.bodyHash(intent("ISSUE","2")),DesktopReplacementKeyProof.bodyHash(intent("CLAIM","2")));
    }
    @Test void payloadSeparatesIssueClaimAndRenewalConsent(){
        String expected="DESKTOP_REPLACEMENT_KEY_ISSUE_V1\nPOST\n/desktop/ai/tasks/"+ID+"/generations/1/replacement-key:issue\nhash\nnonce\nissued\nexpires\nenterprise\nsession\ninstance\nfingerprint\nchallenge\noperation\n";
        assertEquals(expected,new String(DesktopReplacementKeyProof.payload("ISSUE",ID,"1","hash","nonce","issued","expires","enterprise","session","instance","fingerprint","challenge","operation"),StandardCharsets.US_ASCII));
        assertNotEquals(DesktopReplacementKeyProof.profile("ISSUE"),DesktopReplacementKeyProof.profile("CLAIM"));assertNotEquals(DesktopCredentialReplacementProof.PROFILE,DesktopReplacementKeyProof.profile("ISSUE"));
    }
    @Test void invalidNumbersAndUnsupportedActionsCannotEnterSignedIntent(){
        for(String value:new String[]{null,"0","01","-1","1e2"," 1","9223372036854775808"})assertThrows(EnterpriseException.class,()->DesktopReplacementKeyProof.normalize(intent("ISSUE",value)));
        for(String action:new String[]{null,"issue","RENEW","REVOKE"})assertThrows(EnterpriseException.class,()->DesktopReplacementKeyProof.normalize(intent(action,"2")));
    }
}
