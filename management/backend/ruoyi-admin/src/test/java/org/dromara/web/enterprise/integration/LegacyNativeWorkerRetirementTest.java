package org.dromara.web.enterprise.integration;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.model.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.ObjectProvider;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class LegacyNativeWorkerRetirementTest {
    private final AiOperationService.Snapshot operation=mock(AiOperationService.Snapshot.class);
    private final AiOperationHandler.LeaseControl lease=mock(AiOperationHandler.LeaseControl.class);
    private final NativeModelIntentRepository models=mock(NativeModelIntentRepository.class);
    private final NativeCredentialIntentRepository credentials=mock(NativeCredentialIntentRepository.class);
    @SuppressWarnings("unchecked") private final ObjectProvider<NativeModelApiAdapter> modelApi=mock(ObjectProvider.class);
    @SuppressWarnings("unchecked") private final ObjectProvider<NativeCredentialApiAdapter> credentialApi=mock(ObjectProvider.class);
    private final String id=UUID.randomUUID().toString();
    private final NativeModelActivationHandler activation=new NativeModelActivationHandler();
    private final NativeModelRegistrationHandler registration=new NativeModelRegistrationHandler(models,modelApi);
    private final NativeProviderCredentialHandler credential=new NativeProviderCredentialHandler(credentials,credentialApi);
    @BeforeEach void setup(){
        when(operation.id()).thenReturn(id);when(operation.state()).thenReturn(State.RUNNING);
        when(operation.executionBackend()).thenReturn(NativeV1Contracts.ExecutionBackend.LITELLM_DB_API);
    }
    @Test void pendingActivationCannotApplyAnyReportEvenOnReconcileOrRetry(){
        when(operation.kind()).thenReturn(Kind.MODEL_ACTIVATE);when(operation.phase()).thenReturn(Phase.COMMITTING);
        for(WorkAction action:List.of(WorkAction.EXECUTE,WorkAction.RECONCILE,WorkAction.RETRY)){
            var work=work(action);var next=activation.perform(work,lease);retired(next,"LEGACY_MODEL_ACTIVATION_RETIRED");
            activation.commit(work,next);assertFalse(activation.requiresOrigin(work));
        }
    }
    @Test void unsentModelWorkTerminatesBeforeObtainingAnAdapterOrClaim(){
        when(operation.kind()).thenReturn(Kind.MODEL_REGISTER);when(operation.phase()).thenReturn(Phase.APPLYING_NATIVE);
        var plan=mock(NativeModelIntentRepository.Plan.class);when(plan.sendState()).thenReturn("NOT_STARTED");when(models.get(id)).thenReturn(plan);
        for(WorkAction action:List.of(WorkAction.EXECUTE,WorkAction.RECONCILE,WorkAction.RETRY))retired(registration.perform(work(action),lease),"LEGACY_MODEL_REGISTRATION_RETIRED");
        verify(models,never()).claim(any(),any());verifyNoInteractions(modelApi);
    }
    @Test void unsentCredentialWorkClosesBothWaitingAndApplyingWithoutWaitingForSecrets(){
        when(operation.kind()).thenReturn(Kind.CREDENTIAL_REPLACE);
        var plan=mock(NativeCredentialIntentRepository.Plan.class);when(plan.sendState()).thenReturn("NOT_STARTED");when(credentials.get(id)).thenReturn(plan);
        for(Phase phase:List.of(Phase.APPLYING_NATIVE,Phase.WAITING_FOR_SECRET)){
            when(operation.phase()).thenReturn(phase);var next=credential.perform(work(WorkAction.RECONCILE),lease);
            retired(next,"LEGACY_CREDENTIAL_WRITE_RETIRED");assertEquals(phase,next.phase());
        }
        verifyNoInteractions(credentialApi);
    }
    @Test void explicitUnsentCancellationStillClosesAsCancelled(){
        when(operation.kind()).thenReturn(Kind.MODEL_ACTIVATE);when(operation.phase()).thenReturn(Phase.COMMITTING);
        assertEquals(State.CANCELLED,activation.perform(work(WorkAction.CANCEL),lease).state());
        when(operation.kind()).thenReturn(Kind.MODEL_REGISTER);when(operation.phase()).thenReturn(Phase.APPLYING_NATIVE);
        var model=mock(NativeModelIntentRepository.Plan.class);when(model.sendState()).thenReturn("NOT_STARTED");when(models.get(id)).thenReturn(model);
        assertEquals(State.CANCELLED,registration.perform(work(WorkAction.CANCEL),lease).state());
        when(operation.kind()).thenReturn(Kind.CREDENTIAL_REPLACE);
        var key=mock(NativeCredentialIntentRepository.Plan.class);when(key.sendState()).thenReturn("NOT_STARTED");when(credentials.get(id)).thenReturn(key);
        assertEquals(State.CANCELLED,credential.perform(work(WorkAction.CANCEL),lease).state());verifyNoInteractions(modelApi,credentialApi);
    }
    @Test void originalSuccessfulHistoryIsPreservedWithoutReapplyingOrReadingDependencies(){
        var result=new OperationResult("2","2",Instant.now().toString());when(operation.state()).thenReturn(State.SUCCEEDED);
        when(operation.result()).thenReturn(result);when(operation.cleanupState()).thenReturn(CleanupState.CONFIRMED);
        for(var handler:List.<AiOperationHandler>of(activation,registration,credential)){
            when(operation.kind()).thenReturn(handler.kinds().iterator().next());when(operation.phase()).thenReturn(Phase.COMMITTING);
            var next=handler.perform(work(WorkAction.RECONCILE),lease);assertEquals(State.SUCCEEDED,next.state());assertSame(result,next.result());
            assertEquals(CleanupState.CONFIRMED,next.cleanupState());assertFalse(next.appliesBusiness());handler.commit(work(WorkAction.RECONCILE),next);
        }
        verifyNoInteractions(models,credentials,modelApi,credentialApi);
    }
    @Test void originalModelLookupWithoutOriginalAckRemainsUnknownAndNeverCreates(){
        when(operation.kind()).thenReturn(Kind.MODEL_REGISTER);when(operation.phase()).thenReturn(Phase.APPLYING_NATIVE);
        var plan=mock(NativeModelIntentRepository.Plan.class);var spec=mock(NativeModelApiAdapter.Specification.class);
        when(plan.operationId()).thenReturn(id);when(plan.sendState()).thenReturn("SEND_CLAIMED");when(plan.specification()).thenReturn(spec);when(models.get(id)).thenReturn(plan);
        var adapter=mock(NativeModelApiAdapter.class);when(modelApi.getIfAvailable()).thenReturn(adapter);
        var next=registration.perform(work(WorkAction.RECONCILE),lease);assertEquals(State.UNKNOWN,next.state());
        assertEquals("NATIVE_MODEL_WRITE_UNCONFIRMED",next.errorCode());verify(adapter).lookup(spec);verify(adapter,never()).create(any());
        verify(adapter,never()).observeEffectiveCost(any());verify(models,never()).claim(any(),any());
    }
    @Test void originalCredentialPresenceDoesNotInventAnAckOrSuccessfulAdoption(){
        when(operation.kind()).thenReturn(Kind.CREDENTIAL_REPLACE);when(operation.phase()).thenReturn(Phase.APPLYING_NATIVE);
        var plan=mock(NativeCredentialIntentRepository.Plan.class);when(plan.sendState()).thenReturn("SEND_CLAIMED");when(credentials.get(id)).thenReturn(plan);
        var ref=mock(NativeCredentialApiAdapter.Reference.class);when(plan.reference()).thenReturn(ref);
        var adapter=mock(NativeCredentialApiAdapter.class);when(credentialApi.getIfAvailable()).thenReturn(adapter);
        when(adapter.lookup(ref)).thenReturn(Optional.of(mock(NativeCredentialApiAdapter.Observation.class)));
        var next=credential.perform(work(WorkAction.RECONCILE),lease);assertEquals(State.UNKNOWN,next.state());
        assertEquals("NATIVE_WRITE_UNCONFIRMED",next.errorCode());verify(adapter,never()).createApiKey(any(),any());
        when(plan.writeAckAt()).thenReturn(Instant.now());next=credential.perform(work(WorkAction.RECONCILE),lease);
        assertEquals(State.RECOVERY_REQUIRED,next.state());assertEquals("NATIVE_ADOPTION_UNVERIFIED",next.errorCode());
    }
    @Test void cancellationOfAlreadySentWorkRetainsUnknownCleanupResponsibility(){
        when(operation.cancelRequested()).thenReturn(true);when(operation.kind()).thenReturn(Kind.CREDENTIAL_REPLACE);when(operation.phase()).thenReturn(Phase.APPLYING_NATIVE);
        var plan=mock(NativeCredentialIntentRepository.Plan.class);when(plan.sendState()).thenReturn("SEND_CLAIMED");when(credentials.get(id)).thenReturn(plan);
        var adapter=mock(NativeCredentialApiAdapter.class);when(credentialApi.getIfAvailable()).thenReturn(adapter);when(adapter.lookup(any())).thenReturn(Optional.empty());
        var next=credential.perform(work(WorkAction.CANCEL),lease);assertEquals(State.UNKNOWN,next.state());assertEquals(CleanupState.UNKNOWN,next.cleanupState());
        assertEquals("NATIVE_CLEANUP_REQUIRED",next.errorCode());verify(adapter,never()).createApiKey(any(),any());
    }
    @Test void lossOfLeaseStopsBeforeAnyOriginalReadOrSideEffect(){
        doThrow(new EnterpriseException("LEASE_LOST",409,"失去租约")).when(lease).requireCurrent();
        for(var handler:List.<AiOperationHandler>of(activation,registration,credential))assertThrows(EnterpriseException.class,()->handler.perform(work(WorkAction.RECONCILE),lease));
        verifyNoInteractions(models,credentials,modelApi,credentialApi);
    }
    private AiOperationService.Work work(WorkAction action){return new AiOperationService.Work(UUID.randomUUID().toString(),UUID.randomUUID(),1,1,action,operation,null);}
    private void retired(AiOperationHandler.Transition next,String code){assertEquals(State.FAILED,next.state());assertEquals(CleanupState.NOT_REQUIRED,next.cleanupState());assertEquals(code,next.errorCode());assertFalse(next.appliesBusiness());assertNull(next.result());}
}
