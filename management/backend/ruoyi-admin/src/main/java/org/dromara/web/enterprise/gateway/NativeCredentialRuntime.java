package org.dromara.web.enterprise.gateway;

/** Configured private Key-management runtime. Its presence is readiness, never runtime/model qualification. */
public interface NativeCredentialRuntime {
    GatewayCredentialService coordinator();
}
