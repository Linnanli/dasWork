import { validNativeAmount } from '../../utils/nativeAmount';
import { EnterpriseError, enterpriseRequest } from './request';
import { validUsageRange } from './usage';
import type { NativeLogQuery, NativeLogView } from './nativeLogTypes';
import { publicDeploymentId, readLogDeployments, readOrganizationLogDays } from './logDeployments';

const version = 'LITELLM_NATIVE_LOGS_V1';
const publicId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9._:-]{1,256}$/.test(v) &&
  !/^[0-9a-f]{64}$/i.test(v) && !/sk-|bearer/i.test(v);
export const NATIVE_LOG_REQUEST_ID_MAX_LENGTH = 2048;
const encodedResponseId = /^resp_(?:v2:gcm:)?([A-Za-z0-9_+/-]{24,}={0,2})$/;
const validRequestId = (v: unknown): boolean => {
  if (typeof v !== 'string' || v.length > NATIVE_LOG_REQUEST_ID_MAX_LENGTH) return false;
  if (publicId(v)) return true;
  const encoded = encodedResponseId.exec(v);
  return encoded !== null && encoded[1].length % 4 === 0;
};
export const validNativeLogBusinessId = (v: unknown): v is string => typeof v === 'string' && /^[1-9][0-9]{0,18}$/.test(v) && BigInt(v) <= 9223372036854775807n;
const id = (v: unknown) => v == null || validNativeLogBusinessId(v);
const integer = (v: unknown) => v === null || typeof v === 'string' && /^(0|[1-9][0-9]{0,55})$/.test(v);
const instant = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v));

/** Whitelist both request and response; raw metadata, owner, Key or payload cannot reach the page. */
export async function getNativeLogs(input: NativeLogQuery): Promise<NativeLogView> {
  const query: NativeLogQuery = { startDate: input.startDate, endDate: input.endDate,
    employeeId: input.employeeId ?? null, departmentId: input.departmentId ?? null, modelId: input.modelId ?? null,
    status: input.status ?? null, requestId: input.requestId ?? null, page: input.page, pageSize: input.pageSize };
  if (!validUsageRange(query) || ![query.employeeId, query.departmentId, query.modelId].every(id) ||
    query.status != null && !['success', 'failure'].includes(query.status) || query.requestId != null && !validRequestId(query.requestId) ||
    !Number.isInteger(query.page) || query.page < 1 || query.page > 10000 || !Number.isInteger(query.pageSize) || query.pageSize < 1 || query.pageSize > 50)
    throw new EnterpriseError('请核对日志日期、业务编号及分页范围', 'INVALID_LOG_QUERY', 400);
  const v = await enterpriseRequest<NativeLogView>({ url: '/enterprise/ai/native-logs', method: 'get', params: query,
    headers: { 'X-Daswork-AI-Contract': version } });
  const conflict = () => new EnterpriseError('日志响应与当前范围不符，已隐藏', 'NATIVE_LOG_RESPONSE_CONFLICT', 409);
  if (v?.contractVersion !== version || !v.query || Object.keys(query).some(k => v.query[k as keyof NativeLogQuery] !== query[k as keyof NativeLogQuery]) ||
    v.source !== 'LITELLM_SPEND_LOGS_V2' || v.timezone !== 'Asia/Shanghai' || v.completeness !== 'UNCONFIRMED' || v.currencyEvidence !== 'UNVERIFIED' ||
    !instant(v.observedAt) || !Number.isInteger(v.total) || v.total < 0 || v.total > 10000 ||
    v.totalPages !== Math.ceil(v.total / query.pageSize) || !Array.isArray(v.rows) ||
    v.rows.length !== Math.max(0, Math.min(query.pageSize, v.total - (query.page - 1) * query.pageSize))) throw conflict();
  const seen = new Set<string>();
  const rows = v.rows.map(row => {
    if (!validRequestId(row.nativeRequestId) || row.nativeCallId !== null && !publicId(row.nativeCallId) || seen.has(row.nativeRequestId) ||
      !['success', 'failure', 'UNRECOGNIZED'].includes(row.status) || query.status && row.status !== query.status ||
      row.errorCategory !== null && !['RATE_LIMIT', 'UPSTREAM_CLIENT_ERROR', 'UPSTREAM_SERVER_ERROR', 'UNRECOGNIZED'].includes(row.errorCategory) ||
      !instant(row.startedAt) || row.endedAt !== null && (!instant(row.endedAt) || Date.parse(row.endedAt) < Date.parse(row.startedAt)) ||
      ![row.durationMs, row.inputTokens, row.outputTokens, row.totalTokens].every(integer) ||
      row.rawAmount !== null && !validNativeAmount(row.rawAmount) ||
      row.currencyEvidence !== 'UNVERIFIED' || row.ttftState !== 'STREAMING_MODE_UNVERIFIED' ||
      row.model !== null && (typeof row.model !== 'string' || row.model.length > 256 || !/^[A-Za-z0-9._:/-]+$/.test(row.model) || /sk-|[0-9a-f]{64}/i.test(row.model))) throw conflict();
    if (row.deploymentId != null && !publicDeploymentId(row.deploymentId)) throw conflict();
    const start = Date.parse(query.startDate + 'T00:00:00+08:00'), end = Date.parse(query.endDate + 'T00:00:00+08:00') + 86400000;
    if (Date.parse(row.startedAt) < start || Date.parse(row.startedAt) >= end ||
      query.requestId && row.nativeRequestId !== query.requestId && row.nativeCallId !== query.requestId) throw conflict();
    seen.add(row.nativeRequestId);
    return { nativeRequestId: row.nativeRequestId, nativeCallId: row.nativeCallId, model: row.model, status: row.status,
      errorCategory: row.errorCategory, startedAt: row.startedAt, endedAt: row.endedAt, durationMs: row.durationMs,
      inputTokens: row.inputTokens, outputTokens: row.outputTokens, totalTokens: row.totalTokens,
      rawAmount: row.rawAmount, currencyEvidence: row.currencyEvidence, ttftState: row.ttftState, deploymentId: row.deploymentId ?? null };
  });
  return { contractVersion: version, query, rows, total: v.total, totalPages: v.totalPages, source: v.source,
    timezone: v.timezone, completeness: v.completeness, currencyEvidence: v.currencyEvidence, observedAt: v.observedAt,
    reasonCodes: ['ABSENCE_IS_NOT_NONEXECUTION_OR_ZERO_COST_PROOF', 'PAGINATION_NOT_ATOMIC', 'CURRENCY_UNVERIFIED', 'TTFT_STREAMING_MODE_UNVERIFIED'],
    deployments: readLogDeployments(v.deployments, query, rows, v.total),
    organizationDays: readOrganizationLogDays(v.organizationDays, query, rows, v.total) };
}
