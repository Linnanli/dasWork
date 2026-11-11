package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.model.NativeModelPermissionService;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.*;

class NativeSessionAccessServiceTest {
    private final NativeSessionAccessRepository journal = mock(NativeSessionAccessRepository.class);
    private final NativeModelPermissionService calculation = mock(NativeModelPermissionService.class);
    private final NativeV1AdminAdapter api = mock(NativeV1AdminAdapter.class);
    private final NativeSessionAccessService service =
        new NativeSessionAccessService(journal, calculation, api, NativeSessionAdmissionService.CONTRACT);
    private final EnterpriseActor actor = new EnterpriseActor(1,"admin",EnterpriseActor.ADMIN,EnterpriseActor.NORMAL,1,EnterpriseActor.WEB);

    @Test void failedMemberWriteStopsKeyUpdatesAndKeepsResultUnknown() {
        var binding = new NativeV1Contracts.KeyBinding("dw-org","dw-user","dw-team",List.of("dw-tag"),1,1);
        var scope = new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of("dw-model-2"));
        var member = new NativeSessionAccessRepository.MemberAccess(2,UUID.randomUUID().toString(),binding,scope,scope.routes());
        var work = new NativeSessionAccessRepository.MemberWork(member,List.of(),true);
        when(journal.manualUsers(eq(actor),any())).thenReturn(List.of(2L));
        when(journal.beginMember(2,null,actor,null)).thenReturn(Optional.of(work));
        doThrow(new EnterpriseException("NATIVE_RESULT_UNKNOWN",409,"private"))
            .when(api).synchronizeSessionMember(scope,"dw-user",scope.routes());

        service.reconcile(actor,"USER","2");

        verify(api).synchronizeSessionMember(scope,"dw-user",scope.routes());
        verifyNoMoreInteractions(api);
        verify(journal).finishMember(work,"UNKNOWN","SYNC_TEAM_AND_MEMBER_NATIVE_RESULT_UNKNOWN");
    }

    @Test void inactiveProfileAndAmbientTransactionPreventNativeWork() {
        var inactive = new NativeSessionAccessService(journal,calculation,api,"LITELLM_NATIVE_V1");
        inactive.firstAttempt();
        assertThrows(EnterpriseException.class,()->inactive.reconcile(actor,"USER","2"));
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try {
            assertThrows(IllegalStateException.class,()->service.reconcile(actor,"USER","2"));
        } finally {
            TransactionSynchronizationManager.setActualTransactionActive(false);
        }
        verifyNoInteractions(journal,calculation,api);
    }
}
