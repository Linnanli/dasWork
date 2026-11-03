type Contract = { contractVersion: 'LITELLM_NATIVE_V1'; executionBackend: 'LITELLM_DB_API' };
export type NativeDeletionState = 'NOT_REQUESTED' | 'SENDING' | 'UNKNOWN' | 'FAILED' | 'DELETED';
type DeletionView = Contract & {
  commandId: string | null;
  state: NativeDeletionState;
  acknowledgedAt: string | null;
  observedAt: string | null;
  errorCode: string | null;
};
export type NativeModelDeletionView = DeletionView & {
  modelId: string;
  modelVersion: string;
  visibility: 'NOT_CHECKED' | 'PRESENT' | 'NOT_VISIBLE' | 'UNAVAILABLE';
  scope: 'PROCESS_LOCAL';
};
export type NativeCredentialDeletionView = DeletionView & {
  providerId: string;
  providerVersion: string;
  credentialGeneration: string;
  nativeCredentialName: string;
  visibility: 'NOT_CHECKED' | 'PRESENT' | 'ABSENT' | 'UNAVAILABLE';
  scope: 'WORKER_LOCAL';
  currentTarget: boolean;
};
export type NativeDeletionView = NativeModelDeletionView | NativeCredentialDeletionView;
export type DeleteNativeModel = Contract & {
  commandId: string;
  reason: string;
  expectedVersion: string;
  confirmed: true;
};
export type DeleteNativeCredential = DeleteNativeModel & { expectedCredentialGeneration: string };
