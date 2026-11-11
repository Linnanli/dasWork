import type { SubjectType } from './aiTypes.js';

export interface SessionKeySyncView {
  contractVersion: 'LITELLM_SESSION_V1';
  schemaVersion: 'NATIVE_SESSION_KEY_SYNC_V1';
  subject: { type: SubjectType; id: string };
  batchId: string;
  sessions: number;
  keyIdentityUnknown: number;
  nativeReadbackMatched: number;
  writeUnknown: number;
  retryRequired: number;
  pending: number;
  effectivenessState: 'UNVERIFIED';
  failureCodes: string[];
  asOf: string;
  teams?: {
    total: number;
    applied: number;
    writeUnknown: number;
    retryRequired: number;
    pending: number;
  };
}
