/** A04 public contracts. IDs, versions, epochs and money remain strings. */
export interface AiPage<T> {
  items: T[];
  total: number | null;
  page: number;
  pageSize: number;
  asOf: string;
}
export interface AiCommand {
  commandId: string;
  reason: string;
}
export interface AiVersionCommand extends AiCommand {
  expectedVersion: string;
}
export interface AiConfirmedCommand extends AiVersionCommand {
  previewId: string;
}
export interface RevisionFields {
  providerId?: string | null;
  providerConfigVersion?: string | null;
  credentialVersion?: string | null;
  upstreamModel?: string | null;
  upstreamVersionOrAlias?: string | null;
  inputTypes?: string[];
  contextTokens?: number | null;
  maxOutputTokens?: number | null;
  requiredCapabilities?: string[];
}
export interface ModelRevisionSnapshot extends RevisionFields {
  modelId: string;
  revision: string;
  configDigest: string;
  missingFields: string[];
  retiredAt: string | null;
}
export interface SourceFields {
  title: string;
  text: string;
  sourceUrl?: string | null;
  capturedAt: string;
}
export interface SourceView extends SourceFields {
  sourceId: string;
  digest: string;
}
export interface CredentialField {
  name: string;
  required: boolean;
}
export interface ProtocolProfile {
  id: string;
  version: string;
  label: string;
  supportState: string;
  credentialFields: CredentialField[];
  inputTypes: string[];
  capabilities: string[];
  maxContextTokens: number;
  maxOutputTokens: number;
}
export interface NativeCredentialCapabilities {
  contractVersion: 'LITELLM_NATIVE_V1';
  executionBackend: 'LITELLM_DB_API';
  writeConfigured: boolean;
  resubmitConfigured: boolean;
  adoptionReady: boolean;
  deleteReady: boolean;
  protocolProfiles: string[];
  fieldNames: string[];
  blockedReasons: string[];
}
export interface AiCapabilities {
  nativeCredentials?: NativeCredentialCapabilities | null;
  protocolProfiles: ProtocolProfile[];
  credentialFields: CredentialField[];
  modelCapabilities: string[];
  checkSuites: string[];
  limits: {
    providerName: number;
    description: number;
    endpoint: number;
    alias: number;
    displayName: number;
    upstreamIdentifier: number;
    sourceText: number;
    maxPriceItems: number;
    maxSources: number;
    pageSizes: number[];
  };
  readiness: {
    state: string;
    configurationReady: boolean;
    credentialReady: boolean;
    checkReady: boolean;
    activationReady: boolean;
    blockedReasons: string[];
  };
}
export type OperationKind =
  | 'BUDGET_ADJUST'
  | 'CREDENTIAL_REPLACE'
  | 'MODEL_CHECK'
  | 'MODEL_ACTIVATE'
  | 'MODEL_REGISTER'
  | 'REVISION_RETIRE'
  | 'PERSON_TRANSFER'
  | 'DEPARTMENT_MOVE'
  | 'MODEL_GRANT_CHANGE'
  | 'GATEWAY_COMPENSATION';
export type OperationState =
  | 'ACCEPTED'
  | 'RUNNING'
  | 'UNKNOWN'
  | 'RECOVERY_REQUIRED'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELLED';
