import { EnterpriseError, enterpriseRequest } from './request';
import { validUsageRange } from './usage';
import type { UsageRange } from './usageTypes';
import type { DepartmentUsage, DepartmentUsageCounters } from './departmentUsageTypes';

const integer = (value: unknown) => typeof value === 'string' && /^(0|[1-9][0-9]{0,37})$/.test(value);
const fields = ['nativeCalls', 'successfulCalls', 'failedCalls', 'inputTokens', 'outputTokens', 'totalTokens', 'cacheReadInputTokens', 'cacheCreationInputTokens'] as const;
const counters = (value: DepartmentUsageCounters) => !!value && fields.every(field => integer(value[field])) &&
  typeof value.rawSpend === 'string' && /^(0|[1-9][0-9]{0,37})(\.[0-9]{1,18})?$/.test(value.rawSpend);
const instant = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));

/** The caller selects business IDs and dates only. No native Tag, ancestor list, key or paging override is sent. */
export async function getDepartmentUsage(departmentId: string, range: UsageRange) {
  if (!/^[1-9][0-9]{0,18}$/.test(departmentId) || !validUsageRange(range))
    throw new EnterpriseError('请选择部门及最多 31 天的有效日期范围', 'INVALID_USAGE_RANGE', 400);
  const value = await enterpriseRequest<DepartmentUsage>({ url: '/enterprise/ai/usage/departments/' + departmentId, method: 'get',
    params: { startDate: range.startDate, endDate: range.endDate }, headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_DEPARTMENT_USAGE_V1' } });
  const conflict = () => new EnterpriseError('部门统计响应与当前范围不符，已隐藏', 'USAGE_RESPONSE_CONFLICT', 409);
  if (value?.contractVersion !== 'LITELLM_NATIVE_DEPARTMENT_USAGE_V1' || value.scope?.departmentId !== departmentId ||
    !integer(value.scope.organizationVersion) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value.snapshotId) ||
    value.range?.startDate !== range.startDate || value.range.endDate !== range.endDate || !instant(value.asOf) ||
    value.source !== 'LITELLM_TAG_DAILY_ACTIVITY' || value.dayBoundary !== 'UNVERIFIED' || value.currencyEvidence !== 'UNVERIFIED' ||
    value.usagePresence !== 'UNVERIFIED' || value.completeness !== 'UNCONFIRMED' || value.paginationConsistency !== 'UNCONFIRMED' ||
    !Array.isArray(value.reasonCodes) || !value.reasonCodes.every(reason => typeof reason === 'string' && /^[A-Z_]{1,80}$/.test(reason))) throw conflict();
  if (value.state === 'OBSERVED') {
    const ref = value.nativeReference;
    if (value.historicalScope !== 'ENTERPRISE_WIDE' || value.diagnosticIsolation !== 'SEPARATE_ORGANIZATION_MAPPING' || !ref ||
      !counters(ref.totals) || !instant(ref.observedAt) || !Number.isInteger(ref.pages) || ref.pages < 1 || ref.pages > 100 ||
      !Array.isArray(ref.days) || ref.days.length > 31 || new Set(ref.days.map(day => day.nativeDate)).size !== ref.days.length ||
      ref.days.some(day => !validUsageRange({ startDate: day.nativeDate, endDate: day.nativeDate }) || day.nativeDate < range.startDate ||
        day.nativeDate > range.endDate || !counters(day.counters))) throw conflict();
    for (const field of fields) if (ref.days.reduce((sum, day) => sum + BigInt(day.counters[field]), 0n).toString() !== ref.totals[field]) throw conflict();
  } else if (!['UNKNOWN', 'UNSUPPORTED'].includes(value.state) || value.nativeReference !== null || value.diagnosticIsolation !== 'UNVERIFIED' ||
    value.historicalScope !== (value.state === 'UNSUPPORTED' ? 'UNSUPPORTED' : 'ENTERPRISE_WIDE') ||
    value.state === 'UNSUPPORTED' && !value.reasonCodes.includes('HISTORICAL_SCOPE_SOURCE_UNAVAILABLE')) throw conflict();
  return value;
}
