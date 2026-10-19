export type NativeSubject = 'ORGANIZATION' | 'DEPARTMENT' | 'USER';
export type NativeSubjectAction = 'PROVISION' | 'RECONCILE';
export interface NativeSubjectMapping {
  contractVersion: 'LITELLM_NATIVE_V1'; id: string; subject: NativeSubject; subjectId: string;
  nativeId: string; organizationId: string; budgetId: string | null; teamId: string | null;
  initialLimit: string | null; initialResetAt: string; createdAt: string; state: 'PLANNED' | 'VERIFIED'; version: string;
}
export interface NativeSubjectView {
  contractVersion: 'LITELLM_NATIVE_V1'; executionBackend: 'LITELLM_DB_API'; currency: 'CNY'; subject: NativeSubjectMapping;
  steps: Array<{ action: 'CREATE_BUDGET' | 'CREATE_ENTITY' | 'CREATE_TEAM'; state: 'NOT_STARTED' | 'SEND_CLAIMED' | 'OBSERVED' | 'UNKNOWN'; version: string; claimedAt: string | null; observedAt: string | null }>;
}
export interface NativeSubjectPage { items: NativeSubjectView[]; total: number | null; page: number; pageSize: number; asOf: string }
export interface NativeSubjectPlan {
  contractVersion: 'LITELLM_NATIVE_V1'; executionBackend: 'LITELLM_DB_API'; commandId: string; reason: string;
  subject: NativeSubject; subjectId: string; initialBudgetAction: 'LIMIT' | 'REMOVE'; initialLimit: string | null;
}
export interface NativeSubjectMutation {
  contractVersion: 'LITELLM_NATIVE_V1'; executionBackend: 'LITELLM_DB_API'; commandId: string; reason: string; expectedVersion: string;
}
export interface NativeSubjectReceipt extends Omit<NativeSubjectMutation, 'reason'> {
  subjectRef: string; action: NativeSubjectAction; state: 'ACCEPTED';
}
export const nativeSubjectUuid = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
export const positiveInitialLimit = (value: string) => /^(?:0|[1-9][0-9]{0,19})(?:\.[0-9]{1,18})?$/.test(value) && !/^0(?:\.0+)?$/.test(value);

/** Compare a plain input with Jackson BigDecimal's exact string, including scientific notation. No monetary Number conversion. */
export function nativeDecimalIdentity(value: string | null): string | null | undefined {
  if (value === null) return null;
  const match = /^([0-9]{1,38})(?:\.([0-9]{1,38}))?(?:E([+-]?[0-9]{1,2}))?$/i.exec(value);
  if (!match) return undefined;
  let digits = (match[1] + (match[2] ?? '')).replace(/^0+/, '');
  if (!digits) return '0';
  // Only the bounded integer exponent is parsed; the coefficient always remains a string.
  let scale = (match[2]?.length ?? 0) - Number.parseInt(match[3] ?? '0', 10);
  while (digits.endsWith('0')) { digits = digits.slice(0, -1); scale--; }
  return `${digits}:${scale}`;
}
export function isNativeSubjectMapping(value: unknown): value is NativeSubjectMapping {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<NativeSubjectMapping>;
  return item.contractVersion === 'LITELLM_NATIVE_V1' && nativeSubjectUuid(item.id) &&
    ['ORGANIZATION', 'DEPARTMENT', 'USER'].includes(item.subject ?? '') && typeof item.subjectId === 'string' && /^[1-9][0-9]{0,18}$/.test(item.subjectId) &&
    ['PLANNED', 'VERIFIED'].includes(item.state ?? '') && typeof item.version === 'string' && /^[1-9][0-9]{0,18}$/.test(item.version) &&
    (item.initialLimit === null || typeof item.initialLimit === 'string' && nativeDecimalIdentity(item.initialLimit) !== undefined) &&
    typeof item.nativeId === 'string' && !!item.nativeId && typeof item.organizationId === 'string' && !!item.organizationId &&
    (item.budgetId === null || typeof item.budgetId === 'string') && (item.teamId === null || typeof item.teamId === 'string') &&
    typeof item.initialResetAt === 'string' && typeof item.createdAt === 'string';
}
export function isNativeSubjectView(value: unknown): value is NativeSubjectView {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<NativeSubjectView>;
  return item.contractVersion === 'LITELLM_NATIVE_V1' && item.executionBackend === 'LITELLM_DB_API' && item.currency === 'CNY' &&
    isNativeSubjectMapping(item.subject) && Array.isArray(item.steps) && item.steps.every(step => step &&
      ['CREATE_BUDGET', 'CREATE_ENTITY', 'CREATE_TEAM'].includes(step.action) && ['NOT_STARTED', 'SEND_CLAIMED', 'OBSERVED', 'UNKNOWN'].includes(step.state) &&
      typeof step.version === 'string' && /^[1-9][0-9]{0,18}$/.test(step.version) &&
      (step.claimedAt === null || typeof step.claimedAt === 'string') && (step.observedAt === null || typeof step.observedAt === 'string'));
}
export function matchesNativePlan(value: unknown, input: Pick<NativeSubjectPlan, 'subject' | 'subjectId' | 'initialLimit'>): value is NativeSubjectMapping {
  return isNativeSubjectMapping(value) && value.subject === input.subject && value.subjectId === input.subjectId &&
    nativeDecimalIdentity(value.initialLimit) === nativeDecimalIdentity(input.initialLimit);
}
export function isNativeSubjectReceipt(value: unknown): value is NativeSubjectReceipt {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<NativeSubjectReceipt>;
  return item.contractVersion === 'LITELLM_NATIVE_V1' && item.executionBackend === 'LITELLM_DB_API' &&
    nativeSubjectUuid(item.commandId) && nativeSubjectUuid(item.subjectRef) && ['PROVISION', 'RECONCILE'].includes(item.action ?? '') &&
    typeof item.expectedVersion === 'string' && /^[1-9][0-9]{0,18}$/.test(item.expectedVersion) && item.state === 'ACCEPTED';
}
export const nativeSubjectResultReference = (value: unknown) => isNativeSubjectMapping(value) ? value.id : isNativeSubjectReceipt(value) ? value.subjectRef : undefined;
