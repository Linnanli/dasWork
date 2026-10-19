package org.dromara.web.enterprise.integration;

import org.dromara.web.enterprise.EnterpriseActor;
import java.util.List;
import java.util.Set;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Local, transaction-only dependency calculation owned by the relevant domain. */
public interface AiImpactSource {
    Set<ImpactAction> actions();
    Snapshot inspect(EnterpriseActor actor, PreviewRequest request);
    record Snapshot(Versions versions, Counts counts, List<ImpactItem> items, List<String> warnings, List<String> blockedReasons) { }
}
