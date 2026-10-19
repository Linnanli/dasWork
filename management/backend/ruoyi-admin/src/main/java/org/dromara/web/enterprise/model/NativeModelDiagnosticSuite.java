package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.gateway.NativeDiagnosticKeyContract;

import java.util.List;

/**
 * Server-owned diagnostic plan identity. These declarations do not execute a case or establish
 * Main/client/app-server readiness; the diagnostic executor and its fixtures remain separate.
 */
public final class NativeModelDiagnosticSuite {
    public static final String ID = "main-client-appserver";
    public static final String VERSION = "1";

    public enum Surface { NATIVE_CONNECTION, MAIN_CLIENT_APP_SERVER }

    public record Case(String id, Surface surface, int modelCallSlots) { }

    // One slot per irreversible upstream send. The input-limit case must be rejected before send.
    public static final List<Case> CASES = List.of(
        new Case("connection", Surface.NATIVE_CONNECTION, 1),
        new Case("chinese", Surface.MAIN_CLIENT_APP_SERVER, 1),
        new Case("tools_request", Surface.MAIN_CLIENT_APP_SERVER, 1),
        new Case("tools_result", Surface.MAIN_CLIENT_APP_SERVER, 1),
        new Case("multi_turn_first", Surface.MAIN_CLIENT_APP_SERVER, 1),
        new Case("multi_turn_second", Surface.MAIN_CLIENT_APP_SERVER, 1),
        new Case("streaming", Surface.MAIN_CLIENT_APP_SERVER, 1),
        new Case("input_limit", Surface.MAIN_CLIENT_APP_SERVER, 0));

    private NativeModelDiagnosticSuite() { }

    public static int maxCalls() {
        return CASES.stream().mapToInt(Case::modelCallSlots).sum();
    }

    public static boolean accepts(NativeDiagnosticKeyContract.Specification key) {
        return key != null && ID.equals(key.suiteId()) && VERSION.equals(key.suiteVersion())
            && key.maxCalls() == maxCalls();
    }

    /** A local rejection has no upstream call slot. */
    public static boolean isCallCase(String caseId) {
        return CASES.stream().anyMatch(item -> item.id().equals(caseId) && item.modelCallSlots() == 1);
    }
}
