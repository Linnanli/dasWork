import type { UsageCounters, UsageGroup, UsageOverview, UsageRange } from '../../../api/enterprise/usageTypes.js';

/** Rank exact decimal strings before converting chart geometry to Number. */
export function rankUsageGroups(groups: UsageGroup[], field: 'nativeCalls' | 'totalTokens' | 'rawSpend') {
  const units = (value: string) => { const [whole, fraction = ''] = value.split('.'); return BigInt(whole + fraction.padEnd(18, '0')); };
  return [...groups].sort((left, right) => {
    const a = units(left.totals[field]), b = units(right.totals[field]);
    return a === b ? (left.value < right.value ? -1 : left.value > right.value ? 1 : 0) : a > b ? -1 : 1;
  });
}

type Metric = { text: string | null; reason: 'SOURCE_UNAVAILABLE' | 'NO_CALLS' | 'REQUEST_COUNT_CONFLICT' | null };

/** Decimal arithmetic stays exact until the final, explicitly rounded display. */
function ratio(numerator: bigint, denominator: bigint, places: number) {
  const scale = 10n ** BigInt(places);
  const rounded = (numerator * scale + denominator / 2n) / denominator;
  if (numerator > 0n && rounded === 0n) return '<0.' + '0'.repeat(places - 1) + '1';
  const fraction = (rounded % scale).toString().padStart(places, '0').replace(/0+$/, '');
  return (rounded / scale).toString() + (fraction ? '.' + fraction : '');
}

export function usageMetrics(counters: UsageCounters | null | undefined): { successRate: Metric; rawMeanCost: Metric } {
  const missing: Metric = { text: null, reason: 'SOURCE_UNAVAILABLE' };
  if (!counters) return { successRate: missing, rawMeanCost: missing };
  const calls = BigInt(counters.nativeCalls);
  const successful = BigInt(counters.successfulCalls), failed = BigInt(counters.failedCalls);
  const countConflict = successful + failed !== calls;
  const noCalls: Metric = { text: null, reason: 'NO_CALLS' };
  const conflict: Metric = { text: null, reason: 'REQUEST_COUNT_CONFLICT' };
  if (calls === 0n) return { successRate: countConflict ? conflict : noCalls, rawMeanCost: noCalls };
  const [whole, fraction = ''] = counters.rawSpend.split('.');
  const amount = BigInt(whole + fraction), unit = 10n ** BigInt(fraction.length);
  return {
    successRate: countConflict ? conflict : { text: ratio(successful * 100n, calls, 2) + '%', reason: null },
    rawMeanCost: { text: ratio(amount, unit * calls, 6), reason: null }
  };
}

export function metricText(value: Metric) {
  return value.text ?? (value.reason === 'NO_CALLS' ? '不适用（记录次数为零）' : value.reason === 'REQUEST_COUNT_CONFLICT' ? '未知（请求计数不一致）' : '未知');
}

export type UsageTrendKind = 'calls' | 'tokens' | 'spend' | 'timing';
type Day = UsageOverview['nativeReference']['days'][number];
type Series = { name: string; values: (string | null)[] };

/** Missing native dates remain null. The source observation and its date labels are never rebucketed. */
export function usageTrend(range: UsageRange, days: Day[], kind: UsageTrendKind): { dates: string[]; series: Series[]; unit: string } {
  const dates: string[] = [];
  for (let day = Date.parse(range.startDate), end = Date.parse(range.endDate); day <= end; day += 86_400_000)
    dates.push(new Date(day).toISOString().slice(0, 10));
  const byDate = new Map(days.map(day => [day.nativeDate, day]));
  const series = (name: string, read: (day: Day) => string | null): Series => ({ name, values: dates.map(date => {
    const day = byDate.get(date);
    return day ? read(day) : null;
  }) });
  if (kind === 'calls') return { dates, unit: '原生记录次数', series: [series('原生次数', d => d.counters.nativeCalls), series('原生成功', d => d.counters.successfulCalls), series('原生失败', d => d.counters.failedCalls)] };
  if (kind === 'tokens') return { dates, unit: '上报 token', series: [series('输入 token', d => d.counters.inputTokens), series('输出 token', d => d.counters.outputTokens), series('总 token', d => d.counters.totalTokens)] };
  if (kind === 'spend') return { dates, unit: '原始金额（币种未核验）', series: [series('原生金额（币种未核验）', d => d.counters.rawSpend)] };
  return { dates, unit: '样本平均耗时（毫秒）', series: [series('样本平均耗时（毫秒）', d => d.timing.state === 'OBSERVED' ? d.timing.meanResponseTimeMs : null)] };
}
