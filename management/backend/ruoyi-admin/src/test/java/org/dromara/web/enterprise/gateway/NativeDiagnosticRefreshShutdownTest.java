package org.dromara.web.enterprise.gateway;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class NativeDiagnosticRefreshShutdownTest {
    @Test void shutdownOnlyClassifiesActualInterruptionsAndPreservesOperationalErrors(){
        for(Throwable interruption:java.util.List.of(new InterruptedException(),new java.nio.channels.ClosedByInterruptException())){
            assertFalse(NativeDiagnosticWorkbenchEmployee.shutdownInterruption(false,interruption));
            assertTrue(NativeDiagnosticWorkbenchEmployee.shutdownInterruption(true,interruption));
            assertTrue(NativeDiagnosticWorkbenchEmployee.shutdownInterruption(true,new java.util.concurrent.CompletionException(interruption)));
        }
        for(Throwable failure:java.util.List.of(new AssertionError("source mismatch"),new java.net.SocketTimeoutException(),new java.io.IOException()))
            assertFalse(NativeDiagnosticWorkbenchEmployee.shutdownInterruption(true,failure));
    }
}
