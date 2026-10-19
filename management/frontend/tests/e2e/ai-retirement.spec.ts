import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, loginPage, command, type Enterprise, type Deployment } from '../fixtures/enterprise.js';

async function draft(admin: Enterprise, deployment: Deployment) {
  const provider = await admin.post(
    '/enterprise/ai/providers',
    command({
      expectedVersion: undefined,
      name: '退役页面供应商',
      protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
      endpoint: 'https://api.provider.test/v1'
    })
  );
  const model = await admin.post(
    '/enterprise/ai/models',
    command({
      expectedVersion: undefined,
      alias: 'retirement-' + randomUUID().slice(0, 8),
      displayName: '待退役草稿'
    })
  );
  const snapshot = {
    modelId: model.id, revision: '1', providerId: provider.id, providerConfigVersion: '1',
    credentialVersion: null, upstreamModel: null, upstreamVersionOrAlias: null,
    inputTypes: [], contextTokens: null, maxOutputTokens: null, requiredCapabilities: [],
    configDigest: 'a'.repeat(64), missingFields: ['credentialVersion'], retiredAt: null
  };
  const literal = JSON.stringify(snapshot).replaceAll("'", "''");
  await deployment.sql(`begin;
    insert into enterprise_ai_model_revision(model_id,revision,provider_id,provider_config_version,config_digest,snapshot)
    values(${model.id},1,${provider.id},1,'${snapshot.configDigest}','${literal}'::jsonb);
    update enterprise_ai_model set version=2,next_revision=2 where id=${model.id}; commit;`);
  return admin.get(`/enterprise/ai/models/${model.id}`);
}
async function open(page: Page, modelId: string) {
  await page.goto('/admin/models?tab=models&modelId=' + modelId);
  await page.getByRole('button', { name: '1', exact: true }).click();
  await page.getByRole('button', { name: '退役此映射', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '退役映射', exact: true });
  await expect(dialog.getByRole('button', { name: '确认退役', exact: true })).toBeDisabled();
  await dialog.getByLabel('原因', { exact: true }).fill('页面确认已结清的草稿映射');
  await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
  await expect(dialog.getByText('影响截点', { exact: false })).toBeVisible();
  return dialog;
}
async function completed(admin: Enterprise, operationId: string) {
  await expect
    .poll(async () => (await admin.get('/enterprise/ai/operations/' + operationId)).state, { timeout: 45_000 })
    .toBe('SUCCEEDED');
}

test('真实页面预览后返回 202 原操作，刷新仍能查进度并保留已退役历史', async ({ page, admin, deployment }) => {
  const model = await draft(admin, deployment);
  await loginPage(page, 'test.admin');
  const dialog = await open(page, model.id);
  await expect(dialog.getByRole('button', { name: '确认退役', exact: true })).toBeEnabled();
  await expect(dialog.getByText('尚不可核对', { exact: true })).toHaveCount(4);
  await page.screenshot({ path: test.info().outputPath('retirement-preview.png'), fullPage: true });
  const accepted = page.waitForResponse(
    r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/retire')
  );
  await dialog.getByRole('button', { name: '确认退役', exact: true }).click();
  const response = await accepted;
  expect(response.status()).toBe(202);
  const receipt = (await response.json()).data;
  await expect(page).toHaveURL(new RegExp('operationId=' + receipt.operationId));
  await completed(admin, receipt.operationId);
  await page.reload();
  await expect(page.getByText('已完成', { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('retirement-operation.png'), fullPage: true });
  await page.getByRole('button', { name: '停止查看并返回', exact: true }).click();
  await page.getByRole('button', { name: '1', exact: true }).click();
  await expect(page.getByRole('button', { name: '退役此映射', exact: true })).toBeDisabled();
  await expect(page.getByText('尚未退役', { exact: true })).toHaveCount(0);
  expect((await admin.get(`/enterprise/ai/models/${model.id}`)).version).toBe('3');
  expect((await admin.get(`/enterprise/ai/models/${model.id}/revisions`)).total).toBe(1);
  expect(await deployment.sql("select count(*) from enterprise_audit where action='AI_REVISION_RETIRED'")).toBe('1');
});

test('预览后真实并发修改返回冲突；读取当前版本后必须重新预览同一映射', async ({ page, admin, deployment }) => {
  const model = await draft(admin, deployment);
  await loginPage(page, 'test.admin');
  const dialog = await open(page, model.id);
  await admin.api(
    'PUT',
    `/enterprise/ai/models/${model.id}`,
    command({
      expectedVersion: model.version,
      displayName: '已被其他管理员修改',
      description: '真实并发修改'
    })
  );
  await dialog.getByRole('button', { name: '确认退役', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '读取当前版本后重新确认', exact: true })).toBeVisible();
  expect(await deployment.sql("select count(*) from enterprise_ai_operation where kind='REVISION_RETIRE'")).toBe('0');
  await dialog.getByRole('button', { name: '读取当前版本后重新确认', exact: true }).click();
  await expect(dialog.getByText('模型 已被其他管理员修改 · 映射 1 · 模型版本 3', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '确认退役', exact: true })).toBeDisabled();
  await expect(dialog.getByText('影响截点', { exact: false })).toHaveCount(0);
  await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '确认退役', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: '确认退役', exact: true }).click();
  await expect(page).toHaveURL(/operationId=/);
  await completed(admin, new URL(page.url()).searchParams.get('operationId')!);
  expect((await admin.get(`/enterprise/ai/models/${model.id}`)).version).toBe('4');
});

