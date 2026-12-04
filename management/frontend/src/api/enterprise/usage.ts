import { validNativeAmount } from '../../utils/nativeAmount';
import { EnterpriseError, enterpriseRequest } from './request';
import type { UsageCounters, UsageExport, UsageOverview, UsageRange, UsageTiming } from './usageTypes';
import { validUsageBreakdowns } from './usageBreakdowns';

const headers = { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' };
const uuid = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);

const integer = (v: unknown) => typeof v === 'string' && /^(0|[1-9][0-9]{0,37})$/.test(v);
const counters = (v: UsageCounters | null) => !!v && [v.nativeCalls, v.successfulCalls, v.failedCalls, v.inputTokens, v.outputTokens, v.totalTokens].every(integer) &&
  validNativeAmount(v.rawSpend);
function timing(v: UsageTiming, counts: UsageCounters | null) {
  if (!v || v.sampleScope !== 'SUCCESSFUL_NON_INTERNAL_RECORDED_CALLS') return false;
  if (v.state === 'UNKNOWN') return v.totalResponseTimeMs === null && v.timedRequests === null && v.meanResponseTimeMs === null &&
    ['NATIVE_TIMING_UNAVAILABLE', 'NATIVE_TIMING_TOTAL_DAY_CONFLICT', 'NATIVE_SOURCE_UNAVAILABLE'].includes(v.reasonCode ?? '');
  if (!counts || !integer(v.totalResponseTimeMs) || !integer(v.timedRequests) || BigInt(v.timedRequests!) > BigInt(counts.successfulCalls)) return false;
  if (v.state === 'NO_SAMPLES') return v.totalResponseTimeMs === '0' && v.timedRequests === '0' && v.meanResponseTimeMs === null && v.reasonCode === 'NO_TIMED_SAMPLES';
  if (v.state !== 'OBSERVED' || v.reasonCode !== null || v.timedRequests === '0' || typeof v.meanResponseTimeMs !== 'string' ||
    !/^(0|[1-9][0-9]{0,37})(\.[0-9]{1,3})?$/.test(v.meanResponseTimeMs)) return false;
  const [whole, fraction = ''] = v.meanResponseTimeMs.split('.'), samples = BigInt(v.timedRequests!);
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0')) === (BigInt(v.totalResponseTimeMs!) * 1000n + samples / 2n) / samples;
}
export function validUsageRange(range: UsageRange) {
  const parse = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
  try {
    return parse(range.startDate) && parse(range.endDate) && range.endDate >= range.startDate &&
      (Date.parse(range.endDate) - Date.parse(range.startDate)) / 86_400_000 <= 30;
  } catch { return false; }
}
/** One response carries the reference total and its days; wrong filters/scope discard both. */
export async function getUsageOverview(range: UsageRange) {
  if (!validUsageRange(range)) throw new EnterpriseError('请选择最多 31 天的有效日期范围', 'INVALID_USAGE_RANGE', 400);
  const v = await enterpriseRequest<UsageOverview>({ url: '/enterprise/ai/overview', method: 'get', params: range,
    headers });
  const conflict = () => new EnterpriseError('统计响应与当前范围不符，已隐藏', 'USAGE_RESPONSE_CONFLICT', 409);
  const ref = v?.nativeReference;
  if (v?.contractVersion !== 'LITELLM_NATIVE_V1' || v.scope?.subjectType !== 'ENTERPRISE' || v.scope.subjectId !== '1' ||
    !integer(v.scope.organizationVersion) || !uuid(v.snapshotId) || v.range?.startDate !== range.startDate || v.range.endDate !== range.endDate ||
    v.timezone !== 'Asia/Shanghai' || !Number.isFinite(Date.parse(v.asOf)) || v.source !== 'LITELLM_ORGANIZATION_DAILY_AGGREGATED' ||
    v.logicalUsageState !== 'NOT_INTEGRATED' || v.shanghaiTrendState !== 'UNAVAILABLE' || v.watermark !== null ||
    !ref || !['OBSERVED', 'UNKNOWN'].includes(ref.state) || ref.dayBoundary !== 'UNVERIFIED' || !['CNY', 'UNVERIFIED'].includes(ref.currencyEvidence) ||
    ref.usagePresence !== 'UNVERIFIED' || ref.callKindCoverage !== 'ALL_NATIVE_RECORDED_KINDS' || !Array.isArray(ref.days) ||
    v.coverage?.completeness !== 'UNCONFIRMED' || v.coverage.historicalDepartmentScope !== 'NOT_SUPPORTED' || v.coverage.observedDays !== ref.days.length ||
    !Array.isArray(v.reasonCodes)) throw conflict();
  if (ref.currencyEvidence === 'CNY'
    ? ref.state !== 'OBSERVED' || !validNativeAmount(v.nativeCnyCost) || v.nativeCnyCost !== ref.totals?.rawSpend
    : v.nativeCnyCost !== null) throw conflict();
  if (ref.state === 'UNKNOWN') {
    if (ref.totals !== null || ref.days.length || ref.observedAt !== null || v.evidenceStatus !== 'UNKNOWN' || v.coverage.diagnosticIsolation !== 'UNVERIFIED') throw conflict();
  } else {
    const isolationUnverified = v.reasonCodes.includes('DIAGNOSTIC_ISOLATION_UNVERIFIED');
    const expectedIsolation = isolationUnverified ? 'UNVERIFIED' : 'SEPARATE_ORGANIZATION_FILTERED';
    if (!counters(ref.totals) || !ref.observedAt || v.evidenceStatus !== 'PARTIAL' || v.coverage.diagnosticIsolation !== expectedIsolation ||
      v.reasonCodes.includes('DIAGNOSTIC_ORGANIZATION_CONFLICT') || ref.days.length > 31 ||
      new Set(ref.days.map(d => d.nativeDate)).size !== ref.days.length || ref.days.some(d =>
        !validUsageRange({ startDate: d.nativeDate, endDate: d.nativeDate }) || d.nativeDate < range.startDate || d.nativeDate > range.endDate || !counters(d.counters) || !timing(d.timing, d.counters))) throw conflict();
    for (const field of ['nativeCalls', 'successfulCalls', 'failedCalls', 'inputTokens', 'outputTokens', 'totalTokens'] as const) {
      if (ref.days.reduce((sum, day) => sum + BigInt(day.counters[field]), 0n).toString() !== ref.totals![field]) throw conflict();
    }
  }
  if (!timing(ref.timing, ref.totals) || !validUsageBreakdowns(ref)) throw conflict();
  if (ref.timing.state === 'UNKNOWN') {
    if (ref.days.some(d => d.timing.state !== 'UNKNOWN' || d.timing.reasonCode !== ref.timing.reasonCode)) throw conflict();
  } else {
    if (ref.state === 'UNKNOWN' || ref.days.some(d => d.timing.state === 'UNKNOWN')) throw conflict();
    for (const field of ['totalResponseTimeMs', 'timedRequests'] as const)
      if (ref.days.reduce((sum, day) => sum + BigInt(day.timing[field]!), 0n).toString() !== ref.timing[field]) throw conflict();
  }
  const proof = v.exportSnapshot;
  if (!proof || !['AVAILABLE', 'UNAVAILABLE'].includes(proof.state)) throw conflict();
  if (proof.state === 'UNAVAILABLE') {
    if (proof.expiresAt !== null || proof.stamp !== null || !proof.reasonCode) throw conflict();
  } else if (!proof.stamp || !/^[0-9a-f]{64}$/.test(proof.stamp.hash) || !/^[A-Za-z0-9._-]{1,64}$/.test(proof.stamp.keyId) ||
    proof.stamp.algorithm !== 'HMAC_SHA256' || proof.stamp.canonicalVersion !== 'COMMAND_JSON_V1' || proof.reasonCode !== null ||
    !proof.expiresAt || !Number.isFinite(Date.parse(proof.expiresAt)) || Date.parse(proof.expiresAt) <= Date.parse(v.asOf) ||
    Date.parse(proof.expiresAt) > Date.parse(v.asOf) + 86_400_000) throw conflict();
  return v;
}

