package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.model.NativeModelPermissionService;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Instant;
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

    @Test void verifiesDepartmentTagsOnceBeforeMovingSessionKeys() {
        var work = pendingKeyMoves();
        var member = work.member();
        for (var key : work.keys()) when(journal.canWriteKey(member,key)).thenReturn(true);

        service.reconcile(actor,"USER","2");

        var writes = inOrder(api);
        writes.verify(api).requireSessionDepartmentTags(member.binding());
        writes.verify(api).synchronizeSessionMember(member.team(),member.binding().userId(),member.routes());
        for (var key : work.keys()) writes.verify(api).sendSessionAccessUpdate(key.update());
        verifyNoMoreInteractions(api);
        verify(journal).finishMember(work,"APPLIED",null);
    }

    @Test void invalidDepartmentTagsStopNativeWrites() {
        var work = pendingKeyMoves();
        doThrow(new EnterpriseException("NATIVE_DEPARTMENT_TAG_BINDING_INVALID",409,"private"))
            .when(api).requireSessionDepartmentTags(work.member().binding());

        service.reconcile(actor,"USER","2");

        verify(api).requireSessionDepartmentTags(work.member().binding());
        verifyNoMoreInteractions(api);
        verify(journal).finishMember(work,"FAILED","VERIFY_DEPARTMENT_TAGS_NATIVE_DEPARTMENT_TAG_BINDING_INVALID");
    }

    private NativeSessionAccessRepository.MemberWork pendingKeyMoves() {
        var previous = new NativeV1Contracts.KeyBinding("dw-org","dw-user","dw-old",List.of("dw-old-tag"),1,1);
        var binding = new NativeV1Contracts.KeyBinding("dw-org","dw-user","dw-team",List.of("dw-root","dw-leaf"),2,2);
        var scope = new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of("dw-model-2"));
        var member = new NativeSessionAccessRepository.MemberAccess(2,UUID.randomUUID().toString(),binding,scope,scope.routes());
        var work = new NativeSessionAccessRepository.MemberWork(member,List.of(
            keyMove(previous,member,"a".repeat(64)),keyMove(previous,member,"b".repeat(64))),false);
        when(journal.manualUsers(eq(actor),any())).thenReturn(List.of(2L));
        when(journal.beginMember(2,null,actor,null)).thenReturn(Optional.of(work));
        return work;
    }

    private NativeSessionAccessRepository.KeyAccess keyMove(NativeV1Contracts.KeyBinding previous,
                                                             NativeSessionAccessRepository.MemberAccess member,
                                                             String fingerprint) {
        var original = new NativeSessionKeyContract.Specification(UUID.randomUUID().toString(),3600,previous,member.routes());
        var key = new LiteLlmAdminAdapter.NativeKey(fingerprint,original.alias(),Instant.parse("2026-11-23T12:00:00Z"));
        var update = new NativeSessionKeyContract.AccessUpdate(original,key,member.binding(),member.routes());
        return new NativeSessionAccessRepository.KeyAccess(update,true,false);
    }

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
