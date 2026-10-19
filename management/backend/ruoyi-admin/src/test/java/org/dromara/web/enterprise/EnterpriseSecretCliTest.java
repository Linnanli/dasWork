package org.dromara.web.enterprise;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

/** Operator flags never become Spring arguments, an LLM credential or a Java option. */
@Tag("dev")
class EnterpriseSecretCliTest {
    private final String maintenance=UUID.randomUUID().toString(),volume=UUID.randomUUID().toString(),backup=UUID.randomUUID().toString();
    @Test void acceptsOnlyCompleteFixedIdentityMaintenanceCommands() {
        assertEquals("secrets-status",EnterpriseSecretCli.parse(new String[]{"secrets-status"}).action());
        assertEquals(maintenance,EnterpriseSecretCli.parse(new String[]{"secrets-pause","--maintenance",maintenance.toUpperCase()}).options().get("--maintenance"));
        var restore=EnterpriseSecretCli.parse(new String[]{"secrets-restore","--maintenance",maintenance,"--volume",volume,"--file","/var/lib/daswork/sealed.backup","--backup",backup});
        assertEquals(volume,restore.permit().volumeId());assertEquals(backup,restore.options().get("--backup"));
        assertThrows(EnterpriseException.class,()->EnterpriseSecretCli.parse(new String[]{"secrets-resume","--maintenance",maintenance}));
        assertThrows(EnterpriseException.class,()->EnterpriseSecretCli.parse(new String[]{"secrets-pause","--maintenance",maintenance,"--maintenance",maintenance}));
    }
    @Test void rejectsUnknownFlagsAndUnsafePathsBeforeStartingAnyService() {
        for(String flag:new String[]{"--spring.profiles.active","--loader.main","--apiKey","--reason","--help"})
            assertThrows(EnterpriseException.class,()->EnterpriseSecretCli.parse(new String[]{"secrets-pause","--maintenance",maintenance,flag,"injected"}));
        for(String path:new String[]{"relative.backup","/var/lib/../sealed.backup"})
            assertThrows(EnterpriseException.class,()->EnterpriseSecretCli.parse(new String[]{"secrets-backup","--maintenance",maintenance,"--volume",volume,"--file",path}));
        assertThrows(EnterpriseException.class,()->EnterpriseSecretCli.parse(new String[]{"secrets-pause","--maintenance","invalid"}));
        assertThrows(EnterpriseException.class,()->EnterpriseSecretCli.parse(new String[]{"secrets-resume","--maintenance",maintenance,"--volume",volume,"--cursor","sv1.1."+backup}));
    }
    @Test void inventoryPaginationIsBoundedAndOpaque() {
        assertEquals("100",EnterpriseSecretCli.parse(new String[]{"secrets-inventory","--maintenance",maintenance,"--volume",volume,"--limit","100","--cursor","sv1.1."+backup}).options().get("--limit"));
        assertEquals(maintenance,EnterpriseSecretCli.parse(new String[]{"secrets-reconcile","--reconciliation",maintenance,"--limit","5"}).options().get("--reconciliation"));
        assertThrows(EnterpriseException.class,()->EnterpriseSecretCli.parse(new String[]{"secrets-reconcile","--reconciliation",maintenance,"--maintenance",volume}));
        for(String limit:new String[]{"0","101","1000","-1","injected"})
            assertThrows(EnterpriseException.class,()->EnterpriseSecretCli.parse(new String[]{"secrets-inventory","--maintenance",maintenance,"--volume",volume,"--limit",limit}));
        assertThrows(EnterpriseException.class,()->EnterpriseSecretCli.parse(new String[]{"secrets-inventory","--maintenance",maintenance,"--volume",volume,"--cursor","../outside"}));
    }
}
