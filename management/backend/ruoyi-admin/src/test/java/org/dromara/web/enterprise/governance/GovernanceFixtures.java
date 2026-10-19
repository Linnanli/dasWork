package org.dromara.web.enterprise.governance;

import java.util.*;
import static org.dromara.web.enterprise.governance.GovernanceContracts.*;

/** Public synthetic rules and test-only thresholds; never a deployment qualification source. */
public final class GovernanceFixtures {
    private GovernanceFixtures() { }
    public static Content content() {
        return new Content(1, GovernancePolicyCodec.ADAPTER, GovernancePolicyCodec.COMBINATION,
            new Limits(10L, 2L, 600L, 3L, 60L, 1L), List.of(
                new Rule("READ-ALLOW", List.of("TOOL_PRE"), Map.of("action", "FILE_READ"), "ALLOW", "允许读取", null),
                new Rule("OUTSIDE-DENY", List.of("TOOL_PRE"), Map.of("action", "FILE_READ", "workspaceRelation", "OUTSIDE"), "DENY", "工作区外拒绝", null)),
            List.of(new Sample("allow", facts("INSIDE"), "ALLOW", List.of("READ-ALLOW")),
                new Sample("deny", facts("OUTSIDE"), "DENY", List.of("READ-ALLOW", "OUTSIDE-DENY"))));
    }
    static Map<String, String> facts(String relation) {
        return Map.of("stage", "TOOL_PRE", "action", "FILE_READ", "resourceRef", "workspace.report", "workspaceRelation", relation,
            "classification", "INTERNAL", "destinationKind", "LOCAL", "destinationRef", "local.workspace", "artifactState", "NONE");
    }
    static Scope scope() { return new Scope("ENTERPRISE", "1", List.of("FILE_READ")); }
    static Content rules(Content original, List<Rule> rules, List<Sample> samples) {
        return new Content(original.schemaVersion(), original.adapter(), original.combination(), original.limits(), rules, samples);
    }
    static String command() { return UUID.randomUUID().toString(); }
    static List<GovernancePublicationSource> sources(java.util.function.Supplier<String> revision, java.util.function.Supplier<List<String>> blockers) {
        return Arrays.stream(GovernancePublicationSource.Kind.values()).<GovernancePublicationSource>map(kind -> new GovernancePublicationSource() {
            public Kind kind() { return kind; }
            public Assessment assess(Draft draft) { return new Assessment(revision.get(), blockers.get(), kind == Kind.CLIENT_INVENTORY ? 3L : null); }
        }).toList();
    }
}