export type RecoveryMode = 'RECONCILE' | 'RETRY' | 'CLEANUP';
export interface AiAccepted {
  commandId: string;
  operationId: string;
  kind: OperationKind;
  targetId: string;
  targetType?: 'PROVIDER' | 'MODEL' | 'ENTERPRISE' | 'DEPARTMENT' | 'USER';
  state: 'ACCEPTED';
  acceptedAt: string;
  pollAfterSeconds: number;
}
export interface OperationView {
  executionBackend: 'LITELLM_DB_API';
  originCommandId: string;
  id: string;
  kind: OperationKind;
  targetId: string;
  targetType?: 'PROVIDER' | 'MODEL' | 'ENTERPRISE' | 'DEPARTMENT' | 'USER';
  version: string;
  state: OperationState;
  phase: string;
  desiredRevision: string | null;
  previousRevision: string | null;
  result: { appliedVersion: string | null; policyEpoch: string | null; appliedAt: string | null } | null;
  error: { code: string; message: string } | null;
  cleanupState: string;
  updatedAt: string;
  retryAfterSeconds: number;
  allowedActions: string[];
  writeRecovery?: { compensationId: string | null; originalOperationId: string | null; checkpoint: string | null } | null;
}
export interface ImpactRequest {
  action: 'DEFAULT_SET';
  targetId: string;
  expectedVersion: string;
  proposed: { modelId?: string | null };
}
export interface ImpactItem {
  type: string;
  id: string;
  label: string;
  reasonCodes: string[];
}
export interface AncestorVersion {
  subjectType: string;
  subjectId: string;
  version: string;
}
export interface ImpactPreview {
  previewId: string;
  expiresAt: string;
  action: string;
  targetId: string;
  versions: {
    model: string | null;
    provider: string | null;
    grant: string | null;
    control: string;
    organization: string;
    ancestors: AncestorVersion[];
  };
  counts: {
    modelCount: number | null;
    affectedUserCount: number | null;
    lostUserCount: number | null;
    gainedUserCount: number | null;
    defaultLostUserCount: number | null;
    runningTaskCount: number | null;
    unknownDependencyCount: number | null;
    asOf: string;
  };
  samples: ImpactItem[];
  warnings: string[];
  blockedReasons: string[];
}
export type SubjectType = 'ENTERPRISE' | 'DEPARTMENT' | 'USER';
export interface DefaultModelView {
  modelId: string | null;
  version: string;
  policyEpoch: string;
  asOf: string;
}
export interface SaveNativeCredential {
  contractVersion: 'LITELLM_NATIVE_V1';
  executionBackend: 'LITELLM_DB_API';
  reason: string;
  apiKey: string;
}
export interface SavedNativeCredential {
  contractVersion: 'LITELLM_NATIVE_V1';
  executionBackend: 'LITELLM_DB_API';
  providerId: string;
  nativeCredentialName: string;
  state: 'SAVED';
  acknowledgedAt: string;
}
export interface CurrentNativeCredential {
  contractVersion: 'LITELLM_NATIVE_V1';
  executionBackend: 'LITELLM_DB_API';
  providerId: string;
  nativeCredentialName: string;
  presence: 'PRESENT' | 'ABSENT';
  fieldNames: string[];
  scope: 'WORKER_LOCAL';
  observedAt: string;
  submittedValueConfirmed: false;
}

/** Native catalog has an explicit contract and never uses PRICE_V1 or secret-volume fields. */
export interface NativeCatalogContract {
  contractVersion: 'LITELLM_NATIVE_V1';
  executionBackend: 'LITELLM_DB_API';
}
export interface NativeRevisionFields extends Omit<
  RevisionFields,
  'providerId' | 'providerConfigVersion' | 'credentialVersion'