function checkedExport(value: UsageExport, snapshot: UsageOverview) {
  if (value?.contractVersion !== 'LITELLM_NATIVE_V1' || value.state !== 'READY' || !uuid(value.id) || value.id !== snapshot.snapshotId ||
    value.snapshotId !== snapshot.snapshotId || value.rowCount !== 1 + snapshot.nativeReference.days.length || value.rowCount > 10000 ||
    value.filename !== `usage-${value.id}.csv` || Date.parse(value.sourceAsOf) !== Date.parse(snapshot.asOf) || !/^[0-9a-f]{64}$/.test(value.sha256) ||
    !Number.isFinite(Date.parse(value.expiresAt)) || Date.parse(value.expiresAt) !== Date.parse(snapshot.exportSnapshot.expiresAt ?? '') ||
    Date.parse(value.expiresAt) <= Date.now()) throw new EnterpriseError('导出与当前查询快照不符或已过期，请刷新统计', 'USAGE_EXPORT_CONFLICT', 409);
  return value;
}
export async function getUsageExport(snapshot: UsageOverview) {
  return checkedExport(await enterpriseRequest<UsageExport>({ url: `/enterprise/ai/usage/exports/${encodeURIComponent(snapshot.snapshotId)}`, method: 'get', headers }), snapshot);
}
export async function downloadUsageExport(file: UsageExport) {
  const blob = await enterpriseRequest<Blob>({ url: `/enterprise/ai/usage/exports/${encodeURIComponent(file.id)}/download`, method: 'get', headers, responseType: 'blob' });
  if (!(blob instanceof Blob) || !blob.type.toLowerCase().startsWith('text/csv') || blob.size < 1 || blob.size > 4 * 1024 * 1024)
    throw new EnterpriseError('导出文件无法核对，请重新查询原导出', 'USAGE_EXPORT_FILE_INVALID', 409);
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map(v => v.toString(16).padStart(2, '0')).join('');
  if (digest !== file.sha256) throw new EnterpriseError('导出文件无法核对，请重新查询原导出', 'USAGE_EXPORT_FILE_INVALID', 409);
  return blob;
}
