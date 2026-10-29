import type { UsageOverview, UsageRange, UsageTiming } from '../../src/api/enterprise/usageTypes.js';
import { readFile } from 'node:fs/promises';
import { test, expect, loginPage, command } from '../fixtures/enterprise.js';

test('真实 HTTP：企业统计缺少原生映射时保持未知，拒绝筛选覆盖、错误日期及部门全局读取', async ({ page, admin, deployment }) => {
  const path = deployment.baseURL + '/api/enterprise/ai/overview?startDate=2026-10-01&endDate=2026-10-22';
  const headers = { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' };
  const response = await fetch(path, { headers }); expect(response.status).toBe(200);
  const snapshot = (await response.json()).data as UsageOverview;
  expect(snapshot).toMatchObject({ evidenceStatus: 'UNKNOWN', nativeCnyCost: null, watermark: null,
    logicalUsageState: 'NOT_INTEGRATED', shanghaiTrendState: 'UNAVAILABLE', nativeReference: { state: 'UNKNOWN', totals: null, days: [], observedAt: null } });
  expect((await fetch(path.replace('/overview', '/usage/summary'), { headers })).status).toBe(200);
  expect((await fetch(path + '&organization_ids=other', { headers })).status).toBe(400);
  expect((await fetch(path + '&timezone=-480', { headers })).status).toBe(400);
  expect((await fetch(path.replace('2026-10-01', '2026-09-01'), { headers })).status).toBe(400);
  expect((await fetch(path.replace('2026-10-22', '2026-02-30'), { headers })).status).toBe(400);
  const department = await admin.department('USAGE-MANAGER');
  let manager = await admin.person('usage.manager', department.id);
  const employeeSession = await admin.activate(manager);
  expect((await fetch(path, { headers: { ...headers, Authorization: 'Bearer ' + employeeSession.token } })).status).toBe(403);
  const exportPath = deployment.baseURL + '/api/enterprise/ai/usage/exports';
  expect((await fetch(exportPath, { method: 'POST', headers: { ...headers, Authorization: 'Bearer ' + employeeSession.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ contractVersion: 'LITELLM_NATIVE_V1', snapshot }) })).status).toBe(403);
  manager = await admin.get(`/enterprise/people/${manager.id}`);
  await admin.api('PUT', `/enterprise/people/${manager.id}/role`, command({ expectedVersion: manager.version, role: 'DEPARTMENT_ADMIN', managementScopes: [{ departmentId: department.id, includeChildren: false }] }));
  const managerSession = await admin.login('usage.manager');
  expect((await fetch(path, { headers: { ...headers, Authorization: 'Bearer ' + managerSession.token } })).status).toBe(403);
  expect((await fetch(exportPath + '/' + snapshot.snapshotId + '/download', { headers: { ...headers, Authorization: 'Bearer ' + managerSession.token } })).status).toBe(403);
  await loginPage(page, 'usage.manager');
  await page.goto('/admin/home');
  await expect(page.getByText('历史部门用量尚不可核验。', { exact: false })).toBeVisible();
  await expect(page.getByRole('main', { name: 'AI 用量概览' })).toHaveCount(0);
  expect(await deployment.sql('select count(*) from enterprise_ai_native_credential')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_native_subject')).toBe('0');
});

test('真实 HTTP 与浏览器下载：回执丢失只查原导出，未知保留缺口，篡改与跨会话读取拒绝', async ({ page, admin, deployment }) => {
  let creates = 0;
  await page.route('**/api/enterprise/ai/usage/exports', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    creates++;
    const committed = await route.fetch();expect(committed.status()).toBe(200);
    return route.fulfill({ status: 503, json: { code: 503, message: '明确注入：生成回执丢失' } });
  });
  await loginPage(page, 'test.admin');await page.goto('/admin/home');
  const overview = page.getByRole('main', { name: 'AI 用量概览' });
  await overview.getByRole('button', { name: '生成当前查询 CSV', exact: true }).click();
  await expect(overview.getByText('导出结果待确认，请核对原导出；不会自动重新生成。', { exact: true })).toBeVisible();
  await expect(overview.getByRole('button', { name: '生成当前查询 CSV', exact: true })).toHaveCount(0);
  await overview.getByRole('button', { name: '核对原导出', exact: true }).click();
  await expect(overview.getByText('本次导出：1 行；', { exact: false })).toBeVisible();
  expect(creates).toBe(1);
  // Recreate the actual backend JVM while retaining its PG/Redis and the original page session.
  await deployment.restartBackend();
  const downloading = page.waitForEvent('download');
  await overview.getByRole('button', { name: '下载当前查询 CSV', exact: true }).click();
  const download = await downloading;expect(download.suggestedFilename()).toMatch(/^usage-[0-9a-f-]{36}\.csv$/);
  const bytes = await readFile((await download.path())!);const text = bytes.toString('utf8');
  expect(text).toContain('"UNKNOWN"');expect(text).toContain('"UNVERIFIED"');expect(text).toContain('"NOT_INTEGRATED"');
  expect(text).not.toContain('"0.00"');expect(text.split('\r\n').filter(Boolean)).toHaveLength(2);
  expect(text).toContain('"mean_response_time_ms"');expect(text).toContain('"timing_sample_scope"');
  const records = await deployment.sql("select count(*) from enterprise_ai_usage_export");expect(records).toBe('1');
  const headers = { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' };
  const id = download.suggestedFilename().slice(6, -4);
  // admin.token belongs to another actual Web origin; the file remains bound to the page session that generated it.
  expect((await fetch(deployment.baseURL + '/api/enterprise/ai/usage/exports/' + id, { headers })).status).toBe(404);
  const range = 'startDate=2026-10-01&endDate=2026-10-22';
  const raw = await (await fetch(deployment.baseURL + '/api/enterprise/ai/overview?' + range, { headers })).json();
  const snapshot = raw.data as UsageOverview;snapshot.nativeCnyCost = '9.00' as unknown as null;
  expect((await fetch(deployment.baseURL + '/api/enterprise/ai/usage/exports', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ contractVersion: 'LITELLM_NATIVE_V1', snapshot }) })).status).toBe(409);
  expect(await deployment.sql('select count(*) from enterprise_ai_native_request_hold')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_native_credential')).toBe('0');
});

