import { randomUUID } from 'node:crypto';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

test('延期诊断退出：新建命令返回 410，模型页保留历史读取且不再提供诊断或历史激活', async ({ page, admin }) => {
  const model = await admin.post('/enterprise/ai/models', {
    commandId: randomUUID(),
    reason: '延期诊断入口退出验证',
    alias: 'diagnostic-retirement-' + randomUUID().slice(0, 8),
    displayName: '历史诊断模型'
  });
  const rejected = await admin.post('/enterprise/ai/models/' + model.id + '/checks', {}, 410);
  expect(rejected.errorCode).toBe('NATIVE_DIAGNOSTIC_EXECUTION_RETIRED');
  let writes = 0;
  page.on('request', (request) => {
    if (request.method() !== 'GET' && /\/(checks|activate|rollback)$/.test(new URL(request.url()).pathname)) writes++;
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?modelId=' + model.id);
  await expect(page.getByRole('heading', { name: '历史诊断模型 · ' + model.id })).toBeVisible();
  for (const name of ['选择价格并检查', '启用或切换映射', '创建受限模型检查', '回退到此版本'])
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  const originalRead = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' && response.url().includes('/native-model-checks/by-model/' + model.id)
  );
  await page.getByRole('button', { name: '查看历史检查', exact: true }).click();
  const originalResponse = await originalRead;
  expect(originalResponse.status()).toBe(200);
  expect(await originalResponse.json()).toMatchObject({ code: 200, data: { items: [] } });
  await expect(
    page.getByText('独立诊断本期延期，此处保留历史检查及原操作；操作状态不代表检查通过或费用已结清。', { exact: true })
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: '查看历史检查', exact: true })).toBeVisible();
  expect(writes).toBe(0);
});
