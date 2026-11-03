import { nativeAmountModule } from './nativeAmountModule.js';
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { UsageCounters, UsageOverview, UsageGroup, UsageRange } from '../../src/api/enterprise/usageTypes.js';

const source = ts.transpileModule(readFileSync(new URL('../../src/pages/admin/ai-overview/usageMetrics.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText;
type Metric = { text: string | null; reason: 'SOURCE_UNAVAILABLE' | 'NO_CALLS' | 'REQUEST_COUNT_CONFLICT' | null };
const metrics = {} as {
  usageMetrics(value: UsageCounters | null): { successRate: Metric; rawMeanCost: Metric };
  metricText(value: Metric): string;
  rankUsageGroups(groups: UsageGroup[], field: 'nativeCalls' | 'totalTokens' | 'rawSpend'): UsageGroup[];
  usageTrend(range: UsageRange, days: UsageOverview['nativeReference']['days'], kind: 'calls' | 'tokens' | 'spend' | 'timing'):
    { dates: string[]; series: { name: string; values: (string | null)[] }[]; unit: string };
};
runInNewContext(source, { exports: metrics, require: () => nativeAmountModule });
const counters = (patch: Partial<UsageCounters> = {}): UsageCounters => ({
  nativeCalls: '3', successfulCalls: '2', failedCalls: '1', inputTokens: '100', outputTokens: '20', totalTokens: '120', rawSpend: '0.125', ...patch
});

test('同范围成功率和平均原始金额分别按原生次数计算，不按天均值再平均', () => {
  expect(metrics.usageMetrics(counters())).toEqual({ successRate: { text: '66.67%', reason: null }, rawMeanCost: { text: '0.04166667', reason: null } });
  expect(metrics.metricText(metrics.usageMetrics(counters()).successRate)).toBe('66.67%');
  expect(metrics.usageMetrics(counters({ nativeCalls: '10', successfulCalls: '8', failedCalls: '2', rawSpend: '0.75' }))).toEqual({
    successRate: { text: '80%', reason: null }, rawMeanCost: { text: '0.075', reason: null }
  });
});

test('已知零、零分母、计数不一致及来源缺失保持不同状态', () => {
  expect(metrics.usageMetrics(counters({ successfulCalls: '0', failedCalls: '3', rawSpend: '0' }))).toEqual({ successRate: { text: '0%', reason: null }, rawMeanCost: { text: '0', reason: null } });
  const zero = metrics.usageMetrics(counters({ nativeCalls: '0', successfulCalls: '0', failedCalls: '0', rawSpend: '0' }));
  expect(metrics.metricText(zero.successRate)).toBe('不适用（记录次数为零）');
  expect(metrics.metricText(zero.rawMeanCost)).toBe('不适用（记录次数为零）');
  expect(metrics.metricText(metrics.usageMetrics(null).successRate)).toBe('未知');
  const conflict = metrics.usageMetrics(counters({ successfulCalls: '3' }));
  expect(metrics.metricText(conflict.successRate)).toBe('未知（请求计数不一致）');
  expect(conflict.rawMeanCost.text).toBe('0.04166667');
  expect(metrics.usageMetrics(counters({ nativeCalls: '0' })).successRate.reason).toBe('REQUEST_COUNT_CONFLICT');
});

test('超出浮点安全整数的次数和金额保持十进制精度，微小正数不显示成零', () => {
  expect(metrics.usageMetrics(counters({ nativeCalls: '9007199254740993', successfulCalls: '9007199254740992', failedCalls: '1', rawSpend: '9007199254740993.009007199254740993' })).rawMeanCost.text).toBe('1');
  expect(metrics.usageMetrics(counters({ nativeCalls: '1', successfulCalls: '1', failedCalls: '0', rawSpend: '9007199254740993.000001' })).rawMeanCost.text).toBe('9007199254740993.000001');
  expect(metrics.usageMetrics(counters({ rawSpend: '0.000000000000000001' })).rawMeanCost.text).toBe('<0.00000001');
  expect(metrics.usageMetrics(counters({ nativeCalls: '1000000', successfulCalls: '1', failedCalls: '999999' })).successRate.text).toBe('<0.01%');
  expect(metrics.usageMetrics(counters({ nativeCalls: '2', successfulCalls: '2', failedCalls: '0', rawSpend: '0.000001' })).rawMeanCost.text).toBe('0.0000005');
});

const day = (nativeDate: string, mean: string | null = '7'): UsageOverview['nativeReference']['days'][number] => ({
  nativeDate, counters: counters({ totalTokens: '9007199254740993', rawSpend: '0.000000000000000001' }),
  cacheTokens: { state: 'UNKNOWN', readInputTokens: null, creationInputTokens: null, reasonCode: 'NATIVE_CACHE_TOKENS_UNAVAILABLE' },
  timing: mean === null
    ? { state: 'NO_SAMPLES', sampleScope: 'SUCCESSFUL_NON_INTERNAL_RECORDED_CALLS', totalResponseTimeMs: '0', timedRequests: '0', meanResponseTimeMs: null, reasonCode: 'NO_TIMED_SAMPLES' }
    : { state: 'OBSERVED', sampleScope: 'SUCCESSFUL_NON_INTERNAL_RECORDED_CALLS', totalResponseTimeMs: '14', timedRequests: '2', meanResponseTimeMs: mean, reasonCode: null }
});

for (const kind of ['calls', 'tokens', 'spend', 'timing'] as const) {
  test(`${kind} 跨月日期顺序固定，缺失日留空，使用原始日记录且不改写来源`, () => {
    const days = [day('2026-11-01'), day('2026-10-30')];
    const before = JSON.stringify(days);
    const value = metrics.usageTrend({ startDate: '2026-10-30', endDate: '2026-11-01' }, days, kind);
    expect(Array.from(value.dates)).toEqual(['2026-10-30', '2026-10-31', '2026-11-01']);
    expect(value.series.every(series => series.values[1] === null)).toBe(true);
    expect(JSON.stringify(days)).toBe(before);
    const expected = { calls: '3', tokens: '9007199254740993', spend: '0.000000000000000001', timing: '7' }[kind];
    expect(value.series[kind === 'tokens' ? 2 : 0].values[0]).toBe(expected);
  });
}

test('无计时样本和缺失日都是耗时空点，有效零毫秒保留为零', () => {
  const value = metrics.usageTrend({ startDate: '2026-10-30', endDate: '2026-11-01' }, [day('2026-10-30', null), day('2026-11-01', '0')], 'timing');
  expect(Array.from(value.series[0].values)).toEqual([null, null, '0']);
  expect(metrics.usageTrend({ startDate: '2026-11-01', endDate: '2026-11-01' }, [], 'spend').series[0].values[0]).toBeNull();
});

test('分组按精确大整数或微小金额排行，保留原顺序并稳定处理同值', () => {
  const group = (value: string, calls: string, spend: string) => ({ value, totals: counters({ nativeCalls: calls, rawSpend: spend }),
    cacheTokens: { state: 'UNKNOWN' as const, readInputTokens: null, creationInputTokens: null, reasonCode: 'NATIVE_CACHE_TOKENS_UNAVAILABLE' as const }, days: [] });
  const groups = [group('b', '9007199254740992', '0.000000000000000001'), group('c', '9007199254740993', '0.000000000000000002'), group('a', '9007199254740992', '0')];
  const before = JSON.stringify(groups);
  expect(Array.from(metrics.rankUsageGroups(groups, 'nativeCalls'), group => group.value)).toEqual(['c', 'a', 'b']);
  expect(Array.from(metrics.rankUsageGroups(groups, 'rawSpend'), group => group.value)).toEqual(['c', 'b', 'a']);
  expect(JSON.stringify(groups)).toBe(before);
});

test('超过18位的小数按原值排名，即使最终展示相同也不按展示值排序', () => {
  const groups = ['0.0000000000000000000019', '0.000000000000000000002'].map((rawSpend, i) => ({
    value: String(i), totals: counters({ rawSpend }), days: [],
    cacheTokens: { state: 'UNKNOWN' as const, readInputTokens: null, creationInputTokens: null, reasonCode: 'NATIVE_CACHE_TOKENS_UNAVAILABLE' as const }
  }));
  expect(Array.from(metrics.rankUsageGroups(groups, 'rawSpend'), group => group.value)).toEqual(['1', '0']);
});
