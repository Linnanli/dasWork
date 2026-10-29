import type { AiPage, SubjectType } from './aiTypes.js';

/** Retained enterprise history. A later successful attempt does not delete its earlier failure. */
export interface NativePermissionAuthenticationFailure {
  attemptId: string;
  sequence: string;
  batchId: string;
  departmentId: string;
  departmentName: string | null;
  phase: 'AUTH_OBJECT_READ' | 'AUTH_OBJECT_MATCH' | 'INGRESS_SOURCE_READ' | 'SOURCE_COMMIT';
  startedAt: string;
  completedAt: string;
  nativeObservedAt: string | null;
  recordedAt: string;
  latestAttempt: boolean;
  currentBatch: boolean;
}

export interface NativePermissionAuthenticationFailuresView {
  contractVersion: 'LITELLM_NATIVE_V1';
  schemaVersion: 'NATIVE_PERMISSION_AUTHENTICATION_FAILURES_V1';
  scope: 'ENTERPRISE_HISTORY';
  failures: AiPage<NativePermissionAuthenticationFailure>;
}

export interface NativePermissionVersions {
  controlVersion: string;
  policyEpoch: string;
  organizationVersion: string;
}

/** Read-only progress. Current source versions or matching reads do not confer execution authority. */
export interface NativePermissionSyncView {
  contractVersion: 'LITELLM_NATIVE_V1';
  schemaVersion: 'NATIVE_PERMISSION_SYNC_V1';
  subjectType: SubjectType;
  subjectId: string;
  source: NativePermissionVersions;
  projection: {
    sourceState: 'MISSING' | 'STALE' | 'SCOPE_MISSING' | 'CURRENT';
    batchId: string | null;
    versions: NativePermissionVersions | null;
    digest: string | null;
    calculatedAt: string | null;
    subjectModelCount: number | null;
    subjectCount: number | null;
  };
  enterpriseTeams: {
    total: number;
    unplanned: number;
    notStarted: number;
    waitingForOriginalAck: number;
    writeUnknown: number;
    acknowledged: number;
    observedOnly: number;
    readMatched: number;
    readMismatch: number;
    readUnknown: number;
    readUnobserved: number;
    previousUnresolvedWrites: number;
    lastCheckedAt: string | null;
  };
  enterpriseKeys: {
    total: number;
    pending: number;
    terminatedBeforeSend: number;
    deletionConfirmed: number;
    other: number;
  };
  fleetState: 'UNVERIFIED';
  confirmedVersions: NativePermissionVersions | null;
  confirmedDigest: string | null;
  qualificationState: 'UNVERIFIED';
  blockedReasons: string[];
  asOf: string;
}
