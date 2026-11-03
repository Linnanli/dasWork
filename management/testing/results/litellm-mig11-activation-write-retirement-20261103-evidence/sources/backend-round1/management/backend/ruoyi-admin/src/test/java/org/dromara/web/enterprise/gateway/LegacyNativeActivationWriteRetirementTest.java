package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.DesktopModelCatalogService;
import org.junit.jupiter.api.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@Tag("unit")
class LegacyNativeActivationWriteRetirementTest {
    @Test void originalConfirmationAndDispatchCallbacksCannotTouchAnySourceOrActivateAnything(){
        var store=mock(EnterpriseStore.class);var sessions=mock(EnterpriseSessions.class);var instances=mock(ExecutionInstanceService.class);
        var admission=mock(ExecutionAdmissionPolicy.class);var catalog=mock(DesktopModelCatalogService.class);var limits=mock(TaskExecutionLimitService.class);var json=mock(AiJson.class);
        var authority=new GatewayServiceConfiguration().nativeBusinessRequestAuthority(store,sessions,instances,admission,catalog,limits,json);
        for(var original:Arrays.asList(null,mock(GatewayRequestHoldStore.Hold.class))){
            var confirmation=assertThrows(EnterpriseException.class,()->authority.confirmTurnCommit(original));assertEquals(410,confirmation.status());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",confirmation.code());
            var dispatch=assertThrows(EnterpriseException.class,()->authority.requireDispatchCommit(original));assertEquals(410,dispatch.status());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",dispatch.code());
        }
        verifyNoInteractions(store,sessions,instances,admission,catalog,limits,json);
    }
}
