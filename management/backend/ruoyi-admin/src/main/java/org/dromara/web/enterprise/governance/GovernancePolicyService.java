package org.dromara.web.enterprise.governance;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.integration.AiContracts.Page;
import org.dromara.web.enterprise.model.AiControlService;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import java.util.function.Supplier;

import static org.dromara.web.enterprise.governance.GovernanceContracts.*;

/** A08 lifecycle under the existing business root lock, immutable command receipts and audit transaction. */
@Service
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
public class GovernancePolicyService {
    private final EnterpriseStore store;
    private final AiJson json;
    private final GovernancePolicyCodec codec;
    private final GovernancePublicationGate gate;
    private final AiControlService control;
    private final EnterpriseSessions sessions;

    public GovernancePolicyService(EnterpriseStore store, AiJson json, GovernancePolicyCodec codec,
                                   GovernancePublicationGate gate, AiControlService control, EnterpriseSessions sessions) {
        this.store = store; this.json = json; this.codec = codec; this.gate = gate; this.control = control; this.sessions = sessions;
    }

    public Page<Draft> list(EnterpriseActor actor, int page, int size) {
        AiJson.page(page, size);
        return read(actor, () -> new Page<>(store.jdbc().queryForList("select * from enterprise_governance_policy order by updated_at desc,id limit ? offset ?", size, (page - 1) * size)
            .stream().map(this::draft).toList(), store.jdbc().queryForObject("select count(*) from enterprise_governance_policy", Long.class), page, size, now().toString()));
    }
    public Draft get(EnterpriseActor actor, String policyId) { AiJson.uuid(policyId); return read(actor, () -> get(policyId)); }

    /** Filter the full retained set before pagination, using frozen names/scopes for publications. */
    public Page<CatalogEntry> catalog(EnterpriseActor actor, String search, String scopeType, String scopeId,
                                      String status, int page, int size) {
        AiJson.page(page, size);
        if (search != null && (!GovernancePolicyCodec.storageText(search) || search.length() > 100)) throw AiJson.invalid();
        if (scopeType != null && !Set.of("ENTERPRISE", "DEPARTMENT", "USER").contains(scopeType)) throw AiJson.invalid();
        if (scopeId != null) {
            AiJson.version(scopeId, false);
            if (scopeType == null || "ENTERPRISE".equals(scopeType) && !"1".equals(scopeId)) throw AiJson.invalid();
        }
        if (status == null || !Set.of("CURRENT", "ALL", "DRAFT", "PUBLISHED", "SUPERSEDED").contains(status)) throw AiJson.invalid();
        var predicates = new ArrayList<String>(); var parameters = new ArrayList<Object>();
        if ("CURRENT".equals(status)) predicates.add("status in ('DRAFT','PUBLISHED')");
        else if (!"ALL".equals(status)) { predicates.add("status=?"); parameters.add(status); }
        if (search != null && !search.trim().isEmpty()) {
            predicates.add("(position(lower(?) in lower(name))>0 or draft_version::text=? or revision::text=?)");
            parameters.addAll(Collections.nCopies(3, search.trim()));
        }
        if (scopeType != null) { predicates.add("scope->>'subjectType'=?"); parameters.add(scopeType); }
        if (scopeId != null) { predicates.add("scope->>'subjectId'=?"); parameters.add(scopeId); }
        String relation = """
            with entries as (
                select d.id as policy_id, 'DRAFT'::text as status, d.version as draft_version,
                    null::bigint as revision, d.name, d.scope, d.updated_at, null::timestamptz as published_at
                from enterprise_governance_policy d
                left join enterprise_governance_published p on p.policy_id=d.id and p.revision=d.current_revision
                where p.draft_version is null or d.version<>p.draft_version
                union all
                select p.policy_id, case when p.revision=d.current_revision then 'PUBLISHED' else 'SUPERSEDED' end,
                    p.draft_version, p.revision, p.draft_snapshot->>'name', p.draft_snapshot->'scope',
                    p.published_at, p.published_at
                from enterprise_governance_published p join enterprise_governance_policy d on d.id=p.policy_id
            )
            """;
        String where = predicates.isEmpty() ? "" : " where " + String.join(" and ", predicates);
        return read(actor, () -> {
            Long total = store.jdbc().queryForObject(relation + "select count(*) from entries" + where, Long.class, parameters.toArray());
            var paged = new ArrayList<>(parameters); paged.add(size); paged.add((page - 1) * size);
            var rows = store.jdbc().queryForList(relation + "select * from entries" + where
                + " order by updated_at desc,policy_id,status,revision desc nulls first limit ? offset ?", paged.toArray());
            var entries = rows.stream().map(row -> new CatalogEntry(row.get("policy_id").toString(), row.get("status").toString(),
                row.get("draft_version").toString(), Objects.toString(row.get("revision"), null), row.get("name").toString(),
                json.read(row.get("scope").toString(), Scope.class), EnterpriseStore.instant(row.get("updated_at")).toString(),
                row.get("published_at") == null ? null : EnterpriseStore.instant(row.get("published_at")).toString())).toList();
            return new Page<>(entries, total, page, size, now().toString());
        });
    }

