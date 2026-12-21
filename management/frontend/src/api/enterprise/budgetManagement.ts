import { enterpriseRequest, EnterpriseError } from './request';
import type { BudgetScope } from './budgetTypes';
import type { AiAccepted, ImpactPreview, OperationView } from './aiTypes';

export const budgetUuid = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
export const validBudgetLimit = (value: string) => /^(?:0|[1-9][0-9]{0,19})(?:\.[0-9]{1,18})?$/.test(value);

export interface BudgetControl extends BudgetScope {
  contractVersion: 'LITELLM_NATIVE_V1'; executionBackend: 'LITELLM_DB_API'; version: string;
  subjectRef: string; mappingVersion: string; operationId: string | null; writeState: string; cacheState: string;
  observedAt: string | null; reasonCodes: string[];
}
export interface BudgetProposal { expectedVersion: string; action: 'LIMIT' | 'REMOVE'; maxBudget: string | null }
export interface BudgetAdjustment extends BudgetProposal { commandId: string; reason: string; previewId: string }
const headers = { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' };
const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
const target = (scope: BudgetScope) => `${scope.subjectType}:${scope.subjectId}`;
const version = (value: unknown): value is string => typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value);
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');
const changed = () => new EnterpriseError('预算对象或响应合同不符，请重新读取', 'BUDGET_SCOPE_CHANGED', 409);
const path = ({ subjectType, subjectId }: BudgetScope) => `/enterprise/ai/budgets/${encodeURIComponent(subjectType)}/${encodeURIComponent(subjectId)}`;
export async function getBudgetControl(scope: BudgetScope): Promise<BudgetControl> {
  const value = await enterpriseRequest<BudgetControl>({ url: path(scope) + '/control', method: 'get', headers });
  if (!value || value.contractVersion !== contract.contractVersion || value.executionBackend !== contract.executionBackend ||
      value.subjectType !== scope.subjectType || value.subjectId !== scope.subjectId || !version(value.version) ||
      !budgetUuid(value.subjectRef) || !version(value.mappingVersion) ||
      !(value.operationId === null || budgetUuid(value.operationId)) || typeof value.writeState !== 'string' ||
      typeof value.cacheState !== 'string' || !strings(value.reasonCodes)) throw changed();
  return value;
}
export const sameBudgetControl = (a: BudgetControl, b: BudgetControl) => a.subjectType === b.subjectType && a.subjectId === b.subjectId &&
  a.version === b.version && a.subjectRef === b.subjectRef && a.mappingVersion === b.mappingVersion;
