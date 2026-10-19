package org.dromara.web.enterprise.deployment;

import org.dromara.web.enterprise.transport.ServiceTlsTransport;

/** Separate physical deployment channel; gateway requests cannot acquire this connector's evidence. */
public final class DeploymentTlsTransport extends ServiceTlsTransport {
    public DeploymentTlsTransport(String host,int port,String keyStore,String keyPassword,String trustStore,String trustPassword) {
        super("daswork-deployment-mtls","DEPLOYMENT_TLS_UNAVAILABLE",host,port,keyStore,keyPassword,trustStore,trustPassword);
    }
}