    /** Read the exact immutable publication selected from a globally filtered catalog. */
    public Published publication(EnterpriseActor actor, String policyId, String revision) {
        AiJson.uuid(policyId); AiJson.version(revision, false);
        return read(actor, () -> published(publishedRow(policyId, revision)));
    }

    public Draft create(EnterpriseActor actor, CreateDraft input) {
        if (input == null) throw AiJson.invalid(); basic(input.name(), input.description(), input.scope(), input.content());
        validateCommand(input.commandId(), input.reason());
        return command(actor, input.commandId(), "AI_GOVERNANCE_CREATE", "new", input, Draft.class, () -> {
            requireScope(input.scope()); String id = UUID.randomUUID().toString();
            store.jdbc().update("insert into enterprise_governance_policy(id,name,description,scope,content) values (?::uuid,?,?,?::jsonb,?::jsonb)",
                id, input.name().trim(), input.description(), json.write(input.scope()), json.write(input.content()));
            var after = get(id); audit(actor, "AI_GOVERNANCE_CREATE", id, null, after.version(), input.reason()); return after;
        });
    }
    public Draft save(EnterpriseActor actor, String policyId, SaveDraft input) {
        AiJson.uuid(policyId); if (input == null) throw AiJson.invalid();
        basic(input.name(), input.description(), input.scope(), input.content()); validateCommand(input.commandId(), input.reason()); AiJson.version(input.expectedVersion(), false);
        return command(actor, input.commandId(), "AI_GOVERNANCE_SAVE", policyId, input, Draft.class, () -> {
            var before = get(policyId); expected(before.version(), input.expectedVersion()); requireScope(input.scope());
            store.jdbc().update("update enterprise_governance_policy set name=?,description=?,scope=?::jsonb,content=?::jsonb,version=version+1 where id=?::uuid",
                input.name().trim(), input.description(), json.write(input.scope()), json.write(input.content()), policyId);
            var after = get(policyId); audit(actor, "AI_GOVERNANCE_SAVE", policyId, before.version(), after.version(), input.reason()); return after;
        });
    }

