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
export type ProviderState = 'DRAFT' | 'ENABLED' | 'DISABLED' | 'ARCHIVED';
export interface CredentialSummary {
  configured: boolean;
  maskedLabel: string;
  updatedAt: string | null;
  credentialVersion: string | null;
  fieldNames: string[];
}
export interface CredentialVersionView {
  credentialVersion: string;
  fieldNames: string[];
  state: string;
  createdAt: string;
  references: {
    mappings: number;
    operations: number;
    deployments: number;
    checks: number;
    tasks: number;
    unknown: number;
    commands: number;
  };
}
export interface NativeCredentialVersionView {
  contractVersion: 'LITELLM_NATIVE_V1';
  executionBackend: 'LITELLM_DB_API';
  credentialVersion: string;
  providerConfigVersion: string;
  fieldNames: string[];
  state:
    | 'NOT_SENT'
    | 'CANCELLED_NOT_SENT'
    | 'WRITE_UNCONFIRMED'
    | 'VERIFICATION_PENDING'
    | 'ADOPTION_UNVERIFIED'
    | 'CLEANUP_REQUIRED';
  operationId: string;
  operationState: OperationState;
  operationPhase: string;
  cancelRequested: boolean;
  sendState: 'NOT_STARTED' | 'SEND_CLAIMED';
  writeAcknowledged: boolean;
  writeAcknowledgedAt: string | null;
  nativeObservation: {
    presence: 'UNKNOWN' | 'PRESENT' | 'ABSENT';
    observedAt: string | null;
    scope: 'CONFIGURED_ENDPOINT';
  };
  adoptionState: 'UNVERIFIED';
  references: {
    businessOperations: number;
    nativeModelMappings: number | null;
    runtimeUses: number | null;
    complete: boolean;
    incompleteReason: string | null;
  };
  createdAt: string;
  updatedAt: string;
}
export interface ProviderView {
  id: string;
  name: string;
  description: string;
  protocolProfileId: string;
  providerConfigVersion: string;
  endpoint: string;
  credentialSummary: CredentialSummary;
  state: ProviderState;
  version: string;
  modelCounts: { total: number; enabled: number };
  updatedAt: string;
}
export interface ProviderConfigView {
  providerId: string;
  revision: string;
  protocolProfileId: string;
  endpoint: string;
  createdAt: string;
}
export interface ProviderFields {
  name: string;
  description?: string;
  protocolProfileId: string;
  endpoint: string;
}
export interface ModelFields {
  displayName: string;
  description?: string;
}
export interface ModelView extends ModelFields {
  id: string;
  alias: string;
  enabled: boolean;
  version: string;
  isDefault: boolean;
  active: { revision: string; priceRevision: string; releaseId: string } | null;
  candidate: { revision: string; checkId: string | null; checkStatus: string | null } | null;
  configuration: {
    businessState: string;
    candidateState: string | null;
    syncState: string;
    operationId: string | null;
    blockedReasons: string[];
  };
  availability: {
    state: 'UNKNOWN' | 'HEALTHY' | 'DEGRADED' | 'UNAVAILABLE';
    observedAt: string | null;
    stale: boolean;
    reasonCodes: string[];
  };
  authorization: {
    subjectType: SubjectType;
    subjectId: string;
    state: 'ALLOWED' | 'DENIED' | 'UNAVAILABLE';
    policyEpoch: string;
    reasons: string[];
    asOf: string;
  };
  updatedAt: string;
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
export interface RevisionView extends RevisionFields {
  modelId: string;
  revision: string;
  configDigest: string;
  missingFields: string[];
  retiredAt: string | null;
}
export interface PriceItem {
  code: string;
  applicability: 'APPLICABLE' | 'NOT_APPLICABLE';
  unit: string;
  unitSize: number;
  unitPrice?: string | null;
  notApplicableReason?: string | null;
}
export interface SourceFields {
  title: string;
  text: string;
  sourceUrl?: string | null;
  capturedAt: string;
}
export type SourceInput = SourceFields | { sourceId: string };
export interface SourceView extends SourceFields {
  sourceId: string;
  digest: string;
}
export interface PriceFields {
  modelRevision: string;
  currency: string;
  items: PriceItem[];
  sourceRefs: SourceInput[];
  effectiveAt: string;
  upperBoundProfileId?: string | null;
  upperBoundProfileVersion?: string | null;
  roundingProfile: string;
}
export interface PriceView extends Omit<PriceFields, 'sourceRefs'> {
  id: string;
  revision: string;
  sourceRefs: SourceView[];
  missingFields: string[];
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
export interface PricingProfile {
  id: string;
  version: string;
  itemCodes: string[];
  unit: string;
  unitSize: number;
  quantityProfile: string;
  roundingProfile: string;
  supportState: string;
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
  pricingProfiles: PricingProfile[];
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
export interface AiIntegrationStatus {
  state: string;
  qualificationGates: string[];
  coordinator: { state: string; observedAt: string | null; stale: boolean };
  servingSet: string[];
  unresolvedOperations: number;
  asOf: string;
}
export type OperationKind =
  | 'BUDGET_ADJUST'
  | 'CREDENTIAL_REPLACE'
  | 'CREDENTIAL_DELETE'
  | 'MODEL_CHECK'
  | 'MODEL_ACTIVATE'
  | 'MODEL_REGISTER'
  | 'REVISION_RETIRE'
  | 'RESOURCE_CLEANUP';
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
  state: 'ACCEPTED';
  acceptedAt: string;
  pollAfterSeconds: number;
}
export interface OperationView {
  executionBackend?: 'LEGACY_PACKAGE' | 'LITELLM_DB_API';
  originCommandId?: string | null;
  id: string;
  kind: OperationKind;
  targetId: string;
  version: string;
  state: OperationState;
  phase: string;
  desiredRevision: string | null;
  previousRevision: string | null;
  releaseId: string | null;
  result: { appliedVersion: string | null; policyEpoch: string | null; appliedAt: string | null } | null;
  error: { code: string; message: string } | null;
  cleanupState: string;
  updatedAt: string;
  retryAfterSeconds: number;
  allowedActions: string[];
}
export type ImpactAction =
  | 'PROVIDER_CONFIG'
  | 'CREDENTIAL_REPLACE'
  | 'CREDENTIAL_DELETE'
  | 'PROVIDER_ENABLE'
  | 'PROVIDER_DISABLE'
  | 'PROVIDER_DELETE'
  | 'MODEL_CHECK'
  | 'MODEL_ACTIVATE'
  | 'MODEL_DISABLE'
  | 'REVISION_RETIRE'
  | 'DEFAULT_SET';
export interface ImpactProposed {
  protocolProfileId?: string;
  endpoint?: string;
  credentialVersion?: string;
  fields?: Array<{ name: string; action: 'KEEP' | 'REPLACE' | 'DELETE' }>;
  fieldNames?: string[];
  scope?: 'ALL';
  revision?: string;
  priceRevision?: string;
  checkId?: string;
  modelId?: string | null;
}
export interface ImpactRequest {
  action: ImpactAction;
  targetId: string;
  expectedVersion: string;
  proposed?: ImpactProposed;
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
export interface GrantFields {
  allowMode: 'EXPLICIT' | 'INHERIT';
  allowModelIds: string[];
  denyModelIds: string[];
}
export interface GrantView extends GrantFields {
  subjectType: SubjectType;
  subjectId: string;
  version: string;
  ancestors: AncestorVersion[];
  effectiveModelIds: string[];
  denied: Array<{ modelId: string; reasons: Array<{ code: string; sourceType: string; sourceId: string }> }>;
  policyEpoch: string;
  organizationVersion: string;
}
export interface GrantPreview extends ImpactPreview {
  before: GrantView;
  after: GrantView;
}
export interface DefaultModelView {
  modelId: string | null;
  version: string;
  policyEpoch: string;
  asOf: string;
}
export interface ReplaceCredentials extends AiConfirmedCommand {
  baseCredentialVersion?: string | null;
  fields: Array<{ field: string; action: 'KEEP' | 'REPLACE'; value?: string }>;
}
export type DeleteCredentials = AiConfirmedCommand & { credentialVersion: string } & (
    | { scope: 'ALL'; fieldNames?: never }
    | { scope?: never; fieldNames: string[] }
  );

export interface NativeCredentialInput extends AiCommand {
  contractVersion: 'LITELLM_NATIVE_V1';
  executionBackend: 'LITELLM_DB_API';
  fields: Array<{ name: 'apiKey'; action: 'REPLACE'; value: string }>;
}
export interface ReplaceNativeCredentials extends NativeCredentialInput {
  expectedVersion: string;
  baseCredentialVersion: string | null;
  previewId: string;
}
export interface ResubmitNativeCredentials extends NativeCredentialInput {
  originCommandId: string;
  expectedVersion: string;
}

/** Native catalog has an explicit contract and never uses PRICE_V1 or secret-volume fields. */
export interface NativeCatalogContract {
  contractVersion: 'LITELLM_NATIVE_V1';
  executionBackend: 'LITELLM_DB_API';
}
export interface NativeRevisionFields extends Omit<RevisionFields, 'providerId' | 'providerConfigVersion' | 'credentialVersion'> {
  providerId: string;
  providerConfigVersion: string;
  credentialVersion: string;
}
export interface CreateNativeRevision extends AiVersionCommand, NativeCatalogContract, NativeRevisionFields {
  baseRevision?: string | null;
}
export interface NativeRevisionView extends NativeCatalogContract, RevisionView {
  credentialSourceState: 'UNRECONCILED' | 'CLOSED' | 'ACKNOWLEDGED_ADOPTION_UNVERIFIED';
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
export interface CreateNativePrice extends AiVersionCommand, NativeCatalogContract {
  modelRevision: string;
  currency: 'CNY';
  costCatalogId: string;
  costCatalogVersion: string;
  costCatalogDigest: string;
  fields: NativeCostField[];
  sourceRefs: SourceInput[];
  effectiveAt: string;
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
}

/** Read-only prerequisites. BLOCKED never authorizes a paid check or activation. */
export interface NativeDiagnosticPreflight extends NativeCatalogContract {
  modelId: string;
  modelRevision: string;
  priceRevision: string;
  configDigest: string;
  effectiveCostDigest: string | null;
  checkedAt: string;
  workerProjection: {
    state: 'CURRENT_DECLARED' | 'CURRENT_DECLARED_MODEL_ADOPTED' | 'UNAVAILABLE';
    declaredContainerProcesses: number;
    checkedAt: string | null;
    manifestSha256: string | null;
    trustSha256: string | null;
    mapCaptureIds: string[];
    censusCaptureIds: string[];
  };
  diagnosticSubject: {
    state: 'CURRENT_SOURCE' | 'UNAVAILABLE';
    maxCheckBudgetCny: string | null;
    sourceSha256: string | null;
    budgetPathSha256: string | null;
  };
  state: 'BLOCKED';
  blockedReasons: string[];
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

/** Signed collector observations describe declared container metadata, not retirement eligibility. */
export interface NativeFleetReceipt {
  captureId: string;
  collectorId: string;
  manifestRevision: string;
  manifestSha256: string;
  trustSha256: string;
  snapshotSha256: string;
  scope: string;
  startedAt: string;
  finishedAt: string;
  recordedAt: string;
  usableUntil: string;
  hostIds: string[];
  sourceAuthentication: 'ED25519_VERIFIED';
  retirementConclusion: 'UNVERIFIED';
}

export interface NativeFleetCurrent {
  state: string;
  manifestRevision: string | null;
  manifestSha256: string | null;
  trustSha256: string | null;
  observations: NativeFleetReceipt[];
  missingHostIds: string[];
  blockedReasons: string[];
  retirementConclusion: 'UNVERIFIED';
}
