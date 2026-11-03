import type { UsageCacheTokens, UsageCounters, UsageOverview } from './usageTypes.js';

const fields = ['nativeCalls', 'successfulCalls', 'failedCalls', 'inputTokens', 'outputTokens', 'totalTokens'] as const;
const integer = (v: unknown): v is string => typeof v === 'string' && /^(0|[1-9][0-9]{0,37})$/.test(v);
const counters = (v: UsageCounters) => !!v && fields.every(field => integer(v[field])) && typeof v.rawSpend === 'string' && /^\d{1,56}(\.\d{1,18})?$/.test(v.rawSpend);
const amountUnits = (value: string) => { const [whole, fraction = ''] = value.split('.'); return BigInt(whole + fraction.padEnd(18, '0')); };
function cache(v: UsageCacheTokens) {
  return !!v && (v.state === 'UNKNOWN'
    ? v.readInputTokens === null && v.creationInputTokens === null && v.reasonCode === 'NATIVE_CACHE_TOKENS_UNAVAILABLE'
    : v.state === 'OBSERVED' && integer(v.readInputTokens) && integer(v.creationInputTokens) && v.reasonCode === null);
}
function cacheSum(total: UsageCacheTokens, days: { cacheTokens: UsageCacheTokens }[]) {
  if (!cache(total) || days.some(day => !cache(day.cacheTokens))) return false;
  if (total.state === 'UNKNOWN') return true;
  return days.every(day => day.cacheTokens.state === 'OBSERVED') && (['readInputTokens', 'creationInputTokens'] as const)
    .every(field => days.reduce((sum, day) => sum + BigInt(day.cacheTokens[field]!), 0n).toString() === total[field]);
}

/** Additional aggregate fields share the enterprise/date observation; no native IDs or key metadata are accepted. */
export function validUsageBreakdowns(ref: UsageOverview['nativeReference']) {
  if (!cacheSum(ref.cacheTokens, ref.days) || !Array.isArray(ref.groupings) || ref.groupings.length !== 3 ||
    new Set(ref.groupings.map(group => group.dimension)).size !== 3) return false;
  for (const grouping of ref.groupings) {
    if (!['MODEL', 'MODEL_GROUP', 'PROVIDER'].includes(grouping.dimension) || !Array.isArray(grouping.groups) || grouping.groups.length > 2000) return false;
    if (grouping.state === 'UNKNOWN') {
      if (grouping.groups.length || grouping.reasonCode !== 'NATIVE_GROUPING_UNAVAILABLE') return false;
      continue;
    }
    if (ref.state !== 'OBSERVED' || grouping.state !== 'OBSERVED' || grouping.reasonCode !== null ||
      new Set(grouping.groups.map(group => group.value)).size !== grouping.groups.length) return false;
    let entries = 0;
    const daily = new Map(ref.days.map(day => [day.nativeDate, fields.map(() => 0n)]));
    for (const group of grouping.groups) {
      if (typeof group.value !== 'string' || group.value.length > 256 || !/^[A-Za-z0-9._:/-]+$/.test(group.value) ||
        /sk-|[0-9a-f]{64}/i.test(group.value) || !counters(group.totals) || !Array.isArray(group.days) || !group.days.length ||
        new Set(group.days.map(day => day.nativeDate)).size !== group.days.length || !cacheSum(group.cacheTokens, group.days)) return false;
      for (const day of group.days) {
        if (++entries > 2000 || !daily.has(day.nativeDate) || !counters(day.counters)) return false;
        fields.forEach((field, index) => { daily.get(day.nativeDate)![index] += BigInt(day.counters[field]); });
      }
      if (fields.some(field => group.days.reduce((sum, day) => sum + BigInt(day.counters[field]), 0n).toString() !== group.totals[field])) return false;
      if (group.days.reduce((sum, day) => sum + amountUnits(day.counters.rawSpend), 0n) !== amountUnits(group.totals.rawSpend)) return false;
    }
    for (const day of ref.days) if (fields.some((field, index) => daily.get(day.nativeDate)![index] > BigInt(day.counters[field]))) return false;
  }
  return ref.state !== 'UNKNOWN' || ref.cacheTokens.state === 'UNKNOWN';
}
