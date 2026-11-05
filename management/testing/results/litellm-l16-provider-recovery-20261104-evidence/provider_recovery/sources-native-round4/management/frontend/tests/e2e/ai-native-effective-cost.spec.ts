import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-management.js';

test.skip(process.env.MANAGEMENT_NATIVE_BROWSER !== 'true', 'Requires an explicitly verified native runtime image');

test('真实浏览器读取当前原生费用，区分回退、零价与清空，无推理或费用资格变更', async ({
  page,
  admin,
  deployment
}, testInfo) => {
  test.setTimeout(180_000);
  const native = async (method: string, path: string, body?: object, expected = 200, token = admin.token) => {
    const response = await fetch(deployment.baseURL + '/api/enterprise/ai' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1',
        Authorization: 'Bearer ' + token
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000)
    });
    expect(response.status, method + ' ' + path).toBe(expected);
    const payload = await response.json();
    return expected === 200 ? payload.data : payload;
  };
  const provider = await admin.post('/enterprise/ai/providers', {
    commandId: randomUUID(),
    reason: '有效费用隔离联验',
    name: '有效费用来源',
    protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
    endpoint: 'https://api.provider.test/v1'
  });
  await native('PUT', '/providers/' + provider.id + '/credentials', {
    contractVersion: 'LITELLM_NATIVE_V1',
    executionBackend: 'LITELLM_DB_API',
    reason: '合成凭据，不发送推理',
    apiKey: 'synthetic-effective-cost-' + randomUUID()
  });
  const model = await admin.post('/enterprise/ai/models', {
    commandId: randomUUID(),
    reason: '有效费用隔离联验',
    alias: 'effective-' + randomUUID().slice(0, 8),
    displayName: '有效费用模型'
  });
  const path = '/models/' + model.id + '/configuration';
  let saved: any;
  const save = async (changes: object) => {
    saved = await native('PUT', path, {
      contractVersion: 'LITELLM_NATIVE_V1',
      executionBackend: 'LITELLM_DB_API',
      commandId: randomUUID(),
      reason: '原生费用只读联验',
      expectedVersion: saved?.modelVersion ?? model.version,
      ...(saved
        ? { mappingRevision: saved.mappingRevision }
        : {
            mapping: {
              providerId: provider.id,
              providerConfigVersion: '1',
              upstreamModel: 'gpt-4.1-mini',
              inputTypes: ['TEXT'],
              requiredCapabilities: []
            }
          }),
      pricing: { currency: 'CNY', changes },
      priceSource: '合成报价，不证明供应商人民币费用'
    });
    expect(saved.state).toBe('SAVED');
  };
  await save({
    input_cost_per_token: { action: 'SET', unit: 'CNY_PER_MILLION_TOKENS', amount: '2' },
    output_cost_per_token: { action: 'SET', unit: 'CNY_PER_MILLION_TOKENS', amount: '4' }
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/models?modelId=' + model.id);
  const card = page.getByTestId('native-effective-cost');
  await expect(card.getByText('币种未核验', { exact: true })).toBeVisible();
  const cache = card.getByRole('row').filter({ has: page.getByRole('cell', { name: '缓存读取', exact: true }) });
  await expect(cache.getByRole('cell', { name: '0.0000001', exact: true })).toBeVisible();
  await expect(cache.getByRole('cell', { name: '原生回退', exact: true })).toBeVisible();
  const snapshots: object[] = [];
  for (const action of ['SET', 'CLEAR']) {
    await save({
      cache_read_input_token_cost:
        action === 'SET' ? { action, unit: 'CNY_PER_MILLION_TOKENS', amount: '0' } : { action }
    });
    const response = page.waitForResponse(r => new URL(r.url()).pathname.endsWith(path + '/effective-cost'));
    await card.getByRole('button', { name: '重新读取当前费用', exact: true }).click();
    const view = (await (await response).json()).data;
    expect(view.state).toBe('AVAILABLE');
    expect(view.commandId).toBe(saved.commandId);
    expect(view.currencyEvidence).toBe('UNVERIFIED');
    expect(view.scope).toBe('MANAGEMENT_CHANNEL_SAMPLE');
    expect(view.pricing.cache_read_input_token_cost).toBe(action === 'SET' ? '0' : '0.0000001');
    expect(view.sources.cache_read_input_token_cost).toBe(action === 'SET' ? 'EXPLICIT_OVERRIDE' : 'NATIVE_FALLBACK');
    for (const secret of ['deploymentId', 'nativeModelId', 'apiBase', 'apiKey', 'specification', 'catalogSha256'])
      expect(view).not.toHaveProperty(secret);
    await expect(cache.getByRole('cell', { name: action === 'SET' ? '0' : '0.0000001', exact: true })).toBeVisible();
    await expect(
      cache.getByRole('cell', { name: action === 'SET' ? '人工覆盖' : '原生回退', exact: true })
    ).toBeVisible();
    snapshots.push(view);
  }
  await native('GET', path + '/effective-cost?nativeModelId=caller', undefined, 400);
  const department = await admin.department('cost-reader');
  const person = await admin.person('cost.reader', department.id);
  const employee = await admin.activate(person);
  await native('GET', path + '/effective-cost', undefined, 403, employee.token);
  expect(
    await deployment.sql(
      'select count(*) from enterprise_ai_native_model_configuration; select enabled from enterprise_ai_model; select count(*) from enterprise_ai_price_revision; select count(*) from enterprise_ai_operation;'
    )
  ).toBe('3\nf\n0\n0');
  const count = await deployment.compose(
    ['exec', '-T', 'native-postgres', 'psql', '-X', '-U', 'native_keys', '-d', 'native_keys', '-At'],
    'select count(*) from "LiteLLM_SpendLogs"; select count(*) from "LiteLLM_ProxyModelTable";'
  );
  expect(count).toBe('0\n1');
  const runtimeId = await deployment.compose(['ps', '-q', 'native-management']);
  const proof = {
    scope:
      'Browser → Java → actual pinned TLS LiteLLM current cost. No response fixtures, inference, activation or supplier CNY proof.',
    snapshots,
    imageId: await deployment.docker(['container', 'inspect', '--format', '{{.Image}}', runtimeId]),
    manifest: JSON.parse(
      await deployment.compose(['exec', '-T', 'native-management', 'python', '/app/daswork/verify-runtime.py'])
    ),
    paidInferenceCalls: 0,
    formalAcceptance: false
  };
  const proofPath = testInfo.outputPath('native-effective-cost-proof.json');
  await writeFile(proofPath, JSON.stringify(proof));
  await testInfo.attach('native-effective-cost-proof', { path: proofPath, contentType: 'application/json' });
});
