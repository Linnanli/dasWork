package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.gateway.NativeCatalogApiAdapter;
import org.dromara.web.enterprise.gateway.NativeKeyBindingResolver;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import static org.dromara.web.enterprise.model.AiGrantContracts.*;

/** Current Desktop subject projection. Catalog visibility never authorizes an execution instance. */
@Service
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class DesktopModelCatalogService {
    private final EnterpriseStore store;
    private final EnterpriseSessions sessions;
    private final ModelGrantPolicy policy;
    private final AiJson json;
    private final NativeModelGroupRepository groups;
    private final ObjectProvider<NativeCatalogApiAdapter> nativeCatalog;
    private final ObjectProvider<NativeKeyBindingResolver> bindings;
    public DesktopModelCatalogService(EnterpriseStore store,EnterpriseSessions sessions,ModelGrantPolicy policy,AiJson json) {
        this(store,sessions,policy,json,new NativeModelGroupRepository(store,new AiControlService(store.jdbc())),null,null);
    }
    @Autowired
    public DesktopModelCatalogService(EnterpriseStore store,EnterpriseSessions sessions,ModelGrantPolicy policy,AiJson json,
                                      NativeModelGroupRepository groups,ObjectProvider<NativeCatalogApiAdapter> nativeCatalog,
                                      ObjectProvider<NativeKeyBindingResolver> bindings) {
        this.store=store;this.sessions=sessions;this.policy=policy;this.json=json;
        this.groups=groups;this.nativeCatalog=nativeCatalog;this.bindings=bindings;
    }
    public SessionCatalog current() {
        var actor=sessions.requireDesktop();
        var live=sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference());
        if (groups.nativeOwner()) {
            var adapter = nativeCatalog.getIfAvailable();
            var resolver = bindings.getIfAvailable();
            if (adapter == null || resolver == null) throw pending();
            String team;
            try { team = resolver.resolve(live.userId()).teamId(); }
            catch (EnterpriseException failure) {
                if (!Set.of("NATIVE_KEY_BINDING_UNAVAILABLE", "NATIVE_SUBJECT_NOT_READY").contains(failure.code())) throw failure;
                return store.tx(() -> nativeSessionDirectory(live, List.of(), Set.of()));
            }
            var deployments = adapter.nativeDeployments();
            var visible = adapter.visibleGroups(team);
            return store.tx(() -> nativeSessionDirectory(live, deployments, visible));
        }
        return store.tx(()->currentSessionCommit(live));
    }
    /** Login and display share the exact current D01 routes; reading never publishes permissions. */
    public NativeModelPermissionProjection.Scope currentScopeCommit(EnterpriseSessions.DesktopOrigin live) {
        if(!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Desktop catalog requires a short transaction");
        var origin=sessions.requireDesktopOriginCommit(live.userId(),live.authVersion(),live.reference());
        var permissions=new NativeModelPermissionRepository(store,json);
        var desired=permissions.desired(new Subject(SubjectType.USER,Long.toString(origin.userId())))
            .filter(value->!value.removed()&&value.scope().reasonCodes()!=null&&value.scope().evaluationDigest()!=null).orElseThrow(DesktopModelCatalogService::pending);
        if(!permissions.matchesCatalog(policy.catalog()))throw pending();
        return desired.scope();
    }
    /** V2 exposes only saved current bindings. Historical price/diagnostic routes cannot start new work. */
    public SessionCatalog currentSessionCommit(EnterpriseSessions.DesktopOrigin live) {
        if (groups.nativeOwner()) throw pending();
        var scope=currentScopeCommit(live);
        List<SessionModel> models=new ArrayList<>();var reasons=new TreeSet<>(scope.reasonCodes());
        var routes=scope.models().stream().filter(route->route.configurationCommandId()!=null).toList();
        if(routes.size()!=scope.models().size())reasons.add("NATIVE_CURRENT_CONFIGURATION_REQUIRED");
        if(routes.size()>2048)throw new EnterpriseException("DESKTOP_CATALOG_LIMIT",503,"目录过大，需要部署负责人核对");
        if(!routes.isEmpty()){
            // Read capabilities in one batch, then compare every identity with the same immutable D01 result.
            var rows=store.jdbc().queryForList("""
                select m.id,m.alias,m.display_name,m.active_revision,m.active_price_revision,m.native_configuration_command_id,
                    c.mapping_revision,c.state,c.specification,r.snapshot
                from enterprise_ai_model m join enterprise_ai_native_model_configuration c
                    on c.model_id=m.id and c.command_id=m.native_configuration_command_id
                join enterprise_ai_model_revision r on r.model_id=m.id and r.revision=c.mapping_revision
                where m.id=any(?::bigint[])
                ""","{"+String.join(",",routes.stream().map(NativeModelPermissionProjection.Route::modelId).toList())+"}");
            Map<String,Map<String,Object>> byId=new HashMap<>();for(var row:rows)byId.put(row.get("id").toString(),row);
            for(var route:routes){
                var row=byId.get(route.modelId());
                if(row==null || !"SAVED".equals(row.get("state")) || row.get("active_price_revision")!=null
                    || !route.modelRevision().equals(Objects.toString(row.get("active_revision"),null))
                    || !route.modelRevision().equals(Objects.toString(row.get("mapping_revision"),null))
                    || !route.configurationCommandId().equals(Objects.toString(row.get("native_configuration_command_id"),null)))throw pending();
                var specification=org.dromara.web.enterprise.gateway.NativeProtocolJson.read(row.get("specification").toString(),org.dromara.web.enterprise.gateway.NativeModelApiAdapter.ManagedSpecification.class);
                if(!route.nativeRoute().equals(specification.identity().route()))throw pending();
                var revision=json.read(row.get("snapshot").toString(),AiCatalogContracts.ModelRevisionSnapshot.class);
                var capabilities=capabilities(revision);
                String digest=hash(json.write(List.of(2,route.modelId(),route.modelRevision(),route.configurationCommandId(),route.nativeRoute(),capabilities)));
                models.add(new SessionModel(route.modelId(),row.get("alias").toString(),row.get("display_name").toString(),
                    route.modelRevision(),route.configurationCommandId(),route.nativeRoute(),digest,capabilities));
            }
        }
        return sessionCatalog(live, scope, models, reasons, false);
    }

    private SessionCatalog nativeSessionDirectory(EnterpriseSessions.DesktopOrigin live, List<NativeCatalogApiAdapter.NativeDeployment> deployed, Set<String> visible) {
        if (!groups.nativeOwner()) throw pending();
        var scope = currentScopeCommit(live);
        var refs = new HashMap<Long, NativeModelGroupRepository.Group>();
        groups.active(null).forEach(group -> refs.put(group.id(), group));
        var byGroup = new HashMap<String, List<NativeCatalogApiAdapter.NativeDeployment>>();
        for (var row : deployed) {
            var deployment = row.deployment();
            if (deployment.teamId() == null && !deployment.blocked() && visible.contains(deployment.group()))
                byGroup.computeIfAbsent(deployment.group(), name -> new ArrayList<>()).add(row);
        }
        var models = new ArrayList<SessionModel>();
        for (var route : scope.models()) {
            var ref = refs.get(Long.valueOf(route.modelId()));
            if (ref == null || !route.equals(ref.route())) throw pending();
            var backing = byGroup.getOrDefault(ref.name(), List.of()).stream()
                .filter(row -> ref.deployments().contains(row.deployment().id())).toList();
            if (backing.isEmpty() || backing.stream().allMatch(row -> "embedding".equals(row.deployment().mode()))) continue;
            Long input = commonLimit(backing.stream().map(NativeCatalogApiAdapter.NativeDeployment::inputTokens).toList());
            Long output = commonLimit(backing.stream().map(NativeCatalogApiAdapter.NativeDeployment::outputTokens).toList());
            var capabilities = new Capabilities(List.of("TEXT"), List.of(), input, output);
            String name = ref.name();
            String digest = hash(json.write(List.of(2, route.modelId(), route.modelRevision(), route.configurationCommandId(), name, capabilities)));
            models.add(new SessionModel(route.modelId(), "group-" + route.modelId(), name.substring(0, Math.min(name.length(), 120)),
                route.modelRevision(), route.configurationCommandId(), name, digest, capabilities, true));
        }
        var reasons = new TreeSet<>(scope.reasonCodes());
        if (models.size() != scope.models().size()) reasons.add("NATIVE_MODEL_NOT_VISIBLE");
        return sessionCatalog(live, scope, models, reasons, true);
    }

    private static Long commonLimit(List<Long> limits) {
        return limits.contains(null) ? null : limits.stream().min(Long::compareTo).orElse(null);
    }

    private SessionCatalog sessionCatalog(EnterpriseSessions.DesktopOrigin live, NativeModelPermissionProjection.Scope scope,
                                          List<SessionModel> models, Set<String> reasons, boolean nativeOwner) {
        if (models.size() > 2048) throw new EnterpriseException("DESKTOP_CATALOG_LIMIT",503,"目录过大，需要部署负责人核对");
        String version=store.jdbc().queryForObject("select catalog_version::text from enterprise_ai_control_state where instance_id=1",String.class);
        var defaults=store.jdbc().queryForMap("select model_id,native_group_id from enterprise_ai_model_default where instance_id=1");
        String defaultId=Objects.toString(defaults.get(nativeOwner?"native_group_id":"model_id"),null);
        final String selectedDefault=defaultId;
        if(defaultId!=null&&models.stream().noneMatch(model->model.id().equals(selectedDefault)))defaultId=null;
        var observed=Objects.requireNonNull(store.jdbc().queryForObject("select clock_timestamp()",java.sql.Timestamp.class)).toInstant();
        return new SessionCatalog(2,live.enterpriseId(),scope.source().policyEpoch(),version,scope.source().organizationVersion(),
            defaultId,List.copyOf(models),List.copyOf(reasons),observed.toString(),false);
    }
    /** Retained V1 projection for original execution consumers; not the public session directory. */
    public Catalog currentProjectionCommit(EnterpriseSessions.DesktopOrigin live) {
        var scope=currentScopeCommit(live);
        return render(live,scope.source(),scope.modelIds(),scope.reasonCodes());
    }
    /** Legacy V1 execution checks retain fresh D01 calculation and commit validation. */
    public Catalog currentCommit(EnterpriseSessions.DesktopOrigin live) {
        if(!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Desktop catalog requires a short transaction");
        var origin=sessions.requireDesktopOriginCommit(live.userId(),live.authVersion(),live.reference());
        var snapshot=policy.snapshot();
        var effective=snapshot.effective(new Subject(SubjectType.USER,Long.toString(origin.userId())));
        var reasons=effective.denied().stream().flatMap(item->item.reasons().stream()).map(DenialReason::code).distinct().sorted().toList();
        return render(origin,new NativeModelPermissionProjection.Source(snapshot.controlVersion(),snapshot.epoch(),snapshot.organizationVersion()),effective.effective(),reasons);
    }
    private Catalog render(EnterpriseSessions.DesktopOrigin origin,NativeModelPermissionProjection.Source source,List<String> allowed,List<String> reasons) {
            if(allowed.size()>2048)throw new EnterpriseException("DESKTOP_CATALOG_LIMIT",503,"目录过大，需要部署负责人核对");
            List<Model> models=new ArrayList<>();
            for(String id:allowed) {
                var rows=store.jdbc().queryForList("""
                    select m.id,m.alias,m.display_name,m.active_revision,m.active_price_revision,r.snapshot
                    from enterprise_ai_model m join enterprise_ai_model_revision r on r.model_id=m.id and r.revision=m.active_revision where m.id=?
                    """,Long.valueOf(id));
                if(rows.size()!=1)throw unavailable();
                var row=rows.getFirst();var revision=json.read(row.get("snapshot").toString(),AiCatalogContracts.ModelRevisionSnapshot.class);
                if(row.get("active_price_revision")==null)throw unavailable();
                var capabilities=capabilities(revision);
                String modelRevision=Objects.toString(row.get("active_revision"),null),priceRevision=row.get("active_price_revision").toString();
                String digest=hash(json.write(List.of(id,modelRevision,priceRevision,capabilities)));
                models.add(new Model(id,row.get("alias").toString(),row.get("display_name").toString(),modelRevision,priceRevision,digest,capabilities));
            }
            var control=store.jdbc().queryForMap("select catalog_version from enterprise_ai_control_state where instance_id=1");
            var defaults=store.jdbc().queryForMap("select model_id from enterprise_ai_model_default where instance_id=1");
            String defaultId=defaults.get("model_id")==null?null:defaults.get("model_id").toString();
            if(defaultId!=null&&!allowed.contains(defaultId))defaultId=null;
            // Codes alone explain an empty/restricted catalog, without exposing other subjects or Provider configuration.
            var observed=store.jdbc().queryForObject("select clock_timestamp()",java.sql.Timestamp.class);
            return new Catalog(1,origin.enterpriseId(),source.policyEpoch(),control.get("catalog_version").toString(),source.organizationVersion(),
                defaultId,List.copyOf(models),reasons,Objects.requireNonNull(observed).toInstant().toString(),false);
    }
    private static EnterpriseException pending(){return new EnterpriseException("NATIVE_PERMISSION_SOURCE_UNAVAILABLE",409,"模型权限正在同步，请稍后刷新");}
    /** V2 admission checks the selected model's current qualification and capabilities, never D01 or the complete catalog. */
    public void requireSelectedCommit(String modelId,String modelRevision,String priceRevision,String capabilityDigest) {
        if(!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Selected model requires the admission transaction");
        var selected=policy.selectedCatalog(modelId);
        if(selected.eligibleRoutes().stream().noneMatch(route->route.modelId().equals(modelId)
            &&route.modelRevision().equals(modelRevision)&&Objects.equals(route.priceRevision(),priceRevision)))throw unavailable();
        var rows=store.jdbc().queryForList("""
            select r.snapshot from enterprise_ai_model m join enterprise_ai_model_revision r on r.model_id=m.id and r.revision=m.active_revision
            where m.id=? and m.active_revision=? and m.active_price_revision=?
            """,AiJson.version(modelId,false),AiJson.version(modelRevision,false),AiJson.version(priceRevision,false));
        if(rows.size()!=1)throw unavailable();
        var revision=json.read(rows.getFirst().get("snapshot").toString(),AiCatalogContracts.ModelRevisionSnapshot.class);
        var capabilities=capabilities(revision);
        if(!hash(json.write(List.of(modelId,modelRevision,priceRevision,capabilities))).equals(capabilityDigest))throw unavailable();
    }
    private static String hash(String value) {
        try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));}
        catch(java.security.NoSuchAlgorithmException unavailable){throw new IllegalStateException(unavailable);}
    }
    private static EnterpriseException unavailable(){return new EnterpriseException("MODEL_CATALOG_UNAVAILABLE",503,"当前模型目录无法核对");}
    private static Capabilities capabilities(AiCatalogContracts.ModelRevisionSnapshot revision){
        if(!revision.missingFields().isEmpty()||revision.contextTokens()==null||revision.maxOutputTokens()==null
            ||revision.contextTokens()<=0||revision.maxOutputTokens()<=0)throw unavailable();
        return new Capabilities(revision.inputTypes(),revision.requiredCapabilities(),revision.contextTokens(),revision.maxOutputTokens());
    }
    public record SessionModel(String id,String alias,String displayName,String revision,String configurationCommandId,String route,String capabilityDigest,
                               Capabilities capabilities,@com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) Boolean nativeGroup) {
        public SessionModel(String id,String alias,String displayName,String revision,String configurationCommandId,String route,String capabilityDigest,Capabilities capabilities) {
            this(id,alias,displayName,revision,configurationCommandId,route,capabilityDigest,capabilities,null);
        }
    }
    public record SessionCatalog(int schemaVersion,String enterpriseId,String policyEpoch,String catalogVersion,String organizationVersion,String defaultModelId,
        List<SessionModel> models,List<String> reasonCodes,String observedAt,boolean runtimeQualified) { }
    public record Capabilities(List<String> inputTypes,List<String> requiredCapabilities,Long contextTokens,Long maxOutputTokens) { }
    public record Model(String id,String alias,String displayName,String revision,String priceRevision,String capabilityDigest,Capabilities capabilities) { }
    public record Catalog(int schemaVersion,String enterpriseId,String policyEpoch,String catalogVersion,String organizationVersion,String defaultModelId,
        List<Model> models,List<String> reasonCodes,String observedAt,boolean runtimeQualified) { }
}
