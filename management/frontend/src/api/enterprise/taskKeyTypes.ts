import type { NativeCatalogContract } from './aiTypes.js';

export interface TaskKeySummary {
  businessCredentialId: string;
  taskId: string;
  generation: string;
  bindingId: string;
  leaseId: string;
  version: string;
  state: string;
  createdAt: string;
  sendStartedAt: string | null;
  nativeExpiresAt: string | null;
  businessRevokedAt: string | null;
  nativeCleanupState: string;
}

export interface TaskKeySubjects {
  organizationId: string;
  userId: string;
  teamId: string;
  ancestorTags: string[];
  organizationVersion: string;
  policyEpoch: string;
}

export interface TaskKeyDiagnostic extends NativeCatalogContract {
  purpose: 'BUSINESS';
  credential: TaskKeySummary;
  businessUserId: string;
  issuedSubjects: TaskKeySubjects;
  issuedModel: {
    modelId: string;
    modelRevision: string;
    priceRevision: string;
    route: string;
    allowedEndpoints: string[];
  };
  currentSubjects: {
    state: 'MATCHED' | 'MISMATCH' | 'UNKNOWN';
    subjects: TaskKeySubjects | null;
    reasonCodes: string[];
    source: 'TRUSTED_BUSINESS_PG' | null;
    observedAt: string;
  };
  currentModelAuthorization: {
    state: 'ALLOWED' | 'DENIED' | 'UNKNOWN';
    modelId: string;
    policyEpoch: string | null;
    organizationVersion: string | null;
    controlVersion: string | null;
    reasons: { code: string; sourceType: string; sourceId: string }[];
    source: 'CURRENT_D01_POLICY' | null;
    observedAt: string;
  };
  currentModelMapping: {
    state: 'MATCHED' | 'CHANGED' | 'UNAVAILABLE';
    modelRevision: string | null;
    priceRevision: string | null;
    route: string | null;
    source: 'TRUSTED_BUSINESS_PG';
    observedAt: string;
  };
  currentAuthorizationState: 'NOT_CHECKED';
  nativeObservation: {
    visibility: 'NOT_QUERIED' | 'PRESENT' | 'MISSING' | 'UNKNOWN';
    identityState: 'NOT_VISIBLE' | 'UNCONFIRMED' | 'MATCHED' | 'CONFLICT';
    expiresAt: string | null;
    observedAt: string | null;
    source: 'LITELLM_KEY_LIST' | null;
  };
  reasonCodes: string[];
  asOf: string;
}

