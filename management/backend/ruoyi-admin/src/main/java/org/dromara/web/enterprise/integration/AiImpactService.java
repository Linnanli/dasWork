package org.dromara.web.enterprise.integration;

import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.command.CommandDigest;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.integration.AiContracts.*;

/** Actor/action/version-bound previews. Commit recomputes local facts in the caller's transaction. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class AiImpactService {
    private final EnterpriseStore store;
    private final AiJson json;
    private final CommandDigest digest;
    private final List<AiImpactSource> sources;
    public AiImpactService(EnterpriseStore store, AiJson json, CommandDigest digest, List<AiImpactSource> sources) {
        this.store = store; this.json = json; this.digest = digest; this.sources = List.copyOf(sources);
    }
    public ImpactPreview preview(EnterpriseActor actor, PreviewRequest request) {
        validate(request);
        return store.tx(() -> {
            store.lockInstance(); authorize(actor);
            AiImpactSource.Snapshot snapshot = source(request.action()).inspect(actor, request);
            String id = UUID.randomUUID().toString(); Instant now = Instant.now(); Instant expiry = now.plusSeconds(300);
            List<ImpactItem> items = List.copyOf(snapshot.items());
            ImpactPreview result = new ImpactPreview(id, expiry.toString(), request.action(), request.targetId(), snapshot.versions(),
                snapshot.counts(), items.stream().limit(20).toList(), snapshot.warnings(), snapshot.blockedReasons());
            store.jdbc().update("""
                insert into enterprise_ai_impact_preview(id,actor_id,action,target_id,action_digest,request,versions,snapshot,expires_at,created_at)
                values (?::uuid,?,?,?,?,?::jsonb,?::jsonb,?::jsonb,?,?)
                """, id, actor.userId(), request.action().name(), request.targetId(), hash(request), json.write(request), json.write(snapshot.versions()),
                json.write(result), java.sql.Timestamp.from(expiry), java.sql.Timestamp.from(now));
            for (int i = 0; i < items.size(); i++) {
                ImpactItem item = items.get(i);
                store.jdbc().update("insert into enterprise_ai_impact_item(preview_id,ordinal,item_type,item) values (?::uuid,?,?,?::jsonb)",
                    id, i, item.type().name(), json.write(item));
            }
            return result;
        });
    }
    /** Must run after historical command deduplication and inside the existing domain write transaction. */
    public void confirm(EnterpriseActor actor, String previewId, PreviewRequest request) {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) throw new IllegalStateException("影响确认必须在业务事务中执行");
        validate(request); authorize(actor);
        Map<String, Object> row = previewRow(actor, previewId);
        if (!request.action().name().equals(row.get("action")) || !request.targetId().equals(row.get("target_id"))
            || !hash(request).equals(row.get("action_digest"))) throw stale();
        AiImpactSource.Snapshot current = current(request, actor);
        Versions previous = json.read(row.get("versions").toString(), Versions.class);
        if (!previous.equals(current.versions())) throw stale();
        // Counts are recomputed, never used as permissions. Domain inspection must reject unsafe current dependencies.
        if (!current.blockedReasons().isEmpty()) throw new EnterpriseException("IMPACT_BLOCKED", 422, "当前依赖阻止此操作");
    }
    public Page<ImpactItem> items(EnterpriseActor actor, String id, int page, int pageSize, ImpactType type) {
        AiJson.page(page, pageSize);
        return store.tx(() -> {
            store.lockInstance(); authorize(actor); Map<String, Object> preview = previewRow(actor, id);
            PreviewRequest request = json.read(preview.get("request").toString(), PreviewRequest.class);
            Versions versions = json.read(preview.get("versions").toString(), Versions.class);
            if (!versions.equals(current(request, actor).versions())) throw stale();
            String filter = type == null ? "" : " and item_type=?";
            List<Object> args = new ArrayList<>(List.of(AiJson.uuid(id)));
            if (type != null) args.add(type.name());
            Long total = store.jdbc().queryForObject("select count(*) from enterprise_ai_impact_item where preview_id=?" + filter, Long.class, args.toArray());
            args.add(pageSize); args.add((page - 1) * pageSize);
            List<ImpactItem> items = store.jdbc().queryForList("select item from enterprise_ai_impact_item where preview_id=?" + filter
                + " order by ordinal limit ? offset ?", args.toArray()).stream().map(row -> json.read(row.get("item").toString(), ImpactItem.class)).toList();
            ImpactPreview snapshot = json.read(preview.get("snapshot").toString(), ImpactPreview.class);
            return new Page<>(items, total, page, pageSize, snapshot.counts().asOf());
        });
    }
    private Map<String, Object> previewRow(EnterpriseActor actor, String id) {
        var rows = store.jdbc().queryForList("select * from enterprise_ai_impact_preview where id=?", AiJson.uuid(id));
        if (rows.isEmpty() || EnterpriseStore.number(rows.getFirst().get("actor_id")) != actor.userId()) throw stale();
        Map<String, Object> row = rows.getFirst();
        if (!Instant.now().isBefore(EnterpriseStore.instant(row.get("expires_at")))) throw stale();
        return row;
    }
    private AiImpactSource source(ImpactAction action) {
        var matches = sources.stream().filter(source -> source.actions().contains(action)).toList();
        if (matches.size() != 1) throw new EnterpriseException("CAPABILITY_UNAVAILABLE", 503, "此影响预览尚未接入");
        return matches.getFirst();
    }
    private AiImpactSource.Snapshot current(PreviewRequest request, EnterpriseActor actor) {
        try { return source(request.action()).inspect(actor, request); }
        catch (EnterpriseException failure) {
            if ("VERSION_CONFLICT".equals(failure.code())) throw stale();
            throw failure;
        }
    }
    private void authorize(EnterpriseActor actor) { actor.requireAiAdmin(); store.requireCurrentActor(actor); }
    private static void validate(PreviewRequest request) {
        if (request == null || request.action() == null || request.targetId() == null || request.targetId().isBlank()
            || request.targetId().length() > 128 || request.proposed() == null) throw AiJson.invalid();
        AiJson.version(request.expectedVersion(), true);
    }
    private String hash(PreviewRequest request) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(digest.canonicalBytes("AI_PREVIEW",
                request.targetId(), json.map(request), CommandDigest.CURRENT)));
        } catch (NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
    }
    private static EnterpriseException stale() { return new EnterpriseException("PREVIEW_STALE", 409, "影响预览已失效，请重新预览"); }
}