    public Validation validate(EnterpriseActor actor, String policyId, ValidateDraft input) {
        AiJson.uuid(policyId); if (input == null) throw AiJson.invalid();
        validateCommand(input.commandId(), input.reason()); AiJson.version(input.expectedVersion(), false);
        return command(actor, input.commandId(), "AI_GOVERNANCE_VALIDATE", policyId, input, Validation.class, () -> {
            var draft = get(policyId); expected(draft.version(), input.expectedVersion()); requireScope(draft.scope());
            var issues = configurationIssues(draft); var samples = issues.isEmpty() ? codec.samples(draft.content()) : List.<SampleResult>of();
            var qualified = gate.check(draft); var blockers = new TreeSet<>(qualified.blockedReasons());
            if (!issues.isEmpty()) blockers.add("INVALID_POLICY_CONFIGURATION");
            if (samples.stream().anyMatch(sample -> !sample.passed())) blockers.add("POLICY_SAMPLES_FAILED");
            Map<String, Object> document = issues.isEmpty() ? codec.document(enterpriseId(), policyId, nextRevision(draft), draft.content()) : null;
            String id = UUID.randomUUID().toString(); var versions = versions(); var snapshot = snapshot(draft);
            store.jdbc().update("""
                insert into enterprise_governance_validation(id,policy_id,draft_version,draft_snapshot,draft_digest,document,document_digest,
                    issues,samples,blocked_reasons,source_digest,control_version,organization_version,actor_id,auth_version)
                values (?::uuid,?::uuid,?,?::jsonb,?,?::jsonb,?,?::jsonb,?::jsonb,?::jsonb,?,?,?,?,?)
                """, id, policyId, Long.parseLong(draft.version()), json.write(snapshot), codec.digest(snapshot), document == null ? null : json.write(document),
                document == null ? null : codec.digest(document), json.write(issues), json.write(samples), json.write(blockers), qualified.digest(),
                versions.control(), versions.organization(), actor.userId(), actor.authVersion());
            var result = validation(id, policyId); audit(actor, "AI_GOVERNANCE_VALIDATE", policyId, draft.version(), draft.version(), input.reason()); return result;
        });
    }
    public Validation validation(EnterpriseActor actor, String policyId, String validationId) {
        AiJson.uuid(policyId); AiJson.uuid(validationId); return read(actor, () -> validation(validationId, policyId));
    }

    public Preview preview(EnterpriseActor actor, String policyId, PreviewDraft input) {
        AiJson.uuid(policyId); if (input == null) throw AiJson.invalid(); AiJson.uuid(input.validationId()); AiJson.version(input.expectedVersion(), false);
        return read(actor, () -> {
            var draft = get(policyId); expected(draft.version(), input.expectedVersion()); requireScope(draft.scope());
            var original = validationRow(input.validationId(), policyId); var qualification = gate.check(draft); var versions = versions();
            var blockers = freshness(draft, original, qualification, versions);
            boolean validConfiguration = !blockers.contains("INVALID_POLICY_CONFIGURATION");
            var ids = validConfiguration ? ruleIds(draft.content()) : Set.<String>of();
            var previous = draft.currentRevision() == null ? Set.<String>of() : ruleIds(publishedContent(publishedRow(policyId, draft.currentRevision())));
            var oldRules = draft.currentRevision() == null ? List.<Rule>of() : publishedContent(publishedRow(policyId, draft.currentRevision())).rules();
            var changed = !validConfiguration ? List.<String>of() : draft.content().rules().stream()
                .filter(Objects::nonNull).filter(rule -> previous.contains(rule.ruleId()))
                .filter(rule -> oldRules.stream().noneMatch(old -> old.equals(rule))).map(Rule::ruleId).distinct().sorted().toList();
            String id = UUID.randomUUID().toString(); Instant expires = now().plusSeconds(300);
            var result = new Preview(id, policyId, draft.version(), input.validationId(), Objects.toString(original.get("document_digest"), ""), draft.scope(),
                affectedUsers(draft.scope()), qualification.affectedClients(), difference(ids, previous), changed,
                validConfiguration ? difference(previous, ids) : List.of(), blockers,
                Long.toString(versions.control()), Long.toString(versions.organization()), expires.toString());
            store.jdbc().update("""
                insert into enterprise_governance_preview(id,policy_id,validation_id,payload,source_digest,control_version,organization_version,actor_id,auth_version,expires_at)
                values (?::uuid,?::uuid,?::uuid,?::jsonb,?,?,?,?,?,?)
                """, id, policyId, input.validationId(), json.write(result), qualification.digest(), versions.control(), versions.organization(), actor.userId(), actor.authVersion(), Timestamp.from(expires));
            return result;
        });
    }

