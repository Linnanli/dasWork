import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, loginPage, command, type Enterprise } from '../fixtures/enterprise.js';

const mutation = (fields: Record<string, unknown> = {}) => ({
  commandId: randomUUID(),
  reason: 'A04 浏览器验收',
  ...fields
});
async function provider(admin: Enterprise, name = '浏览器供应商') {
  return admin.post(
    '/enterprise/ai/providers',
    mutation({ name, protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1', endpoint: 'https://api.provider.test/v1' })
  );
}
async function model(admin: Enterprise) {
  return admin.post(
    '/enterprise/ai/models',
    mutation({ alias: 'browser-' + randomUUID().slice(0, 8), displayName: '浏览器草稿模型' })
  );
}
async function selectOption(page: Page, label: string, option: string) {
  await page.getByLabel(label, { exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}
async function openProvider(page: Page, id: string) {
  await page.goto('/admin/models?tab=providers&providerId=' + id);
  await expect(page.getByRole('button', { name: '替换凭据', exact: true })).toBeEnabled();
}
async function openReplacement(page: Page) {
  await page.getByRole('button', { name: '替换凭据', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '替换凭据', exact: true });
  await dialog.getByRole('radio', { name: '替换', exact: true }).check();
  return dialog;
}

test('空目录显示真实接入门禁和唯一管理员入口', async ({ page, admin }) => {
  await loginPage(page, 'test.admin');
  await expect(page.getByRole('menuitem', { name: /模型与 Provider/ })).toHaveCount(1);
  await page.getByRole('menuitem', { name: /模型与 Provider/ }).click();
  await expect(page.getByRole('tab', { name: '模型目录', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Provider', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: '授权', exact: true })).toBeVisible();
  await expect(page.getByText('企业默认：无', { exact: false })).toBeVisible();
  await expect(page.getByText('检查执行器尚未接入', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: '新增模型', exact: true })).toBeEnabled();
  expect((await admin.get('/enterprise/ai/capabilities')).readiness.activationReady).toBe(false);
});

test('浏览器保存 Provider，配置地址校验和历史版本一致', async ({ page, admin }) => {
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=providers');
  await page.getByRole('button', { name: '新建 Provider', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新建 Provider', exact: true });
  await dialog.getByLabel('名称', { exact: true }).fill('浏览器新 Provider');
  await selectOption(page, '协议', 'OpenAI Chat Completions 草稿');
  await dialog.getByLabel('服务地址', { exact: true }).fill('https://api.provider.test/v1?api_key=forbidden');
  await dialog.getByLabel('原因', { exact: true }).fill('创建供应商');
  await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
  await expect(dialog).toBeVisible();
  expect((await admin.get('/enterprise/ai/providers')).total).toBe(0);
  await dialog.getByLabel('服务地址', { exact: true }).fill('https://api.provider.test/v1');
  await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: '浏览器新 Provider', exact: true }).click();
  await expect(page.getByRole('button', { name: '启用 Provider', exact: true })).toBeDisabled();
  await expect(page.getByText('https://api.provider.test/v1', { exact: true })).toHaveCount(2);
  const value = (await admin.get('/enterprise/ai/providers')).items[0];
  expect(value.state).toBe('DRAFT');
  expect(value.providerConfigVersion).toBe('1');
});

test('秘密保持原文，放弃确认只有一个弹窗，保持/关闭/跳转均清除输入', async ({ page, admin }) => {
  const value = await provider(admin);
  const secret = '  当前内存秘密 ' + randomUUID() + '  ';
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=providers');
  await page.getByRole('button', { name: value.name, exact: true }).click();
  const dialog = await openReplacement(page);
  await dialog.getByLabel('新 API Key', { exact: true }).fill(secret);
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await dialog.getByRole('button', { name: '继续编辑', exact: true }).click();
  expect((await dialog.getByLabel('新 API Key', { exact: true }).inputValue()) === secret).toBe(true);
  await dialog.getByRole('radio', { name: '保持', exact: true }).check();
  await expect(dialog.getByLabel('新 API Key', { exact: true })).toHaveCount(0);
  await dialog.getByRole('radio', { name: '替换', exact: true }).check();
  expect((await dialog.getByLabel('新 API Key', { exact: true }).inputValue()).length).toBe(0);
  await dialog.getByLabel('新 API Key', { exact: true }).fill(secret);
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goForward();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const reopened = await openReplacement(page);
  expect((await reopened.getByLabel('新 API Key', { exact: true }).inputValue()).length).toBe(0);
  expect(
    await page.evaluate(
      value =>
        [localStorage, sessionStorage].some(storage =>
          Object.values(storage).some(item => String(item).includes(value))
        ),
      secret
    )
  ).toBe(false);
  expect(page.url().includes(encodeURIComponent(secret))).toBe(false);
});

test('空凭据输入按保持提交，不创建秘密版本或异步操作', async ({ page, admin, deployment }) => {
  const value = await provider(admin);
  await loginPage(page, 'test.admin');
  await openProvider(page, value.id);
  const dialog = await openReplacement(page);
  await dialog.getByLabel('原因', { exact: true }).fill('空输入保持');
  await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
  await expect(dialog.getByText('预览有效至', { exact: false })).toBeVisible();
  const response = page.waitForResponse(result => new URL(result.url()).pathname.endsWith('/credentials:replace'));
  await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
  const result = await response;
  expect(result.status()).toBe(200);
  expect((await result.json()).data.changed).toBe(false);
  await expect(dialog).toHaveCount(0);
  expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
  expect((await admin.get('/enterprise/ai/providers/' + value.id)).credentialSummary.configured).toBe(false);
});

for (const deletion of ['FIELDS', 'ALL'] as const) {
  test(`浏览器独立删除凭据 ${deletion}，202 查进度后核对实际结果`, async ({ page, admin }) => {
    const value = await provider(admin);
    const preview = await admin.post('/enterprise/ai/impacts:preview', {
      action: 'CREDENTIAL_REPLACE',
      targetId: value.id,
      expectedVersion: value.version,
      proposed: { fields: [{ name: 'apiKey', action: 'REPLACE' }] }
    });
    const seeded = await admin.post(
      '/enterprise/ai/providers/' + value.id + '/credentials:replace',
      mutation({
        expectedVersion: value.version,
        previewId: preview.previewId,
        fields: [{ field: 'apiKey', action: 'REPLACE', value: '删除验收 ' + randomUUID() }]
      }),
      202
    );
    await expect
      .poll(async () => (await admin.get('/enterprise/ai/operations/' + seeded.operationId)).state)
      .toBe('SUCCEEDED');
    const originalCredential = (await admin.get('/enterprise/ai/providers/' + value.id)).credentialSummary
      .credentialVersion;
    await loginPage(page, 'test.admin');
    await openProvider(page, value.id);
    await page.getByRole('button', { name: '删除凭据', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '删除凭据', exact: true });
    if (deletion === 'ALL') await dialog.getByRole('radio', { name: '整个凭据版本', exact: true }).check();
    else await selectOption(page, '删除字段', 'apiKey');
    await dialog.getByLabel('原因', { exact: true }).fill('明确删除凭据');
    await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
    await expect(dialog.getByText('预览有效至', { exact: false })).toBeVisible();
    const response = page.waitForResponse(result => new URL(result.url()).pathname.endsWith('/credentials:delete'));
    await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
    const result = await response;
    expect(result.status()).toBe(202);
    const accepted = (await result.json()).data;
    await expect(dialog).toHaveCount(0);
    await expect
      .poll(async () => (await admin.get('/enterprise/ai/operations/' + accepted.operationId)).state)
      .toBe('SUCCEEDED');
    const current = await admin.get('/enterprise/ai/providers/' + value.id);
    expect(current.credentialSummary.fieldNames).toEqual([]);
    if (deletion === 'ALL') expect(current.credentialSummary.configured).toBe(false);
    else {
      expect(current.credentialSummary.credentialVersion).toMatch(/^[1-9][0-9]*$/);
      expect(current.credentialSummary.credentialVersion).not.toBe(originalCredential);
      const versions = await admin.get('/enterprise/ai/providers/' + value.id + '/credential-versions');
      expect(versions.total).toBe(2);
      const currentVersion = versions.items.find(
        (item: any) => item.credentialVersion === current.credentialSummary.credentialVersion
      );
      expect(currentVersion.state).toBe('AVAILABLE');
      expect(currentVersion.fieldNames).toEqual([]);
    }
  });
}

test('真实凭据受理响应丢失后查回原进度，202 不显示为已完成', async ({ page, admin, deployment }) => {
  const value = await provider(admin);
  const secret = '  受理秘密 ' + randomUUID() + '  ';
  let receipt: any;
  let commandId: string | undefined;
  let writes = 0;
  await loginPage(page, 'test.admin');
  await openProvider(page, value.id);
  await page.route('**/credentials:replace', async route => {
    writes++;
    commandId = route.request().postDataJSON().commandId;
    const response = await route.fetch();
    expect(response.status()).toBe(202);
    receipt = (await response.json()).data;
    await route.abort('failed');
  });
  const dialog = await openReplacement(page);
  await dialog.getByLabel('新 API Key', { exact: true }).fill(secret);
  await dialog.getByLabel('原因', { exact: true }).fill('明确替换');
  await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
  await expect(dialog.getByText('预览有效至', { exact: false })).toBeVisible();
  await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '查询原操作结果', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '查询原操作结果', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp('operationId=' + receipt.operationId));
  await expect(page.getByText('已受理表示后台开始处理', { exact: false })).toBeVisible();
  await expect
    .poll(async () => (await admin.get('/enterprise/ai/operations/' + receipt.operationId)).state)
    .toBe('SUCCEEDED');
  expect(writes).toBe(1);
  expect(await deployment.sql(`select count(*) from enterprise_ai_operation where id='${receipt.operationId}'`)).toBe(
    '1'
  );
  const queried = await admin.get('/enterprise/commands/' + commandId);
  expect(queried.result.operationId).toBe(receipt.operationId);
  await page.getByRole('button', { name: '查询操作', exact: true }).click();
  const lookup = page.getByRole('dialog', { name: '按原操作编号查询结果' });
  await lookup.getByLabel('原操作编号', { exact: true }).fill(commandId!);
  await lookup.getByRole('button', { name: '查询原结果', exact: true }).click();
  await lookup.getByRole('button', { name: '查看当前操作进度', exact: true }).click();
  await page.getByRole('button', { name: '停止查看并返回', exact: true }).click();
  await openProvider(page, value.id);
  const reopened = await openReplacement(page);
  expect((await reopened.getByLabel('新 API Key', { exact: true }).inputValue()).length).toBe(0);
  const metadata = await admin.get('/enterprise/ai/providers/' + value.id);
  expect(metadata.credentialSummary.configured).toBe(true);
  expect(JSON.stringify(metadata).includes(secret)).toBe(false);
  const logs = await deployment.compose(['logs', '--no-log-prefix', 'backend']);
  expect(logs.includes(secret)).toBe(false);
});

test('冲突保留非秘密输入，重读版本后重新预览而不覆盖其他管理员', async ({ page, admin }) => {
  const value = await provider(admin);
  await loginPage(page, 'test.admin');
  await openProvider(page, value.id);
  await page.getByRole('button', { name: '编辑配置', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '编辑 Provider 配置', exact: true });
  await dialog.getByLabel('名称', { exact: true }).fill('本窗口保留输入');
  await dialog.getByLabel('原因', { exact: true }).fill('冲突核对');
  await admin.api(
    'PUT',
    '/enterprise/ai/providers/' + value.id,
    mutation({
      expectedVersion: value.version,
      name: '其他管理员改名',
      description: '',
      protocolProfileId: value.protocolProfileId,
      endpoint: value.endpoint
    })
  );
  await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
  await dialog.getByRole('button', { name: '读取当前版本后重新确认', exact: true }).click();
  await expect(dialog.getByLabel('名称', { exact: true })).toHaveValue('本窗口保留输入');
  await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await admin.get('/enterprise/ai/providers/' + value.id)).name).toBe('本窗口保留输入');
});

test('新增模型、缺字段映射和精确价格均保存草稿，三种状态分开展示', async ({ page, admin }) => {
  const p = await provider(admin);
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models');
  await page.getByRole('button', { name: '新增模型', exact: true }).click();
  let dialog = page.getByRole('dialog', { name: '新增模型', exact: true });
  await dialog.getByLabel('模型别名（创建后不可改）', { exact: true }).fill('browser-model');
  await dialog.getByLabel('模型名称', { exact: true }).fill('浏览器完整草稿');
  await dialog.getByLabel('原因', { exact: true }).fill('新增草稿');
  await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: '浏览器完整草稿', exact: true }).click();
  for (const title of ['配置状态', '服务可用性', '有效授权'])
    await expect(page.getByText(title, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '执行检查', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '新建映射', exact: true }).click();
  dialog = page.getByRole('dialog', { name: '新建不可变映射', exact: true });
  await selectOption(page, 'Provider', p.name);
  await selectOption(page, '固定 Provider 配置版本', '配置 1 · https://api.provider.test/v1');
  await dialog.getByLabel('原因', { exact: true }).fill('缺字段也可保存映射草稿');
  await dialog.getByRole('button', { name: '保存为新映射', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const m = (await admin.get('/enterprise/ai/models')).items[0];
  const mapping = await admin.get(`/enterprise/ai/models/${m.id}/revisions/1`);
  expect(mapping.missingFields).toContain('credentialVersion');
  await page.getByRole('button', { name: '追加价格', exact: true }).click();
  dialog = page.getByRole('dialog', { name: '追加不可变价格', exact: true });
  await selectOption(page, '固定映射版本', '映射 1');
  await selectOption(page, '币种', 'USD');
  const exact = '99999999999999999999.999999999999999999';
  for (const [label, amount] of [
    ['输入 token单价', exact],
    ['输出 token单价', '0.000000000000000001'],
    ['缓存读取 token单价', '0']
  ])
    await dialog.getByLabel(label, { exact: true }).fill(amount);
  await selectOption(page, '计费上界规则', 'TOKEN_LIMIT_V1 · 版本 1');
  await dialog.getByLabel('最早可激活时间（UTC）', { exact: true }).fill('2099-01-01T00:00:00Z');
  await dialog.getByLabel('价格来源标题', { exact: true }).fill('冻结价格');
  await dialog.getByLabel('冻结的价格依据', { exact: true }).fill('官方报价快照，原文多行\n第二行');
  await dialog.getByLabel('来源采集时间（UTC）', { exact: true }).fill('2026-10-11T00:00:00Z');
  await dialog.getByLabel('原因', { exact: true }).fill('追加精确价格');
  await dialog.getByRole('button', { name: '保存为新价格', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const price = await admin.get(`/enterprise/ai/models/${m.id}/prices/1`);
  expect(price.items[0].unitPrice).toBe(exact);
  const current = await admin.get('/enterprise/ai/models/' + m.id);
  expect(current.enabled).toBe(false);
  expect(current.active).toBeNull();
  await page.getByRole('tab', { name: '价格版本', exact: true }).click();
  await page.getByRole('button', { name: '1', exact: true }).click();
  await expect(page.getByText(exact, { exact: false })).toBeVisible();
});

test('企业空集、部门继承、独立拒绝和失权预览使用现有组织', async ({ page, admin }) => {
  const d = await admin.department('GRANT-BROWSER', { name: '浏览器授权部门' });
  const m = await model(admin);
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=grants&subjectType=DEPARTMENT&subjectId=' + d.id);
  await expect(page.getByText('继承上层', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '编辑授权', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '编辑模型授权', exact: true });
  await selectOption(page, '显式拒绝模型', `${m.displayName} · ${m.id}（未启用或尚无资格）`);
  await dialog.getByLabel('原因', { exact: true }).fill('仅拒绝该模型');
  await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
  await expect(dialog.getByText('有效模型：保存前 0 个 → 保存后 0 个', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const grant = await admin.get('/enterprise/ai/grants/DEPARTMENT/' + d.id);
  expect(grant.allowMode).toBe('INHERIT');
  expect(grant.allowModelIds).toEqual([]);
  expect(grant.denyModelIds).toEqual([m.id]);
  await page.goto('/admin/models?tab=grants');
  await expect(page.getByText('显式允许', { exact: true })).toBeVisible();
  expect((await admin.get('/enterprise/ai/grants/ENTERPRISE/1')).effectiveModelIds).toEqual([]);
});

test('部门管理员无入口，直达也不请求 AI 数据', async ({ page, admin }) => {
  const d = await admin.department('AI-READER');
  let person = await admin.person('ai.reader', d.id);
  await admin.activate(person);
  person = await admin.get('/enterprise/people/' + person.id);
  await admin.api(
    'PUT',
    '/enterprise/people/' + person.id + '/role',
    command({
      expectedVersion: person.version,
      role: 'DEPARTMENT_ADMIN',
      managementScopes: [{ departmentId: d.id, includeChildren: true }]
    })
  );
  await loginPage(page, 'ai.reader');
  await expect(page.getByRole('menuitem', { name: /模型与 Provider/ })).toHaveCount(0);
  let aiReads = 0;
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/enterprise/ai/')) aiReads++;
  });
  await page.goto('/admin/models');
  await expect(page.getByText('仅企业管理员可以管理模型和 Provider', { exact: true })).toBeVisible();
  expect(aiReads).toBe(0);
});

test('账号读取被拒绝后，后续 503 不重新开放页面；成功核对后输入仍为空', async ({ page, admin }) => {
  const value = await provider(admin);
  await loginPage(page, 'test.admin');
  await openProvider(page, value.id);
  const dialog = await openReplacement(page);
  await dialog.getByLabel('新 API Key', { exact: true }).fill('仅用于输入清除验收 ' + randomUUID());
  let status = 403;
  await page.route('**/enterprise/auth/me', route =>
    route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify({
        code: status,
        errorCode: status === 403 ? 'FORBIDDEN' : 'SERVICE_UNAVAILABLE',
        msg: status === 403 ? '权限已撤销' : '账号服务暂不可用'
      })
    })
  );
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('读取账号信息失败', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  status = 503;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('账号服务暂不可用', { exact: true })).toBeVisible();
  await expect(page.getByText('读取账号信息失败', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '替换凭据', exact: true })).toHaveCount(0);
  await page.unroute('**/enterprise/auth/me');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('button', { name: '替换凭据', exact: true })).toBeVisible();
  const reopened = await openReplacement(page);
  expect((await reopened.getByLabel('新 API Key', { exact: true }).inputValue()).length).toBe(0);
});

test('会话撤销清除秘密并停止页面读取', async ({ page, admin }) => {
  const value = await provider(admin);
  await loginPage(page, 'test.admin');
  await openProvider(page, value.id);
  const dialog = await openReplacement(page);
  const secret = '会话秘密 ' + randomUUID();
  await dialog.getByLabel('新 API Key', { exact: true }).fill(secret);
  // Logout only the browser session through the real API; the fixture administrator remains available to verify no write.
  await page.evaluate(async () => {
    const token = sessionStorage.getItem('DasWork-enterprise-session');
    await fetch('/api/enterprise/auth/logout', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: '{}'
    });
  });
  await dialog.getByLabel('原因', { exact: true }).fill('撤销后尝试预览');
  await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/admin\/login$/);
  expect((await admin.get('/enterprise/ai/providers/' + value.id)).credentialSummary.configured).toBe(false);
  expect(
    await page.evaluate(value => Object.values(sessionStorage).some(item => String(item).includes(value)), secret)
  ).toBe(false);
});

