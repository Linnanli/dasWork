package org.dromara.web.enterprise.governance;

import java.util.List;
import java.util.Map;

/** A08 authoring metadata. No request contains deployment evidence or execution permission. */
public final class GovernanceContracts {
    private GovernanceContracts() { }

    public record Scope(String subjectType, String subjectId, List<String> actions) { }
    public record Limits(Long totalToolCalls, Long concurrentToolCalls, Long activeSeconds,
                         Long consecutiveTechnicalFailures, Long cooldownSeconds, Long probeConcurrency) { }
    public record Confirmation(String scope, Integer ttlSeconds) { }
    public record Rule(String ruleId, List<String> stages, Map<String, String> when, String decision,
                       String reason, Confirmation confirmation) { }
    public record Sample(String sampleId, Map<String, String> facts, String expectedDecision,
                         List<String> expectedRuleIds) { }
    public record Content(Integer schemaVersion, String adapter, String combination, Limits limits,
                          List<Rule> rules, List<Sample> samples) { }
    public record CreateDraft(String commandId, String reason, String name, String description,
                              Scope scope, Content content) { }
    public record SaveDraft(String commandId, String reason, String expectedVersion, String name,
                            String description, Scope scope, Content content) { }
    public record ValidateDraft(String commandId, String reason, String expectedVersion) { }
    public record PreviewDraft(String expectedVersion, String validationId) { }
    public record PublishDraft(String commandId, String reason, String expectedVersion,
                               String validationId, String previewId) { }
    public record CopyVersion(String commandId, String reason, String revision, String expectedVersion) { }
    public record Issue(String field, String code, String ruleId) { }
    public record Match(String ruleId, String decision, String reason) { }
    public record RuleReason(String ruleId, String reason) { }
    public record Evaluation(String decision, List<Match> matches, List<RuleReason> reasons,
                             List<String> faults, Integer confirmationTtlSeconds) { }
    public record SampleResult(String sampleId, boolean passed, Evaluation actual) { }
    public record Draft(String policyId, String version, String name, String description, Scope scope,
                        Content content, String currentRevision, String updatedAt) { }
    /** Frozen publication metadata and the latest unpublished draft; versions stay decimal strings. */
    public record CatalogEntry(String policyId, String status, String draftVersion, String revision,
                               String name, Scope scope, String updatedAt, String publishedAt) { }
    public record Validation(String validationId, String policyId, String draftVersion, String digest,
                             List<Issue> issues, List<SampleResult> samples, List<String> blockedReasons,
                             String controlVersion, String organizationVersion, String checkedAt) { }
    public record Preview(String previewId, String policyId, String draftVersion, String validationId,
                          String digest, Scope scope, long affectedUsers, Long affectedClients, List<String> addedRuleIds,
                          List<String> changedRuleIds, List<String> removedRuleIds, List<String> blockedReasons,
                          String controlVersion, String organizationVersion, String expiresAt) { }
    public record Published(String policyId, String revision, String draftVersion, String name,
                            String description, Scope scope, Map<String, Object> document, String digest,
                            String validationId, String publishedAt) { }
    public record CurrentTarget(String policyId, String revision, String digest, Scope scope,
                                Map<String, Object> document, List<String> blockedReasons) { }
    public record CurrentTargets(String enterpriseId, String subjectId, String sessionRef,
                                 String authorizationVersion, String policyEpoch, String controlVersion, String organizationVersion,
                                 String expiresAt, List<CurrentTarget> targets, List<String> blockedReasons) { }
}