    public Published publish(EnterpriseActor actor, String policyId, PublishDraft input) {
        AiJson.uuid(policyId); if (input == null) throw AiJson.invalid(); validateCommand(input.commandId(), input.reason());
        AiJson.version(input.expectedVersion(), false); AiJson.uuid(input.validationId()); AiJson.uuid(input.previewId());
        return command(actor, input.commandId(), "AI_GOVERNANCE_PUBLISH", policyId, input, Published.class, () -> {
            var draft = get(policyId); expected(draft.version(), input.expectedVersion()); requireScope(draft.scope());
            var validation = validationRow(input.validationId(), policyId); var qualification = gate.check(draft); var versions = versions();
            var blockers = new TreeSet<>(freshness(draft, validation, qualification, versions));
            var previews = store.jdbc().queryForList("select * from enterprise_governance_preview where id=?::uuid and policy_id=?::uuid", input.previewId(), policyId);
            if (previews.size() != 1) blockers.add("PREVIEW_STALE");
            else {
                var preview = previews.getFirst(); var result = json.read(preview.get("payload").toString(), Preview.class);
                if (!input.validationId().equals(preview.get("validation_id").toString()) || !result.blockedReasons().isEmpty()
                    || !draft.version().equals(result.draftVersion()) || !Objects.equals(validation.get("document_digest"), result.digest())
                    || !qualification.digest().equals(preview.get("source_digest")) || number(preview, "control_version") != versions.control()
                    || number(preview, "organization_version") != versions.organization() || number(preview, "actor_id") != actor.userId()
                    || number(preview, "auth_version") != actor.authVersion() || !now().isBefore(EnterpriseStore.instant(preview.get("expires_at")))) blockers.add("PREVIEW_STALE");
            }
            if (!blockers.isEmpty()) throw new EnterpriseException("POLICY_PUBLICATION_BLOCKED", 409, "策略尚不满足发布条件", Map.of("blockedReasons", List.copyOf(blockers)));
            String revision = nextRevision(draft);
            store.jdbc().update("""
                insert into enterprise_governance_published(policy_id,revision,draft_version,draft_snapshot,document,digest,validation_id,preview_id,actor_id,auth_version)
                values (?::uuid,?,?,?::jsonb,?::jsonb,?,?::uuid,?::uuid,?,?)
                """, policyId, Long.parseLong(revision), Long.parseLong(draft.version()), validation.get("draft_snapshot").toString(), validation.get("document").toString(),
                validation.get("document_digest"), input.validationId(), input.previewId(), actor.userId(), actor.authVersion());
            store.jdbc().update("update enterprise_governance_policy set current_revision=? where id=?::uuid", Long.parseLong(revision), policyId);
            control.change("GOVERNANCE_POLICY_PUBLISHED", "INSTANCE", 1, Long.parseLong(revision), true, false);
            audit(actor, "AI_GOVERNANCE_PUBLISH", policyId, draft.currentRevision(), revision, input.reason()); return published(publishedRow(policyId, revision));
        });
    }

    public Page<Published> history(EnterpriseActor actor, String policyId, int page, int size) {
        AiJson.uuid(policyId); AiJson.page(page, size);
        return read(actor, () -> { get(policyId); return new Page<>(store.jdbc().queryForList("select * from enterprise_governance_published where policy_id=?::uuid order by revision desc limit ? offset ?",
            policyId, size, (page - 1) * size).stream().map(this::published).toList(), store.jdbc().queryForObject("select count(*) from enterprise_governance_published where policy_id=?::uuid", Long.class, policyId), page, size, now().toString()); });
    }
    public Draft copyVersion(EnterpriseActor actor, String policyId, CopyVersion input) {
        AiJson.uuid(policyId); if (input == null) throw AiJson.invalid(); validateCommand(input.commandId(), input.reason()); AiJson.version(input.revision(), false); AiJson.version(input.expectedVersion(), false);
        return command(actor, input.commandId(), "AI_GOVERNANCE_COPY_VERSION", policyId, input, Draft.class, () -> {
            var draft = get(policyId); expected(draft.version(), input.expectedVersion()); var old = json.read(publishedRow(policyId, input.revision()).get("draft_snapshot").toString(), Snapshot.class);
            requireScope(old.scope());
            store.jdbc().update("update enterprise_governance_policy set name=?,description=?,scope=?::jsonb,content=?::jsonb,version=version+1 where id=?::uuid",
                old.name(), old.description(), json.write(old.scope()), json.write(old.content()), policyId);
            var result = get(policyId); audit(actor, "AI_GOVERNANCE_COPY_VERSION", policyId, draft.version(), result.version(), input.reason()); return result;
        });
    }

