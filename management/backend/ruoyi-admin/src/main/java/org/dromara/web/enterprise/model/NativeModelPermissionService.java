package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseStore;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.util.*;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;
import static org.dromara.web.enterprise.model.NativeModelPermissionProjection.*;

/** Change-time calculation driver; no native writes, per-request authorization replacement or money accounting. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class NativeModelPermissionService {
    private final EnterpriseStore store;private final ModelGrantPolicy policy;private final NativeModelPermissionRepository repository;
    public NativeModelPermissionService(EnterpriseStore store,ModelGrantPolicy policy,NativeModelPermissionRepository repository){
        this.store=store;this.policy=policy;this.repository=repository;
    }
    /** Idle polling rechecks model qualification, never organization/grants. Time alone can invalidate eligibility. */
    public Optional<NativeModelPermissionRepository.Projection> calculatePending(){
        // Stable polling is only an observation. Every publication still re-reads all
        // authorities under the original locks, including a concurrent source change.
        if(store.tx(()->!repository.needed() && repository.matchesCatalog(policy.observationCatalog())))
            return Optional.empty();
        return store.tx(()->{
            store.lockInstance();
            if(repository.needed())return Optional.of(calculateLocked(policy.catalog()));
            var catalog=policy.catalog();
            if(repository.matchesCatalog(catalog))return Optional.empty();
            return Optional.of(calculateLocked(catalog));
        });
    }
    /** Re-evaluate current qualification even with unchanged control epochs; never republish a supplied historical snapshot. */
    public NativeModelPermissionRepository.Projection recalculate(){
        return store.tx(()->{store.lockInstance();return calculateLocked(policy.catalog());});
    }
    private NativeModelPermissionRepository.Projection calculateLocked(ModelGrantPolicy.Catalog catalog){
        var snapshot=policy.snapshot(catalog);
        var active=catalog.eligibleRoutes();
        var batch=repository.calculate(snapshot,active);
        var current=new HashSet<>(batch.scopes().stream().map(Scope::subject).toList());
        var removed=repository.knownSubjects();removed.removeAll(current);
        var scopes=new ArrayList<>(batch.scopes());
        removed.stream().sorted(Comparator.comparing((Subject s)->s.type().name()).thenComparingLong(s->Long.parseLong(s.id())))
            .forEach(subject->scopes.add(new Scope(subject,batch.source(),List.of(),List.of(),null)));
        var projection=repository.publish(new Batch(batch.source(),scopes),removed,active,repository.catalogDigest(snapshot));
        new NativeModelPermissionRevocations(store).revokeDeniedCommit(projection.id());
        return projection;
    }
}
