import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { ExecutionLimitsView } from '../../src/api/enterprise/governanceTypes.js';
const compile = (path: string) =>
  ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
const helpers = {} as {
  availableExecutionLimits(view: ExecutionLimitsView | undefined, now: number): ExecutionLimitsView | undefined;
};
runInNewContext(compile('../../src/pages/admin/governance/executionLimits.ts'), { exports: helpers });
const now = Date.parse('2026-10-17T00:00:00Z');
function fixture(): ExecutionLimitsView {
  return {
    state: 'AVAILABLE',
    revision: '9007199254740993',
    digest: 'a'.repeat(64),
    validUntil: '2026-10-17T00:01:00Z',
    measurement: {
      evidenceRef: 'fixture',
      evidenceSha256: 'b'.repeat(64),
      measuredAt: '2026-10-16T00:00:00Z',
      environmentRef: 'test',
      workloadRef: 'test'
    },
    actions: ['FILE_READ'],
    ranges: Object.fromEntries(
      [
        'totalToolCalls',
        'concurrentToolCalls',
        'activeSeconds',
        'consecutiveTechnicalFailures',
        'cooldownSeconds',
        'probeConcurrency'
      ].map(key => [key, { min: 1, max: 1000 }])
    ),
    blockedReasons: []
  };
}
test('只有当前完整实测范围可以用于输入约束，版本保持文本', () => {
  const source = fixture();
  expect(helpers.availableExecutionLimits(source, now)).toBe(source);
  expect(source.revision).toBe('9007199254740993');
  for (const patch of [
    { state: 'EXPIRED' },
    { revision: '0' },
    { digest: 'bad' },
    { validUntil: 'invalid' },
    { validUntil: '2026-10-17T00:00:00Z' },
    { measurement: null },
    { actions: [] },
    { blockedReasons: ['MISSING'] }
  ])
    expect(helpers.availableExecutionLimits({ ...source, ...patch } as ExecutionLimitsView, now)).toBeUndefined();
  expect(helpers.availableExecutionLimits(undefined, now)).toBeUndefined();
  expect(helpers.availableExecutionLimits(source, NaN)).toBeUndefined();
});
test('缺项、额外范围、无限数、零、倒置及非安全整数不能保留为有效范围', () => {
  const source = fixture();
  for (const range of [
    { min: 0, max: 10 },
    { min: 5, max: 4 },
    { min: 1, max: Infinity },
    { min: 1, max: Number.MAX_SAFE_INTEGER + 1 },
    { min: 1.5, max: 10 }
  ])
    expect(
      helpers.availableExecutionLimits({ ...source, ranges: { ...source.ranges, activeSeconds: range } }, now)
    ).toBeUndefined();
  const missing = { ...source.ranges };
  delete missing.activeSeconds;
  expect(helpers.availableExecutionLimits({ ...source, ranges: missing }, now)).toBeUndefined();
  expect(
    helpers.availableExecutionLimits(
      { ...source, ranges: { ...source.ranges, unknown: { min: 1, max: 2 } } } as ExecutionLimitsView,
      now
    )
  ).toBeUndefined();
});
test('D06 API 仅发固定只读请求，不携带调用方资格或路径', async () => {
  const sent: unknown[] = [];
  const api = {} as { getGovernanceExecutionLimits(): Promise<unknown> };
  runInNewContext(compile('../../src/api/enterprise/governance.ts'), {
    exports: api,
    require: () => ({
      enterpriseRequest: async (request: unknown) => {
        sent.push(request);
      }
    })
  });
  await api.getGovernanceExecutionLimits();
  expect(sent).toEqual([{ url: '/enterprise/ai/governance/execution-limits', method: 'get', params: undefined }]);
});

test('测量引用与摘要缺损不能渲染成已验证的范围', () => {
  const source = fixture();
  for (const patch of [
    { evidenceRef: '*' },
    { evidenceSha256: 'bad' },
    { measuredAt: 'invalid' },
    { measuredAt: '2026-10-18T00:00:00Z' },
    { environmentRef: '/private/environment' },
    { workloadRef: '' }
  ])
    expect(
      helpers.availableExecutionLimits({ ...source, measurement: { ...source.measurement!, ...patch } }, now)
    ).toBeUndefined();
});
