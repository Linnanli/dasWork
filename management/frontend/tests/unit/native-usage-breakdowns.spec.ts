import { nativeAmountModule } from './nativeAmountModule.js';
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { UsageOverview } from '../../src/api/enterprise/usageTypes.js';

const exports = {} as { validUsageBreakdowns(ref: UsageOverview['nativeReference']): boolean };
runInNewContext(ts.transpileModule(readFileSync(new URL('../../src/api/enterprise/usageBreakdowns.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText, { exports, require: () => nativeAmountModule });
function reference(): UsageOverview['nativeReference'] {
  const counters = { nativeCalls: '3', successfulCalls: '2', failedCalls: '1', inputTokens: '9007199254740993', outputTokens: '2', totalTokens: '9007199254740995', rawSpend: '0.000000000000000001' };
  const cache = { state: 'OBSERVED' as const, readInputTokens: '7', creationInputTokens: '0', reasonCode: null };
  const day = { nativeDate: '2026-10-22', counters, cacheTokens: cache, timing: { state: 'NO_SAMPLES' as const, sampleScope: 'SUCCESSFUL_NON_INTERNAL_RECORDED_CALLS' as const,
    totalResponseTimeMs: '0', timedRequests: '0', meanResponseTimeMs: null, reasonCode: 'NO_TIMED_SAMPLES' as const } };
  return { state: 'OBSERVED', dayBoundary: 'UNVERIFIED', currencyEvidence: 'UNVERIFIED', usagePresence: 'UNVERIFIED', callKindCoverage: 'ALL_NATIVE_RECORDED_KINDS',
    totals: counters, days: [day], timing: day.timing, observedAt: '2026-10-22T00:00:00Z', cacheTokens: cache,
    groupings: (['MODEL', 'MODEL_GROUP', 'PROVIDER'] as const).map(dimension => ({ dimension, state: 'OBSERVED', reasonCode: null,
      groups: [{ value: 'native-a', totals: { ...counters }, cacheTokens: { ...cache }, days: [structuredClone(day)] }] })) };
}
test('同范围大整数和缓存子项保持精确，原生空分组不推算为零桶', () => {
  const value = reference();expect(exports.validUsageBreakdowns(value)).toBe(true);
  value.groupings[0].groups = [];expect(exports.validUsageBreakdowns(value)).toBe(true);
  expect(value.totals!.totalTokens).toBe('9007199254740995');
});
test('跨日、重复维度和分组、超出日总计及伪造秘密标签均拒绝', () => {
  for (const mutate of [
    (value: ReturnType<typeof reference>) => { value.groupings[0].groups[0].days[0].nativeDate = '2026-10-23'; },
    (value: ReturnType<typeof reference>) => { value.groupings[0].dimension = 'PROVIDER'; },
    (value: ReturnType<typeof reference>) => { value.groupings[0].groups.push(structuredClone(value.groupings[0].groups[0])); },
    (value: ReturnType<typeof reference>) => { value.groupings[0].groups[0].totals.nativeCalls = '4';value.groupings[0].groups[0].days[0].counters.nativeCalls = '4'; },
    (value: ReturnType<typeof reference>) => { value.groupings[0].groups[0].value = 'sk-sensitive'; },
    (value: ReturnType<typeof reference>) => { value.groupings[0].groups[0].totals.rawSpend = '0.125'; },
    (value: ReturnType<typeof reference>) => { value.groupings[0].groups[0].value = 'a'.repeat(64); }
  ]) { const value = reference();mutate(value);expect(exports.validUsageBreakdowns(value)).toBe(false); }
});
test('缓存缺失和已知零分开，不能用已知总计覆盖未知日记录', () => {
  const value = reference();value.days[0].cacheTokens = { state: 'UNKNOWN', readInputTokens: null, creationInputTokens: null, reasonCode: 'NATIVE_CACHE_TOKENS_UNAVAILABLE' };
  expect(exports.validUsageBreakdowns(value)).toBe(false);value.cacheTokens = value.days[0].cacheTokens;
  expect(exports.validUsageBreakdowns(value)).toBe(true);
  value.groupings[0] = { dimension: 'MODEL', state: 'UNKNOWN', reasonCode: 'NATIVE_GROUPING_UNAVAILABLE', groups: [] };
  expect(exports.validUsageBreakdowns(value)).toBe(true);
  value.groupings[0].groups = reference().groupings[0].groups;expect(exports.validUsageBreakdowns(value)).toBe(false);
});

test('超过18位的原生金额与不同尺度的 Java 分组合计保持原值', () => {
  const value = reference();
  for (const group of value.groupings) {
    group.groups[0].totals.rawSpend = '0.000060599999999999996';
    group.groups[0].days[0].counters.rawSpend = '0.0000605999999999999960';
  }
  expect(exports.validUsageBreakdowns(value)).toBe(true);
  value.groupings[0].groups[0].totals.rawSpend = '0.0000606';
  expect(exports.validUsageBreakdowns(value)).toBe(false);
});
