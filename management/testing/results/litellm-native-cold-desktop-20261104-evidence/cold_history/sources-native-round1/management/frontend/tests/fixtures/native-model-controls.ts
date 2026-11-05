import { expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { Enterprise } from './enterprise.js';
import type { NativeSessionDeployment } from './native-session.js';

type Configuration = { model: Record<string, any>; path: string; saved: { commandId: string } };
type Catalog = { status: number; code?: string | number; modelIds?: string[]; defaultModelId?: string | null };

/** Actual public writes, management form and Desktop reads; no mocked activation/default responses. */
export async function verifyNativeModelControls({
  page,
  managementPage,
  deployment,
  admin,
  native,
  primary,
  secondary,
  catalog,
  checkpoint,
  proof
}: {
  page: Page;
  managementPage: Page;
  deployment: NativeSessionDeployment;
  admin: Enterprise;
  native: (method: string, path: string, body?: object, expected?: number) => Promise<any>;
  primary: Configuration;
  secondary: Configuration;
  catalog: () => Promise<Catalog | undefined>;
  checkpoint: (name: string) => void;
  proof: Record<string, any>;
}) {
  const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
  const session = async () =>
    JSON.parse(
      await deployment.sql(`select row_to_json(x) from
    (select s.ref::text,s.expires_at::text as "javaExpires",k.native_expires_at::text as "nativeExpires",
    k.native_fingerprint as fingerprint from enterprise_ai_desktop_session s
    join enterprise_ai_session_key k on k.session_ref=s.ref) x`)
    );
  const original = await session();
  expect(original.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  const employeeId = await deployment.sql('select actor_id::text from enterprise_ai_desktop_session limit 1');
  expect(employeeId).toMatch(/^[1-9][0-9]*$/);
  const defaults = () => admin.get('/enterprise/ai/default-model');
  const model = (configuration: Configuration) => admin.get('/enterprise/ai/models/' + configuration.model.id);
  const request = async (method: string, path: string, body?: object) => {
    const response = await fetch(deployment.baseURL + '/api/enterprise/ai' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + admin.token,
        'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1'
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(60_000)
    });
    const result = await response.json();
    if (response.status >= 400) {
      expect(typeof result.correlationId).toBe('string');
      expect(result.correlationId).toBe(response.headers.get('x-correlation-id'));
    }
    return {
      status: response.status,
      code: result.errorCode ?? result.code,
      data: result.data,
      blockedReasons:
        Array.isArray(result.blockedReasons) &&
        result.blockedReasons.every((value: unknown) => typeof value === 'string' && /^[A-Z][A-Z0-9_]+$/.test(value))
          ? (result.blockedReasons as string[])
          : undefined
    };
  };
  const synchronize = async (phase: string, ids: string[], defaultId: string | null) => {
    let latest: any, observed: Catalog | undefined;
    await expect
      .poll(
        async () => {
          const response = await fetch(
            deployment.baseURL + '/api/enterprise/ai/grants/USER/' + employeeId + '/session-sync',
            {
              headers: { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_SESSION_V1' },
              signal: AbortSignal.timeout(60_000)
            }
          );
          const body = await response.json();
          if (response.status === 409 && body.errorCode === 'SESSION_ACCESS_SOURCE_UNAVAILABLE') {
            proof.pendingSyncSourceReads = (proof.pendingSyncSourceReads ?? 0) + 1;
            return false;
          }
          expect(response.status, String(body.errorCode ?? body.code)).toBe(200);
          latest = body.data;
          const current = JSON.parse(
            await deployment.sql(`select row_to_json(x) from
        (select c.version=b.control_version as current,b.id::text as id from enterprise_ai_control_state c
        join enterprise_ai_native_permission_head h on h.instance_id=c.instance_id
        join enterprise_ai_native_permission_batch b on b.id=h.batch_id where c.instance_id=1) x`)
          );
          const key = JSON.parse(
            await deployment.nativeSql(`select json_build_object('models',models,'blocked',blocked)
        from "LiteLLM_VerificationToken" where token='${original.fingerprint}'`)
          );
          if (
            !(
              current.current &&
              latest.batchId === current.id &&
              latest.sessions === 1 &&
              latest.nativeReadbackMatched === 1 &&
              latest.retryRequired === 0 &&
              latest.writeUnknown === 0 &&
              latest.pending === 0 &&
              !key.blocked &&
              JSON.stringify([...key.models].sort()) === JSON.stringify(ids.map(id => 'dw-model-' + id).sort())
            )
          )
            return false;
          observed = await catalog();
          return (
            observed?.status === 200 &&
            observed.defaultModelId === defaultId &&
            JSON.stringify(observed.modelIds?.sort()) === JSON.stringify([...ids].sort())
          );
        },
        { timeout: 45_000, intervals: [500, 1000, 2000] }
      )
      .toBe(true);
    (proof.synchronization ??= []).push({
      phase,
      batchId: latest.batchId,
      nativeReadbackMatched: latest.nativeReadbackMatched,
      modelIds: observed!.modelIds,
      defaultModelId: observed!.defaultModelId,
      explicitAdministratorRetry: false
    });
    expect(await session()).toEqual(original);
  };
  const defaultCommand = async (modelId: string, version: string) => {
    const preview = await admin.post('/enterprise/ai/impacts:preview', {
      action: 'DEFAULT_SET',
      targetId: '1',
      expectedVersion: version,
      proposed: { modelId }
    });
    expect(preview.blockedReasons).toEqual([]);
    return {
      commandId: randomUUID(),
      reason: 'L15 本地默认并发及重放',
      expectedVersion: version,
      modelId,
      previewId: preview.previewId
    };
  };
  const initialDefault = await defaults();
  const candidates = [primary, secondary];
  // Both previews are valid before either mutation; each command has a distinct identity.
  const defaultCommands = await Promise.all(
    candidates.map(value => defaultCommand(value.model.id, initialDefault.version))
  );
  const defaultResults = await Promise.all(defaultCommands.map(value => request('PUT', '/default-model', value)));
  proof.defaultRace = defaultResults.map((value, index) => ({
    commandId: defaultCommands[index].commandId,
    modelId: defaultCommands[index].modelId,
    status: value.status,
    code: value.code
  }));
  expect(defaultResults.map(value => value.status).sort()).toEqual([200, 409]);
  expect(defaultResults.find(value => value.status === 409)!.code).toBe('VERSION_CONFLICT');
  const winnerIndex = defaultResults.findIndex(value => value.status === 200);
  const winningCommand = defaultCommands[winnerIndex];
  const winningReceipt = defaultResults[winnerIndex].data;
  const firstDefault = await defaults();
  expect(firstDefault.modelId).toBe(winningCommand.modelId);
  expect(BigInt(firstDefault.version)).toBe(BigInt(initialDefault.version) + 1n);
  await synchronize(
    'concurrent-default-winner',
    candidates.map(value => value.model.id),
    firstDefault.modelId
  );
  checkpoint('actual-concurrent-default-one-winner-and-original-key-catalog');

  const target = candidates[1 - winnerIndex];
  const retained = candidates[winnerIndex];
  await managementPage.goto('/admin/models');
  await managementPage.getByRole('button', { name: '设置企业默认', exact: true }).click();
  const dialog = managementPage.getByRole('dialog', { name: '设置企业默认模型', exact: true });
  await dialog.getByRole('combobox', { name: '企业默认模型', exact: true }).click();
  await managementPage
    .getByText(`${target.model.displayName} · ${target.model.alias} · ${target.model.id}`, { exact: true })
    .click();
  await dialog.getByLabel('原因', { exact: true }).fill('L15 真实页面显式切换默认');
  await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
  const [uiResponse] = await Promise.all([
    managementPage.waitForResponse(
      value => value.request().method() === 'PUT' && new URL(value.url()).pathname.endsWith('/default-model')
    ),
    dialog.getByRole('button', { name: '确认设置默认', exact: true }).click()
  ]);
  expect(uiResponse.status()).toBe(200);
  await expect(dialog).toBeHidden();
  const uiDefault = await defaults();
  expect(uiDefault.modelId).toBe(target.model.id);
  expect(BigInt(uiDefault.version)).toBe(BigInt(firstDefault.version) + 1n);
  proof.defaultUi = { status: uiResponse.status(), modelId: uiDefault.modelId, version: uiDefault.version };
  const replay = await request('PUT', '/default-model', winningCommand);
  expect(replay.status).toBe(200);
  expect(replay.data).toEqual(winningReceipt);
  expect((await defaults()).modelId).toBe(target.model.id);
  expect((await defaults()).version).toBe(uiDefault.version);
  await synchronize(
    'actual-default-form-and-old-command-replay',
    candidates.map(value => value.model.id),
    target.model.id
  );
  checkpoint('actual-default-form-and-replay-preserve-newer-default');

  const beforeDisable = await model(target);
  const disablePreview = await admin.post('/enterprise/ai/impacts:preview', {
    action: 'MODEL_DISABLE',
    targetId: target.model.id,
    expectedVersion: beforeDisable.version,
    proposed: {}
  });
  await admin.post('/enterprise/ai/models/' + target.model.id + '/disable', {
    commandId: randomUUID(),
    reason: 'L15 停用当前默认并清除默认',
    expectedVersion: beforeDisable.version,
    previewId: disablePreview.previewId
  });
  expect((await model(target)).enabled).toBe(false);
  const cleared = await defaults();
  expect(cleared.modelId).toBeNull();
  expect(BigInt(cleared.version)).toBe(BigInt(uiDefault.version) + 1n);
  expect((await request('PUT', '/default-model', winningCommand)).data).toEqual(winningReceipt);
  expect((await defaults()).modelId).toBeNull();
  expect((await defaults()).version).toBe(cleared.version);
  await synchronize('default-model-disabled', [retained.model.id], null);
  proof.disabledDefault = { modelId: target.model.id, version: cleared.version, oldDefaultReplayChangedCurrent: false };
  checkpoint('actual-default-disable-clears-default-and-syncs-original-key');

  const disabled = await model(target);
  const health = await native('POST', target.path + '/health', {
    ...contract,
    commandId: randomUUID(),
    reason: 'L15 显式重新启用前实际检查',
    expectedVersion: disabled.version,
    configurationCommandId: target.saved.commandId
  });
  expect(health.state).toBe('PASSED');
  const qualification = await native('GET', target.path + '/qualification');
  expect(qualification.state, qualification.blockedReasons.join(',')).toBe('CONFIGURATION_READY');
  const enableCommands = [0, 1].map(() => ({
    ...contract,
    commandId: randomUUID(),
    reason: 'L15 同版本并发显式启用',
    expectedVersion: qualification.modelVersion,
    configurationCommandId: target.saved.commandId
  }));
  const enableResults = await Promise.all(enableCommands.map(value => request('POST', target.path + '/enable', value)));
  proof.enableRace = enableResults.map((value, index) => ({
    commandId: enableCommands[index].commandId,
    status: value.status,
    code: value.code,
    state: value.data?.state,
    blockedReasons: value.blockedReasons
  }));
  expect(enableResults.filter(value => value.status === 200)).toHaveLength(1);
  const rejectedEnable = enableResults.find(value => value.status !== 200)!;
  if (rejectedEnable.status === 422) {
    // The existing qualification read can notice the winner between its two snapshots.
    expect(rejectedEnable.code).toBe('MODEL_ACTIVATION_NOT_READY');
    expect(rejectedEnable.blockedReasons).toEqual(['MODEL_QUALIFICATION_SOURCE_CHANGED']);
  } else {
    expect(rejectedEnable.status).toBe(409);
    expect(['VERSION_CONFLICT', 'MODEL_QUALIFICATION_SOURCE_CHANGED']).toContain(rejectedEnable.code);
  }
  expect(enableResults.find(value => value.status === 200)!.data.state).toBe('CONFIRMED');
  const enabled = await model(target);
  expect(enabled.enabled).toBe(true);
  expect(BigInt(enabled.version)).toBe(BigInt(disabled.version) + 1n);
  const activationIds = enableCommands.map(value => value.commandId);
  expect(
    await deployment.sql(`select count(*) from enterprise_ai_native_current_activation
    where command_id in ('${activationIds[0]}','${activationIds[1]}')`)
  ).toBe('1');
  expect((await defaults()).modelId).toBeNull();
  expect((await defaults()).version).toBe(cleared.version);
  await synchronize(
    'explicit-concurrent-enable-no-default-restoration',
    candidates.map(value => value.model.id),
    null
  );
  checkpoint('actual-concurrent-current-enable-one-receipt-without-default-restoration');

  const actualChat = async (configuration: Configuration) => {
    await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
    await page.locator('[data-slot="model-selector-trigger"]').click();
    const refresh = page.getByRole('button', { name: '刷新模型目录', exact: true });
    await expect(refresh).toBeEnabled();
    await refresh.click();
    await page.getByRole('option', { name: configuration.model.displayName, exact: true }).click();
    const logs = () => deployment.compose(['logs', '--no-color', 'native-management']);
    const count = async () => ((await logs()).match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
    const before = await count();
    await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
    await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 60_000 });
    expect(await count()).toBe(before + 1);
    expect(await session()).toEqual(original);
    (proof.actualChatModelIds ??= []).push(configuration.model.id);
  };
  await actualChat(target);
  checkpoint('actual-restored-model-chat-retains-original-key-and-deadlines');

  const freshDefaultCommand = await defaultCommand(target.model.id, cleared.version);
  expect((await request('PUT', '/default-model', freshDefaultCommand)).status).toBe(200);
  const grant = await admin.get('/enterprise/ai/grants/ENTERPRISE/1');
  const grantInput = {
    expectedVersion: grant.version,
    allowMode: 'EXPLICIT',
    allowModelIds: [retained.model.id],
    denyModelIds: []
  };
  const grantPreview = await admin.post('/enterprise/ai/grants:preview', {
    subjectType: 'ENTERPRISE',
    subjectId: '1',
    ...grantInput
  });
  await native('PUT', '/grants/ENTERPRISE/1', {
    ...grantInput,
    commandId: randomUUID(),
    reason: 'L15 默认不授予模型权限',
    previewId: grantPreview.previewId
  });
  expect((await defaults()).modelId).toBe(target.model.id);
  await synchronize('default-does-not-grant-employee-access', [retained.model.id], null);
  await actualChat(retained);
  proof.defaultDoesNotGrantAccess = {
    businessDefaultModelId: target.model.id,
    desktopDefaultModelId: null,
    desktopAllowedModelIds: [retained.model.id]
  };
  checkpoint('actual-default-filtered-by-grant-and-retained-model-chat');

  for (const table of [
    'enterprise_ai_execution_instance',
    'enterprise_ai_task',
    'enterprise_ai_generation',
    'enterprise_ai_binding',
    'enterprise_ai_binding_lease',
    'enterprise_ai_native_credential'
  ])
    expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_desktop_session')).toBe('1');
  expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('1');
  expect(await session()).toEqual(original);
  proof.originalSessionAndNativeKeyRetained = true;
  proof.zeroLegacyWrites = true;
  proof.accepted = true;
  checkpoint('actual-model-controls-selected-group-complete');
}
