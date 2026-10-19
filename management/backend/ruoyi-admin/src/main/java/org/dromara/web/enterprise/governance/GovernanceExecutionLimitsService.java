package org.dromara.web.enterprise.governance;

import org.dromara.web.enterprise.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.governance.GovernanceContracts.*;

/** D06 projection uses current business identity and database time under the existing root lock. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class GovernanceExecutionLimitsService {
    private final EnterpriseStore store;
    private final GovernanceExecutionLimits limits;
    public GovernanceExecutionLimitsService(EnterpriseStore store, GovernanceExecutionLimits limits) { this.store = store; this.limits = limits; }

    public GovernanceExecutionLimits.View current(EnterpriseActor actor) {
        actor.requireAiAdmin();
        return store.tx(() -> { store.lockInstance(); store.requireCurrentActor(actor); actor.requireAiAdmin(); return projection(); });
    }

    GovernancePublicationSource.Assessment assess(Draft draft) { return assess(draft, projection()); }
    private GovernanceExecutionLimits.View projection() {
        String enterprise = store.jdbc().queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1", String.class);
        Instant now = store.jdbc().queryForObject("select clock_timestamp()", java.sql.Timestamp.class).toInstant();
        return limits.view(enterprise, now);
    }
    static GovernancePublicationSource.Assessment assess(Draft draft, GovernanceExecutionLimits.View view) {
        if (!view.state().equals("AVAILABLE")) return new GovernancePublicationSource.Assessment("d06-unavailable-" + view.state(), List.of("EXECUTION_LIMITS_" + view.state()));
        var blockers = new TreeSet<String>();
        if (draft == null || draft.scope() == null || draft.scope().actions() == null || draft.scope().actions().isEmpty()
            || draft.content() == null || draft.content().limits() == null) blockers.add("EXECUTION_LIMITS_POLICY_INVALID");
        else {
            if (!view.actions().containsAll(draft.scope().actions())) blockers.add("EXECUTION_LIMITS_ACTION_NOT_MEASURED");
            var selected = draft.content().limits();
            check(blockers, "TOTAL_TOOL_CALLS", selected.totalToolCalls(), view.ranges().get("totalToolCalls"));
            check(blockers, "CONCURRENT_TOOL_CALLS", selected.concurrentToolCalls(), view.ranges().get("concurrentToolCalls"));
            check(blockers, "ACTIVE_SECONDS", selected.activeSeconds(), view.ranges().get("activeSeconds"));
            check(blockers, "CONSECUTIVE_TECHNICAL_FAILURES", selected.consecutiveTechnicalFailures(), view.ranges().get("consecutiveTechnicalFailures"));
            check(blockers, "COOLDOWN_SECONDS", selected.cooldownSeconds(), view.ranges().get("cooldownSeconds"));
            check(blockers, "PROBE_CONCURRENCY", selected.probeConcurrency(), view.ranges().get("probeConcurrency"));
            if (selected.totalToolCalls() == null || selected.concurrentToolCalls() == null || selected.probeConcurrency() == null
                || selected.concurrentToolCalls() > selected.totalToolCalls() || selected.probeConcurrency() > selected.concurrentToolCalls()) blockers.add("EXECUTION_LIMITS_RELATION_INVALID");
        }
        return new GovernancePublicationSource.Assessment("d06-sha256-" + view.digest(), List.copyOf(blockers));
    }
    private static void check(Set<String> blockers, String field, Long value, GovernanceExecutionLimits.Range range) {
        if (value == null || value < range.min() || value > range.max()) blockers.add("EXECUTION_LIMITS_" + field + "_OUT_OF_RANGE");
    }
}