test('真实提交成功后丢失响应，浏览器只查询原编号而不重复退役', async ({ page, admin, deployment }) => {
  const model = await draft(admin, deployment);
  await loginPage(page, 'test.admin');
  const dialog = await open(page, model.id);
  const writes: string[] = [];
  let originalOperation = '';
  // Forward the actual request and lose only its committed response; never fabricate a business response.
  await page.route('**/api/enterprise/ai/models/*/revisions/*/retire', async route => {
    writes.push(route.request().postDataJSON().commandId);
    const response = await route.fetch();
    expect(response.status()).toBe(202);
    originalOperation = (await response.json()).data.operationId;
    await route.abort('failed');
  });
  await dialog.getByRole('button', { name: '确认退役', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '查询原操作结果', exact: true })).toBeVisible();
  expect(writes).toHaveLength(1);
  expect((await admin.get('/enterprise/commands/' + writes[0])).result.operationId).toBe(originalOperation);
  await page.unroute('**/api/enterprise/ai/models/*/revisions/*/retire');
  await dialog.getByRole('button', { name: '查询原操作结果', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('operationId=' + originalOperation));
  await completed(admin, originalOperation);
  expect(writes).toHaveLength(1);
  expect(await deployment.sql("select count(*) from enterprise_ai_operation where kind='REVISION_RETIRE'")).toBe('1');
  expect(await deployment.sql("select count(*) from enterprise_audit where action='AI_REVISION_RETIRED'")).toBe('1');
});

test('原退役审计失败保留 UNKNOWN；页面阻止另建操作并显式恢复原操作', async ({ page, admin, deployment }) => {
  const model = await draft(admin, deployment);
  let operationId = '';
  await deployment.sql(`create function retirement_browser_audit_failure() returns trigger language plpgsql as $$ begin
    if new.action='AI_REVISION_RETIRED' then raise exception 'test retirement audit failure'; end if; return new; end; $$;
    create trigger retirement_browser_audit_failure before insert on enterprise_audit for each row execute function retirement_browser_audit_failure();`);
  try {
    const preview = await admin.post('/enterprise/ai/impacts:preview', {
      action: 'REVISION_RETIRE',
      targetId: model.id,
      expectedVersion: model.version,
      proposed: { revision: '1' }
    });
    const receipt = await admin.post(
      `/enterprise/ai/models/${model.id}/revisions/1/retire`,
      command({
        expectedVersion: model.version,
        previewId: preview.previewId
      }),
      202
    );
    operationId = receipt.operationId;
    await expect
      .poll(async () => (await admin.get('/enterprise/ai/operations/' + receipt.operationId)).state, {
        timeout: 45_000
      })
      .toBe('UNKNOWN');
    await loginPage(page, 'test.admin');
    const dialog = await open(page, model.id);
    await expect(dialog.getByText('原退役操作仍在进行', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: '确认退役', exact: true })).toBeDisabled();
    expect((await admin.get(`/enterprise/ai/models/${model.id}/revisions/1`)).retiredAt).toBeNull();
    expect(await deployment.sql("select count(*) from enterprise_ai_operation where kind='REVISION_RETIRE'")).toBe('1');
  } finally {
    await deployment.sql(
      'drop trigger retirement_browser_audit_failure on enterprise_audit; drop function retirement_browser_audit_failure();'
    );
  }
  await page.goto('/admin/models?tab=models&modelId=' + model.id + '&operationId=' + operationId);
  await expect(page.getByText('结果待核对', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '核对现状', exact: true }).click();
  const recovery = page.getByRole('dialog', { name: '核对现状', exact: true });
  await recovery.getByLabel('原因', { exact: true }).fill('实际审计故障已恢复，核对原退役');
  await recovery.getByRole('button', { name: '提交显式命令', exact: true }).click();
  await expect(recovery).toHaveCount(0);
  await completed(admin, operationId);
  expect(await deployment.sql("select count(*) from enterprise_ai_operation where kind='REVISION_RETIRE'")).toBe('1');
  expect(await deployment.sql("select count(*) from enterprise_audit where action='AI_REVISION_RETIRED'")).toBe('1');
});
