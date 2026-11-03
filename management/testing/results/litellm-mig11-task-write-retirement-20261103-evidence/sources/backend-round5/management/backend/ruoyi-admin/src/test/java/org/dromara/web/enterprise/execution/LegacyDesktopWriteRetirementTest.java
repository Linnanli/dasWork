package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.function.Executable;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@Tag("unit")
class LegacyDesktopWriteRetirementTest {
    private final DesktopTaskService tasks=mock(DesktopTaskService.class);
    private final DesktopGenerationService generations=mock(DesktopGenerationService.class);
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final DesktopTaskController taskController=new DesktopTaskController(tasks,generations,sessions);
    private final DesktopGenerationController generationController=new DesktopGenerationController(sessions);
    @AfterEach void reset(){RequestContextHolder.resetRequestAttributes();}
    private void request(){RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest()));}
    private List<Executable> writes(String body){return List.of(()->taskController.challenge(body),()->taskController.create(body),()->generationController.challenge(UUID.randomUUID().toString(),body),()->generationController.create(UUID.randomUUID().toString(),body));}
    @Test void everyRetiredWriteChecksDesktopThenRejectsWithoutParsingOrCallingAProducer(){
        request();for(String body:List.of("not-json","{\"schemaVersion\":1,\"maySend\":true}","x".repeat(20000)))for(var write:writes(body))assertEquals("LEGACY_EXECUTION_WRITE_RETIRED",assertThrows(EnterpriseException.class,write).code());
        verify(sessions,times(12)).requireDesktop();verifyNoInteractions(tasks,generations);
    }
    @Test void retiredWritesCannotBorrowAnUnauthenticatedOrRestrictedSession(){
        request();when(sessions.requireDesktop()).thenThrow(new EnterpriseException("AUTH_REQUIRED",401,"请登录"));for(var write:writes("not-json"))assertEquals("AUTH_REQUIRED",assertThrows(EnterpriseException.class,write).code());verify(sessions,times(4)).requireDesktop();verifyNoInteractions(tasks,generations);
    }
    @Test void queryExpansionCannotReachWritesOrOriginalReads(){
        var request=new MockHttpServletRequest();request.addParameter("claim","true");RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));for(var write:writes("not-json"))assertThrows(EnterpriseException.class,write);assertThrows(EnterpriseException.class,()->taskController.task(UUID.randomUUID().toString()));assertThrows(EnterpriseException.class,()->taskController.operation(UUID.randomUUID().toString()));verifyNoInteractions(sessions,tasks,generations);
    }
    @Test void originalReadsKeepTheTaskToGenerationFallbackAndDoNotSwallowOtherErrors(){
        request();String id=UUID.randomUUID().toString();var original=Map.<String,Object>of("state","PREPARED","executionAuthorized",false);when(tasks.operation(id)).thenThrow(new EnterpriseException("TASK_NOT_FOUND",404,"不存在"));when(generations.operation(id)).thenReturn(original);assertEquals(original,taskController.operation(id).getData());verify(generations).operation(id);
        String denied=UUID.randomUUID().toString();when(tasks.operation(denied)).thenThrow(new EnterpriseException("AUTH_REQUIRED",401,"请登录"));assertEquals("AUTH_REQUIRED",assertThrows(EnterpriseException.class,()->taskController.operation(denied)).code());verifyNoMoreInteractions(generations);
        when(tasks.task(id)).thenReturn(original);when(tasks.executionDeadline(id)).thenReturn(original);assertEquals(original,taskController.task(id).getData());assertEquals(original,taskController.executionDeadline(id).getData());verifyNoInteractions(sessions);
    }
    @Test void cancelledTaskConfigurationCannotBlockTheRemainingHistoryServiceFromStarting(){
        new ApplicationContextRunner().withPropertyValues("enterprise.enabled=true","enterprise.ai.tasks.max-calls=invalid","enterprise.ai.tasks.max-active-seconds=-1","enterprise.ai.tasks.max-consecutive-failures=invalid")
            .withBean(EnterpriseOrganizationChangeListener.class,()->mock(EnterpriseOrganizationChangeListener.class))
            .withBean(org.springframework.cache.CacheManager.class,()->mock(org.springframework.cache.CacheManager.class))
            .withBean(EnterpriseStore.class,()->mock(EnterpriseStore.class)).withBean(TaskExecutionLimitService.class).run(context->{assertNull(context.getStartupFailure());assertNotNull(context.getBean(TaskExecutionLimitService.class));});
    }
}
