package org.dromara.web.enterprise;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;

/** Only configured proxy peers may provide a single numeric X-Real-IP. Never uses X-Forwarded-For. */
public final class EnterpriseClientAddress {
    private static final Pattern HOST = Pattern.compile("[A-Za-z0-9_.:-]{1,253}");
    private static final Pattern V4_COMPONENT = Pattern.compile("0|[1-9][0-9]{0,2}");
    private static final Pattern V6 = Pattern.compile("[0-9A-Fa-f:.]+:[0-9A-Fa-f:.]*");
    private final List<String> trustedHosts;

    public EnterpriseClientAddress(String trustedProxyHosts) {
        trustedHosts = trustedProxyHosts == null || trustedProxyHosts.isBlank() ? List.of()
            : Arrays.stream(trustedProxyHosts.split(",", -1)).map(String::strip).toList();
        if (trustedHosts.stream().anyMatch(host -> !HOST.matcher(host).matches())) {
            throw new IllegalArgumentException("可信代理只能配置明确的 IP 或主机名列表");
        }
    }

    public String resolve(String remoteAddress, String realIp) {
        String remote = numericAddress(remoteAddress);
        if (remote == null) return remoteAddress == null ? "unknown" : remoteAddress;
        if (trustedHosts.isEmpty()) return remote;
        String forwarded = numericAddress(realIp);
        if (forwarded == null) return remote;
        for (String host : trustedHosts) {
            try {
                // Resolve configured names only. JVM DNS caching handles repeated requests and service restarts.
                for (InetAddress address : InetAddress.getAllByName(host)) {
                    if (remote.equals(address.getHostAddress())) return forwarded;
                }
            } catch (UnknownHostException ignored) { /* unavailable proxy identity never grants trust */ }
        }
        return remote;
    }

    static String numericAddress(String value) {
        if (value == null || value.isEmpty() || value.length() > 45) return null;
        if (value.indexOf(':') >= 0) {
            // A colon and this character set make DNS, zone IDs, brackets and multiple addresses impossible.
            if (!V6.matcher(value).matches()) return null;
            if (value.indexOf('.') >= 0 && !validIpv4(value.substring(value.lastIndexOf(':') + 1))) return null;
        } else if (!validIpv4(value)) return null;
        try { return InetAddress.getByName(value).getHostAddress(); }
        catch (UnknownHostException ignored) { return null; }
    }

    private static boolean validIpv4(String value) {
        String[] components = value.split("\\.", -1);
        if (components.length != 4) return false;
        for (String component : components) {
            if (!V4_COMPONENT.matcher(component).matches() || Integer.parseInt(component) > 255) return false;
        }
        return true;
    }
}
