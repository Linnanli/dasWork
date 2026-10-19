package org.dromara.web.enterprise.governance;

import java.util.List;

/** Trusted local business projection only. Browser policy fields cannot provide qualification facts. */
public interface GovernancePublicationSource {
    enum Kind { CLASSIFICATIONS, DESTINATIONS, EXECUTION_LIMITS, ARTIFACT_SOURCES, DEPENDENCY_BREAKERS, ENTRY_COVERAGE, SDK_BUNDLE, CLIENT_INVENTORY }
    record Assessment(String evidenceRevision, List<String> blockedReasons, Long affectedClients) {
        public Assessment(String evidenceRevision, List<String> blockedReasons) { this(evidenceRevision, blockedReasons, null); }
    }
    Kind kind();
    /** Called under the business root lock; must use an authoritative local projection, with no external I/O. */
    Assessment assess(GovernanceContracts.Draft draft);
}