test('响应夹具：参考总计与日记录同筛选，大计数无损，未知、错绑、故障及失权清除旧统计', async ({ page, admin, deployment }) => {
  void admin;
  const at = '2026-10-22T00:00:00Z';
  let mode: 'OBSERVED' | 'UNKNOWN' | 'WRONG_SCOPE' | 'FAILURE' | 'FORBIDDEN' | 'NO_SAMPLES' | 'TIMING_UNAVAILABLE' | 'TIMING_WRONG' | 'HUGE_TIMING' = 'OBSERVED';
  const methods: string[] = [];
  const fixture = (range: UsageRange): UsageOverview => {
    const counters = { nativeCalls: '3', successfulCalls: '2', failedCalls: '1', inputTokens: '9007199254740992', outputTokens: '1', totalTokens: '9007199254740993', rawSpend: '0.125' };
    const unknown = mode === 'UNKNOWN';
    const timing: UsageTiming = unknown || mode === 'TIMING_UNAVAILABLE'
      ? { state: 'UNKNOWN', sampleScope: 'SUCCESSFUL_NON_INTERNAL_RECORDED_CALLS', totalResponseTimeMs: null, timedRequests: null, meanResponseTimeMs: null, reasonCode: unknown ? 'NATIVE_SOURCE_UNAVAILABLE' : 'NATIVE_TIMING_TOTAL_DAY_CONFLICT' }
      : mode === 'NO_SAMPLES' ? { state: 'NO_SAMPLES', sampleScope: 'SUCCESSFUL_NON_INTERNAL_RECORDED_CALLS', totalResponseTimeMs: '0', timedRequests: '0', meanResponseTimeMs: null, reasonCode: 'NO_TIMED_SAMPLES' }
        : { state: 'OBSERVED', sampleScope: 'SUCCESSFUL_NON_INTERNAL_RECORDED_CALLS', totalResponseTimeMs: mode === 'HUGE_TIMING' ? '9007199254740993' : '1235', timedRequests: '2', meanResponseTimeMs: mode === 'HUGE_TIMING' ? '4503599627370496.5' : mode === 'TIMING_WRONG' ? '999' : '617.5', reasonCode: null };
    return {
      contractVersion: 'LITELLM_NATIVE_V1', snapshotId: 'c88ff8ec-0495-409e-8e1c-455d6dbfa011', scope: { subjectType: 'ENTERPRISE', subjectId: '1', organizationVersion: '9007199254740995' },
      range: mode === 'WRONG_SCOPE' ? { ...range, startDate: '2000-01-01' } : range,
      timezone: 'Asia/Shanghai', logicalUsageState: 'NOT_INTEGRATED', nativeCnyCost: null, shanghaiTrendState: 'UNAVAILABLE',
      nativeReference: { state: unknown ? 'UNKNOWN' : 'OBSERVED', dayBoundary: 'UNVERIFIED', currencyEvidence: 'UNVERIFIED', usagePresence: 'UNVERIFIED', callKindCoverage: 'ALL_NATIVE_RECORDED_KINDS',
        totals: unknown ? null : counters, days: unknown ? [] : [{ nativeDate: range.endDate, counters, timing }], timing, observedAt: unknown ? null : at },
      source: 'LITELLM_ORGANIZATION_DAILY_AGGREGATED', evidenceStatus: unknown ? 'UNKNOWN' : 'PARTIAL', asOf: at, watermark: null, stale: false,
      coverage: { completeness: 'UNCONFIRMED', historicalDepartmentScope: 'NOT_SUPPORTED', diagnosticIsolation: unknown ? 'UNVERIFIED' : 'SEPARATE_ORGANIZATION_FILTERED', observedDays: unknown ? 0 : 1 },
      missingFields: [{ field: 'nativeCnyCost', reason: 'CURRENCY_UNVERIFIED' }], reasonCodes: ['COMPLETENESS_UNCONFIRMED'],
      exportSnapshot: { state: 'UNAVAILABLE', expiresAt: null, stamp: null, reasonCode: 'EXPLICIT_RESPONSE_FIXTURE' }
    };
  };
  await page.route('**/api/enterprise/ai/overview?*', route => {
    const req = route.request(), url = new URL(req.url());methods.push(req.method());
    expect(req.headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
    expect([...url.searchParams.keys()].sort()).toEqual(['endDate', 'startDate']);
    if (mode === 'FAILURE' || mode === 'FORBIDDEN') return route.fulfill({ status: mode === 'FAILURE' ? 503 : 403, json: { code: mode === 'FAILURE' ? 503 : 403, message: '统计读取故障夹具' } });
    return route.fulfill({ json: { code: 200, data: fixture({ startDate: url.searchParams.get('startDate')!, endDate: url.searchParams.get('endDate')! }) } });
  });
  await loginPage(page, 'test.admin');await page.goto('/admin/home');
  const overview = page.getByRole('main', { name: 'AI 用量概览' });
  await expect(overview.getByText('9007199254740993', { exact: true })).toBeVisible();
  await expect(overview.getByText('人民币费用（CNY）', { exact: true })).toBeVisible();
  await expect(overview.getByText('未知', { exact: true })).toBeVisible();
  const timing = overview.getByRole('region', { name: '原生成功调用耗时参考' });
  await expect(timing.getByText('617.5', { exact: true })).toBeVisible();
  await expect(timing.getByText('2', { exact: true })).toBeVisible();
  await expect(overview.getByRole('columnheader', { name: '原生日期标签', exact: true })).toBeVisible();
  await expect(page.getByText('RuoYi-React-Plus 控制台', { exact: true })).toHaveCount(0);
  await overview.getByLabel('原生记录起始日期', { exact: true }).fill('2026-10-01');
  await overview.getByLabel('原生记录结束日期', { exact: true }).fill('2026-10-07');
  await overview.getByRole('button', { name: '查询日期', exact: true }).click();
  await expect(overview.getByText('2026-10-01 ~ 2026-10-07', { exact: true })).toBeVisible();
  await expect(overview.getByRole('cell', { name: '2026-10-07', exact: true })).toBeVisible();
  mode = 'NO_SAMPLES';await overview.getByRole('button', { name: '刷新统计来源' }).click();
  await expect(timing.getByText('没有有效计时样本，平均耗时未知', { exact: true })).toBeVisible();
  await expect(timing.getByText('617.5', { exact: true })).toHaveCount(0);
  await expect(overview.getByText('9007199254740993', { exact: true })).toBeVisible();
  mode = 'TIMING_UNAVAILABLE';await overview.getByRole('button', { name: '刷新统计来源' }).click();
  await expect(timing.getByText('耗时来源无法核对，旧耗时已隐藏', { exact: true })).toBeVisible();
  await expect(overview.getByText('9007199254740993', { exact: true })).toBeVisible();
  mode = 'HUGE_TIMING';await overview.getByRole('button', { name: '刷新统计来源' }).click();
  await expect(timing.getByText('4503599627370496.5', { exact: true })).toBeVisible();
  mode = 'TIMING_WRONG';await overview.getByRole('button', { name: '刷新统计来源' }).click();
  await expect(overview.getByText('统计响应与当前范围不符，已隐藏', { exact: true })).toBeVisible();
  await expect(timing).toHaveCount(0);
  mode = 'UNKNOWN';await overview.getByRole('button', { name: '刷新统计来源' }).click();
  await expect(overview.getByText('原生来源未知', { exact: true })).toBeVisible();
  await expect(overview.getByText('9007199254740993', { exact: true })).toHaveCount(0);
  mode = 'OBSERVED';await overview.getByRole('button', { name: '刷新统计来源' }).click();
  await expect(overview.getByText('9007199254740993', { exact: true })).toBeVisible();
  mode = 'WRONG_SCOPE';await overview.getByRole('button', { name: '刷新统计来源' }).click();
  await expect(overview.getByText('统计响应与当前范围不符，已隐藏', { exact: true })).toBeVisible();
  await expect(overview.getByText('9007199254740993', { exact: true })).toHaveCount(0);
  mode = 'FAILURE';await overview.getByRole('button', { name: '刷新统计来源' }).click();
  await expect(overview.getByText('统计读取故障夹具', { exact: true })).toBeVisible();
  await expect(overview.getByText('0.125', { exact: true })).toHaveCount(0);
  mode = 'OBSERVED';await overview.getByRole('button', { name: '刷新统计来源' }).click();
  await expect(overview.getByText('9007199254740993', { exact: true })).toBeVisible();
  mode = 'FORBIDDEN';await overview.getByRole('button', { name: '刷新统计来源' }).click();
  await expect(page.getByText('无企业用量查看权限', { exact: true })).toBeVisible();
  await expect(page.getByText('9007199254740993', { exact: true })).toHaveCount(0);
  expect(methods.every(method => method === 'GET')).toBe(true);
  expect(await deployment.sql('select count(*) from enterprise_ai_native_request_hold')).toBe('0');
});
