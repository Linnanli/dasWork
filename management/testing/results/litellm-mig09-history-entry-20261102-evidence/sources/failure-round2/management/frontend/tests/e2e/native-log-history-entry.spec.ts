import { test, expect, loginPage } from '../fixtures/enterprise.js';

// Public responses exercise page lifetime only; native ownership is tested separately.
test('独立历史入口手动查询，固定员工链接及清除筛选不串人，迟到/失败/失权隐藏旧日志', async ({ page, admin }) => {
  expect(admin.token.length > 0).toBe(true);
  let mode: 'OK' | 'DELAY' | 'MISMATCH' | 'ERROR' | 'FORBIDDEN' = 'OK';
  let release!: () => void, signal!: () => void, completeDelay!: () => void;
  const started = new Promise<void>(resolve => { signal = resolve; });
  const delayedDone = new Promise<void>(resolve => { completeDelay = resolve; });
  const requests: URLSearchParams[] = [];
  await page.route('**/api/enterprise/ai/native-logs?**', async route => {
    const params = new URL(route.request().url()).searchParams;requests.push(params);
    const delayed = mode === 'DELAY';
    if (delayed) { signal();await new Promise<void>(resolve => { release = resolve; }); }
    if (mode === 'ERROR' || mode === 'FORBIDDEN') {
      const status = mode === 'ERROR' ? 503 : 403;
      await route.fulfill({ status, json: { code: status, errorCode: 'HISTORY_ENTRY_FIXTURE', message: '历史日志入口夹具' } });return;
    }
    await route.fulfill({ json: { code: 200, data: {
      contractVersion: 'LITELLM_NATIVE_LOGS_V1',
      query: { startDate: params.get('startDate'), endDate: params.get('endDate'), employeeId: mode === 'MISMATCH' ? '1' : params.get('employeeId'),
        departmentId: params.get('departmentId'), modelId: params.get('modelId'), status: params.get('status'), requestId: params.get('requestId'), page: Number(params.get('page')), pageSize: 20 },
      rows: [{ nativeRequestId: 'fixture-history-' + (params.get('employeeId') ?? 'all'), nativeCallId: null, model: 'fixture-history', deploymentId: null,
        status: 'success', errorCategory: null, startedAt: params.get('startDate') + 'T01:00:00Z', endedAt: null, durationMs: null,
        inputTokens: '1', outputTokens: '2', totalTokens: '3', rawAmount: '0.000000001', currencyEvidence: 'UNVERIFIED', ttftState: 'STREAMING_MODE_UNVERIFIED' }],
      total: 1, totalPages: 1, source: 'LITELLM_SPEND_LOGS_V2', timezone: 'Asia/Shanghai', completeness: 'UNCONFIRMED', currencyEvidence: 'UNVERIFIED',
      observedAt: '2026-11-02T00:00:00Z', reasonCodes: []
    } } }).catch(failure => { if (!route.request().failure()) throw failure; });
    if (delayed) completeDelay();
  });
  await loginPage(page, 'test.admin');
  await page.getByRole('menuitem', { name: /历史日志/ }).click();
  await expect(page).toHaveURL(/\/admin\/native-logs$/);
  const panel = page.getByRole('main', { name: '受权历史日志', exact: true });
  await expect(panel).toContainText('仅显示当前企业范围的历史日志');
  expect(requests).toHaveLength(0);
  const dates = async () => {
    await panel.getByLabel('历史日志起始日期', { exact: true }).fill('2026-10-22');
    await panel.getByLabel('历史日志结束日期', { exact: true }).fill('2026-10-22');
  };
  const query = async () => {
    const button = panel.getByRole('button', { name: '查询原生日志', exact: true });
    await expect(button).not.toHaveClass(/ant-btn-loading/);await button.click();
  };
  await dates();await query();await expect(panel).toContainText('fixture-history-all');
  await panel.getByLabel('日志员工编号', { exact: true }).fill('9007199254740993');
  await expect(panel).not.toContainText('fixture-history-all');
  await query();await expect(panel).toContainText('fixture-history-9007199254740993');
  await panel.getByLabel('历史日志结束日期', { exact: true }).fill('2026-10-23');
  await expect(panel).not.toContainText('fixture-history-9007199254740993');
  expect(requests).toHaveLength(2);
  mode = 'DELAY';await query();await started;
  await page.goto('/admin/native-logs?employeeId=9007199254740995');
  await expect(panel.getByLabel('日志员工编号', { exact: true })).toHaveValue('9007199254740995');
  await expect(panel.getByLabel('日志员工编号', { exact: true })).toBeDisabled();
  mode = 'OK';release();await delayedDone;
  await expect(panel).not.toContainText('fixture-history-');
  await dates();await query();await expect(panel).toContainText('fixture-history-9007199254740995');
  mode = 'MISMATCH';await query();await expect(panel).toContainText('日志响应与当前范围不符，已隐藏');
  await expect(panel).not.toContainText('fixture-history-9007199254740995');
  mode = 'ERROR';await query();await expect(panel).toContainText('日志读取失败，旧结果已隐藏');
  mode = 'OK';await query();await expect(panel).toContainText('fixture-history-9007199254740995');
  await panel.getByRole('button', { name: '取消固定员工筛选', exact: true }).click();
  await expect(panel).not.toContainText('fixture-history-9007199254740995');
  await expect(panel.getByLabel('日志员工编号', { exact: true })).toHaveValue('');
  await dates();mode = 'FORBIDDEN';await query();
  await expect(page.getByText('历史日志查看权限已失效', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: '独立原生日志', exact: true })).toHaveCount(0);
  const count = requests.length;
  for (const search of ['employeeId=0', 'employeeId=9223372036854775808', 'employeeId=1&employeeId=2', 'organization_id=foreign']) {
    await page.goto('/admin/native-logs?' + search);
    await expect(page.getByText('历史日志查询链接无效', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '查询原生日志', exact: true })).toHaveCount(0);
  }
  expect(requests).toHaveLength(count);
});
