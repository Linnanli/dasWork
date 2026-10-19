package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.json.JsonMapper;

import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class NativeDiagnosticSubjectPinTest {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    @TempDir Path directory;

    @Test void exactDeploymentBytesArePinnedAndNoImplicitSourceExists() throws Exception {
        assertFalse(NativeDiagnosticSubjectPin.load("","",JSON).configured());
        Path path=directory.resolve("diagnostic-subject.json");
        String raw=JSON.write(Map.of("schemaVersion",1,"kind","DASWORK_LITELLM_DIAGNOSTIC_SUBJECT_V1",
            "departmentId",42,"organizationId","dw-organization-fixed","userId","dw-diagnostic-user-fixed",
            "teamId","dw-diagnostic-team-fixed","maxCheckBudgetCny",new BigDecimal("1.00")));
        Files.writeString(path,raw);
        String digest=hash(path);
        var source=NativeDiagnosticSubjectPin.load(path.toString(),digest,JSON);
        assertTrue(source.configured());assertEquals(42,source.document().departmentId());
        assertEquals(new BigDecimal("1.00"),source.document().maxCheckBudgetCny());assertEquals(digest,source.sha256());
        Files.writeString(path,raw+" ");
        assertThrows(IllegalStateException.class,()->NativeDiagnosticSubjectPin.load(path.toString(),digest,JSON));
    }

    @Test void partialSymlinkAndUntrustedIdentityCannotBeUsed() throws Exception {
        Path path=directory.resolve("subject.json");
        Files.writeString(path,"{\"schemaVersion\":1,\"kind\":\"DASWORK_LITELLM_DIAGNOSTIC_SUBJECT_V1\",\"departmentId\":42,\"organizationId\":\"dw-org\",\"userId\":\"dw-user-ordinary\",\"teamId\":\"dw-diagnostic-team-fixed\",\"maxCheckBudgetCny\":1.00}");
        assertThrows(IllegalStateException.class,()->NativeDiagnosticSubjectPin.load(path.toString(),hash(path),JSON));
        assertThrows(IllegalStateException.class,()->NativeDiagnosticSubjectPin.load(path.toString(),"",JSON));
        Path link=directory.resolve("link.json");Files.createSymbolicLink(link,path);
        assertThrows(IllegalStateException.class,()->NativeDiagnosticSubjectPin.load(link.toString(),hash(path),JSON));
        Files.writeString(path,"{\"schemaVersion\":1,\"schemaVersion\":1}");
        assertThrows(IllegalStateException.class,()->NativeDiagnosticSubjectPin.load(path.toString(),hash(path),JSON));
    }

    private static String hash(Path path) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(path)));
    }
}
