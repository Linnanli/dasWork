package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.gateway.NativeSessionAccessService;
import org.junit.jupiter.api.Test;
import java.util.Optional;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class NativeModelPermissionWorkerTest {
    @Test void firstPassFollowsCommittedCalculationEvenIfAnotherCallerAlreadyCalculated(){
        var calculation=mock(NativeModelPermissionService.class);var access=mock(NativeSessionAccessService.class);
        when(calculation.calculatePending()).thenReturn(Optional.empty());
        try(var worker=new NativeModelPermissionWorker(calculation,()->access)){
            worker.tick();var order=inOrder(calculation,access);order.verify(calculation).calculatePending();order.verify(access).firstAttempt();
        }
    }
    @Test void calculationFailureCannotStartNativeWrites(){
        var calculation=mock(NativeModelPermissionService.class);var access=mock(NativeSessionAccessService.class);
        when(calculation.calculatePending()).thenThrow(new IllegalStateException("private"));
        try(var worker=new NativeModelPermissionWorker(calculation,()->access)){assertDoesNotThrow(worker::tick);verifyNoInteractions(access);}
    }
    @Test void failedInitialPassDoesNotKillCalculationAndHasNoInMemoryResendQueue(){
        var calculation=mock(NativeModelPermissionService.class);var access=mock(NativeSessionAccessService.class);
        doThrow(new IllegalStateException("private")).when(access).firstAttempt();
        try(var worker=new NativeModelPermissionWorker(calculation,()->access)){
            assertDoesNotThrow(worker::tick);assertDoesNotThrow(worker::tick);verify(calculation,times(2)).calculatePending();
        }
    }
    @Test void unconfiguredNativeRuntimeStillCalculates(){
        var calculation=mock(NativeModelPermissionService.class);
        try(var worker=new NativeModelPermissionWorker(calculation)){worker.tick();verify(calculation).calculatePending();}
    }
    @Test void publicSpringConstructorResolvesOptionalRuntimeOnlyWhenTicking(){
        var calculation=mock(NativeModelPermissionService.class);var access=mock(NativeSessionAccessService.class);
        var beans=new org.springframework.beans.factory.support.DefaultListableBeanFactory();
        try(var worker=new NativeModelPermissionWorker(calculation,beans.getBeanProvider(NativeSessionAccessService.class))){
            beans.registerSingleton("sessionAccess",access);worker.tick();verify(access).firstAttempt();
        }
    }
    @Test void closedWorkerCannotStartCalculationOrInitialWrites(){
        var calculation=mock(NativeModelPermissionService.class);var access=mock(NativeSessionAccessService.class);
        var worker=new NativeModelPermissionWorker(calculation,()->access);worker.close();worker.start();worker.tick();
        verifyNoInteractions(calculation,access);
    }
}
