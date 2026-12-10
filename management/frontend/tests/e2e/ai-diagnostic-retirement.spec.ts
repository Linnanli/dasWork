import { test, expect, loginPage } from '../fixtures/enterprise.js';

test('延期诊断拒绝新建命令，保留只读历史查询', async ({ page, admin, deployment }) => {
  const modelId = '42';
  const rejected = await admin.post('/enterprise/ai/models/' + modelId + '/checks', {}, 410);
  expect(rejected.errorCode).toBe('NATIVE_DIAGNOSTIC_EXECUTION_RETIRED');
  const history = await fetch(deployment.baseURL + '/api/enterprise/ai/native-model-checks/by-model/' + modelId, {
    headers: {
      Authorization: 'Bearer ' + admin.token,
      clientid: 'enterprise-web',
      'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1'
    },
    signal: AbortSignal.timeout(30_000)
  });
  expect(history.status).toBe(200);
  expect(await history.json()).toMatchObject({ code: 200, data: { items: [] } });
  let writes = 0;
  page.on('request', (request) => {
    if (request.method() !== 'GET' && /\/(checks|activate|rollback)$/.test(new URL(request.url()).pathname)) writes++;
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models');
  await expect(page.getByRole('heading', { name: '模型与凭证' })).toBeVisible();
  for (const name of ['选择价格并检查', '启用或切换映射', '创建受限模型检查', '回退到此版本', '查看历史检查'])
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
  expect(writes).toBe(0);
});
