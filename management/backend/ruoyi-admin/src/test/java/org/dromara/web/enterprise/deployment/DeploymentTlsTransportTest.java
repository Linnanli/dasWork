package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.*;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import static org.junit.jupiter.api.Assertions.*;

/** Real PKCS12/CA material; unsafe transport configuration must fail before binding a connector. */
class DeploymentTlsTransportTest {
    private static final DeploymentTestTls TLS=new DeploymentTestTls();
    @AfterAll static void cleanup() throws Exception {TLS.close();}
    @Test void serverAndTrustMaterialCannotExchangeRoles() {
        assertNotNull(transport(TLS.server,TLS.password,TLS.trust,TLS.password));
        unavailable(()->transport(TLS.clients.get("worker"),TLS.password,TLS.trust,TLS.password));
        unavailable(()->transport(TLS.server,TLS.password,TLS.clients.get("worker"),TLS.password));
        unavailable(()->transport(TLS.clients.get("expired"),TLS.password,TLS.trust,TLS.password));
    }
    @Test void permissionsAndCanonicalNonSymlinkPathsAreMandatory() throws Exception {
        Files.setPosixFilePermissions(TLS.server,PosixFilePermissions.fromString("rw-r--r--"));
        try {unavailable(()->transport(TLS.server,TLS.password,TLS.trust,TLS.password));}
        finally {Files.setPosixFilePermissions(TLS.server,PosixFilePermissions.fromString("rw-------"));}
        Path link=TLS.root.resolve("server-link.p12");Files.createSymbolicLink(link,TLS.server);
        unavailable(()->transport(link,TLS.password,TLS.trust,TLS.password));
        unavailable(()->transport(Path.of("target/relative.p12"),TLS.password,TLS.trust,TLS.password));
    }
    @Test void missingPortOrPasswordNeverFallsBackToAnOrdinaryHttpService() {
        unavailable(()->new DeploymentTlsTransport("127.0.0.1",-1,TLS.server.toString(),TLS.password,TLS.trust.toString(),TLS.password));
        unavailable(()->transport(TLS.server,"",TLS.trust,TLS.password));
        unavailable(()->transport(TLS.server,"incorrect-password",TLS.trust,TLS.password));
        unavailable(()->transport(TLS.server,TLS.password,TLS.trust,"incorrect-password"));
    }
    private DeploymentTlsTransport transport(Path key,String keyPassword,Path trust,String trustPassword) {
        return new DeploymentTlsTransport("127.0.0.1",0,key.toString(),keyPassword,trust.toString(),trustPassword);
    }
    private void unavailable(org.junit.jupiter.api.function.Executable action) {
        var failure=assertThrows(EnterpriseException.class,action);assertEquals("DEPLOYMENT_TLS_UNAVAILABLE",failure.code());
        assertFalse(failure.getMessage().contains(TLS.password));assertFalse(failure.getMessage().contains(TLS.root.toString()));
    }
}
