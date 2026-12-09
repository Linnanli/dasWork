import { nativeAmountModule } from './nativeAmountModule.js';
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { NativeLogQuery, NativeLogView } from '../../src/api/enterprise/nativeLogTypes.js';

const compile = (p: string) => ts.transpileModule(readFileSync(new URL(p, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText;
class PublicError extends Error { constructor(message: string, readonly code: string, readonly status: number) { super(message); } }
const query: NativeLogQuery = { startDate: '2026-10-22', endDate: '2026-10-22', employeeId: null, departmentId: null, modelId: null, status: null, requestId: null, page: 1, pageSize: 20 };
const fixture = () => ({ contractVersion: 'LITELLM_NATIVE_LOGS_V1', query: { ...query }, total: 1, totalPages: 1,
  source: 'LITELLM_SPEND_LOGS_V2', timezone: 'Asia/Shanghai', completeness: 'UNCONFIRMED', currencyEvidence: 'UNVERIFIED', observedAt: '2026-11-01T00:00:00Z', reasonCodes: [],
  rows: [{ nativeRequestId: 'request-a', nativeCallId: 'call-a', model: 'model-a', status: 'success', errorCategory: null,
    startedAt: '2026-10-21T16:00:00.001Z', endedAt: '2026-10-21T16:00:01Z', durationMs: '999', inputTokens: '9007199254740993', outputTokens: '2', totalTokens: '9007199254740995', rawAmount: '0.000000001', currencyEvidence: 'UNVERIFIED', ttftState: 'STREAMING_MODE_UNVERIFIED' }] });
function load(reply: unknown) {
  const requests: object[] = [], shared = {}, exports = {} as { getNativeLogs(q: NativeLogQuery): Promise<NativeLogView> };
  const request = { EnterpriseError: PublicError, enterpriseRequest: async (config: object) => { requests.push(config);return reply; } };
  runInNewContext(compile('../../src/api/enterprise/usage.ts'), { exports: shared, require: (id: string) => id.endsWith('/nativeAmount') ? nativeAmountModule : request });
  const deployments = {};
  runInNewContext(compile('../../src/api/enterprise/logDeployments.ts'), { exports: deployments, require: () => nativeAmountModule });
  runInNewContext(compile('../../src/api/enterprise/nativeLogs.ts'), { exports, require: (id: string) => id.endsWith('/nativeAmount') ? nativeAmountModule : id === './usage' ? shared : id === './logDeployments' ? deployments : request });
  return { ...exports, requests };
}
async function refused(promise: Promise<unknown>, status: number) {
  const failure = await promise.then(() => undefined, error => error);
  expect(failure).toMatchObject({ status });
}
test('日志只发业务筛选，无 A09/Key 前置，保留大整数与未核验币种并剥离额外字段', async () => {
  const reply = { ...fixture(), api_key: 'private-canary', rows: fixture().rows.map(row => ({ ...row, metadata: { secret: 'private-canary' }, messages: 'private-canary', api_key: 'private-canary' })) };
  const api = load(reply), view = await api.getNativeLogs({ ...query, api_key: 'private-canary', taskId: 'old' } as NativeLogQuery);
  expect(api.requests).toEqual([{ url: '/enterprise/ai/native-logs', method: 'get', params: query, headers: { 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_LOGS_V1' } }]);
  expect(view.rows[0].inputTokens).toBe('9007199254740993');expect(view.rows[0].rawAmount).toBe('0.000000001');
  expect(JSON.stringify(view)).not.toContain('private-canary');expect(view.completeness).toBe('UNCONFIRMED');
});

test('原生 Responses 请求编号按原样发送和回读，调用号仍使用原有格式', async () => {
  const responseId = 'resp_' + 'A_-0'.repeat(85) + 'Yw==';
  const filter = { ...query, requestId: responseId };
  const reply = { ...fixture(), query: filter, rows: [{ ...fixture().rows[0], nativeRequestId: responseId }] };
  const api = load(reply);
  expect((await api.getNativeLogs(filter)).rows[0].nativeRequestId).toBe(responseId);
  expect(api.requests[0]).toMatchObject({ params: { requestId: responseId } });
  reply.rows[0].nativeCallId = responseId;
  await refused(load(reply).getNativeLogs(filter), 409);
  for (const requestId of [responseId + '\n', responseId + '=', 'resp_' + 'a'.repeat(2044)]) {
    await refused(load(reply).getNativeLogs({ ...filter, requestId }), 400);
  }
});

const metrics = () => ({ logRows: '1', successfulRows: '1', failedRows: '0', unrecognizedRows: '0',
  inputTokens: '9007199254740993', outputTokens: '2', totalTokens: '9007199254740995', rawAmount: '0.000000001' });
test('企业上海日汇总覆盖整次查询，冲突或旧响应只隐藏汇总', async () => {
  const range = { ...query, startDate: '2026-10-21', pageSize: 1 };
  const organizationDays = [{ shanghaiDate: '2026-10-21', metrics: { ...metrics(), inputTokens: null } },
    { shanghaiDate: '2026-10-22', metrics: { ...metrics(), rawAmount: '0.000060599999999999996' } }];
  const reply = { ...fixture(), query: range, total: 2, totalPages: 2, organizationDays };
  expect((await load(reply).getNativeLogs(range)).organizationDays).toEqual(organizationDays);
  for (const badDays of [undefined, [organizationDays[1]], [organizationDays[1], organizationDays[0]],
    [organizationDays[0], { ...organizationDays[1], metrics: { ...metrics(), successfulRows: '0', failedRows: '1' } }]]) {
    const view = await load({ ...reply, organizationDays: badDays }).getNativeLogs(range);
    expect(view.rows).toHaveLength(1);
    expect(view.organizationDays).toBeNull();
  }
  const employeeQuery = { ...range, employeeId: '2' };
  expect((await load({ ...reply, query: employeeQuery }).getNativeLogs(employeeQuery)).organizationDays).toBeNull();
});
function deploymentFixture() {
  return { ...fixture(), rows: fixture().rows.map(row => ({ ...row, deploymentId: 'deployment-a' })), deployments: {
    state: 'OBSERVED', dateBasis: 'LOG_START_TIME_ASIA_SHANGHAI', unassignedRows: '0', reasonCode: null,
    groups: [{ deploymentId: 'deployment-a', totals: metrics(), days: [{ shanghaiDate: '2026-10-22', metrics: metrics() }] }]
  } };
}
test('部署摘要保留精确小数与大整数，只传白名单，缺失增量字段不破坏旧 V1 日志', async () => {
  const reply = deploymentFixture();Object.assign(reply.deployments.groups[0], { api_key: 'private-canary' });Object.assign(reply.deployments.groups[0].totals, { secret: 'private-canary' });
  const view = await load(reply).getNativeLogs(query);expect(view.deployments.state).toBe('OBSERVED');expect(view.deployments.groups[0].totals.inputTokens).toBe('9007199254740993');
  expect(view.deployments.groups[0].days[0].shanghaiDate).toBe('2026-10-22');expect(JSON.stringify(view)).not.toContain('private-canary');
  const old = await load(fixture()).getNativeLogs(query);expect(old.rows).toHaveLength(1);expect(old.rows[0].deploymentId).toBeNull();expect(old.deployments.state).toBe('UNAVAILABLE');
});
test('部署日期、总计、数量、可见行及未知值不一致只隐藏分组，仍可查看日志', async () => {
  const bad = [
    (v: ReturnType<typeof deploymentFixture>) => { v.deployments.groups[0].days[0].shanghaiDate = '2026-10-21'; },
    (v: ReturnType<typeof deploymentFixture>) => { v.deployments.groups[0].days[0].metrics.rawAmount = '0.2'; },
    (v: ReturnType<typeof deploymentFixture>) => { v.deployments.unassignedRows = '1'; },
    (v: ReturnType<typeof deploymentFixture>) => { v.deployments.groups[0].deploymentId = 'sk-private-canary'; },
    (v: ReturnType<typeof deploymentFixture>) => { v.deployments.groups[0].totals.inputTokens = null as unknown as string; },
    (v: ReturnType<typeof deploymentFixture>) => { v.deployments.groups[0].days[0].metrics.successfulRows = '0'; },
    (v: ReturnType<typeof deploymentFixture>) => { v.rows[0].deploymentId = 'different-deployment'; }
  ];
  for (const edit of bad) { const reply = deploymentFixture();edit(reply);const view = await load(reply).getNativeLogs(query);expect(view.rows).toHaveLength(1);expect(view.deployments.state).toBe('UNAVAILABLE');expect(view.deployments.groups).toHaveLength(0); }
  const unsafe = deploymentFixture();unsafe.rows[0].deploymentId = 'sk-private-canary';await refused(load(unsafe).getNativeLogs(query), 409);
});
test('部署跨日合计使用精确十进制且缺失只影响对应字段，容量失败不截断', async () => {
  const reply = deploymentFixture();reply.query.startDate = '2026-10-21';reply.total = 2;
  const group = reply.deployments.groups[0];group.days.unshift({ shanghaiDate: '2026-10-21', metrics: metrics() });
  group.days[0].metrics.inputTokens = null as unknown as string;
  group.totals = { ...metrics(), logRows: '2', successfulRows: '2', inputTokens: null as unknown as string, outputTokens: '4', totalTokens: '18014398509481990', rawAmount: '0.000000002' };
  const nextQuery = { ...query, startDate: '2026-10-21', pageSize: 1 };reply.query.pageSize = 1;reply.totalPages = 2;
  const view = await load(reply).getNativeLogs(nextQuery);expect(view.deployments.state).toBe('OBSERVED');expect(view.deployments.groups[0].totals.inputTokens).toBeNull();
  const cap = { ...fixture(), deployments: { state: 'UNAVAILABLE', dateBasis: 'LOG_START_TIME_ASIA_SHANGHAI', unassignedRows: null, groups: [], reasonCode: 'NATIVE_LOG_DEPLOYMENT_CAPACITY' } };
  expect((await load(cap).getNativeLogs(query)).deployments.reasonCode).toBe('NATIVE_LOG_DEPLOYMENT_CAPACITY');
});
test('不合法业务编号、Key/hash 搜索及日期分页在发送前拒绝', async () => {
  for (const bad of [{ employeeId: '0' }, { departmentId: '9223372036854775808' }, { modelId: '1.5' }, { requestId: 'a'.repeat(64) }, { requestId: 'sk-private-key' }, { pageSize: 51 }, { startDate: '2026-09-01' }]) {
    const api = load(fixture());await refused(api.getNativeLogs({ ...query, ...bad }), 400);expect(api.requests).toEqual([]);
  }
});
test('错误筛选/日期/状态、重复行或分页及数值不符全部拒绝，未知不填零', async () => {
  const cases = [
    () => ({ ...fixture(), query: { ...query, page: 2 } }),
    () => ({ ...fixture(), totalPages: 2 }),
    () => ({ ...fixture(), rows: [{ ...fixture().rows[0], startedAt: '2026-10-21T15:59:59Z' }] }),
    () => ({ ...fixture(), rows: [{ ...fixture().rows[0], nativeRequestId: 'a'.repeat(64) }] }),
    () => ({ ...fixture(), rows: [{ ...fixture().rows[0], currencyEvidence: 'CNY' }] }),
    () => ({ ...fixture(), rows: [{ ...fixture().rows[0], inputTokens: Number('9007199254740993') }] })
  ];
  for (const bad of cases) await refused(load(bad()).getNativeLogs(query), 409);
  const reply = fixture();reply.rows[0].durationMs = null as unknown as string;reply.rows[0].rawAmount = null as unknown as string;
  const v = await load(reply).getNativeLogs(query);expect(v.rows[0].durationMs).toBeNull();expect(v.rows[0].rawAmount).toBeNull();
});

test('日志与部署摘要保留超过18位金额，不用显示舍入值覆盖原值', async () => {
  const reply = deploymentFixture(), raw = '0.000060599999999999996';
  reply.rows[0].rawAmount = raw;reply.deployments.groups[0].totals.rawAmount = raw;
  reply.deployments.groups[0].days[0].metrics.rawAmount = raw + '0';
  const view = await load(reply).getNativeLogs(query);
  expect(view.rows[0].rawAmount).toBe(raw);expect(view.deployments.state).toBe('OBSERVED');
  expect(view.deployments.groups[0].totals.rawAmount).toBe(raw);
});
