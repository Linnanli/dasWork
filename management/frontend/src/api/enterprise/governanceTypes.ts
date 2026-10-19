import type { AiPage } from './aiTypes.js';
export type Decision = 'ALLOW' | 'WARN' | 'CONFIRM' | 'DENY';
export type SubjectType = 'ENTERPRISE' | 'DEPARTMENT' | 'USER';
export interface Scope {
  subjectType: SubjectType;
  subjectId: string;
  actions: string[];
}
export interface Limits {
  totalToolCalls: number;
  concurrentToolCalls: number;
  activeSeconds: number;
  consecutiveTechnicalFailures: number;
  cooldownSeconds: number;
  probeConcurrency: number;
}
export interface Rule {
  ruleId: string;
  stages: string[];
  when: Record<string, string>;
  decision: Decision;
  reason: string;
  confirmation: { scope: 'operation'; ttlSeconds: number } | null;
}
export interface Sample {
  sampleId: string;
  facts: Record<string, string>;
  expectedDecision: Decision;
  expectedRuleIds: string[];
}
export interface Content {
  schemaVersion: 1;
  adapter: 'AGT_FLAT_RULES_V1';
  combination: 'DENY_CONFIRM_WARN_ALLOW_V1';
  limits: Limits;
  rules: Rule[];
  samples: Sample[];
}
export interface DraftFields {
  name: string;
  description: string;
  scope: Scope;
  content: Content;
}
export interface Draft extends DraftFields {
  policyId: string;
  version: string;
  currentRevision: string | null;
  updatedAt: string;
}
export type CatalogStatus = 'DRAFT' | 'PUBLISHED' | 'SUPERSEDED';
export interface PolicyCatalogEntry {
  policyId: string;
  status: CatalogStatus;
  draftVersion: string;
  revision: string | null;
  name: string;
  scope: Scope;
  updatedAt: string;
  publishedAt: string | null;
}
export interface PolicyCatalogQuery {
  page: number;
  pageSize: 20 | 50 | 100;
  search?: string;
  scopeType?: SubjectType;
  scopeId?: string;
  status?: CatalogStatus | 'CURRENT' | 'ALL';
}
export interface Issue {
  field: string;
  code: string;
  ruleId: string | null;
}
export interface Evaluation {
  decision: Decision;
  matches: { ruleId: string; decision: Decision; reason: string }[];
  reasons: { ruleId: string; reason: string }[];
  faults: string[];
  confirmationTtlSeconds: number | null;
}
export interface Validation {
  validationId: string;
  policyId: string;
  draftVersion: string;
  digest: string | null;
  issues: Issue[];
  samples: { sampleId: string; passed: boolean; actual: Evaluation }[];
  blockedReasons: string[];
  controlVersion: string;
  organizationVersion: string;
  checkedAt: string;
}
export interface Preview {
  previewId: string;
  policyId: string;
  draftVersion: string;
  validationId: string;
  digest: string;
  scope: Scope;
  affectedUsers: number;
  affectedClients: number | null;
  addedRuleIds: string[];
  changedRuleIds: string[];
  removedRuleIds: string[];
  blockedReasons: string[];
  controlVersion: string;
  organizationVersion: string;
  expiresAt: string;
}
export interface Published {
  policyId: string;
  revision: string;
  draftVersion: string;
  name: string;
  description: string;
  scope: Scope;
  document: Record<string, unknown>;
  digest: string;
  validationId: string;
  publishedAt: string;
}
export interface Authority {
  enterpriseId: string;
  subjectId: string;
  sessionRef: string;
  authorizationVersion: string;
  policyEpoch: string;
  controlVersion: string;
  organizationVersion: string;
  expiresAt: string;
}
export interface LoadStatus {
  state: 'UNLOADED' | 'LOADING' | 'LOADED' | 'FAILED';
  authority: Authority | null;
  targets: {
    state: string;
    policyId: string;
    revision: string;
    digest: string;
    reason: string | null;
  }[];
  blockedReasons: string[];
}
export interface ObservedInstance {
  executionInstanceId: string;
  subjectId: string;
  registeredAt: string;
  sourceExpiresAt: string;
  sourceState: 'PG_BUSINESS_RECORD_CURRENT' | 'UNAVAILABLE';
  alignment:
    | 'CURRENT_LOADED'
    | 'STALE'
    | 'NEVER_REPORTED'
    | 'SOURCE_UNAVAILABLE'
    | 'REPORTED_UNLOADED'
    | 'REPORTED_LOADING'
    | 'REPORTED_FAILED';
  reported: LoadStatus | null;
  receipt: {
    schemaVersion: 1;
    executionInstanceId: string;
    sequence: string;
    reportHash: string;
    receivedAt: string;
    source: 'TRUSTED_MAIN_V1';
    currentLoadedAtReceipt: boolean;
  } | null;
  currentTargets: {
    policyId: string;
    revision: string;
    digest: string;
    blockedReasons: string[];
  }[];
  blockedReasons: string[];
}
export interface LoadReports {
  inventoryCoverage: 'UNKNOWN';
  observedInstances: AiPage<ObservedInstance>;
}
export interface Command {
  commandId: string;
  reason: string;
}

/** Deployed D04 metadata only. This response cannot grant runtime permission or prove entry coverage. */
export interface DataCatalog {
  state: 'NOT_CONFIGURED' | 'ENTERPRISE_MISMATCH' | 'NOT_YET_VALID' | 'EXPIRED' | 'AVAILABLE';
  revision: string | null;
  digest: string | null;
  validUntil: string | null;
  sourceCategories: { sourceCategory: string; label: string }[];
  resources: {
    resourceRef: string;
    label: string;
    sourceCategory: string;
    classification: string;
    state: 'ACTIVE' | 'REVOKED';
  }[];
  destinations: {
    destinationRef: string;
    label: string;
    kind: string;
    actions: string[];
    state: 'ACTIVE' | 'REVOKED';
  }[];
  blockedReasons: string[];
}

/** Server-owned measured D06 ranges. Availability does not prove runtime counters or entry coverage. */
export interface ExecutionLimitsView {
  state: 'NOT_CONFIGURED' | 'ENTERPRISE_MISMATCH' | 'NOT_YET_VALID' | 'EXPIRED' | 'AVAILABLE';
  revision: string | null;
  digest: string | null;
  validUntil: string | null;
  measurement: {
    evidenceRef: string;
    evidenceSha256: string;
    measuredAt: string;
    environmentRef: string;
    workloadRef: string;
  } | null;
  actions: string[];
  ranges: Partial<Record<keyof Limits, { min: number; max: number }>>;
  blockedReasons: string[];
}
