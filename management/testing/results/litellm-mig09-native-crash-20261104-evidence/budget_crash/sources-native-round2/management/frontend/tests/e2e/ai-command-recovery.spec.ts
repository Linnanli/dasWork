import type { Page } from '@playwright/test';
import { holdDatabaseLock } from '../fixtures/credential-faults.js';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

async function fillProvider(page: Page) {
  await page.getByRole('button', { name: '新建 Provider', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新建 Provider', exact: true });
  await dialog.getByLabel('名称', { exact: true }).fill('待确认供应商');
  await dialog.getByLabel('协议', { exact: true }).click();
  await page.getByRole('option', { name: 'OpenAI Chat Completions 草稿', exact: true }).click();
  await dialog.getByLabel('服务地址', { exact: true }).fill('https://api.provider.test/v1');
  await dialog.getByLabel('原因', { exact: true }).fill('原命令恢复');
  return dialog;
}

test('提交前强制终止 Java，没有半成功；浏览器查询 404 后显式重传原编号', async ({ page, admin, deployment }) => {
  test.setTimeout(300_000);
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=providers');
  const dialog = await fillProvider(page);
  const writes: string[] = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/enterprise/ai/providers')
      writes.push(request.postDataJSON().commandId);
  });
  const key = 608217;
  const unlock = await holdDatabaseLock(deployment, key);
  await deployment.sql(`create function t02_before_commit() returns trigger language plpgsql as $$ begin
    if new.command_type='AI_PROVIDER_CREATE' then perform pg_advisory_lock(${key}); end if; return new; end; $$;
    create trigger t02_before_commit before insert on enterprise_command for each row execute function t02_before_commit();`);
  let running = true;
  try {
    await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
    await expect
      .poll(() =>
        deployment.sql(`select count(*) from pg_locks where locktype='advisory' and objid=${key} and not granted`)
      )
      .toBe('1');
    expect(await deployment.sql('select count(*) from enterprise_ai_provider')).toBe('0');
    await deployment.compose(['kill', '-s', 'SIGKILL', 'backend']);
    running = false;
    await expect(dialog.getByRole('button', { name: '查询原操作结果', exact: true })).toBeVisible();
    expect(writes).toHaveLength(1);
    expect(await deployment.sql(`select count(*) from enterprise_command where command_id='${writes[0]}'`)).toBe('0');
    expect(await deployment.sql(`select count(*) from enterprise_command_claim where command_id='${writes[0]}'`)).toBe(
      '0'
    );
    expect(await deployment.sql("select count(*) from enterprise_audit where action='AI_PROVIDER_CREATE'")).toBe('0');
    await unlock();
    await deployment.sql('drop trigger t02_before_commit on enterprise_command; drop function t02_before_commit();');
    await deployment.restartBackend();
    running = true;
    await dialog.getByRole('button', { name: '查询原操作结果', exact: true }).click();
    await expect(dialog.getByRole('button', { name: '重试原操作（相同编号）', exact: true })).toBeVisible();
    expect(writes).toHaveLength(1);
    await dialog.getByRole('button', { name: '重试原操作（相同编号）', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(writes).toHaveLength(2);
    expect(writes[1]).toBe(writes[0]);
    expect((await admin.get('/enterprise/ai/providers')).total).toBe(1);
    expect(await deployment.sql("select count(*) from enterprise_audit where action='AI_PROVIDER_CREATE'")).toBe('1');
    expect((await admin.get('/enterprise/commands/' + writes[0])).result.name).toBe('待确认供应商');
  } finally {
    await unlock();
    await deployment.sql(
      'drop trigger if exists t02_before_commit on enterprise_command; drop function if exists t02_before_commit();'
    );
    if (!running) await deployment.restartBackend();
  }
});

test('真实 PG 不可用保持待确认；恢复后先查询再原编号重试', async ({ page, admin, deployment }) => {
  test.setTimeout(300_000);
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=providers');
  const dialog = await fillProvider(page);
  const writes: string[] = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/enterprise/ai/providers')
      writes.push(request.postDataJSON().commandId);
  });
  await deployment.compose(['stop', 'postgres']);
  try {
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.getByText('暂时无法核对账号信息', { exact: true })).toBeVisible({ timeout: 45_000 });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: '确认保存', exact: true }).click();
    await expect(dialog.getByRole('button', { name: '查询原操作结果', exact: true })).toBeVisible({ timeout: 45_000 });
    expect(writes).toHaveLength(1);
    const response = await admin.get('/enterprise/commands/' + writes[0], 503);
    expect(response.errorCode).toBe('INITIALIZATION_BLOCKED');
    const path = '/api/enterprise/commands/' + writes[0];
    const unavailable = Promise.race([
      page
        .waitForResponse(result => new URL(result.url()).pathname === path, { timeout: 45_000 })
        .then(result => result.status()),
      page
        .waitForEvent('requestfailed', {
          predicate: request => new URL(request.url()).pathname === path,
          timeout: 45_000
        })
        .then(() => 'CONNECTION_FAILED')
    ]);
    await dialog.getByRole('button', { name: '查询原操作结果', exact: true }).click();
    expect([503, 'CONNECTION_FAILED']).toContain(await unavailable);
    await expect(dialog.getByRole('button', { name: '查询原操作结果', exact: true })).toBeEnabled();
    await expect(dialog.getByRole('button', { name: '重试原操作（相同编号）', exact: true })).toHaveCount(0);
    expect(writes).toHaveLength(1);
  } finally {
    await deployment.compose(['start', 'postgres']);
    await deployment.waitReady();
  }
  await dialog.getByRole('button', { name: '查询原操作结果', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '重试原操作（相同编号）', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: '重试原操作（相同编号）', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes[1]).toBe(writes[0]);
  expect((await admin.get('/enterprise/ai/providers')).total).toBe(1);
  expect(await deployment.sql("select count(*) from enterprise_audit where action='AI_PROVIDER_CREATE'")).toBe('1');
});
