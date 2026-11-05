import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-deletion.js';

const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' } as const;
test.skip(process.env.MANAGEMENT_NATIVE_DELETION !== 'true', 'Requires an explicitly owned native deletion deployment');

// Real public APIs, browser and native handlers. Only deletion transport timing/acknowledgements are controlled.
test('实际删除竞态及回执丢失保护配置、绑定与后来保存的凭据', async ({ page, admin, deployment }, testInfo) => {
  test.setTimeout(240_000);
  const modelOnly = process.env.MANAGEMENT_NATIVE_DELETION_MODEL_ONLY === 'true';
  const checks: Record<string, unknown>[] = [];
  let stage = 'SETUP';
  let activeHold: string | undefined;
  const api = async (method: string, path: string, input?: unknown, expected = 200) => {
    const response = await fetch(deployment.baseURL + '/api' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        clientid: 'enterprise-web',
        Authorization: 'Bearer ' + admin.token,
        'X-Daswork-AI-Contract': contract.contractVersion
      },
      body: input === undefined ? undefined : JSON.stringify(input),
      signal: AbortSignal.timeout(30_000)
    });
    const payload = await response.json();
    expect(response.status, method + ' ' + path + ': ' + (payload.errorCode ?? payload.code)).toBe(expected);
    expect(payload.code).toBe(expected);
    if (expected >= 400) {
      expect(payload.correlationId).toBe(response.headers.get('x-correlation-id'));
      return payload;
    }
    return payload.data;
  };
  const reject = async (method: string, path: string, input: unknown, errorCode: string) => {
    const value = await api(method, path, input, 409);
    expect(value.errorCode).toBe(errorCode);
    return { status: 409, errorCode, correlationId: value.correlationId };
  };
  const provider = () =>
    admin.post('/enterprise/ai/providers', {
      commandId: randomUUID(),
      reason: '实际删除竞态隔离联验',
      name: '删除竞态来源',
      protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
      endpoint: 'https://api.provider.test/v1'
    });
  const draft = () =>
    admin.post('/enterprise/ai/models', {
      commandId: randomUUID(),
      reason: '实际删除竞态隔离联验',
      alias: 'delete-race-' + randomUUID().slice(0, 8),
      displayName: '删除竞态模型'
    });
  const credentialPath = (id: string) => '/enterprise/ai/providers/' + id + '/credentials';
  const modelPath = (id: string) => '/enterprise/ai/models/' + id + '/configuration';
  const credentialInput = () => ({
    ...contract,
    reason: '仅写入合成凭据，无推理',
    apiKey: 'synthetic-deletion-' + randomUUID()
  });
  const configuration = (providerId: string, expectedVersion: string) => ({
    ...contract,
    commandId: randomUUID(),
    reason: '隔离配置保存',
    expectedVersion,
    mapping: {
      providerId,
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
    priceSource: '仅合成配置，不验证计费'
  });
  const deletion = (view: any, kind: 'MODEL' | 'CREDENTIAL') => ({
    ...contract,
    commandId: randomUUID(),
    reason: '实际删除竞态隔离联验',
    confirmed: true,
    expectedVersion: kind === 'MODEL' ? view.modelVersion : view.providerVersion,
    ...(kind === 'CREDENTIAL' ? { expectedCredentialGeneration: view.credentialGeneration } : {})
  });
  const awaitEntered = async (id: string) => {
    await expect
      .poll(async () => (await deployment.events()).some(e => e.id === id && e.stage === 'ENTERED'), {
        timeout: 5000,
        intervals: [25, 50, 100]
      })
      .toBe(true);
  };
  const release = async () => {
    if (activeHold) {
      const id = activeHold;
      activeHold = undefined;
      await deployment.release(id);
    }
  };
  const uiStart = async (kind: 'model' | 'credential', id: string) => {
    await page.goto(kind === 'model' ? '/admin/models?modelId=' + id : '/admin/models?tab=providers&providerId=' + id);
    if (kind === 'credential') await page.getByRole('tab', { name: 'LiteLLM 凭据', exact: true }).click();
    const card = page.getByTestId('native-delete-' + kind);
    await card.getByLabel('删除原因', { exact: true }).fill('实际页面删除竞态联验');
    await card.getByRole('checkbox').check();
    const pending = page.waitForResponse(
      r => r.request().method() === 'DELETE' && new URL(r.url()).pathname.endsWith('/deletion')
    );
    await card
      .getByRole('button', { name: kind === 'model' ? '确认删除模型配置' : '确认删除供应商凭据', exact: true })
      .click();
    return { pending, card };
  };
  const noAck = (view: any, visibility: string) => {
    expect(view.state).toBe('UNKNOWN');
    expect(view.visibility).toBe(visibility);
    expect(view.acknowledgedAt).toBeNull();
    expect(view.errorCode).toBe('NATIVE_DELETE_ACK_UNAVAILABLE');
  };
  try {
    const [sourceA, sourceB, modelA, candidateA, modelB, candidateB] = await Promise.all([
      provider(),
      provider(),
      draft(),
      draft(),
      draft(),
      draft()
    ]);
    await Promise.all([
      api('PUT', credentialPath(sourceA.id), credentialInput()),
      api('PUT', credentialPath(sourceB.id), credentialInput())
    ]);
    expect((await api('PUT', modelPath(modelA.id), configuration(sourceA.id, modelA.version))).state).toBe('SAVED');
    await loginPage(page, 'test.admin');

    stage = 'MODEL_HOLD';
    const modelDeletePath = modelPath(modelA.id) + '/deletion';
    const modelInput = deletion(await api('GET', modelDeletePath), 'MODEL');
    const modelHold = (activeHold = await deployment.arm('MODEL', 'HOLD'));
    const pendingModel = api('DELETE', modelDeletePath, modelInput);
    let modelRaces: unknown[];
    try {
      await awaitEntered(modelHold);
      const sending = await api('GET', modelDeletePath);
      expect(sending.state).toBe('SENDING');
      modelRaces = await Promise.all([
        reject('PUT', modelPath(modelA.id), configuration(sourceA.id, sending.modelVersion), 'MODEL_DELETE_PENDING'),
        reject('DELETE', modelDeletePath, deletion(sending, 'MODEL'), 'MODEL_DELETE_PENDING'),
        api('DELETE', modelDeletePath, modelInput).then(value => {
          expect(value.state).toBe('SENDING');
          return { replayState: value.state };
        })
      ]);
    } finally {
      await release();
    }
    const deletedModel = await pendingModel;
    expect(deletedModel.state).toBe('DELETED');
    expect(deletedModel.acknowledgedAt).toBeTruthy();
    expect(deletedModel.visibility).toBe('NOT_VISIBLE');
    expect((await api('DELETE', modelDeletePath, modelInput)).state).toBe('DELETED');
    expect(await deployment.sql('select count(*) from enterprise_ai_current_native_credential_binding;')).toBe('0');
    checks.push({ phase: stage, races: modelRaces, commandId: deletedModel.commandId, state: deletedModel.state });

    const credentialDeletePath = credentialPath(sourceA.id) + '/deletion';
    if (!modelOnly) {
      stage = 'CREDENTIAL_HOLD';
      const credentialHold = (activeHold = await deployment.arm('CREDENTIAL', 'HOLD'));
      const heldUi = await uiStart('credential', sourceA.id);
      let credentialRaces: unknown[];
      try {
        await awaitEntered(credentialHold);
        const sending = await api('GET', credentialDeletePath);
        expect(sending.state).toBe('SENDING');
        credentialRaces = await Promise.all([
          reject('PUT', credentialPath(sourceA.id), credentialInput(), 'NATIVE_PROVIDER_IO_BUSY'),
          reject(
            'PUT',
            modelPath(candidateA.id),
            configuration(sourceA.id, candidateA.version),
            'CREDENTIAL_DELETE_PENDING'
          ),
          reject('DELETE', credentialDeletePath, deletion(sending, 'CREDENTIAL'), 'NATIVE_PROVIDER_IO_BUSY')
        ]);
      } finally {
        await release();
      }
      const credentialResponse = await heldUi.pending;
      expect(credentialResponse.status()).toBe(200);
      const deletedCredential = (await credentialResponse.json()).data;
      const originalCredentialInput = credentialResponse.request().postDataJSON();
      expect(deletedCredential.state).toBe('DELETED');
      expect(deletedCredential.acknowledgedAt).toBeTruthy();
      await expect(heldUi.card.getByText('原删除已确认，历史记录保留', { exact: true })).toBeVisible();
      await api('PUT', credentialPath(sourceA.id), credentialInput());
      const historical = await api('DELETE', credentialDeletePath, originalCredentialInput);
      expect(historical.state).toBe('DELETED');
      expect(historical.currentTarget).toBe(false);
      expect(await deployment.nativeSql('select count(*) from "LiteLLM_CredentialsTable";')).toBe('2');
      checks.push({
        phase: stage,
        races: credentialRaces,
        originalCommandId: deletedCredential.commandId,
        laterSaveProtected: true
      });
    }
    stage = 'MODEL_MASK_ACK';
    expect((await api('PUT', modelPath(modelB.id), configuration(sourceA.id, modelB.version))).state).toBe('SAVED');
    const modelLostId = await deployment.arm('MODEL', 'MASK_ACK');
    const lostModelUi = await uiStart('model', modelB.id);
    const lostModelResponse = await lostModelUi.pending;
    expect(lostModelResponse.status()).toBe(200);
    const unknownModel = (await lostModelResponse.json()).data;
    noAck(unknownModel, 'NOT_VISIBLE');
    await expect(lostModelUi.card.getByText('删除结果未知，请查询原结果', { exact: true })).toBeVisible();
    const lostModelPath = modelPath(modelB.id) + '/deletion';
    noAck(await api('GET', lostModelPath + '?commandId=' + unknownModel.commandId), 'NOT_VISIBLE');
    noAck(await api('DELETE', lostModelPath, lostModelResponse.request().postDataJSON()), 'NOT_VISIBLE');
    const modelUnknownRaces = await Promise.all([
      reject('DELETE', lostModelPath, deletion(unknownModel, 'MODEL'), 'MODEL_DELETE_PENDING'),
      reject('PUT', modelPath(modelB.id), configuration(sourceA.id, unknownModel.modelVersion), 'MODEL_DELETE_PENDING'),
      api('GET', credentialDeletePath).then(current =>
        reject('DELETE', credentialDeletePath, deletion(current, 'CREDENTIAL'), 'CREDENTIAL_HAS_CURRENT_BINDINGS')
      )
    ]);
    expect(await deployment.nativeSql('select count(*) from "LiteLLM_ProxyModelTable";')).toBe('0');
    expect(await deployment.sql('select count(*) from enterprise_ai_current_native_credential_binding;')).toBe('1');
    checks.push({
      phase: stage,
      id: modelLostId,
      races: modelUnknownRaces,
      state: unknownModel.state,
      visibility: unknownModel.visibility,
      acknowledgedAt: null
    });

    if (!modelOnly) {
      stage = 'CREDENTIAL_MASK_ACK';
      const credentialLostId = await deployment.arm('CREDENTIAL', 'MASK_ACK');
      const lostCredentialUi = await uiStart('credential', sourceB.id);
      const lostCredentialResponse = await lostCredentialUi.pending;
      expect(lostCredentialResponse.status()).toBe(200);
      const unknownCredential = (await lostCredentialResponse.json()).data;
      noAck(unknownCredential, 'ABSENT');
      await expect(lostCredentialUi.card.getByText('删除结果未知，请查询原结果', { exact: true })).toBeVisible();
      const lostCredentialPath = credentialPath(sourceB.id) + '/deletion';
      noAck(await api('GET', lostCredentialPath + '?commandId=' + unknownCredential.commandId), 'ABSENT');
      noAck(await api('DELETE', lostCredentialPath, lostCredentialResponse.request().postDataJSON()), 'ABSENT');
      const credentialUnknownRaces = await Promise.all([
        reject('DELETE', lostCredentialPath, deletion(unknownCredential, 'CREDENTIAL'), 'CREDENTIAL_DELETE_PENDING'),
        reject('PUT', credentialPath(sourceB.id), credentialInput(), 'CREDENTIAL_DELETE_PENDING'),
        reject(
          'PUT',
          modelPath(candidateB.id),
          configuration(sourceB.id, candidateB.version),
          'CREDENTIAL_DELETE_PENDING'
        )
      ]);
      checks.push({
        phase: stage,
        id: credentialLostId,
        races: credentialUnknownRaces,
        state: unknownCredential.state,
        visibility: unknownCredential.visibility,
        acknowledgedAt: null
      });
    }
    stage = 'FINAL_READBACK';
    const events = await deployment.events();
    expect(events.filter(e => e.stage === 'ENTERED')).toHaveLength(modelOnly ? 2 : 4);
    expect(events.filter(e => e.stage === 'COMPLETED').map(e => e.nativeStatus)).toEqual(
      modelOnly ? [200, 200] : [200, 200, 200, 200]
    );
    expect(events.filter(e => e.stage === 'COMPLETED').map(e => e.deliveredStatus)).toEqual(
      modelOnly ? [200, 503] : [200, 200, 503, 503]
    );
    expect(events.filter(e => e.stage === 'RELEASED')).toHaveLength(modelOnly ? 1 : 2);
    expect(events.some(e => e.stage === 'HOLD_EXPIRED' || e.kind === 'INFERENCE')).toBe(false);
    expect(
      await deployment.nativeSql(
        'select count(*) from "LiteLLM_CredentialsTable"; select count(*) from "LiteLLM_ProxyModelTable"; select count(*) from "LiteLLM_SpendLogs";'
      )
    ).toBe(modelOnly ? '2\n0\n0' : '1\n0\n0');
    expect(
      await deployment.sql(
        'select state from enterprise_ai_native_model_deletion order by created_at; select state from enterprise_ai_native_credential_deletion order by created_at; select count(*) from enterprise_ai_native_model_configuration; select count(*) from enterprise_ai_native_model_mapping; select count(*) from enterprise_ai_operation;'
      )
    ).toBe(modelOnly ? 'DELETED\nUNKNOWN\n2\n2\n0' : 'DELETED\nUNKNOWN\nDELETED\nUNKNOWN\n2\n2\n0');
    const legacy = [
      'enterprise_ai_execution_instance',
      'enterprise_ai_task',
      'enterprise_ai_generation',
      'enterprise_ai_binding',
      'enterprise_ai_binding_lease',
      'enterprise_ai_native_credential'
    ];
    expect(await deployment.sql(legacy.map(name => 'select count(*) from ' + name + ';').join('\n'))).toBe(
      '0\n0\n0\n0\n0\n0'
    );
    checks.push({
      phase: stage,
      actualNativeDeletes: modelOnly ? 2 : 4,
      inferenceRequests: 0,
      retainedConfigurations: 2,
      retainedMappings: 2,
      unresolvedCommands: modelOnly ? 1 : 2,
      laterCredentialRetained: modelOnly ? null : true,
      legacyWrites: 0
    });
    stage = 'PASSED';
  } finally {
    await release();
    const proof = testInfo.outputPath('native-deletion-concurrency-proof.json');
    await writeFile(
      proof,
      JSON.stringify(
        {
          stage,
          selectedGroup: modelOnly ? 'MODEL_ONLY' : 'MODEL_AND_CREDENTIAL',
          checks,
          nativeEvents: await deployment.events(),
          scope: 'MIG-08 isolated actual deletion concurrency and missing acknowledgements',
          businessResponsesMocked: false,
          licenseMock: false,
          formalLicensedEnterpriseAcceptance: false
        },
        null,
        2
      )
    );
    await testInfo.attach('native-deletion-concurrency-proof.json', { path: proof, contentType: 'application/json' });
  }
});
