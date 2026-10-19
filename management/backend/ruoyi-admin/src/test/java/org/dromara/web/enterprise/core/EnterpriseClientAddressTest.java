package org.dromara.web.enterprise.core;

import org.dromara.web.enterprise.EnterpriseClientAddress;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

@Tag("dev")
class EnterpriseClientAddressTest {
    @Test void unconfiguredOrUntrustedPeerCannotSpoofSource() {
        assertEquals("127.0.0.1", new EnterpriseClientAddress("").resolve("127.0.0.1", "203.0.113.8"));
        assertEquals("192.0.2.9", new EnterpriseClientAddress("127.0.0.1").resolve("192.0.2.9", "203.0.113.8"));
    }

    @Test void explicitlyTrustedProxyAcceptsSingleNumericClientAddress() {
        EnterpriseClientAddress source = new EnterpriseClientAddress("localhost");
        assertEquals("203.0.113.8", source.resolve("127.0.0.1", "203.0.113.8"));
        assertEquals("2001:db8:0:0:0:0:0:8", source.resolve("127.0.0.1", "2001:db8::8"));
    }

    @Test void malformedHeaderNeverResolvesDnsOrChangesSource() {
        EnterpriseClientAddress source = new EnterpriseClientAddress("127.0.0.1");
        for (String invalid : new String[]{"localhost", "203.0.113.8, 192.0.2.1", "203.0.113.999", "203.0.113.08",
            "203.0.113", "2130706433", "[::1]", "fe80::1%lo0", " 203.0.113.8", "2001:db8:::1"}) {
            assertEquals("127.0.0.1", source.resolve("127.0.0.1", invalid));
        }
    }
}
