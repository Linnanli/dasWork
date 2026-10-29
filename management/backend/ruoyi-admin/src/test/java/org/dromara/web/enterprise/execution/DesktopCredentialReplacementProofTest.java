package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.nio.charset.StandardCharsets;
import static org.junit.jupiter.api.Assertions.*;

class DesktopCredentialReplacementProofTest {
    private static final String ID="12345678-1234-1234-1234-123456789abc";
    private static DesktopCredentialReplacementProof.Intent intent(String sequence){return new DesktopCredentialReplacementProof.Intent(1,ID,ID,"1",ID,ID,"3",sequence);}
    @Test void canonicalIncludesTaskVersionAndLeaseSequenceInFixedOrder(){
        String expected="{\"schemaVersion\":1,\"operationId\":\""+ID+"\",\"taskId\":\""+ID+"\",\"generation\":\"1\",\"preparationOperationId\":\""+ID+"\",\"executionInstanceId\":\""+ID+"\",\"expectedVersion\":\"3\",\"expectedLeaseSequence\":\"1\"}";
        assertEquals(expected,DesktopCredentialReplacementProof.canonical(intent("1")));assertEquals(ExecutionProof.hash(expected.getBytes(StandardCharsets.US_ASCII)),DesktopCredentialReplacementProof.bodyHash(intent("1")));
        assertNotEquals(DesktopCredentialReplacementProof.bodyHash(intent("1")),DesktopCredentialReplacementProof.bodyHash(intent("2")));
    }
    @Test void payloadSeparatesProfilePathSessionAndOriginalOperation(){
        String expected="DESKTOP_CREDENTIAL_REPLACEMENT_V1\nPOST\n/desktop/ai/tasks/"+ID+"/generations/1/credential-replacement\nhash\nnonce\nissued\nexpires\nenterprise\nsession\ninstance\nfingerprint\nchallenge\noperation\n";
        assertEquals(expected,new String(DesktopCredentialReplacementProof.payload(ID,"1","hash","nonce","issued","expires","enterprise","session","instance","fingerprint","challenge","operation"),StandardCharsets.US_ASCII));
    }
    @Test void invalidSequencesCannotOverflowOrAlterCanonicalBytes(){
        for(String value:new String[]{null,"0","01","-1","1e2"," 1","9223372036854775807","9223372036854775808"})assertThrows(EnterpriseException.class,()->DesktopCredentialReplacementProof.normalize(intent(value)));
    }
}