    /** All applicable targets in one authoritative snapshot. This response is not a tool or model execution grant. */
    public CurrentTargets current(EnterpriseActor actor, String sessionRef) {
        actor.requireDesktop(); sessions.requireDesktopOrigin(actor.userId(), actor.authVersion(), sessionRef);
        return store.tx(() -> {
            store.lockInstance(); store.requireCurrentActor(actor);
            return currentCommit(actor.userId(), actor.authVersion(), sessionRef);
        });
    }

    /** Commit-only projection shared with feedback validation. The live Desktop precheck belongs outside PG locks. */
    CurrentTargets currentCommit(long userId, long authVersion, String sessionRef) {
        var origin = sessions.requireDesktopOriginCommit(userId, authVersion, sessionRef);
            var versions = versions(); var targets = new ArrayList<CurrentTarget>(); var blockers = new TreeSet<String>();
            var rows = store.jdbc().queryForList("select p.* from enterprise_governance_published p join enterprise_governance_policy d on d.id=p.policy_id and d.current_revision=p.revision order by p.policy_id limit 513");
            if (rows.size() > 512) throw new EnterpriseException("POLICY_SET_TOO_LARGE", 503, "当前策略集合超过受支持范围");
            for (var row : rows) {
                var published = published(row); if (!applies(published.scope(), origin.userId())) continue;
                var old = json.read(row.get("draft_snapshot").toString(), Snapshot.class);
                var assessed = gate.check(new Draft(published.policyId(), published.draftVersion(), old.name(), old.description(), old.scope(), old.content(), published.revision(), published.publishedAt()));
                blockers.addAll(assessed.blockedReasons());
                targets.add(new CurrentTarget(published.policyId(), published.revision(), published.digest(), published.scope(), assessed.blockedReasons().isEmpty() ? published.document() : null, assessed.blockedReasons()));
            }
            if (targets.isEmpty()) blockers.add("NO_PUBLISHED_POLICY");
            if (json.write(targets).getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 2_097_152) throw new EnterpriseException("POLICY_SET_TOO_LARGE", 503, "当前策略集合超过受支持范围");
            Instant expiry = now().plusSeconds(30); if (origin.expiresAt().isBefore(expiry)) expiry = origin.expiresAt();
            return new CurrentTargets(origin.enterpriseId(), Long.toString(origin.userId()), origin.reference(), Long.toString(origin.authVersion()),
                control.epoch(), Long.toString(versions.control()), Long.toString(versions.organization()), expiry.toString(), List.copyOf(targets), List.copyOf(blockers));
    }

