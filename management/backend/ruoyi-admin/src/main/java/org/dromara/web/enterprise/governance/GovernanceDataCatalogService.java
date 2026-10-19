package org.dromara.web.enterprise.governance;

import org.dromara.web.enterprise.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.governance.GovernanceContracts.*;

/** Read-only deployed input projection. No browser can submit mappings, proof flags or catalogue authority. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class GovernanceDataCatalogService {
    private final EnterpriseStore store;
    private final GovernanceDataCatalog catalog;
    public GovernanceDataCatalogService(EnterpriseStore store, GovernanceDataCatalog catalog) { this.store = store; this.catalog = catalog; }

    public GovernanceDataCatalog.View current(EnterpriseActor actor) {
        actor.requireAiAdmin();
        return store.tx(() -> { store.lockInstance(); store.requireCurrentActor(actor); actor.requireAiAdmin(); return projection(); });
    }

    GovernancePublicationSource.Assessment assess(GovernancePublicationSource.Kind kind, Draft draft) {
        return assess(kind, draft, projection());
    }

    private GovernanceDataCatalog.View projection() {
        String enterprise = store.jdbc().queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1", String.class);
        Instant now = store.jdbc().queryForObject("select clock_timestamp()", java.sql.Timestamp.class).toInstant();
        return catalog.view(enterprise, now);
    }

    static GovernancePublicationSource.Assessment assess(GovernancePublicationSource.Kind kind, Draft draft, GovernanceDataCatalog.View view) {
        if (!Set.of(GovernancePublicationSource.Kind.CLASSIFICATIONS, GovernancePublicationSource.Kind.DESTINATIONS).contains(kind)) throw new IllegalArgumentException();
        if (!view.state().equals("AVAILABLE")) return new GovernancePublicationSource.Assessment("d04-unavailable-" + view.state(), List.of(kind.name() + "_CATALOG_" + view.state()));
        var blockers = new TreeSet<String>();
        if (draft == null || draft.content() == null || draft.content().rules() == null || draft.content().rules().size() > 256) {
            blockers.add(kind.name() + "_POLICY_INVALID");
        } else for (var rule : draft.content().rules()) {
            if (rule == null || rule.when() == null || rule.stages() == null || rule.stages().stream().anyMatch(stage -> stage == null || !GovernancePolicyCodec.STAGES.containsKey(stage))) {
                blockers.add(kind.name() + "_POLICY_INVALID"); continue;
            }
            List<String> actions = rule.when().get("action") == null ? rule.stages().stream().flatMap(stage -> GovernancePolicyCodec.STAGES.get(stage).stream()).distinct().toList()
                : List.of(rule.when().get("action"));
            boolean permits = Set.of("ALLOW", "WARN", "CONFIRM").contains(Objects.toString(rule.decision(), ""))
                && actions.stream().anyMatch(action -> !Set.of("TASK_ADMIT", "TASK_CLOSE").contains(action));
            if (kind == GovernancePublicationSource.Kind.CLASSIFICATIONS) {
                String ref = rule.when().get("resourceRef");
                var resource = view.resources().stream().filter(row -> row.resourceRef().equals(ref)).findFirst();
                if (ref == null) { if (permits) blockers.add("CLASSIFICATIONS_RESOURCE_SELECTOR_REQUIRED"); continue; }
                if (resource.isEmpty()) { blockers.add("CLASSIFICATIONS_RESOURCE_NOT_REGISTERED"); continue; }
                if (!resource.get().state().equals("ACTIVE")) blockers.add("CLASSIFICATIONS_RESOURCE_REVOKED");
                String classification = rule.when().get("classification");
                if (permits && classification == null) blockers.add("CLASSIFICATIONS_SELECTOR_REQUIRED");
                if (classification != null && !classification.equals(resource.get().classification())) blockers.add("CLASSIFICATIONS_MAPPING_MISMATCH");
                if (permits && (resource.get().classification().equals("SECRET") || resource.get().classification().equals("UNKNOWN")
                    && !"LOCAL".equals(rule.when().get("destinationKind")))) blockers.add("CLASSIFICATIONS_NOT_ADMITTED");
            } else {
                String ref = rule.when().get("destinationRef");
                var destination = view.destinations().stream().filter(row -> row.destinationRef().equals(ref)).findFirst();
                if (ref == null) { if (permits) blockers.add("DESTINATIONS_SELECTOR_REQUIRED"); continue; }
                if (destination.isEmpty()) { blockers.add("DESTINATIONS_NOT_REGISTERED"); continue; }
                if (!destination.get().state().equals("ACTIVE")) blockers.add("DESTINATIONS_REVOKED");
                String type = rule.when().get("destinationKind");
                if (permits && type == null) blockers.add("DESTINATIONS_KIND_REQUIRED");
                if (type != null && !type.equals(destination.get().kind())) blockers.add("DESTINATIONS_KIND_MISMATCH");
                if (!destination.get().actions().containsAll(actions)) blockers.add("DESTINATIONS_ACTION_NOT_REGISTERED");
            }
        }
        return new GovernancePublicationSource.Assessment("d04-sha256-" + view.digest(), List.copyOf(blockers));
    }
}
