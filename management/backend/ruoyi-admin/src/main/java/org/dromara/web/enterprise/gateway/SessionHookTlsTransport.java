package org.dromara.web.enterprise.gateway;

import java.net.Inet4Address;
import java.net.NetworkInterface;
import java.net.SocketException;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.transport.ServiceTlsTransport;

final class SessionHookTlsTransport extends ServiceTlsTransport {
    SessionHookTlsTransport(String interfaceName, int port, String keyStore, String keyPassword) {
        super("daswork-session-hook", "SESSION_HOOK_TLS_UNAVAILABLE", bindAddress(interfaceName), port, keyStore, keyPassword);
    }

    private static String bindAddress(String interfaceName) {
        try {
            var network = NetworkInterface.getByName(interfaceName);
            if (network != null && network.isUp()) {
                var addresses = network.inetAddresses().filter(Inet4Address.class::isInstance).toList();
                if (addresses.size() == 1) return addresses.getFirst().getHostAddress();
            }
        } catch (SocketException ignored) {
            // Report the same startup error without exposing local addresses.
        }
        throw new EnterpriseException("SESSION_HOOK_INTERFACE_UNAVAILABLE", 503, "会话 Hook 网卡或 IPv4 地址不可用");
    }
}
