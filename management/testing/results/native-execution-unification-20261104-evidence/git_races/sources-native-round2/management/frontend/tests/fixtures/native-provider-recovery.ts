import { expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { Enterprise } from './enterprise.js';
import type { NativeSessionDeployment } from './native-session.js';

type Configuration = { model: Record<string, any>; path: string; saved: { commandId: string } };

/** Public management HTTP/forms and actual Desktop turns; only the owned supplier and lost ACK are synthetic. */
export async function verifyNativeProviderRecovery({
  page,
  managementPage,
  deployment,
  admin,
  native,
  providerId,
  primary,
  secondary,
  checkpoint,
  proof,
  onGate
}: {
  page: Page;
  managementPage: Page;
  deployment: NativeSessionDeployment;
  admin: Enterprise;
  native: (method: string, path: string, body?: object, expected?: number) => Promise<any>;
  providerId: string;
  primary: Configuration;
  secondary: Configuration;
  checkpoint: (name: string) => void;
  proof: Record<string, any>;
  onGate: (id: string | undefined) => void;
}) {
  const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
  for (const id of [providerId, primary.model.id, secondary.model.id]) expect(id).toMatch(/^[1-9][0-9]*$/);
  const session = async () =>
    JSON.parse(
      await deployment.sql(`select row_to_json(x) from
    (select s.ref::text,s.expires_at::text as "javaExpires",k.native_expires_at::text as "nativeExpires",
    k.native_fingerprint as fingerprint from enterprise_ai_desktop_session s
    join enterprise_ai_session_key k on k.session_ref=s.ref) x`)
    );
  const originalSession = await session();
  expect(originalSession.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  const employeeId = await deployment.sql('select actor_id::text from enterprise_ai_desktop_session limit 1');
  expect(employeeId).toMatch(/^[1-9][0-9]*$/);
  const syncRequest = async (method = 'GET') => {
    const response = await fetch(
      deployment.baseURL +
        '/api/enterprise/ai/grants/USER/' +
        employeeId +
        '/session-sync' +
        (method === 'POST' ? ':reconcile' : ''),
      {
        method,
        headers: {
          Authorization: 'Bearer ' + admin.token,
          'X-Daswork-AI-Contract': 'LITELLM_SESSION_V1',
          'Content-Type': 'application/json'
        },
        ...(method === 'POST' ? { body: '{}' } : {}),
        signal: AbortSignal.timeout(60_000)
      }
    );
    const result = await response.json();
    if (method === 'GET' && response.status === 409 && result.errorCode === 'SESSION_ACCESS_SOURCE_UNAVAILABLE') {
      proof.pendingSyncSourceReads = (proof.pendingSyncSourceReads ?? 0) + 1;
      return null; // Only this documented, read-only asynchronous source window is polled.
    }
    expect(response.status, String(result.errorCode ?? result.code)).toBe(200);
    return result.data;
  };
  const synchronize = async (phase: string, modelCount: number, blocked: boolean) => {
    let explicitRetry = false;
    let latest: any;
    await expect
      .poll(
        async () => {
          latest = await syncRequest();
          if (!latest) return false;
          if (latest.retryRequired > 0 && !explicitRetry) {
            explicitRetry = true; // Existing administrator action, at most once in this explicit phase.
            latest = await syncRequest('POST');
          }
          const facts = JSON.parse(
            await deployment.sql(`select row_to_json(x) from
        (select c.version=b.control_version as current,b.id::text as id from enterprise_ai_control_state c
        join enterprise_ai_native_permission_head h on h.instance_id=c.instance_id
        join enterprise_ai_native_permission_batch b on b.id=h.batch_id where c.instance_id=1) x`)
          );
          const nativeKey = JSON.parse(
            await deployment.nativeSql(`select json_build_object('models',models,'blocked',blocked)
        from "LiteLLM_VerificationToken" where token='${originalSession.fingerprint}'`)
          );
          return (
            facts.current &&
            latest.batchId === facts.id &&
            latest.sessions === 1 &&
            latest.nativeReadbackMatched === 1 &&
            latest.retryRequired === 0 &&
            latest.writeUnknown === 0 &&
            latest.pending === 0 &&
            nativeKey.models.length === modelCount &&
            nativeKey.blocked === blocked
          );
        },
        { timeout: 45_000, intervals: [500, 1000, 2000] }
      )
      .toBe(true);
    (proof.synchronization ??= []).push({
      phase,
      explicitAdministratorRetry: explicitRetry,
      batchId: latest.batchId,
      nativeReadbackMatched: latest.nativeReadbackMatched,
      modelCount,
      blocked
    });
  };
  const provider = () => admin.get('/enterprise/ai/providers/' + providerId);
  const providerFacts = async () =>
    JSON.parse(
      await deployment.sql(`select row_to_json(x) from
    (select state,disable_epoch::text as "disableEpoch",native_credential_generation::text as generation,
    native_credential_saved_at::text as "savedAt" from enterprise_ai_provider where id=${providerId}) x`)
    );
  const model = (configuration: Configuration) => admin.get('/enterprise/ai/models/' + configuration.model.id);
  const observations = () => deployment.providerRecoveryObservations('upstream-auth');
  const calls = async () => (await observations()).length;
  const writes = () => deployment.providerRecoveryObservations('credential-writes');
  const newConversation = async () => {
    await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
    await page.locator('[data-slot="model-selector-trigger"]').click();
    const refresh = page.getByRole('button', { name: '刷新模型目录', exact: true });
    await expect(refresh).toBeEnabled({ timeout: 30_000 });
    // Permission calculation is asynchronous. Retry this explicit read, never a management mutation.
    await expect
      .poll(
        async () => {
          await refresh.click();
          await expect(refresh).toBeEnabled({ timeout: 30_000 });
          return page.getByRole('option', { name: primary.model.displayName, exact: true }).isVisible();
        },
        { timeout: 30_000, intervals: [500, 1000, 2000] }
      )
      .toBe(true);
    await page.getByRole('option', { name: primary.model.displayName, exact: true }).click();
  };
  const send = async () => {
    await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
    await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
  };
  const actualSuccess = async (label: string) => {
    await synchronize('selected-model-before-actual-request', 1, false);
    await newConversation();
    const before = await calls();
    await send();
    await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 60_000 });
    const added = (await observations()).slice(before);
    expect(added).toEqual([{ credentialLabel: label, accepted: true }]);
    await expect.poll(session).toEqual(originalSession);
    expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('1');
    return added;
  };
  const disable = async (kind: 'MODEL' | 'PROVIDER', id: string, expectedVersion: string) => {
    const preview = await admin.post('/enterprise/ai/impacts:preview', {
      action: kind + '_DISABLE',
      targetId: id,
      expectedVersion,
      proposed: {}
    });
    return admin.post('/enterprise/ai/' + (kind === 'MODEL' ? 'models/' : 'providers/') + id + '/disable', {
      commandId: randomUUID(),
      reason: 'L16 明确本地停用',
      expectedVersion,
      previewId: preview.previewId
    });
  };
  const healthAndEnable = async (configuration: Configuration) => {
    const current = await model(configuration);
    const health = await native('POST', configuration.path + '/health', {
      ...contract,
      commandId: randomUUID(),
      reason: 'L16 当前凭据实际基础检查',
      expectedVersion: current.version,
      configurationCommandId: configuration.saved.commandId
    });
    expect(health.state).toBe('PASSED');
    const qualification = await native('GET', configuration.path + '/qualification');
    expect(qualification.state, qualification.blockedReasons.join(',')).toBe('CONFIGURATION_READY');
    const enabled = await native('POST', configuration.path + '/enable', {
      ...contract,
      commandId: randomUUID(),
      reason: 'L16 只恢复明确所选模型',
      expectedVersion: qualification.modelVersion,
      configurationCommandId: configuration.saved.commandId
    });
    expect(enabled.state).toBe('CONFIRMED');
    (proof.selectedEnableReceipts ??= []).push({
      modelId: configuration.model.id,
      healthState: health.state,
      state: enabled.state
    });
  };
  const credentialDialog = async () => {
    await managementPage.goto('/admin/models?tab=providers&providerId=' + providerId);
    await managementPage.getByRole('tab', { name: 'LiteLLM 凭据', exact: true }).click();
    await managementPage.getByRole('button', { name: '保存凭据', exact: true }).click();
    return managementPage.getByRole('dialog', { name: '保存 LiteLLM 凭据', exact: true });
  };
  const save = async (apiKey: string, uncertain: boolean) => {
    const dialog = await credentialDialog();
    await dialog.getByLabel('新 API Key', { exact: true }).fill(apiKey);
    await dialog.getByLabel('原因', { exact: true }).fill('L16 显式本地合成凭据覆盖');
    const [response] = await Promise.all([
      managementPage.waitForResponse(
        value =>
          value.request().method() === 'PUT' &&
          new URL(value.url()).pathname.endsWith('/providers/' + providerId + '/credentials')
      ),
      dialog.getByRole('button', { name: '保存凭据', exact: true }).click()
    ]);
    const body = await response.json();
    expect(response.status()).toBe(uncertain ? 503 : 200);
    await expect(dialog.getByLabel('新 API Key', { exact: true })).toHaveValue('');
    if (uncertain) {
      expect(body.errorCode ?? body.code).toBe('NATIVE_CREDENTIAL_SAVE_UNCONFIRMED');
      await expect(dialog.getByText('保存结果待确认', { exact: true })).toBeVisible();
      await expect(dialog.getByText('凭据已保存', { exact: true })).toHaveCount(0);
      const before = (await writes()).length;
      await dialog.getByRole('button', { name: '查询当前凭据', exact: true }).click();
      await expect(dialog.getByText('当前进程发现凭据', { exact: true })).toBeVisible();
      await expect(dialog.getByText('保存结果待确认', { exact: true })).toBeVisible();
      await expect(dialog.getByText('凭据已保存', { exact: true })).toHaveCount(0);
      expect((await writes()).length).toBe(before);
    } else {
      expect(body.data.state).toBe('SAVED');
      await expect(dialog.getByText('凭据已保存', { exact: true })).toBeVisible();
    }
    await dialog.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(dialog).toBeHidden();
    return { status: response.status(), state: body.data?.state, code: body.errorCode ?? body.code };
  };

  expect((await observations()).every(row => row.credentialLabel === 'INITIAL' && row.accepted)).toBe(true);
  await disable('MODEL', secondary.model.id, (await model(secondary)).version);
  expect((await model(secondary)).enabled).toBe(false);
  checkpoint('l16-shared-provider-secondary-model-explicitly-disabled');
  const initial = await providerFacts();
  proof.normalUpdate = await save('native-price-updated-fixture', false);
  const updated = await providerFacts();
  expect(updated.state).toBe('ENABLED');
  expect(updated.disableEpoch).toBe(initial.disableEpoch);
  expect(BigInt(updated.generation)).toBe(BigInt(initial.generation) + 1n);
  expect((await model(secondary)).enabled).toBe(false);
  await healthAndEnable(primary);
  proof.updatedActualRequests = await actualSuccess('UPDATED');
  checkpoint('l16-overwrite-without-provider-toggle-and-actual-updated-credential');

  const beforeUnknown = await providerFacts();
  const writesBefore = (await writes()).length;
  const callsBefore = await calls();
  await deployment.maskProviderCredentialAcknowledgement();
  proof.unknownUpdate = await save('native-price-unconfirmed-fixture', true);
  const faultWrites = (await writes()).slice(writesBefore);
  expect(faultWrites).toEqual([{ action: 'CREDENTIAL_PATCH', nativeStatus: 200, deliveredStatus: 503, masked: true }]);
  expect(await calls()).toBe(callsBefore);
  const unknown = await providerFacts();
  expect(unknown.savedAt).toBe(beforeUnknown.savedAt);
  const unknownQualification = await native('GET', primary.path + '/qualification');
  expect(unknownQualification.state).toBe('BLOCKED');
  expect(unknownQualification.blockedReasons).toContain('NATIVE_CURRENT_HEALTH_NOT_PASSED');
  expect((await model(secondary)).enabled).toBe(false);
  proof.maskedAcknowledgement = faultWrites;
  checkpoint('l16-lost-native-ack-remains-uncertain-after-present-read-without-retry');
  await save('native-price-updated-fixture', false);
  await healthAndEnable(primary);
  await actualSuccess('UPDATED');

  // Already received request still passes the production authentication and Hook after release.
  await newConversation();
  const gate = await deployment.armInferenceGate();
  onGate(gate);
  await send();
  await expect.poll(() => deployment.gateArrived(gate), { timeout: 20_000 }).toBe(true);
  const beforeDisableCalls = await calls();
  const beforeDisable = await providerFacts();
  await disable('PROVIDER', providerId, (await provider()).version);
  const disabled = await providerFacts();
  expect(disabled.state).toBe('DISABLED');
  expect(BigInt(disabled.disableEpoch)).toBe(BigInt(beforeDisable.disableEpoch) + 1n);
  await synchronize('provider-disabled-before-releasing-received-request', 0, true);
  await deployment.releaseInferenceGate(gate);
  await expect.poll(() => deployment.gateResult(gate), { timeout: 30_000 }).not.toBeNull();
  proof.disabledRequest = await deployment.gateResult(gate);
  expect(proof.disabledRequest.status).toBeGreaterThanOrEqual(400);
  expect(await calls()).toBe(beforeDisableCalls);
  onGate(undefined);
  checkpoint('l16-provider-business-disable-rejects-received-request-zero-upstream');

  // Restore using the existing credential. No credential write is part of this transition.
  const writesBeforeRestore = (await writes()).length;
  const currentModel = await model(primary);
  await native('POST', primary.path + '/health', {
    ...contract,
    commandId: randomUUID(),
    reason: 'L16 恢复前当前基础检查',
    expectedVersion: currentModel.version,
    configurationCommandId: primary.saved.commandId
  });
  const enableProvider = {
    ...contract,
    commandId: randomUUID(),
    reason: 'L16 明确恢复所选 Provider',
    expectedVersion: (await provider()).version,
    modelId: primary.model.id,
    modelExpectedVersion: (await model(primary)).version,
    configurationCommandId: primary.saved.commandId
  };
  await native('POST', '/providers/' + providerId + '/enable', enableProvider);
  expect((await provider()).state).toBe('ENABLED');
  const retainedBlockers = await native('GET', primary.path + '/qualification');
  proof.providerRestoredBeforeModel = {
    primary: await model(primary),
    secondary: await model(secondary),
    qualification: retainedBlockers
  };
  expect((await model(secondary)).enabled).toBe(false);
  expect((await providerFacts()).disableEpoch).toBe(disabled.disableEpoch);
  await synchronize('provider-restored-model-not-yet-enabled', 0, true);
  const beforeCatalog = await calls();
  await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
  await page.locator('[data-slot="model-selector-trigger"]').click();
  const refresh = page.getByRole('button', { name: '刷新模型目录', exact: true });
  await expect(refresh).toBeEnabled({ timeout: 30_000 });
  await expect
    .poll(
      async () => {
        await refresh.click();
        await expect(refresh).toBeEnabled({ timeout: 30_000 });
        return !(await page
          .getByText('模型目录暂时无法核验，请刷新模型目录后重试。', { exact: true })
          .first()
          .isVisible());
      },
      { timeout: 30_000, intervals: [500, 1000, 2000] }
    )
    .toBe(true);
  await expect(page.getByRole('option', { name: primary.model.displayName, exact: true })).toHaveCount(0);
  await expect(page.getByRole('option', { name: secondary.model.displayName, exact: true })).toHaveCount(0);
  expect(await calls()).toBe(beforeCatalog);
  await page.keyboard.press('Escape');
  await healthAndEnable(primary);
  expect((await model(secondary)).enabled).toBe(false);
  expect((await writes()).length).toBe(writesBeforeRestore);
  proof.restoredActualRequests = await actualSuccess('UPDATED');
  // Replaying the successful pre-disable enable must never enable a now-disabled Provider.
  await disable('PROVIDER', providerId, (await provider()).version);
  await native('POST', '/providers/' + providerId + '/enable', enableProvider);
  expect((await provider()).state).toBe('DISABLED');
  expect((await model(secondary)).enabled).toBe(false);
  await expect.poll(session).toEqual(originalSession);
  proof.sameOriginalSessionAndDeadlines = true;
  proof.otherDisabledModelNeverEnabled = true;
  proof.restoreWithoutCredentialChange = true;
  proof.oldEnableReplayDidNotRestoreProvider = true;
  proof.upstreamObservations = await observations();
  proof.credentialWrites = await writes();
  for (const table of [
    'enterprise_ai_execution_instance',
    'enterprise_ai_task',
    'enterprise_ai_generation',
    'enterprise_ai_binding',
    'enterprise_ai_binding_lease',
    'enterprise_ai_native_credential'
  ])
    expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  checkpoint('l16-selected-model-restored-without-key-change-old-enable-replay-no-effect');
  proof.accepted = true;
}