> {
  providerId: string;
  providerConfigVersion: string;
  providerType?: string;
  credentialName?: string;
}
export interface SaveNativeMapping extends AiVersionCommand, NativeCatalogContract, NativeRevisionFields {
  baseRevision?: string | null;
}
export interface NativeRevisionView extends NativeCatalogContract, ModelRevisionSnapshot {
  credentialSourceState:
    | 'UNRECONCILED'
    | 'CLOSED'
    | 'ACKNOWLEDGED_ADOPTION_UNVERIFIED'
    | 'BOUND_CONFIGURATION_UNVERIFIED'
    | 'DIRECT';
  nativeCredentialName?: string;
  providerType?: string;
}
export interface CurrentNativeMapping extends NativeCatalogContract {
  modelId: string;
  modelVersion: string;
  mapping: NativeRevisionView | null;
}
export type NativePriceAction = 'KEEP' | 'SET' | 'CLEAR' | 'INHERIT_INPUT';
export interface NativePriceChange {
  action: NativePriceAction;
  unit?: 'CNY_PER_MILLION_TOKENS' | 'CNY_PER_SECOND' | 'NATIVE';
  amount?: string;
  value?: unknown;
}
export interface SaveNativeConfiguration extends AiVersionCommand, NativeCatalogContract {
  mappingRevision?: string;
  mapping?: NativeRevisionFields;
  pricing: { currency: 'CNY'; changes: Record<string, NativePriceChange> };
  priceSource: string;
  apiKey?: string;
}
export interface NativeConfigurationView extends NativeCatalogContract {
  modelId: string;
  modelVersion: string | null;
  commandId: string | null;
  mappingRevision: string | null;
  state: 'NOT_SAVED' | 'SENDING' | 'SAVED' | 'UNKNOWN' | 'REJECTED';
  current: boolean;
  acknowledgedAt: string | null;
  overrides: Record<string, unknown>;
  priceSource: string | null;
  errorCode: string | null;
  deploymentId?: string;
}
/** One explicit provider probe; reads and an unconfirmed command never send it again. */
export interface NativeModelHealthView extends NativeCatalogContract {
  modelId: string;
  commandId: string | null;
  configurationCommandId: string | null;
  state: 'NOT_CHECKED' | 'SENDING' | 'PASSED' | 'FAILED' | 'UNVERIFIED' | 'REJECTED' | 'SUPERSEDED';
  current: boolean;
  observedAt: string | null;
  errorCode: string | null;
  scope: 'MANAGEMENT_CHANNEL_ENDPOINT_CHECK';
}
export interface CheckNativeModelHealth extends NativeCatalogContract {
  commandId: string;
  reason: string;
  expectedVersion: string;
  configurationCommandId: string;
  deploymentId?: string;
}
export interface NativeCurrentModelQualificationView extends NativeCatalogContract {
  modelId: string;
  modelVersion: string;
  configurationCommandId: string | null;
  mappingRevision: string | null;
  healthCommandId: string | null;
  healthState: NativeModelHealthView['state'];
  healthObservedAt: string | null;
  state: 'CONFIGURATION_READY' | 'BLOCKED' | 'SUPERSEDED';
  blockedReasons: string[];
  scope: 'LOCAL_CONFIGURATION';
}
export type EnableNativeCurrentModel = CheckNativeModelHealth;
export interface NativeCurrentModelActivationView extends NativeCatalogContract {
  modelId: string;
  commandId: string;
  configurationCommandId: string;
  modelVersion: string;
  state: 'VERIFYING' | 'CONFIRMED' | 'UNVERIFIED';
  errorCode: string | null;
  current: boolean;
}
export interface NativePricingSchema {
  catalogId: string;
  catalogVersion: string;
  catalogSha256: string;
  fields: string[];
  clearableFields: string[];
  offPeakDatesSupported: boolean;
  offPeakDatesState: 'SUPPORTED' | 'NOT_PRESENT' | 'UNAVAILABLE';
}
export interface NativeRevisionResult extends NativeCatalogContract {
  modelVersion: string;
  revision: NativeRevisionView;
}
export interface NativeCostField {
  name: 'input_cost_per_token' | 'output_cost_per_token' | 'cache_read_input_token_cost';
  unit: 'CNY_PER_TOKEN';
  amount: string;
  sourceIndex: number;
  zeroPriceReason?: string | null;
}
export interface NativeOffPeakWindow {
  hoursUtc: string[];
  weekdays: number[];
}
export interface NativeCostObservationView {
  schemaVersion: 'LITELLM_NATIVE_COST_SAMPLE_V1';
  scope: 'MANAGEMENT_CHANNEL_SAMPLE';
  catalogId: string;
  catalogVersion: string;
  catalogSha256: string;
  catalogLoadedAt: string;
  // Decimal leaves are strings, including nested tier and window fields.
  pricing: Record<string, unknown>;
  pricingDigest: string;
  catalogDeclarationMatches: boolean;
  declaredRatesMatch: boolean;
  undeclaredFields: string[];
  currencyEvidence: 'UNVERIFIED';
  freezeState: 'UNVERIFIED';
  observedAt: string;
  recordedAt: string;
}
export interface NativePriceView extends NativeCatalogContract {
  id: string;
  modelId: string;
  revision: string;
  modelRevision: string;
  currency: string;
  costCatalogId: string | null;
  costCatalogVersion: string | null;
  costCatalogDigest: string | null;
  costCatalogState: 'DECLARED_UNVERIFIED' | 'UNKNOWN';
  effectiveCostDigest: string | null;
  fields: Array<Omit<NativeCostField, 'sourceIndex'> & { sourceId: string }>;
  sourceRefs: SourceView[];
  effectiveAt: string;
  evidenceStatus: 'PROVIDED_UNVERIFIED' | 'UNKNOWN';
  missingFields: string[];
  nativeCostObservation: NativeCostObservationView | null;
  offPeakPricing?: {
    fields: Array<Omit<NativeCostField, 'sourceIndex'> & { sourceId: string }>;
    windows: NativeOffPeakWindow[];
    sourceId: string;
    weekdayTimezone?: 'UTC' | 'Asia/Shanghai';
    offPeakDates?: string[];
  } | null;
}

/** Read-only prerequisites. BLOCKED never authorizes a paid check or activation. */
export interface NativeDiagnosticPreflight extends NativeCatalogContract {
  modelId: string;
  modelRevision: string;
  priceRevision: string;
  configDigest: string;
  effectiveCostDigest: string | null;
  checkedAt: string;
  diagnosticSubject: {
    state: 'CURRENT_SOURCE' | 'UNAVAILABLE';
    maxCheckBudgetCny: string | null;
    sourceSha256: string | null;
    budgetPathSha256: string | null;
  };
  state: 'READY' | 'BLOCKED';
  blockedReasons: string[];
}

