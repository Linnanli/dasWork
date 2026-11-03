import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-management.js';

const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' } as const;
test.skip(
  process.env.MANAGEMENT_NATIVE_BROWSER !== 'true',
  'Requires an explicitly verified installed native runtime image'
);

// Actual public HTTP and native runtime; no browser response substitution, paid inference or license mock.
test('真实页面保护停用模型绑定，删除模型后手动删除凭据，原结果与后续保存保持独立', async ({
  page,
  admin,
  deployment
}, testInfo) => {
  test.setTimeout(240_000);
  const caps = await admin.get('/enterprise/ai/capabilities');
  expect(caps.nativeCredentials.deleteReady).toBe(true);
  const provider = await admin.post('/enterprise/ai/providers', {
    commandId: randomUUID(),
    reason: '原生删除页面联调',
    name: '删除联调来源',
    protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
    endpoint: 'https://api.provider.test/v1'
  });
  const put = async (path: string, input: unknown) => {
    const response = await fetch(deployment.baseURL + '/api' + path, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        clientid: 'enterprise-web',
        Authorization: 'Bearer ' + admin.token,
        'X-Daswork-AI-Contract': contract.contractVersion
      },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(60_000)
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.code).toBe(200);
    return body.data;
  };
  const saveCredential = () =>
    put('/enterprise/ai/providers/' + provider.id + '/credentials', {
      ...contract,
      reason: '仅写入合成凭据，不调用供应商',
      apiKey: 'synthetic-deletion-' + randomUUID()
    });
  await saveCredential();
  const model = await admin.post('/enterprise/ai/models', {
    commandId: randomUUID(),
    reason: '原生删除页面联调',
    alias: 'delete-' + randomUUID().slice(0, 8),
    displayName: '删除联调模型'
  });
  const configured = await put('/enterprise/ai/models/' + model.id + '/configuration', {
    ...contract,
    commandId: randomUUID(),
    reason: '保存待删除模型',
    expectedVersion: model.version,
    mapping: {
      providerId: provider.id,
      providerConfigVersion: '1',
      upstreamModel: 'openai/synthetic-deletion',
      upstreamVersionOrAlias: 'fixture',
      inputTypes: ['TEXT'],
      contextTokens: 8192,
      maxOutputTokens: 1024,
      requiredCapabilities: []
    },
    pricing: {
      currency: 'CNY',
      changes: {
        input_cost_per_token: { action: 'SET', unit: 'CNY_PER_MILLION_TOKENS', amount: '1' },
        output_cost_per_token: { action: 'SET', unit: 'CNY_PER_MILLION_TOKENS', amount: '2' }
      }
    },
    priceSource: '合成报价仅配置，不验证真实计费'
  });
  expect(configured.state).toBe('SAVED');
  const nativeSql = (sql: string) =>
    deployment.compose(
      [
        'exec',
        '-T',
        'native-postgres',
        'psql',
        '-X',
        '-v',
        'ON_ERROR_STOP=1',
        '-U',
        'native_keys',
        '-d',
        'native_keys',
        '-At'
      ],
      sql
    );
  expect(
    await nativeSql('select count(*) from "LiteLLM_CredentialsTable"; select count(*) from "LiteLLM_ProxyModelTable";')
  ).toBe('1\n1');
  expect(
    await deployment.sql(
      'select enabled from enterprise_ai_model; select count(*) from enterprise_ai_current_native_credential_binding;'
    )
  ).toBe('f\n1');
  const writes: Array<{ kind: string; commandId: string }> = [];
  let inferenceRequests = 0;
  page.on('request', request => {
    const pathname = new URL(request.url()).pathname;
    if (request.method() === 'DELETE' && pathname.endsWith('/deletion')) {
      expect(request.headers()['x-daswork-ai-contract']).toBe(contract.contractVersion);
      writes.push({
        kind: pathname.includes('/models/') ? 'MODEL' : 'CREDENTIAL',
        commandId: request.postDataJSON().commandId
      });
    }
    if (/\/(chat\/completions|responses|health\/checks)(?:$|\?)/.test(pathname)) inferenceRequests++;
  });
  await loginPage(page, 'test.admin');
  const openCredential = async () => {
    await page.goto('/admin/models?tab=providers&providerId=' + provider.id);
    await page.getByRole('tab', { name: 'LiteLLM 凭据', exact: true }).click();
  };
  await openCredential();
  const credential = page.getByTestId('native-delete-credential');
  const confirm = async (kind: 'model' | 'credential') => {
    const card = page.getByTestId('native-delete-' + kind);
    await card.getByLabel('删除原因', { exact: true }).fill('管理员通过真实页面手动删除');
    await card.getByRole('checkbox').check();
    const response = page.waitForResponse(
      r => r.request().method() === 'DELETE' && new URL(r.url()).pathname.endsWith('/deletion')
    );
    await card
      .getByRole('button', { name: kind === 'model' ? '确认删除模型配置' : '确认删除供应商凭据', exact: true })
      .click();
    return response;
  };
  expect((await confirm('credential')).status()).toBe(409);
  await expect(
    credential.getByText('目标、版本或绑定条件已变化，请核对当前删除状态并重新确认。', { exact: true })
  ).toBeVisible();
  expect(await nativeSql('select count(*) from "LiteLLM_CredentialsTable";')).toBe('1');
  expect(await deployment.sql('select count(*) from enterprise_ai_native_credential_deletion;')).toBe('0');
  await page.goto('/admin/models?modelId=' + model.id);
  expect((await confirm('model')).status()).toBe(200);
  const deletedModel = page.getByTestId('native-delete-model');
  await expect(deletedModel.getByText('原删除已确认，历史记录保留', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '编辑展示信息', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '编辑 LiteLLM 配置与价格', exact: true })).toBeDisabled();
  expect(await nativeSql('select count(*) from "LiteLLM_ProxyModelTable";')).toBe('0');
  expect(
    await deployment.sql(
      'select native_deleted_at is not null from enterprise_ai_model; select count(*) from enterprise_ai_native_model_configuration; select count(*) from enterprise_ai_native_model_mapping; select count(*) from enterprise_ai_current_native_credential_binding;'
    )
  ).toBe('t\n1\n1\n0');
  await openCredential();
  const deleted = await confirm('credential');
  expect(deleted.status()).toBe(200);
  const receipt = (await deleted.json()).data;
  expect(receipt.state).toBe('DELETED');
  await expect(credential.getByText('原删除已确认，历史记录保留', { exact: true })).toBeVisible();
  expect(await nativeSql('select count(*) from "LiteLLM_CredentialsTable";')).toBe('0');
  expect(await deployment.sql('select native_credential_name is null from enterprise_ai_provider;')).toBe('t');
  // A later explicitly saved credential does not rewrite an old successful deletion.
  await saveCredential();
  await openCredential();
  await credential.getByLabel('原删除命令编号', { exact: true }).fill(receipt.commandId);
  await credential.getByRole('button', { name: '查询原删除结果', exact: true }).click();
  await expect(credential.getByText('当前凭据已变化，此记录仅表示原删除结果。', { exact: true })).toBeVisible();
  await expect(credential.getByRole('checkbox')).not.toBeChecked();
  expect(writes).toHaveLength(3);
  expect(await nativeSql('select count(*) from "LiteLLM_CredentialsTable";')).toBe('1');
  expect((await confirm('credential')).status()).toBe(200);
  await expect(credential.getByText('原删除已确认，历史记录保留', { exact: true })).toBeVisible();
  expect(writes).toHaveLength(4);
  expect(new Set(writes.map(value => value.commandId)).size).toBe(4);
  expect(
    await deployment.sql(
      "select state from enterprise_ai_native_model_deletion; select count(*) from enterprise_ai_native_credential_deletion where state='DELETED'; select count(*) from enterprise_ai_operation;"
    )
  ).toBe('DELETED\n2\n0');
  expect(
    await nativeSql(
      'select count(*) from "LiteLLM_CredentialsTable"; select count(*) from "LiteLLM_ProxyModelTable"; select count(*) from "LiteLLM_SpendLogs";'
    )
  ).toBe('0\n0\n0');
  expect(inferenceRequests).toBe(0);
  const nativeId = await deployment.compose(['ps', '-q', 'native-management']);
  const imageId = await deployment.docker(['container', 'inspect', '--format', '{{.Image}}', nativeId]);
  const manifest = JSON.parse(
    await deployment.compose(['exec', '-T', 'native-management', 'python', '/app/daswork/verify-runtime.py'])
  );
  const proofPath = testInfo.outputPath('native-deletion-proof.json');
  await writeFile(
    proofPath,
    JSON.stringify({
      containerId: nativeId,
      imageId,
      manifest,
      writes,
      disabledModelBindingProtected: true,
      businessHistoryPreserved: true,
      nativeModelsRemaining: 0,
      nativeCredentialsRemaining: 0,
      originalDeletionIndependentOfLaterSave: true,
      paidInferenceCalls: 0,
      licenseMock: false,
      scope: 'MIG-08 isolated browser/public API/native manual model and credential deletion',
      formalLicensedEnterpriseAcceptance: false
    })
  );
  await testInfo.attach('native-deletion-proof.json', { path: proofPath, contentType: 'application/json' });
});
