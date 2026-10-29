package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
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
    public DesktopModelCatalogService(EnterpriseStore store,EnterpriseSessions sessions,ModelGrantPolicy policy,AiJson json) {
        this.store=store;this.sessions=sessions;this.policy=policy;this.json=json;
    }
    public Catalog current() {
        var actor=sessions.requireDesktop();
        var live=sessions.requireDesktopOrigin(actor.userId(),actor.authVersion(),sessions.desktopOriginReference());
        return store.tx(()->currentProjectionCommit(live));
    }
    /** Desktop display reuses current immutable D01 results; it never publishes permissions on read. */
    public Catalog currentProjectionCommit(EnterpriseSessions.DesktopOrigin live) {
        if(!org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())throw new IllegalStateException("Desktop catalog requires a short transaction");
        var origin=sessions.requireDesktopOriginCommit(live.userId(),live.authVersion(),live.reference());
        var permissions=new NativeModelPermissionRepository(store,json);
        var desired=permissions.desired(new Subject(SubjectType.USER,Long.toString(origin.userId())))
            .filter(value->!value.removed()&&value.scope().reasonCodes()!=null&&value.scope().evaluationDigest()!=null).orElseThrow(DesktopModelCatalogService::pending);
        if(!permissions.matchesCatalog(policy.catalog()))throw pending();
        return render(origin,desired.scope().source(),desired.scope().modelIds(),desired.scope().reasonCodes());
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
                if(!revision.missingFields().isEmpty()||revision.contextTokens()==null||revision.maxOutputTokens()==null
                    ||revision.contextTokens()<=0||revision.maxOutputTokens()<=0||row.get("active_price_revision")==null)throw unavailable();
                var capabilities=new Capabilities(revision.inputTypes(),revision.requiredCapabilities(),revision.contextTokens(),revision.maxOutputTokens());
                String modelRevision=row.get("active_revision").toString(),priceRevision=row.get("active_price_revision").toString();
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
            &&route.modelRevision().equals(modelRevision)&&route.priceRevision().equals(priceRevision)))throw unavailable();
        var rows=store.jdbc().queryForList("""
            select r.snapshot from enterprise_ai_model m join enterprise_ai_model_revision r on r.model_id=m.id and r.revision=m.active_revision
            where m.id=? and m.active_revision=? and m.active_price_revision=?
            """,AiJson.version(modelId,false),AiJson.version(modelRevision,false),AiJson.version(priceRevision,false));
        if(rows.size()!=1)throw unavailable();
        var revision=json.read(rows.getFirst().get("snapshot").toString(),AiCatalogContracts.ModelRevisionSnapshot.class);
        if(!revision.missingFields().isEmpty()||revision.contextTokens()==null||revision.maxOutputTokens()==null
            ||revision.contextTokens()<=0||revision.maxOutputTokens()<=0)throw unavailable();
        var capabilities=new Capabilities(revision.inputTypes(),revision.requiredCapabilities(),revision.contextTokens(),revision.maxOutputTokens());
        if(!hash(json.write(List.of(modelId,modelRevision,priceRevision,capabilities))).equals(capabilityDigest))throw unavailable();
    }
    private static String hash(String value) {
        try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));}
        catch(java.security.NoSuchAlgorithmException unavailable){throw new IllegalStateException(unavailable);}
    }
    private static EnterpriseException unavailable(){return new EnterpriseException("MODEL_CATALOG_UNAVAILABLE",503,"当前模型目录无法核对");}
    public record Capabilities(List<String> inputTypes,List<String> requiredCapabilities,long contextTokens,long maxOutputTokens) { }
    public record Model(String id,String alias,String displayName,String revision,String priceRevision,String capabilityDigest,Capabilities capabilities) { }
    public record Catalog(int schemaVersion,String enterpriseId,String policyEpoch,String catalogVersion,String organizationVersion,String defaultModelId,
        List<Model> models,List<String> reasonCodes,String observedAt,boolean runtimeQualified) { }
}