/** Functional observations from the original Main report; qualification and fees have separate sources. */
export interface NativeDiagnosticFunctionalResult {
  state: 'PASSED' | 'FAILED' | 'CANCELLED' | 'EXPIRED' | 'UNKNOWN';
  runtimeClosed: boolean;
  receivedAt: string;
  source: 'SIGNED_TRUSTED_MAIN_V1';
  cases: Array<{
    caseId: string;
    state: 'PASSED' | 'FAILED' | 'CANCELLED' | 'EXPIRED' | 'UNKNOWN' | 'NOT_RUN';
    reason: string | null;
  }>;
  sendClaimCount: number;
  actualUpstreamSendCount: 'UNKNOWN';
  providerStopped: 'UNKNOWN';
  costState: 'UNVERIFIED';
  productionQualified: boolean;
  qualificationBlockedReasons: string[];
}

/** Original diagnostic facts only; a call claim is not a completed inference or a qualification result. */
export interface NativeModelCheckFacts extends NativeCatalogContract {
  operationId: string;
  checkId: string;
  modelId: string;
  modelRevision: string;
  priceRevision: string;
  deploymentId: string;
  configDigest: string;
  effectiveCostDigest: string;
  suiteId: string;
  suiteVersion: string;
  maxCalls: number;
  expiresAt: string;
  state: OperationState;
  phase: string;
  keyState: 'NOT_CLAIMED' | 'SEND_CLAIMED' | 'ACKNOWLEDGED';
  keyVisibility: 'UNOBSERVED' | 'PRESENT' | 'MISSING' | 'UNKNOWN';
  keyIdentityState: 'NOT_VISIBLE' | 'UNCONFIRMED' | 'MATCHED' | 'CONFLICT';
  keyCleanupState: 'NOT_REQUIRED' | 'PENDING' | 'UNKNOWN' | 'CONFLICT' | 'ABSENT_OBSERVED';
  keyCleanupClaimedAt: string | null;
  asOf: string;
  maxBudgetCny: string;
  nativeSpendObservation: {
    rawAmount: string;
    currencyEvidence: 'UNVERIFIED';
    observedAt: string;
    nativeKeyExpiresAt: string;
    source: 'LITELLM_KEY_LIST';
  } | null;
  callClaims: Array<{ caseId: string; ordinal: number; claimedAt: string }>;
  functionalResult: NativeDiagnosticFunctionalResult | null;
  reportBinding?: {
    state: 'CURRENT' | 'CHANGED' | 'UNBOUND' | 'UNAVAILABLE';
    reasonCode: string | null;
  };
}

/** Whitelisted check-scoped facts. Original diagnostic subjects do not represent an employee or current authorization. */
export interface NativeModelCheckKeyDiagnostic extends NativeCatalogContract {
  purpose: 'MODEL_DIAGNOSTIC';
  operationId: string;
  checkId: string;
  businessCredentialId: string;
  plannedAt: string;
  issuanceClaimedAt: string | null;
  nativeCreatedAt: null;
  expiresAt: string;
  issuedSubjects: {
    organizationId: string;
    userId: string;
    teamId: string;
    ancestorTags: string[];
    organizationVersion: string;
    policyEpoch: string;
  };
  currentSubjectsState: 'NOT_OBSERVED';
  issuedModel: {
    modelId: string;
    modelRevision: string;
    priceRevision: string;
    deploymentId: string;
    route: string;
    allowedEndpoints: string[];
  };
  currentModelBinding: NativeModelCheckFacts['reportBinding'] | null;
  currentAuthorizationState: 'NOT_CHECKED';
  operationState: OperationState;
  operationPhase: string;
  businessRevokedAt: null;
  nativeObservation: {
    visibility: NativeModelCheckFacts['keyVisibility'];
    identityState: NativeModelCheckFacts['keyIdentityState'];
    expiresAt: string | null;
    observedAt: string | null;
    source: 'LITELLM_KEY_LIST' | null;
  };
  cleanup: { state: NativeModelCheckFacts['keyCleanupState']; sendClaimedAt: string | null };
  reasonCodes: string[];
  asOf: string;
}

/** Explicit live readback for one original call claim; never a settled charge or check result. */
export interface NativeDiagnosticCallSpendObservation {
  operationId: string;
  caseId: string;
  ordinal: number;
  state: 'PRESENT' | 'MISSING' | 'UNKNOWN';
  nativeRequestId: string | null;
  rawAmount: string | null;
  currencyEvidence: 'UNVERIFIED' | null;
  nativeStatus: string | null;
  startedAt: string | null;
  endedAt: string | null;
  observedAt: string;
  source: 'LITELLM_SPEND_LOGS_V2';
}
