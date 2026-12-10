package org.dromara.web.enterprise;

import cn.dev33.satoken.session.SaSession;
import cn.dev33.satoken.stp.StpLogic;
import cn.dev33.satoken.stp.StpUtil;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class EnterpriseAiOriginSessionTest {
    private final EnterpriseStore store = mock(EnterpriseStore.class);
    private final EnterpriseSessions sessions = spy(new EnterpriseSessions(store));
    private final StpLogic tokenLogic = mock(StpLogic.class);

    @Test
    void revokedTokenSessionIsNotRecreatedForTheCachedActor() {
        assertRevoked(null);
    }

    @Test
    void tokenSessionWithoutEnterpriseMetadataCannotRegisterAnOrigin() {
        assertRevoked(new SaSession());
    }

    private void assertRevoked(SaSession tokenSession) {
        var actor = new EnterpriseActor(1, "admin", "ENTERPRISE_ADMIN", EnterpriseActor.NORMAL, 1, EnterpriseActor.WEB);
        doReturn(actor).when(sessions).requireAiAdmin();
        when(tokenLogic.getTokenSession(false)).thenReturn(tokenSession);
        try (var tokens = mockStatic(StpUtil.class)) {
            tokens.when(StpUtil::getTokenValue).thenReturn("original-web-token");
            tokens.when(StpUtil::getStpLogic).thenReturn(tokenLogic);

            var failure = assertThrows(EnterpriseException.class, sessions::aiOriginReference);

            assertEquals(401, failure.status());
            assertEquals("AUTH_REVOKED", failure.code());
            tokens.verify(StpUtil::getTokenValue);
            tokens.verify(StpUtil::getStpLogic);
            tokens.verifyNoMoreInteractions();
            verify(tokenLogic).getTokenSession(false);
            verifyNoInteractions(store);
        }
    }
}
