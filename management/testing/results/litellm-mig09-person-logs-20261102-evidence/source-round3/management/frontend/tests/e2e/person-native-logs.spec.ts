import { test, expect, loginPage } from '../fixtures/enterprise.js';

// Public-response fixtures cover UI lifetime and exact employee binding, not the native writer.
test('人员日志固定员工，翻页保留范围，改日期及串人丢弃旧响应，失败和失权清除', async ({ page, admin }) => {
  const department = await admin.department('PERSON-LOGS');
  const first = await admin.person('person.logs.first', department.id);
  const second = await admin.person('person.logs.second', department.id);
  let mode: 'OK' | 'ERROR' | 'DELAY' | 'MISMATCH' | 'FORBIDDEN' = 'OK';
  let release!: () => void, signal!: () => void;
  const started = new Promise<void>(resolve => { signal = resolve; });
  const requests: URLSearchParams[] = [];
  await page.route('**/api/enterprise/ai/native-logs?**', async route => {
    const params = new URL(route.request().url()).searchParams;requests.push(params);
    if (mode === 'DELAY') { signal();await new Promise<void>(resolve => { release = resolve; }); }
    if (mode === 'ERROR' || mode === 'FORBIDDEN') {
      const status = mode === 'ERROR' ? 503 : 403;
      await route.fulfill({ status, json: { code: status, errorCode: 'PERSON_LOG_FIXTURE', message: '人员日志读取夹具' } });return;
    }
    const employeeId = params.get('employeeId'), pageNumber = Number(params.get('page'));
    const start = (pageNumber - 1) * 20, count = Math.min(20, 21 - start);
    await route.fulfill({ json: { code: 200, data: {
      contractVersion: 'LITELLM_NATIVE_LOGS_V1',
      query: { startDate: params.get('startDate'), endDate: params.get('endDate'), employeeId: mode === 'MISMATCH' ? first.id : employeeId,
        departmentId: params.get('departmentId'), modelId: params.get('modelId'), status: params.get('status'), requestId: params.get('requestId'), page: pageNumber, pageSize: 20 },
      rows: Array.from({ length: count }, (_, index) => ({ nativeRequestId: `fixture-${employeeId}-${start + index}`, nativeCallId: null, model: 'fixture-model',
        deploymentId: null, status: 'success', errorCategory: null, startedAt: params.get('startDate') + 'T01:00:00Z', endedAt: null,
        durationMs: null, inputTokens: '3', outputTokens: '2', totalTokens: '5', rawAmount: null, currencyEvidence: 'UNVERIFIED', ttftState: 'STREAMING_MODE_UNVERIFIED' })),
      total: 21, totalPages: 2, source: 'LITELLM_SPEND_LOGS_V2', timezone: 'Asia/Shanghai', completeness: 'UNCONFIRMED', currencyEvidence: 'UNVERIFIED',
      observedAt: '2026-11-02T00:00:00Z', reasonCodes: []
    } } }).catch(failure => { if (!route.request().failure()) throw failure; });
  });
  await loginPage(page, 'test.admin');await page.goto(`/system/user/${first.id}?tab=usage`);
  const panel = page.getByRole('region', { name: '人员历史日志', exact: true });
  await expect(panel.getByLabel('日志员工编号', { exact: true })).toHaveValue(first.id);
  await expect(panel.getByLabel('日志员工编号', { exact: true })).toBeDisabled();
  expect(requests).toHaveLength(0);
  await panel.getByLabel('人员日志起始日期', { exact: true }).fill('2026-10-22');
  await panel.getByLabel('人员日志结束日期', { exact: true }).fill('2026-10-22');
  await panel.getByLabel('日志部门编号', { exact: true }).fill(department.id);
  await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  await expect(panel).toContainText(`fixture-${first.id}-0`);
  await panel.getByRole('button', { name: '下一页日志', exact: true }).click();
  await expect(panel).toContainText(`fixture-${first.id}-20`);
  expect(requests.map(query => query.get('employeeId'))).toEqual([first.id, first.id]);
  expect(requests.map(query => query.get('departmentId'))).toEqual([department.id, department.id]);
  await panel.getByLabel('人员日志结束日期', { exact: true }).fill('2026-10-23');
  await expect(panel).not.toContainText(`fixture-${first.id}`);expect(requests).toHaveLength(2);
  mode = 'DELAY';const response = page.waitForResponse(r => r.url().includes('/enterprise/ai/native-logs?'));
  await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();await started;
  await page.getByRole('button', { name: '返回列表', exact: true }).click();
  await page.getByRole('button', { name: 'person.logs.second', exact: true }).click();
  await page.getByRole('tab', { name: '模型使用统计', exact: true }).click();
  release();await (await response).finished();
  await expect(panel.getByLabel('日志员工编号', { exact: true })).toHaveValue(second.id);
  await expect(panel).not.toContainText(`fixture-${first.id}`);
  mode = 'OK';await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  await expect(panel).toContainText(`fixture-${second.id}-0`);
  mode = 'ERROR';await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  await expect(panel).toContainText('日志读取失败，旧结果已隐藏');await expect(panel).not.toContainText(`fixture-${second.id}`);
  mode = 'OK';await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();await expect(panel).toContainText(`fixture-${second.id}-0`);
  mode = 'MISMATCH';await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  await expect(panel).toContainText('日志响应与当前范围不符，已隐藏');await expect(panel).not.toContainText(`fixture-${second.id}`);
  mode = 'FORBIDDEN';await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  await expect(panel).toHaveCount(0);await expect(page.getByText('没有权限查看此人员', { exact: true })).toBeVisible();
  expect(requests.every(query => ['20'].includes(query.get('pageSize') ?? ''))).toBe(true);
});