    private record Versions(long control, long organization) { }
    private record Snapshot(String name, String description, Scope scope, Content content) { }
    private Versions versions() { return new Versions(store.jdbc().queryForObject("select version from enterprise_ai_control_state where instance_id=1", Long.class), store.jdbc().queryForObject("select organization_version from enterprise_instance where id=1", Long.class)); }
    private Instant now() { return EnterpriseStore.instant(store.jdbc().queryForObject("select clock_timestamp()", Timestamp.class)); }
    private String enterpriseId() { return store.jdbc().queryForObject("select public_id::text from enterprise_ai_desktop_identity where instance_id=1", String.class); }
    private Draft get(String id) { var rows = store.jdbc().queryForList("select * from enterprise_governance_policy where id=?::uuid", id); if (rows.size() != 1) throw missing(); return draft(rows.getFirst()); }
    private Draft draft(Map<String, Object> row) { return new Draft(row.get("id").toString(), row.get("version").toString(), row.get("name").toString(), row.get("description").toString(), json.read(row.get("scope").toString(), Scope.class), json.read(row.get("content").toString(), Content.class), Objects.toString(row.get("current_revision"), null), EnterpriseStore.instant(row.get("updated_at")).toString()); }
    private Map<String, Object> validationRow(String id, String policyId) { var rows = store.jdbc().queryForList("select * from enterprise_governance_validation where id=?::uuid and policy_id=?::uuid", id, policyId); if (rows.size() != 1) throw missing(); return rows.getFirst(); }
    private Validation validation(String id, String policyId) { var row = validationRow(id, policyId); return new Validation(id, policyId, row.get("draft_version").toString(), Objects.toString(row.get("document_digest"), ""),
        Arrays.asList(json.read(row.get("issues").toString(), Issue[].class)), Arrays.asList(json.read(row.get("samples").toString(), SampleResult[].class)), Arrays.asList(json.read(row.get("blocked_reasons").toString(), String[].class)), row.get("control_version").toString(), row.get("organization_version").toString(), EnterpriseStore.instant(row.get("checked_at")).toString()); }
    private Map<String, Object> publishedRow(String id, String revision) { var rows = store.jdbc().queryForList("select * from enterprise_governance_published where policy_id=?::uuid and revision=?", id, Long.parseLong(revision)); if (rows.size() != 1) throw missing(); return rows.getFirst(); }
    private Content publishedContent(Map<String, Object> row) { return json.read(row.get("draft_snapshot").toString(), Snapshot.class).content(); }
    private Published published(Map<String, Object> row) { var snapshot = json.read(row.get("draft_snapshot").toString(), Snapshot.class); return new Published(row.get("policy_id").toString(), row.get("revision").toString(), row.get("draft_version").toString(), snapshot.name(), snapshot.description(), snapshot.scope(), json.map(json.read(row.get("document").toString(), Map.class)), row.get("digest").toString(), row.get("validation_id").toString(), EnterpriseStore.instant(row.get("published_at")).toString()); }
    private Map<String, Object> snapshot(Draft draft) { return json.map(new Snapshot(draft.name(), draft.description(), draft.scope(), draft.content())); }
    private List<String> freshness(Draft draft, Map<String, Object> validation, GovernancePublicationGate.Snapshot qualified, Versions versions) {
        var blockers = new TreeSet<>(Arrays.asList(json.read(validation.get("blocked_reasons").toString(), String[].class))); blockers.addAll(qualified.blockedReasons());
        if (!draft.version().equals(validation.get("draft_version").toString()) || !codec.digest(snapshot(draft)).equals(validation.get("draft_digest"))
            || !qualified.digest().equals(validation.get("source_digest")) || number(validation, "control_version") != versions.control() || number(validation, "organization_version") != versions.organization()) blockers.add("VALIDATION_STALE");
        if (!configurationIssues(draft).isEmpty()) blockers.add("INVALID_POLICY_CONFIGURATION");
        if (!"[]".equals(validation.get("issues").toString()) || validation.get("document") == null) blockers.add("INVALID_POLICY_CONFIGURATION");
        return List.copyOf(blockers);
    }
    private List<Issue> configurationIssues(Draft draft) {
        var issues = new ArrayList<>(codec.issues(draft.content()));
        if (!issues.isEmpty()) return List.copyOf(issues);
        if (draft.content().rules() != null) for (Rule rule : draft.content().rules()) if (rule != null && rule.stages() != null) {
            Set<String> actions = rule.when() != null && rule.when().get("action") != null ? Set.of(rule.when().get("action"))
                : rule.stages().stream().filter(Objects::nonNull).flatMap(stage -> GovernancePolicyCodec.STAGES.getOrDefault(stage, Set.of()).stream()).collect(java.util.stream.Collectors.toSet());
            if (!draft.scope().actions().containsAll(actions)) issues.add(new Issue("scope.actions", "RULE_OUTSIDE_SCOPE", rule.ruleId()));
        }
        return List.copyOf(issues);
    }
    private static String nextRevision(Draft draft) { return Long.toString(Math.addExact(draft.currentRevision() == null ? 0 : Long.parseLong(draft.currentRevision()), 1)); }
    private static Set<String> ruleIds(Content content) { return content.rules() == null ? Set.of() : content.rules().stream().filter(Objects::nonNull).map(Rule::ruleId).filter(Objects::nonNull).collect(java.util.stream.Collectors.toSet()); }
    private static List<String> difference(Set<String> left, Set<String> right) { return left.stream().filter(id -> !right.contains(id)).sorted().toList(); }
    private void basic(String name, String description, Scope scope, Content content) {
        if (!GovernancePolicyCodec.text(name, 100) || !GovernancePolicyCodec.storageText(description) || description.length() > 1000 || content == null || scope == null
            || scope.subjectType() == null || !Set.of("ENTERPRISE", "DEPARTMENT", "USER").contains(scope.subjectType())
            || scope.actions() == null || scope.actions().isEmpty() || scope.actions().size() > GovernancePolicyCodec.ACTIONS.size()
            || scope.actions().stream().anyMatch(action -> action == null || !GovernancePolicyCodec.ACTIONS.contains(action)) || new HashSet<>(scope.actions()).size() != scope.actions().size()) throw AiJson.invalid();
        AiJson.version(scope.subjectId(), false); if (scope.subjectType().equals("ENTERPRISE") && !scope.subjectId().equals("1")) throw AiJson.invalid();
        if (!GovernancePolicyCodec.storageJson(json.map(content)) || json.write(content).getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 524_288) throw AiJson.invalid();
    }
    private void requireScope(Scope scope) {
        if (scope.subjectType().equals("DEPARTMENT") && !Integer.valueOf(1).equals(store.jdbc().queryForObject("select count(*) from sys_dept where dept_id=? and del_flag='0' and status='0'", Integer.class, Long.parseLong(scope.subjectId())))) throw missing();
        if (scope.subjectType().equals("USER")) { var user = store.user(Long.parseLong(scope.subjectId())); if (!"ACTIVE".equals(user.get("account_status")) || user.get("credential_kind") != null) throw new EnterpriseException("POLICY_SCOPE_UNAVAILABLE", 409, "策略适用对象当前不可用"); }
    }
    private long affectedUsers(Scope scope) {
        String eligible = "u.del_flag='0' and u.account_status='ACTIVE' and u.credential_kind is null";
        return switch (scope.subjectType()) {
            case "ENTERPRISE" -> store.jdbc().queryForObject("select count(*) from sys_user u where " + eligible, Long.class);
            case "USER" -> store.jdbc().queryForObject("select count(*) from sys_user u where " + eligible + " and u.user_id=?", Long.class, Long.parseLong(scope.subjectId()));
            case "DEPARTMENT" -> store.jdbc().queryForObject("select count(*) from sys_user u join sys_dept d on d.dept_id=u.dept_id where " + eligible
                + " and d.del_flag='0' and d.status='0' and (d.dept_id=? or ?=any(string_to_array(d.ancestors,',')))", Long.class, Long.parseLong(scope.subjectId()), scope.subjectId());
            default -> throw AiJson.invalid();
        };
    }
    private boolean applies(Scope scope, long userId) {
        if (scope.subjectType().equals("ENTERPRISE")) return true;
        if (scope.subjectType().equals("USER")) return scope.subjectId().equals(Long.toString(userId));
        return Integer.valueOf(1).equals(store.jdbc().queryForObject("""
            select count(*) from sys_user u join sys_dept d on d.dept_id=u.dept_id
            where u.user_id=? and d.del_flag='0' and d.status='0' and (d.dept_id=? or ?=any(string_to_array(d.ancestors,',')))
            """, Integer.class, userId, Long.parseLong(scope.subjectId()), scope.subjectId()));
    }
    private <T> T read(EnterpriseActor actor, Supplier<T> work) { return store.tx(() -> { store.lockInstance(); actor.requireAiAdmin(); store.requireCurrentActor(actor); return work.get(); }); }
    private <T> T command(EnterpriseActor actor, String id, String type, String target, Object input, Class<T> result, Supplier<T> work) { return json.read(json.write(store.command(actor, id, type, target, json.map(input), () -> json.map(work.get()))), result); }
    private void audit(EnterpriseActor actor, String action, String id, String before, String after, String reason) { store.audit(actor, action, "GOVERNANCE_POLICY", id, before == null ? null : Map.of("version", before), Map.of("version", after), reason); }
    private static void validateCommand(String id, String reason) { AiJson.uuid(id); if (!GovernancePolicyCodec.storageText(reason)) throw AiJson.invalid(); EnterpriseStore.requireReason(reason); }
    private static void expected(String actual, String expected) { if (!actual.equals(expected)) throw new EnterpriseException("VERSION_CONFLICT", 409, "策略草稿已变化，请核对当前版本"); }
    private static long number(Map<String, Object> row, String key) { return EnterpriseStore.number(row.get(key)); }
    private static EnterpriseException missing() { return new EnterpriseException("NOT_FOUND", 404, "策略或适用对象不存在"); }
}
