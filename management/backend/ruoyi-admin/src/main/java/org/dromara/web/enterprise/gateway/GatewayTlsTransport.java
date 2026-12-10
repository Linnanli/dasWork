package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.transport.ServiceTlsTransport;

/** Gateway service connector has its own TLS configuration and private connector ownership. */
public final class GatewayTlsTransport extends ServiceTlsTransport {
    public GatewayTlsTransport(String host,int port,String keyStore,String keyPassword,String trustStore,String trustPassword) {
        super("daswork-gateway-mtls","GATEWAY_TLS_UNAVAILABLE",host,port,keyStore,keyPassword,trustStore,trustPassword);
    }
}
