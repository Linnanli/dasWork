import type { AiPagination } from './ai';
import type { AiPage } from './aiTypes';
import type {
  Command,
  DataCatalog,
  Draft,
  DraftFields,
  ExecutionLimitsView,
  LoadReports,
  PolicyCatalogEntry,
  PolicyCatalogQuery,
  Preview,
  Published,
  Validation
} from './governanceTypes';
import { enterpriseRequest } from './request';

const base = '/enterprise/ai/governance';
const policy = (id: string) => `${base}/policies/${encodeURIComponent(id)}`;
const get = <T>(url: string, params?: object) => enterpriseRequest<T>({ url, method: 'get', params });
const post = <T>(url: string, data: object, method: 'post' | 'put' = 'post') =>
  enterpriseRequest<T>({ url, method, data });
const command = (value: Command) => ({ commandId: value.commandId, reason: value.reason });
// A synchronous projection owns the submitted snapshot, including nested maps and lists.
const fields = (value: DraftFields): DraftFields => ({
  name: value.name,
  description: value.description,
  scope: {
    subjectType: value.scope.subjectType,
    subjectId: value.scope.subjectId,
    actions: [...value.scope.actions]
  },
  content: {
    schemaVersion: value.content.schemaVersion,
    adapter: value.content.adapter,
    combination: value.content.combination,
    limits: {
      totalToolCalls: value.content.limits.totalToolCalls,
      concurrentToolCalls: value.content.limits.concurrentToolCalls,
      activeSeconds: value.content.limits.activeSeconds,
      consecutiveTechnicalFailures: value.content.limits.consecutiveTechnicalFailures,
      cooldownSeconds: value.content.limits.cooldownSeconds,
      probeConcurrency: value.content.limits.probeConcurrency
    },
    rules: value.content.rules.map(rule => ({
      ruleId: rule.ruleId,
      stages: [...rule.stages],
      when: { ...rule.when },
      decision: rule.decision,
      reason: rule.reason,
      confirmation: rule.confirmation
        ? { scope: rule.confirmation.scope, ttlSeconds: rule.confirmation.ttlSeconds }
        : null
    })),
    samples: value.content.samples.map(sample => ({
      sampleId: sample.sampleId,
      facts: { ...sample.facts },
      expectedDecision: sample.expectedDecision,
      expectedRuleIds: [...sample.expectedRuleIds]
    }))
  }
});
export const listPolicies = (params: AiPagination) => get<AiPage<Draft>>(`${base}/policies`, params);
export const listPolicyCatalog = (params: PolicyCatalogQuery) =>
  get<AiPage<PolicyCatalogEntry>>(`${base}/policy-catalog`, {
    page: params.page,
    pageSize: params.pageSize,
    search: params.search,
    scopeType: params.scopeType,
    scopeId: params.scopeId,
    status: params.status
  });
export const getPolicy = (id: string) => get<Draft>(policy(id));
export const getPolicyPublication = (id: string, revision: string) =>
  get<Published>(`${policy(id)}/publications/${encodeURIComponent(revision)}`);
export const createPolicy = (input: Command & DraftFields) =>
  post<Draft>(`${base}/policies`, { ...command(input), ...fields(input) });
export const savePolicy = (id: string, input: Command & DraftFields & { expectedVersion: string }) =>
  post<Draft>(policy(id), { ...command(input), expectedVersion: input.expectedVersion, ...fields(input) }, 'put');
export const validatePolicy = (id: string, input: Command & { expectedVersion: string }) =>
  post<Validation>(`${policy(id)}/validations`, {
    ...command(input),
    expectedVersion: input.expectedVersion
  });
export const previewPolicy = (id: string, input: { expectedVersion: string; validationId: string }) =>
  post<Preview>(`${policy(id)}/preview`, {
    expectedVersion: input.expectedVersion,
    validationId: input.validationId
  });
export const publishPolicy = (
  id: string,
  input: Command & { expectedVersion: string; validationId: string; previewId: string }
) =>
  post<Published>(`${policy(id)}/publications`, {
    ...command(input),
    expectedVersion: input.expectedVersion,
    validationId: input.validationId,
    previewId: input.previewId
  });
export const listPolicyHistory = (id: string, params: AiPagination) =>
  get<AiPage<Published>>(`${policy(id)}/publications`, params);
export const copyPolicyVersion = (id: string, input: Command & { expectedVersion: string; revision: string }) =>
  post<Draft>(`${policy(id)}/copy-version`, {
    ...command(input),
    expectedVersion: input.expectedVersion,
    revision: input.revision
  });
export const listGovernanceLoadReports = (params: AiPagination) => get<LoadReports>(`${base}/load-reports`, params);

export const getGovernanceDataCatalog = () => get<DataCatalog>(`${base}/data-catalog`);

export const getGovernanceExecutionLimits = () => get<ExecutionLimitsView>(`${base}/execution-limits`);
