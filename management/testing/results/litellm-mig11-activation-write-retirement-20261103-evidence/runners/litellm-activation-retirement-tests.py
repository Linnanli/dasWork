from pathlib import Path
import shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');base=root/'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway';out=root/'management/testing/results/litellm-mig11-activation-write-retirement-20261103-evidence'
p=base/'LegacyNativeActivationWriteRetirementTest.java';assert not p.exists();p.write_text('''package org.dromara.web.enterprise.gateway;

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
''')
p=base/'NativeTurnActivationIT.java';s=p.read_text();anchor='    private record AtomicAdmissionFixture('
new='''    @Test void businessCurrentAuthorityRetirementRejectsActivationAndDispatchWithoutChangingOriginalFacts(){
        var history=businessAuthority();var held=businessObserve(uuid());confirm(held);assertTrue(holds.claim(principal,held.id()).maySend());var original=holds.get(principal,held.id());var current=history.currentAuthority();
        var tables=List.of("enterprise_ai_native_turn_activation","enterprise_ai_goal_turn_activation","enterprise_ai_native_credential_adoption","enterprise_ai_native_request_hold","enterprise_ai_native_authenticated_request","enterprise_ai_native_credential","enterprise_ai_generation","enterprise_ai_binding","enterprise_ai_task","enterprise_ai_task_execution_limit","enterprise_ai_task_execution_pointer","enterprise_ai_task_generation_clock");
        var before=new LinkedHashMap<String,String>();for(String table:tables)before.put(table,all(table));
        var deadline=store.tx(()->current.executionDeadlineCommit(original));
        for(boolean dispatch:List.of(false,true)){
            var denied=assertThrows(EnterpriseException.class,()->store.tx(()->{if(dispatch)current.requireDispatchCommit(original);else current.confirmTurnCommit(original);return null;}));assertEquals(410,denied.status());assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",denied.code());
        }
        var after=store.tx(()->current.executionDeadlineCommit(original));assertEquals(deadline.expiresAt(),after.expiresAt());assertFalse(after.maySend());for(String table:tables)assertEquals(before.get(table),all(table),table);
    }
'''
assert anchor in s;s=s.replace(anchor,new+anchor,1);p.write_text(s)
shutil.copy2(__file__,out/'runners'/Path(__file__).name);print('Added current callback unit and PG original-facts cases')
