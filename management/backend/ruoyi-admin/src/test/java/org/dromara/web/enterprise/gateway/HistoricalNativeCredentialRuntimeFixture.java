package org.dromara.web.enterprise.gateway;

/** Explicit legacy writer fixture; current cleanup and diagnostics always receive the production coordinator. */
@FunctionalInterface
public interface HistoricalNativeCredentialRuntimeFixture extends NativeCredentialRuntime {
    HistoricalGatewayCredentialFixture historicalCoordinator();
    @Override default GatewayCredentialService coordinator(){return historicalCoordinator().currentService();}
}
