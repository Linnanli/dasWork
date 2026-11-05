import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test, expect, loginPage, type Enterprise } from '../fixtures/enterprise.js';

// Explicit transport fixtures exercise failure UI; actual native deletion has a separate positive chain.
async function fixture(page: Page, admin: Enterprise, kind: 'model' | 'credential', enabled = false) {
  const object =
    kind === 'model'
      ? await admin.post('/enterprise/ai/models', {
          commandId: randomUUID(),
          reason: '删除交互夹具',
          alias: 'delete-' + randomUUID().slice(0, 8),
          displayName: '待删除模型'
        })
      : await admin.post('/enterprise/ai/providers', {
          commandId: randomUUID(),
          reason: '删除交互夹具',
          name: '待删除凭据来源',
          protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
          endpoint: 'https://api.provider.test/v1'
        });
  const path = `/api/enterprise/ai/${kind === 'model' ? 'models' : 'providers'}/${object.id}`;
  const deletionPath = path + (kind === 'model' ? '/configuration/deletion' : '/credentials/deletion');
  const h = {
    version: object.version as string,
    generation: '1',
    enabled,
    state: 'NOT_REQUESTED',
    post: 'SUCCESS',
    read: 'SUCCESS',
    currentTarget: true,
    original: undefined as Record<string, any> | undefined,
    writes: [] as Record<string, any>[],
    reads: [] as (string | null)[],
    genericReads: 0
  };
  const value = () => ({
    contractVersion: 'LITELLM_NATIVE_V1',
    executionBackend: 'LITELLM_DB_API',
    ...(kind === 'model'
      ? { modelId: object.id, modelVersion: h.version, scope: 'PROCESS_LOCAL' }
      : {
          providerId: object.id,
          providerVersion: h.version,
          scope: 'WORKER_LOCAL',
          credentialGeneration: h.generation,
          nativeCredentialName: 'dw-provider-' + object.id + '-managed',
          currentTarget: h.currentTarget
        }),
    commandId: h.original?.commandId ?? null,
    state: h.state,
    acknowledgedAt: h.state === 'DELETED' ? '2026-11-01T00:00:00Z' : null,
    observedAt: h.state === 'DELETED' ? '2026-11-01T00:00:01Z' : null,
    errorCode: null,
    visibility: h.state === 'DELETED' ? (kind === 'model' ? 'NOT_VISIBLE' : 'ABSENT') : 'NOT_CHECKED'
  });
  await page.route(new RegExp(path + '(?:\\?.*)?$'), route =>
    route.fulfill({ json: { code: 200, data: { ...object, version: h.version, enabled: h.enabled } } })
  );
  await page.route('**' + deletionPath + '*', async route => {
    const req = route.request();
    expect(req.headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
    if (req.method() === 'DELETE') {
      const input = req.postDataJSON();
      h.writes.push(input);
      expect(input.confirmed).toBe(true);
      expect(Object.keys(input).sort()).toEqual(
        [
          'commandId',
          'confirmed',
          'contractVersion',
          'executionBackend',
          'expectedVersion',
          ...(kind === 'credential' ? ['expectedCredentialGeneration'] : []),
          'reason'
        ].sort()
      );
      h.version = String(BigInt(h.version) + 1n);
      h.generation = String(BigInt(h.generation) + 1n);
      if (h.post === 'CONFLICT') return route.fulfill({ status: 409, json: { code: 409, msg: '合成删除冲突' } });
      h.original = input;
      h.state = 'SENDING';
      if (h.post === 'LOST') return route.fulfill({ status: 503, json: { code: 503, msg: '合成删除回执丢失' } });
    } else {
      expect(req.method()).toBe('GET');
      const selected = new URL(req.url()).searchParams.get('commandId');
      h.reads.push(selected);
      if (h.read === 'FAILURE') return route.fulfill({ status: 503, json: { code: 503, msg: '合成删除读取失败' } });
      if (selected && h.read === 'ABSENT')
        return route.fulfill({ status: 404, json: { code: 404, msg: '合成未查到原命令' } });
      if (selected && h.read === 'FORBIDDEN')
        return route.fulfill({ status: 403, json: { code: 403, msg: '合成撤权' } });
      if (selected && h.read === 'WRONG')
        return route.fulfill({ json: { code: 200, data: { ...value(), commandId: randomUUID() } } });
    }
    return route.fulfill({ json: { code: 200, data: value() } });
  });
  await page.route('**/api/enterprise/commands/*', route => {
    h.genericReads++;
    return route.abort();
  });
  await loginPage(page, 'test.admin');
  const open = async () => {
    await page.goto(
      kind === 'model' ? '/admin/models?modelId=' + object.id : '/admin/models?tab=providers&providerId=' + object.id
    );
    if (kind === 'credential') await page.getByRole('tab', { name: 'LiteLLM 凭据', exact: true }).click();
  };
  await open();
  const card = page.getByTestId('native-delete-' + kind);
  await expect(card.getByText('当前状态：尚未提交删除', { exact: true })).toBeVisible();
  const submit = card.getByRole('button', {
    name: kind === 'model' ? '确认删除模型配置' : '确认删除供应商凭据',
    exact: true
  });
  const confirm = async () => {
    await card.getByLabel('删除原因', { exact: true }).fill('  管理员明确删除  ');
    await card.getByRole('checkbox').check();
  };
  return { h, card, submit, confirm, open };
}

for (const kind of ['model', 'credential'] as const) {
  test(`${kind} 删除确认：只发一次，未知只查原结果，刷新后可查回历史`, async ({ page, admin }) => {
    const { h, card, submit, confirm, open } = await fixture(page, admin, kind);
    await expect(submit).toBeDisabled();
    await confirm();
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(card.getByText('删除已受理，结果待核对', { exact: true })).toBeVisible();
    await expect(submit).toBeDisabled();
    expect(h.writes).toHaveLength(1);
    expect(h.writes[0].reason).toBe('管理员明确删除');
    const original = h.original!.commandId;
    h.state = 'DELETED';
    await card.getByRole('button', { name: '查询原删除结果', exact: true }).click();
    await expect(card.getByText('原删除已确认，历史记录保留', { exact: true })).toBeVisible();
    await open();
    await card.getByLabel('原删除命令编号', { exact: true }).fill(original);
    await card.getByRole('button', { name: '查询原删除结果', exact: true }).click();
    await expect(card.getByText('原删除已确认，历史记录保留', { exact: true })).toBeVisible();
    h.read = 'FAILURE';
    await card.getByRole('button', { name: '查询原删除结果', exact: true }).click();
    await expect(card.getByText('原删除查询失败，旧结果已隐藏；请保留原编号继续查询。', { exact: true })).toBeVisible();
    await expect(card.getByText('原删除已确认，历史记录保留', { exact: true })).toHaveCount(0);
    await expect(submit).toBeDisabled();
    expect(h.writes).toHaveLength(1);
    expect(h.genericReads).toBe(0);
  });
  test(`${kind} 丢响应：原 GET 404 或错命令均不能重发`, async ({ page, admin }) => {
    const { h, card, submit, confirm } = await fixture(page, admin, kind);
    h.post = 'LOST';
    h.read = 'ABSENT';
    await confirm();
    await submit.click();
    await expect(card.getByText('合成删除回执丢失', { exact: true })).toBeVisible();
    const query = card.getByRole('button', { name: '查询原操作结果', exact: true });
    await query.click();
    await expect(card.getByText('未查到原操作结果，请保留编号继续查询；不会重发命令。', { exact: true })).toBeVisible();
    h.read = 'WRONG';
    await query.click();
    await expect(card.getByText('删除结果与目标或原命令不符，请保留编号查询原结果', { exact: true })).toBeVisible();
    await expect(submit).toBeDisabled();
    expect(h.writes).toHaveLength(1);
    h.read = 'SUCCESS';
    h.state = 'UNKNOWN';
    await query.click();
    await expect(card.getByText('删除结果未知，请查询原结果', { exact: true })).toBeVisible();
    await expect(submit).toBeDisabled();
    expect(h.genericReads).toBe(0);
    expect(h.writes).toHaveLength(1);
  });
  test(`${kind} 冲突后须重新核对及勾选，新命令使用新版本/代次`, async ({ page, admin }) => {
    const { h, card, submit, confirm } = await fixture(page, admin, kind);
    h.post = 'CONFLICT';
    await confirm();
    await submit.click();
    await expect(
      card.getByText('目标、版本或绑定条件已变化，请核对当前删除状态并重新确认。', { exact: true })
    ).toBeVisible();
    await expect(submit).toBeDisabled();
    await card.getByRole('button', { name: '核对当前删除状态', exact: true }).click();
    await expect(card.getByRole('checkbox')).not.toBeChecked();
    await expect(submit).toBeDisabled();
    h.post = 'SUCCESS';
    await confirm();
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(card.getByText('删除已受理，结果待核对', { exact: true })).toBeVisible();
    expect(h.writes).toHaveLength(2);
    expect(h.writes[1].commandId).not.toBe(h.writes[0].commandId);
    expect(h.writes[1].expectedVersion).toBe(String(BigInt(h.writes[0].expectedVersion) + 1n));
    if (kind === 'credential') expect(h.writes[1].expectedCredentialGeneration).toBe('2');
  });
}
test('启用模型不能确认删除；删除卡不发送停用或自动退役', async ({ page, admin }) => {
  const { card, submit, h } = await fixture(page, admin, 'model', true);
  await expect(card.getByText('请先停用模型，再核对删除状态', { exact: true })).toBeVisible();
  await expect(card.getByRole('checkbox')).toBeDisabled();
  await expect(submit).toBeDisabled();
  expect(h.writes).toHaveLength(0);
});
test('凭据重新保存后，原删除终态保留，确认新代次才可提交新删除', async ({ page, admin }) => {
  const { card, submit, h, confirm } = await fixture(page, admin, 'credential');
  await confirm();
  await submit.click();
  await expect(card.getByText('删除已受理，结果待核对', { exact: true })).toBeVisible();
  h.state = 'DELETED';
  h.currentTarget = false;
  h.generation = '3';
  h.version = String(BigInt(h.version) + 1n);
  await card.getByRole('button', { name: '核对当前删除状态', exact: true }).click();
  await expect(card.getByText('当前状态：当前凭据已变化，原删除记录仅作历史', { exact: true })).toBeVisible();
  await expect(card.getByRole('checkbox')).not.toBeChecked();
  await expect(submit).toBeDisabled();
  await confirm();
  await expect(submit).toBeEnabled();
  await submit.click();
  expect(h.writes).toHaveLength(2);
  expect(h.writes[1].expectedCredentialGeneration).toBe('3');
  expect(h.writes[1].commandId).not.toBe(h.writes[0].commandId);
});
test('原删除查询撤权后清除管理员页面和旧回执', async ({ page, admin }) => {
  const { card, h, confirm, submit } = await fixture(page, admin, 'model');
  await confirm();
  await submit.click();
  await expect(card.getByText('删除已受理，结果待核对', { exact: true })).toBeVisible();
  h.read = 'FORBIDDEN';
  await card.getByRole('button', { name: '查询原删除结果', exact: true }).click();
  await expect(page.getByText('模型管理权限或会话已失效', { exact: true })).toBeVisible();
  await expect(card).toHaveCount(0);
  expect(h.writes).toHaveLength(1);
});
