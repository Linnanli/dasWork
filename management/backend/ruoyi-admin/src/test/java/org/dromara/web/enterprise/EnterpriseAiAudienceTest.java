package org.dromara.web.enterprise;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

@Tag("dev")
class EnterpriseAiAudienceTest {
    @Test
    void onlyNormalWebEnterpriseAdministratorsCanReadOrWriteAi() {
        assertDoesNotThrow(() -> actor(EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, EnterpriseActor.WEB).requireAiAdmin());
        for (String role : new String[]{EnterpriseActor.DEPARTMENT_ADMIN, EnterpriseActor.EMPLOYEE}) {
            assertEquals(403, assertThrows(EnterpriseException.class, () -> actor(role, EnterpriseActor.NORMAL, EnterpriseActor.WEB).requireAiAdmin()).status());
        }
        assertEquals(403, assertThrows(EnterpriseException.class,
            () -> actor(EnterpriseActor.ADMIN, EnterpriseActor.CHANGE_PASSWORD, EnterpriseActor.WEB).requireAiAdmin()).status());
        for (String audience : new String[]{EnterpriseActor.DESKTOP, "UNKNOWN", null}) {
            assertEquals("WEB_SESSION_REQUIRED", assertThrows(EnterpriseException.class,
                () -> actor(EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, audience).requireAiAdmin()).code());
        }
    }

    @Test
    void legacyAudienceRequiresTheServerIssuedWebDevice() {
        assertEquals(EnterpriseActor.WEB, EnterpriseSessions.audienceFromSession(null, "enterprise-web"));
        assertEquals("UNKNOWN", EnterpriseSessions.audienceFromSession(null, "enterprise-desktop"));
        assertEquals("UNKNOWN", EnterpriseSessions.audienceFromSession(EnterpriseActor.WEB, "enterprise-desktop"));
        assertEquals("UNKNOWN", EnterpriseSessions.audienceFromSession(EnterpriseActor.DESKTOP, "enterprise-web"));
        assertEquals(EnterpriseActor.DESKTOP, EnterpriseSessions.audienceFromSession(EnterpriseActor.DESKTOP, "enterprise-desktop"));
    }

    @Test
    void aiReceiptAccessRechecksAudienceWhileW02PersonalAndManagementRulesRemain() {
        var desktop = actor(EnterpriseActor.ADMIN, EnterpriseActor.NORMAL, EnterpriseActor.DESKTOP);
        assertThrows(EnterpriseException.class, () -> EnterpriseStore.requireCommandResultAccess(desktop, 7, "AI_PROVIDER_CREATE"));
        assertDoesNotThrow(() -> EnterpriseStore.requireCommandResultAccess(desktop, 7, "UPDATE_PERSON"));
        var limited = actor(EnterpriseActor.EMPLOYEE, EnterpriseActor.CHANGE_PASSWORD, EnterpriseActor.WEB);
        assertDoesNotThrow(() -> EnterpriseStore.requireCommandResultAccess(limited, 7, "CHANGE_PASSWORD"));
        assertThrows(EnterpriseException.class, () -> EnterpriseStore.requireCommandResultAccess(limited, 7, "AI_PROVIDER_CREATE"));
    }

    private EnterpriseActor actor(String role, String purpose, String audience) {
        return new EnterpriseActor(7, "admin007", role, purpose, 1, audience);
    }

    @Test
    void desktopActorRequiresNormalDesktopAudienceButDoesNotConferManagementPermission() {
        for(String role:new String[]{EnterpriseActor.ADMIN,EnterpriseActor.DEPARTMENT_ADMIN,EnterpriseActor.EMPLOYEE})
            assertDoesNotThrow(()->actor(role,EnterpriseActor.NORMAL,EnterpriseActor.DESKTOP).requireDesktop());
        assertEquals("PASSWORD_CHANGE_REQUIRED",assertThrows(EnterpriseException.class,()->actor(EnterpriseActor.EMPLOYEE,EnterpriseActor.CHANGE_PASSWORD,EnterpriseActor.DESKTOP).requireDesktop()).code());
        assertEquals("DESKTOP_SESSION_REQUIRED",assertThrows(EnterpriseException.class,()->actor(EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,EnterpriseActor.WEB).requireDesktop()).code());
        assertThrows(EnterpriseException.class,()->actor(EnterpriseActor.EMPLOYEE,EnterpriseActor.NORMAL,EnterpriseActor.DESKTOP).requireManagement());
    }

    @Test
    void desktopCredentialDtosCannotPrintTheirSecretFields() {
        String secret="sensitive-fixture-value";
        assertFalse(new DesktopAuthController.Login("person",secret).toString().contains(secret));
        assertFalse(new DesktopAuthController.ResetLogin("person",secret).toString().contains(secret));
        assertFalse(new DesktopAuthController.ChangePassword(secret,secret,"command").toString().contains(secret));
        assertFalse(new DesktopAuthController.OwnPassword(secret,secret,"command","1").toString().contains(secret));
    }
}
