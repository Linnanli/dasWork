export interface PersonModelView {
  contractVersion: 'LITELLM_NATIVE_V1'; personId: string;
  items: Array<{ id: string; name: string }>;
  authorizationPath: Array<{
    subjectType: 'ENTERPRISE' | 'DEPARTMENT' | 'USER'; subjectId: string | null;
    name: string; visibility: 'VISIBLE' | 'RESTRICTED'; allowMode: 'EXPLICIT' | 'INHERIT' | null; version: string | null;
  }>;
  policyEpoch: string; organizationVersion: string; asOf: string;
}