const proposal = ({ expectedVersion, action, maxBudget }: BudgetProposal) => ({ ...contract, expectedVersion, action, maxBudget });
export async function previewBudget(scope: BudgetScope, input: BudgetProposal): Promise<ImpactPreview> {
  const value = await enterpriseRequest<ImpactPreview>({ url: path(scope) + ':preview', method: 'post', headers, data: proposal(input) });
  // The shared preview's grant field carries the native budget control version (the backend contract).
  if (!value || !budgetUuid(value.previewId) || value.action !== 'BUDGET_ADJUST' || value.targetId !== target(scope) ||
      value.versions?.grant !== input.expectedVersion || typeof value.expiresAt !== 'string' || !Number.isFinite(Date.parse(value.expiresAt)) ||
      !strings(value.warnings) || !strings(value.blockedReasons)) throw changed();
  return value;
}
/** Project only the business intent; never forward native IDs, counters, reset time or client currency. */
export const adjustBudget = async (scope: BudgetScope, input: BudgetAdjustment) => resolveBudgetReceipt(scope, input.commandId, await enterpriseRequest<unknown>({
  url: path(scope) + ':adjust', method: 'post', headers,
  data: { ...proposal(input), commandId: input.commandId, reason: input.reason, previewId: input.previewId }
}));
export function budgetReceipt(scope: BudgetScope, commandId: string, value: unknown, operationId?: string): value is AiAccepted {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<AiAccepted>;
  return item.commandId === commandId && budgetUuid(item.operationId) && (!operationId || item.operationId === operationId) &&
    item.kind === 'BUDGET_ADJUST' && item.targetType === scope.subjectType && item.targetId === scope.subjectId && item.state === 'ACCEPTED' && typeof item.acceptedAt === 'string';
}
/** Old immutable receipts lack targetType. Bind them through the original operation; never rewrite or resend. */
export function budgetReceiptScope(value: unknown): BudgetScope | undefined {
  if (!value || typeof value !== 'object') return;
  const item = value as Partial<AiAccepted>;
  if (!['ENTERPRISE', 'DEPARTMENT', 'USER'].includes(item.targetType ?? '') || typeof item.targetId !== 'string' || !/^[1-9][0-9]{0,18}$/.test(item.targetId)) return;
  return { subjectType: item.targetType as BudgetScope['subjectType'], subjectId: item.targetId };
}
export async function resolveBudgetReceipt(scope: BudgetScope | undefined, commandId: string, value: unknown, operationId?: string): Promise<unknown> {
  const known = scope ?? budgetReceiptScope(value);
  if (known && budgetReceipt(known, commandId, value, operationId)) return value;
  if (!value || typeof value !== 'object') return value;
  const item = value as Partial<AiAccepted>;
  const candidate: BudgetScope = scope ?? { subjectType: 'USER', subjectId: item.targetId ?? '' };
  if (item.targetType != null || !/^[1-9][0-9]{0,18}$/.test(candidate.subjectId) || !budgetReceipt(candidate, commandId, { ...item, targetType: candidate.subjectType }, operationId)) return value;
  try {
    const original = await readBudgetOperation(item.operationId!);
    if (original.targetId !== item.targetId || (scope && original.targetType !== scope.subjectType)) throw changed();
    return { ...item, targetType: original.targetType };
  } catch (failure) {
    if (failure instanceof EnterpriseError && [401, 403].includes(failure.status ?? 0)) throw failure;
    throw new EnterpriseError('原回执对象暂不能核对，请继续查询原编号。', 'BUDGET_RECEIPT_UNCONFIRMED', 503);
  }
}
async function readBudgetOperation(id: string): Promise<OperationView> {
  const value = await enterpriseRequest<OperationView>({ url: `/enterprise/ai/operations/${encodeURIComponent(id)}`, method: 'get', headers });
  if (!value || value.id !== id || value.kind !== 'BUDGET_ADJUST' || !budgetReceiptScope(value) ||
      value.executionBackend !== 'LITELLM_DB_API' || !budgetUuid(value.originCommandId) || !version(value.version) ||
      !strings(value.allowedActions) || !['ACCEPTED', 'RUNNING', 'UNKNOWN', 'RECOVERY_REQUIRED', 'SUCCEEDED', 'FAILED', 'CANCELLED'].includes(value.state)) throw changed();
  return value;
}
export async function getBudgetOperation(scope: BudgetScope, id: string): Promise<OperationView> {
  const value = await readBudgetOperation(id);
  if (value.targetType !== scope.subjectType || value.targetId !== scope.subjectId) throw changed();
  return value;
}
export const actOnBudgetOperation = async (scope: BudgetScope, id: string, action: 'RECONCILE' | 'CANCEL', input: { commandId: string; reason: string; expectedVersion: string }) =>
  resolveBudgetReceipt(scope, input.commandId, await enterpriseRequest<unknown>({ url: `/enterprise/ai/operations/${encodeURIComponent(id)}/${action === 'CANCEL' ? 'cancel' : 'recover'}`,
    method: 'post', headers, data: { commandId: input.commandId, reason: input.reason, expectedVersion: input.expectedVersion,
      ...(action === 'RECONCILE' ? { mode: 'RECONCILE' } : {}) } }), id);
