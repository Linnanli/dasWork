package org.dromara.web.enterprise.governance;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.util.*;

/** Missing, ambiguous or unavailable qualification sources block publication; no permissive default bean. */
@Component
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class GovernancePublicationGate {
    public record Snapshot(String digest, List<String> blockedReasons, Long affectedClients) { }
    private final List<GovernancePublicationSource> sources;
    private final GovernancePolicyCodec codec;

    public GovernancePublicationGate(List<GovernancePublicationSource> sources, GovernancePolicyCodec codec) {
        this.sources = List.copyOf(sources); this.codec = codec;
    }

    public Snapshot check(GovernanceContracts.Draft draft) {
        var blockers = new TreeSet<String>(); var evidence = new TreeMap<String, Object>(); Long affectedClients = null;
        // These are the required product families, not merely the fields currently expressible by the flat adapter.
        // A future source must assess complete selected-capability requirements, including unavailable checks.
        for (var kind : GovernancePublicationSource.Kind.values()) {
            var candidates = sources.stream().filter(source -> source.kind() == kind).toList();
            if (candidates.size() != 1) {
                blockers.add(kind.name() + (candidates.isEmpty() ? "_SOURCE_NOT_CONNECTED" : "_SOURCE_AMBIGUOUS"));
                continue;
            }
            try {
                var value = candidates.getFirst().assess(draft);
                if (value == null || !GovernancePolicyCodec.reference(value.evidenceRevision()) || value.blockedReasons() == null
                    || value.blockedReasons().size() > 128 || value.blockedReasons().stream().anyMatch(code -> code == null || !code.matches("[A-Z][A-Z0-9_]{0,95}"))) {
                    blockers.add(kind.name() + "_SOURCE_INVALID"); continue;
                }
                var reasons = value.blockedReasons().stream().distinct().sorted().toList();
                var item = new TreeMap<String, Object>(); item.put("revision", value.evidenceRevision()); item.put("blockedReasons", reasons);
                if (kind == GovernancePublicationSource.Kind.CLIENT_INVENTORY) {
                    if (value.affectedClients() == null || value.affectedClients() < 0 || value.affectedClients() > 9_007_199_254_740_991L) {
                        blockers.add("CLIENT_INVENTORY_SOURCE_INVALID"); continue;
                    }
                    affectedClients = value.affectedClients(); item.put("affectedClients", affectedClients);
                } else if (value.affectedClients() != null) { blockers.add(kind.name() + "_SOURCE_INVALID"); continue; }
                evidence.put(kind.name(), item);
                blockers.addAll(reasons);
            } catch (RuntimeException unavailable) { blockers.add(kind.name() + "_SOURCE_UNAVAILABLE"); }
        }
        return new Snapshot(codec.digest(Map.of("sources", evidence, "blockedReasons", List.copyOf(blockers))), List.copyOf(blockers), affectedClients);
    }
}
