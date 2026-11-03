package org.dromara.web.enterprise.model;

/** Historical request payload only. New commands use current configuration; legacy producers have exited. */
public final class NativeModelRegistrationService {
    public record Request(String commandId,String reason,String expectedVersion) { }
    private NativeModelRegistrationService() { }
}
