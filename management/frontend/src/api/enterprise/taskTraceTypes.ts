import type { NativeCatalogContract } from './aiTypes.js';

export interface TaskTrace extends NativeCatalogContract {
  taskId: string;
  subjectType: 'USER' | 'SERVICE';
  subjectId: string;
  state: string;
  version: string;
  createdAt: string;
  currentGeneration: string | null;
  currentThreadId: string | null;
  businessResultState: 'NOT_INTEGRATED';
  nativeAssociationState: 'UNLINKED';
  source: 'TRUSTED_BUSINESS_PG';
  evidenceStatus: 'PARTIAL';
  watermark: null;
  reasonCodes: string[];
  asOf: string;
}
export interface TaskGenerationTrace {
  taskId: string;
  generation: string;
  threadId: string | null;
  turnId: string | null;
  modelId: string;
  modelRevision: string;
  policyEpoch: string;
  state: string;
  createdAt: string;
  clockState: string | null;
  openedAt: string | null;
  closedAt: string | null;
}
export interface TaskRequestTrace {
  requestId: string;
  logicalRequestId: string;
  taskId: string;
  generation: string;
  businessCredentialId: string;
  bindingId: string;
  leaseId: string;
  threadId: string;
  turnId: string;
  state: string;
  version: string;
  issuedAt: string;
  confirmationExpiresAt: string;
  confirmedAt: string | null;
  sendClaimedAt: string | null;
  nativeAssociationState: 'UNLINKED';
  nativeRequestId: null;
  nativeCallId: null;
  businessResultState: 'NOT_INTEGRATED';
}
export interface TaskRequestNativeTiming {
  state: 'OBSERVED' | 'UNKNOWN';
  milliseconds: string | null;
  source: 'LITELLM_SPEND_LOGS_V2_REQUEST_DURATION_MS' | null;
  reasonCode: 'NATIVE_DURATION_UNAVAILABLE_OR_INVALID' | 'STREAMING_MODE_NOT_VERIFIED' | 'NATIVE_LOG_NOT_PRESENT' | null;
}
export interface TaskRequestNativeLog extends NativeCatalogContract {
  requestId: string;
  taskId: string;
  generation: string;
  businessCredentialId: string;
  requestVersion: string;
  credentialVersion: string;
  businessResultState: 'NOT_INTEGRATED';
  nativeObservation: {
    state: 'NOT_QUERIED' | 'UNKNOWN' | 'MISSING' | 'PRESENT';
    nativeRequestId: string | null;
    nativeCallId: string | null;
    rawAmount: string | null;
    currencyEvidence: 'UNVERIFIED' | null;
    nativeStatus: 'success' | 'failure' | 'UNRECOGNIZED' | null;
    startedAt: string | null;
    endedAt: string | null;
    observedAt: string | null;
    source: 'LITELLM_SPEND_LOGS_V2' | null;
    duration: TaskRequestNativeTiming;
    timeToFirstToken: TaskRequestNativeTiming;
  };
  reasonCodes: string[];
  asOf: string;
}
