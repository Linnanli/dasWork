import { randomUUID } from 'node:crypto';
import type { NativeCredentialVersionView } from '../../src/api/enterprise/aiTypes.js';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

const nativeHeader = 'LITELLM_NATIVE_V1';
const mutation = (fields: object) => ({ commandId: randomUUID(), reason: '原生凭据查询验收', ...fields });

test('LiteLLM 凭据页使用真实独立查询，刷新不创建写操作且不展示旧凭据入口', async ({ page, admin, deployment }) => {
  const provider = await admin.post(
    '/enterprise/ai/providers',
    mutation({
      name: '原生只读供应商',
      protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
      endpoint: 'https://api.provider.test/v1'
    })
  );
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=providers&providerId=' + provider.id);
  const response = page.waitForResponse(
    r => r.url().includes('/credential-versions') && r.request().headers()['x-daswork-ai-contract'] === nativeHeader
  );
  await page.getByRole('tab', { name: 'LiteLLM 凭据', exact: true }).click();
  expect((await response).status()).toBe(200);
  const pane = page.getByRole('tabpanel', { name: 'LiteLLM 凭据', exact: true });
  await expect(pane.getByText('暂无记录', { exact: true })).toBeVisible();
  await expect(pane.getByRole('button', { name: '保存凭据', exact: true })).toBeDisabled();
  await expect(pane.getByRole('button', { name: '新建凭据版本', exact: true })).toHaveCount(0);
  await expect(pane.getByText('原生凭据直接保存，历史版本记录保留查询', { exact: true })).toBeVisible();
  await expect(pane.getByText('保存允许覆盖同一凭据。查询仅反映当前服务进程，不能证明本次输入值或模型采用情况。', { exact: true })).toBeVisible();
  await expect(pane.getByRole('button', { name: /删除/ })).toHaveCount(0);
  const refreshed = page.waitForResponse(
    r => r.url().includes('/credential-versions') && r.request().headers()['x-daswork-ai-contract'] === nativeHeader
  );
  await pane.getByRole('button', { name: '刷新凭据记录', exact: true }).click();
  expect((await refreshed).status()).toBe(200);
  await expect(page.getByRole('tab', { name: '历史凭据与引用', exact: true })).toHaveCount(0);
  expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
  expect(
    await deployment.sql("select count(*) from enterprise_command where command_type like 'AI_NATIVE_CREDENTIAL_%'")
  ).toBe('0');
});

test('状态展示夹具：存在记录不等于写入确认或采用，未知引用保留，失败后不回落历史接口', async ({
  page,
  admin,
  deployment
}) => {
  const provider = await admin.post(
    '/enterprise/ai/providers',
    mutation({
      name: '原生状态展示供应商',
      protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
      endpoint: 'https://api.provider.test/v1'
    })
  );
  const operation = randomUUID(),
    at = '2026-10-15T12:00:00Z';
  const base: NativeCredentialVersionView = {
    providerConfigVersion: '1',
    contractVersion: nativeHeader,
    executionBackend: 'LITELLM_DB_API',
    credentialVersion: '901',
    fieldNames: ['apiKey'],
    state: 'ADOPTION_UNVERIFIED',
    operationId: operation,
    operationState: 'RECOVERY_REQUIRED',
    operationPhase: 'VERIFYING_NATIVE',
    cancelRequested: false,
    sendState: 'SEND_CLAIMED',
    writeAcknowledged: true,
    writeAcknowledgedAt: at,
    nativeObservation: { presence: 'PRESENT', observedAt: at, scope: 'CONFIGURED_ENDPOINT' },
    adoptionState: 'UNVERIFIED',
    references: {
      businessOperations: 1,
      nativeModelMappings: 2,
      runtimeUses: null,
      complete: false,
      incompleteReason: 'NATIVE_REFERENCE_CENSUS_UNAVAILABLE'
    },
    createdAt: at,
    updatedAt: at
  };
  let reads = 0,
    nativeFailure = false,
    legacyReads = 0;
  await page.route('**/api/enterprise/ai/providers/' + provider.id + '/credential-versions*', async route => {
    if (route.request().headers()['x-daswork-ai-contract'] !== nativeHeader) {
      legacyReads++;
      return route.continue();
    }
    reads++;
    if (nativeFailure) return route.fulfill({ status: 503, json: { code: 503, message: '原生查询暂不可用' } });
    await route.fulfill({
      json: {
        code: 200,
        data: {
          items: [
            base,
            {
              ...base,
              credentialVersion: '902',
              state: 'WRITE_UNCONFIRMED',
              references: { ...base.references, nativeModelMappings: null },
              writeAcknowledged: false,
              writeAcknowledgedAt: null
            },
            {
              ...base,
              credentialVersion: '903',
              state: 'CANCELLED_NOT_SENT',
              references: { ...base.references, nativeModelMappings: 0 },
              sendState: 'NOT_STARTED',
              operationState: 'CANCELLED',
              cancelRequested: true,
              writeAcknowledged: false,
              writeAcknowledgedAt: null,
              nativeObservation: { presence: 'UNKNOWN', observedAt: null, scope: 'CONFIGURED_ENDPOINT' }
            },
            { ...base, credentialVersion: '904', state: 'CLEANUP_REQUIRED', cancelRequested: true }
          ],
          total: 4,
          page: 1,
          pageSize: 20,
          asOf: at
        }
      }
    });
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?tab=providers&providerId=' + provider.id);
  await page.getByRole('tab', { name: 'LiteLLM 凭据', exact: true }).click();
  const pane = page.getByRole('tabpanel', { name: 'LiteLLM 凭据', exact: true });
  await expect(pane.getByText('采用情况待核验', { exact: true })).toBeVisible();
  const unknown = pane.getByRole('row').filter({ hasText: '902' });
  await expect(unknown.getByText('写入结果待确认', { exact: true })).toBeVisible();
  await expect(unknown.getByText('未确认', { exact: true })).toBeVisible();
  await expect(unknown.getByText('已发现', { exact: true })).toBeVisible();
  await expect(pane.getByText('已取消，未发送', { exact: true })).toBeVisible();
  await expect(pane.getByText('已取消，待清理', { exact: true })).toBeVisible();
  await expect(unknown.getByText('业务操作 1 · 已登记原生模型 未知 · 运行中引用 未知', { exact: true })).toBeVisible();
  await expect(
    pane
      .getByRole('row')
      .filter({ hasText: '901' })
      .getByText('业务操作 1 · 已登记原生模型 2 · 运行中引用 未知', { exact: true })
  ).toBeVisible();
  await expect(
    pane
      .getByRole('row')
      .filter({ hasText: '903' })
      .getByText('业务操作 1 · 已登记原生模型 0 · 运行中引用 未知', { exact: true })
  ).toBeVisible();
  await expect(pane.getByText('可引用', { exact: true })).toHaveCount(0);
  await expect(pane.getByRole('button', { name: /删除/ })).toHaveCount(0);
  nativeFailure = true;
  await pane.getByRole('button', { name: '刷新凭据记录', exact: true }).click();
  await expect(pane.getByText('原生查询暂不可用', { exact: true })).toBeVisible();
  await expect(unknown).toBeVisible();
  expect(reads).toBe(2);
  expect(legacyReads).toBe(0);
  await unknown.getByRole('button', { name: '查看操作', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('operationId=' + operation));
  expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
});
