import { validNativeAmount, nativeAmountUnits } from '../../utils/nativeAmount';
import type { DeploymentReference, LogDay, LogMetrics, NativeLogQuery, NativeLogRow } from './nativeLogTypes.js';

const counts = ['logRows', 'successfulRows', 'failedRows', 'unrecognizedRows'] as const;
const values = ['inputTokens', 'outputTokens', 'totalTokens', 'rawAmount'] as const;
const count = (v: unknown): v is string => typeof v === 'string' && /^(0|[1-9][0-9]{0,4})$/.test(v) && BigInt(v) <= 10000n;
const integer = (v: unknown) => v === null || typeof v === 'string' && /^(0|[1-9][0-9]{0,59})$/.test(v);
const amount = (v: unknown) => v === null || validNativeAmount(v);
export const publicDeploymentId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9._:-]{1,256}$/.test(v) && !/sk-|bearer|[0-9a-f]{64}/i.test(v);
const unavailable = (): DeploymentReference => ({ state: 'UNAVAILABLE', dateBasis: 'LOG_START_TIME_ASIA_SHANGHAI', unassignedRows: null, groups: [], reasonCode: 'NATIVE_LOG_DEPLOYMENT_UNVERIFIED' });
const shanghaiDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' });
const validDay = (day: LogDay, query: NativeLogQuery) => day && typeof day.shanghaiDate === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(day.shanghaiDate) && Number.isFinite(Date.parse(day.shanghaiDate)) &&
  new Date(day.shanghaiDate).toISOString().slice(0, 10) === day.shanghaiDate &&
  day.shanghaiDate >= query.startDate && day.shanghaiDate <= query.endDate && validMetrics(day.metrics);
function validMetrics(v: LogMetrics) {
  return !!v && counts.every(key => count(v[key])) && BigInt(v.logRows) > 0n &&
    BigInt(v.successfulRows) + BigInt(v.failedRows) + BigInt(v.unrecognizedRows) === BigInt(v.logRows) &&
    [v.inputTokens, v.outputTokens, v.totalTokens].every(integer) && amount(v.rawAmount);
}
function sumsMatch(total: LogMetrics, days: LogMetrics[]) {
  return counts.every(key => days.reduce((sum, item) => sum + BigInt(item[key]), 0n) === BigInt(total[key])) && values.every(key => {
    if (days.some(item => item[key] === null)) return total[key] === null;
    return total[key] !== null && days.reduce((sum, item) => sum + nativeAmountUnits(item[key]!), 0n) === nativeAmountUnits(total[key]);
  });
}
const cleanMetrics = (v: LogMetrics): LogMetrics => ({ logRows: v.logRows, successfulRows: v.successfulRows, failedRows: v.failedRows,
  unrecognizedRows: v.unrecognizedRows, inputTokens: v.inputTokens, outputTokens: v.outputTokens, totalTokens: v.totalTokens, rawAmount: v.rawAmount });

export function readOrganizationLogDays(raw: unknown, query: NativeLogQuery, rows: NativeLogRow[], total: number): LogDay[] | null {
  if (!Array.isArray(raw) || raw.length > 31 || query.employeeId || query.departmentId || query.modelId || query.status || query.requestId) return null;
  const days: LogDay[] = raw;
  if (days.some((day, index) => !validDay(day, query) || index > 0 && days[index - 1].shanghaiDate >= day.shanghaiDate) ||
    days.reduce((sum, day) => sum + Number(day.metrics.logRows), 0) !== total) return null;
  const remaining = new Map(days.map(day => [day.shanghaiDate, {
    success: Number(day.metrics.successfulRows), failure: Number(day.metrics.failedRows), UNRECOGNIZED: Number(day.metrics.unrecognizedRows)
  }]));
  for (const row of rows) {
    const day = remaining.get(shanghaiDate.format(new Date(row.startedAt)));
    if (!day || --day[row.status] < 0) return null;
  }
  return days.map(day => ({ shanghaiDate: day.shanghaiDate, metrics: cleanMetrics(day.metrics) }));
}

/** Optional additive V1 field: invalid/missing deployment evidence hides this reference while base logs remain usable. */
export function readLogDeployments(raw: unknown, query: NativeLogQuery, rows: NativeLogRow[], total: number): DeploymentReference {
  const ref = raw as DeploymentReference | undefined;
  if (!ref || ref.dateBasis !== 'LOG_START_TIME_ASIA_SHANGHAI' || !Array.isArray(ref.groups)) return unavailable();
  if (ref.state === 'UNAVAILABLE') return ref.reasonCode === 'NATIVE_LOG_DEPLOYMENT_CAPACITY' && ref.unassignedRows === null && ref.groups.length === 0
    ? { ...unavailable(), reasonCode: 'NATIVE_LOG_DEPLOYMENT_CAPACITY' } : unavailable();
  if (ref.state !== 'OBSERVED' || ref.reasonCode !== null || !count(ref.unassignedRows) || ref.groups.length > 2000) return unavailable();
  const seen = new Set<string>(), visible = new Map<string, { metric: LogMetrics; counts: bigint[] }>();
  let entries = 0, assigned = 0n;
  for (const group of ref.groups) {
    if (!group || !publicDeploymentId(group.deploymentId) || seen.has(group.deploymentId) || !validMetrics(group.totals) ||
      !Array.isArray(group.days) || !group.days.length || group.days.length > 31) return unavailable();
    seen.add(group.deploymentId);const dates = new Set<string>();
    if (query.status && group.totals[query.status === 'success' ? 'successfulRows' : 'failedRows'] !== group.totals.logRows) return unavailable();
    for (const day of group.days) {
      if (++entries > 2000 || !validDay(day, query) || dates.has(day.shanghaiDate)) return unavailable();
      dates.add(day.shanghaiDate);visible.set(group.deploymentId + '|' + day.shanghaiDate, { metric: day.metrics, counts: [0n, 0n, 0n, 0n] });
    }
    if (!sumsMatch(group.totals, group.days.map(day => day.metrics))) return unavailable();
    assigned += BigInt(group.totals.logRows);
  }
  if (assigned + BigInt(ref.unassignedRows) !== BigInt(total) || rows.filter(row => row.deploymentId === null).length > Number(ref.unassignedRows)) return unavailable();
  for (const row of rows) {
    if (row.deploymentId === null) continue;
    const date = shanghaiDate.format(new Date(row.startedAt));
    const entry = visible.get(row.deploymentId + '|' + date);if (!entry) return unavailable();
    entry.counts[0]++;entry.counts[row.status === 'success' ? 1 : row.status === 'failure' ? 2 : 3]++;
    if (counts.some((key, i) => entry.counts[i] > BigInt(entry.metric[key]))) return unavailable();
  }
  return { state: 'OBSERVED', dateBasis: 'LOG_START_TIME_ASIA_SHANGHAI', unassignedRows: ref.unassignedRows, reasonCode: null,
    groups: ref.groups.map(group => ({ deploymentId: group.deploymentId, totals: cleanMetrics(group.totals),
      days: group.days.map(day => ({ shanghaiDate: day.shanghaiDate, metrics: cleanMetrics(day.metrics) })) })) };
}