test('筛选返回保持 URL，窄屏和键盘不会产生异常或嵌套弹窗', async ({ page, admin }, testInfo) => {
  const value = await provider(admin, '筛选供应商');
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.name));
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=providers&search=' + encodeURIComponent('筛选') + '&page=1&pageSize=50');
  await page.getByRole('button', { name: value.name, exact: true }).click();
  await page.getByRole('button', { name: '返回列表', exact: true }).click();
  expect(new URL(page.url()).searchParams.get('search')).toBe('筛选');
  expect(new URL(page.url()).searchParams.get('pageSize')).toBe('50');
  await page.setViewportSize({ width: 960, height: 800 });
  await page.getByRole('button', { name: value.name, exact: true }).click();
  await page.getByRole('button', { name: '编辑配置', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '编辑 Provider 配置', exact: true });
  await dialog.getByLabel('名称', { exact: true }).focus();
  for (let count = 0; count < 16; count++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
  }
  await dialog.getByLabel('名称', { exact: true }).fill('未提交的编辑');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await dialog.getByRole('button', { name: '继续编辑', exact: true }).click();
  await expect(dialog.getByLabel('名称', { exact: true })).toHaveValue('未提交的编辑');
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  await dialog.getByRole('button', { name: '放弃并清除输入', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await testInfo.attach('A04 窄屏 Provider 详情', { body: await page.screenshot(), contentType: 'image/png' });
  expect(errors).toEqual([]);
});
