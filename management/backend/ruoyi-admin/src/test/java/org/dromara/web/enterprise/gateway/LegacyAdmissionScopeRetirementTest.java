package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.execution.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.DesktopModelCatalogService;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.dromara.web.enterprise.gateway.GatewayRequestHoldStore.Phase;

@Tag("unit")
class LegacyAdmissionScopeRetirementTest {
    private final EnterpriseStore store=mock(EnterpriseStore.class);
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final ExecutionInstanceService instances=mock(ExecutionInstanceService.class);
    private final ExecutionAdmissionPolicy admission=mock(ExecutionAdmissionPolicy.class);
    private final DesktopModelCatalogService catalog=mock(DesktopModelCatalogService.class);
    private final TaskExecutionLimitService limits=mock(TaskExecutionLimitService.class);
    private final AiJson json=mock(AiJson.class);
    private final NativeBusinessRequestAuthority current=new NativeBusinessRequestAuthority(store,sessions,instances,admission,catalog,limits,json);
    @AfterEach void noDependencyAccess(){verifyNoInteractions(store,sessions,instances,admission,catalog,limits,json);}
    @ParameterizedTest @EnumSource(Phase.class)
    void originalScopeCannotBeCreatedOrRefreshedForAnyPhase(Phase phase){
        assertRetired(()->current.currentCommit(UUID.randomUUID().toString(),UUID.randomUUID().toString(),phase));
        assertRetired(()->current.currentCommit(null,null,phase));
    }
    @Test void authenticatedObservationCannotRegisterACommitCallbackOrInspectSource(){
        assertRetired(()->current.authenticatedObserveCommit(UUID.randomUUID().toString(),UUID.randomUUID().toString()));
        assertRetired(()->current.authenticatedObserveCommit(null,null));
    }
    private static void assertRetired(org.junit.jupiter.api.function.Executable call){var failure=assertThrows(EnterpriseException.class,call);assertEquals(410,failure.status());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",failure.code());}
}
