import { expect, type ElectronApplication, type Page } from '@playwright/test';
import { password, type Enterprise } from './enterprise.js';
import type { NativeProfileDeployment } from './native-profile-deployment.js';
import type { NativeSessionDeployment } from './native-session.js';

type SessionFact = {
  ref: string;
  actor: string;
  authVersion: string;
  javaExpires: string;
  nativeExpires: string;
  issuedAt: string;
  fingerprint: string;
  invalid: boolean;
  revoked: boolean;
  cleanupState: string;
  cleanupCode: string | null;
};

/** Actual app-server requests and existing public forms; no credential extraction or direct model client. */
export async function verifyNativeSecurityRevocation({
  deployment, admin, managementPage, primaryPage, employeeId, departmentId, modelName,
  workspaceRoot, launchClient, provisionUser, onGate, checkpoint, proof, profile
}: {
  deployment: NativeSessionDeployment;
  admin: Enterprise;
  managementPage: Page;
  primaryPage: Page;
  employeeId: string;
  departmentId: string;
  modelName: string;
  workspaceRoot: string;
  launchClient: (suffix: string) => Promise<ElectronApplication>;
  provisionUser: (id: string) => Promise<void>;
  onGate: (id: string | undefined) => void;
  checkpoint: (name: string) => void;
  proof: Record<string, any>;
  profile?: NativeProfileDeployment;
}) {
  for (const id of [employeeId, departmentId]) expect(id).toMatch(/^[1-9][0-9]*$/);
  const cleanRoom = profile?.profileEvidence.cleanRoom ? profile : undefined;
  const facts = async (actor = employeeId): Promise<SessionFact[]> => {
    expect(actor).toMatch(/^[1-9][0-9]*$/);
    return JSON.parse(await deployment.sql(`select coalesce(json_agg(x order by x.issued_at,x.ref),'[]'::json)
      from (select s.ref::text,s.actor_id::text as actor,s.auth_version::text as "authVersion",
      s.expires_at::text as "javaExpires",k.native_expires_at::text as "nativeExpires",
      k.native_fingerprint as fingerprint,s.issued_at,s.issued_at::text as "issuedAt",s.revoked_at is not null as revoked,
      (s.revoked_at is not null or s.expires_at<=clock_timestamp() or u.del_flag<>'0'
       or u.status<>'0' or u.account_status<>'ACTIVE' or u.credential_kind is not null
       or u.auth_version<>s.auth_version) as invalid,k.cleanup_state as "cleanupState",
      k.cleanup_failure_code as "cleanupCode" from enterprise_ai_desktop_session s
      join enterprise_ai_session_key k on k.session_ref=s.ref join sys_user u on u.user_id=s.actor_id
      where s.actor_id=${actor}) x`));
  };
  const immutable = (value: SessionFact) => ({
    ref: value.ref, actor: value.actor, authVersion: value.authVersion,
    javaExpires: value.javaExpires, nativeExpires: value.nativeExpires, issuedAt: value.issuedAt, fingerprint: value.fingerprint
  });
  const nativeExpiryByRef = new Map<string, string>();
  const nativeExpiry = async (row: SessionFact) => {
    expect(row.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    return deployment.nativeSql('select expires::text from "LiteLLM_VerificationToken" where token=\'' + row.fingerprint + "'");
  };
  const rememberNativeExpiry = async (row: SessionFact) => {
    const expires = await nativeExpiry(row);
    expect(expires).not.toBe('');
    nativeExpiryByRef.set(row.ref, expires);
  };
  const nativeUnchanged = async (originals: SessionFact[]) => {
    for (const row of originals) expect(await nativeExpiry(row)).toBe(nativeExpiryByRef.get(row.ref));
  };
  const unchanged = async (originals: SessionFact[]) => {
    const current = await facts(originals[0].actor);
    for (const original of originals) expect(immutable(current.find(row => row.ref === original.ref)!)).toEqual(immutable(original));
  };
  const calls = async () => {
    const log = await deployment.compose(['logs', '--no-color', 'litellm']);
    return (log.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  };
  const state = (page: Page) => page.evaluate(async () => {
    const result = await (window as any).desktopApp.enterprise.getState();
    return { status: result.state.status, errorCode: result.errorCode ?? result.state.errorCode,
      modelCredential: result.state.modelCredential?.state };
  });
  const loggedOut = async (page: Page) => {
    if (await page.getByRole('button', { name: '账户', exact: true }).isVisible()) {
      await page.getByRole('button', { name: '账户', exact: true }).click();
      await page.getByRole('button', { name: '退出登录', exact: true }).click();
    } else if (await page.getByRole('button', { name: '重新核验', exact: true }).isVisible()) {
      await page.getByRole('button', { name: '重新核验', exact: true }).click();
    }
    await expect(page.getByLabel('账号', { exact: true })).toBeVisible({ timeout: 20_000 });
  };
  const login = async (page: Page, loginName: string, actor = employeeId) => {
    const before = new Set((await facts(actor)).map(row => row.ref));
    await loggedOut(page);
    await page.getByLabel('账号', { exact: true }).fill(loginName);
    await page.getByLabel('密码', { exact: true }).fill(password);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
    await expect.poll(async () => (await state(page)).modelCredential, { timeout: 30_000 }).toBe('READY');
    const added = (await facts(actor)).filter(row => !before.has(row.ref));
    expect(added).toHaveLength(1);
    await rememberNativeExpiry(added[0]);
    await page.evaluate(async sourceRoot => {
      await (window as any).desktopApp.projects.createLocalProject({
        name: '安全撤销独立登录 ' + Date.now(), sourceRoots: [sourceRoot]
      });
    }, workspaceRoot);
    return added[0];
  };
  const conversation = async (page: Page) => {
    await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
    await page.locator('[data-slot="model-selector-trigger"]').click();
    const before = await calls();
    const refresh = page.getByRole('button', { name: '刷新模型目录', exact: true });
    await expect(refresh).toBeEnabled({ timeout: 30_000 });
    await refresh.click();
    await expect(refresh).toBeEnabled({ timeout: 30_000 });
    await expect(page.getByRole('option', { name: modelName, exact: true })).toBeVisible();
    expect(await calls()).toBe(before);
    await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeDisabled();
    await page.getByRole('option', { name: modelName, exact: true }).click();
  };
  const send = async (page: Page) => {
    await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
    await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
  };
  const success = async (page: Page) => {
    await conversation(page);
    await send(page);
    try {
      await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
    } catch (error) {
      // Observe this exact client's public state only, after the original assertion fails.
      proof.failedChatObservation = {
        observedAt: Date.now(),
        auth: await state(page).catch(() => null),
        responseCount: await page.getByText('session-chain-ok', { exact: true }).count(),
        stopping: await page.getByRole('button', { name: '停止', exact: true }).isVisible(),
        executionErrorVisible: await page.getByText('企业模型调用未完成，请核对本次调用状态。', { exact: true }).isVisible()
      };
      throw error;
    }
  };
  const arm = async (page: Page) => {
    await conversation(page);
    const id = await deployment.armInferenceGate();
    onGate(id);
    const observation = { gateId: id, armedAt: Date.now(), sendReturnedAt: null as number | null,
      arrivedObservedAt: null as number | null, pollFinishedAt: null as number | null,
      polls: 0, maxReadDurationMs: 0 };
    (proof.gateAttempts ??= []).push(observation);
    try {
      await send(page);
      observation.sendReturnedAt = Date.now();
      await expect.poll(async () => {
        const startedAt = Date.now();
        const arrived = await deployment.gateArrived(id);
        observation.polls++;
        observation.maxReadDurationMs = Math.max(observation.maxReadDurationMs, Date.now() - startedAt);
        if (arrived) observation.arrivedObservedAt ??= Date.now();
        return arrived;
      }, { timeout: 20_000 }).toBe(true);
    } finally {
      observation.pollFinishedAt = Date.now();
    }
    return { id, calls: await calls() };
  };
  const rejectGate = async (gate: { id: string; calls: number }, original: SessionFact) => {
    await deployment.releaseInferenceGate(gate.id);
    let result;
    if (cleanRoom) {
      await expect.poll(() => cleanRoom.retainedInferenceObservation(gate.id), { timeout: 20_000 }).toBeDefined();
      const observation = cleanRoom.retainedInferenceObservation(gate.id)!;
      expect(observation).toMatchObject({ status: 400, authorizationPresent: true, bearerPresent: true,
        failureClasses: ['NATIVE_SESSION_CHECK_UNAVAILABLE'] });
      const fee = await cleanRoom.verifyRejectedSessionSpend(observation.callId, original.fingerprint);
      result = { ...observation, fee, gatewayCheckpoint: 'pre-call callback after gateway reservation' };
    } else {
      await expect.poll(() => deployment.gateResult(gate.id), { timeout: 20_000 }).not.toBeNull();
      const observation = (await deployment.gateResult(gate.id))!;
      expect(observation.status).toBeGreaterThanOrEqual(400);
      expect(observation.sessionCheckRejected).toBe(true);
      expect(observation.nativeAuthenticationRejected).toBe(false);
      result = observation;
    }
    const upstreamDelta = await calls() - gate.calls;
    expect(upstreamDelta).toBe(0);
    onGate(undefined);
    return { ...result, upstreamDelta };
  };
  const pending = async (originals: SessionFact[]) => {
    const refs = new Set(originals.map(row => row.ref));
    await expect.poll(async () => {
      const selected = (await facts()).filter(row => refs.has(row.ref));
      return selected.length === originals.length && selected.every(row => row.invalid && row.cleanupState === 'PENDING'
        && /^[A-Z][A-Z0-9_]+$/.test(row.cleanupCode ?? ''));
    },
    { timeout: 45_000 }).toBe(true);
    for (const row of originals) {
      const native = await deployment.nativeKeyFacts(row.ref);
      expect(native.count).toBe(1);
      expect(native.remaining).toBeGreaterThan(0);
    }
    await unchanged(originals);
    await nativeUnchanged(originals);
    return (await facts()).filter(row => refs.has(row.ref)).map(row => ({
      sessionRef: row.ref, invalid: row.invalid, cleanupState: row.cleanupState, cleanupCode: row.cleanupCode
    }));
  };
  const clean = async (originals: SessionFact[]) => {
    await deployment.setDeleteUnavailable(false);
    const refs = new Set(originals.map(row => row.ref));
    await expect.poll(async () => {
      const selected = (await facts()).filter(row => refs.has(row.ref));
      return selected.length === originals.length && selected.every(row => row.cleanupState === 'CONFIRMED');
    }, { timeout: 60_000 }).toBe(true);
    for (const row of originals) expect((await deployment.nativeKeyFacts(row.ref)).count).toBe(0);
    await unchanged(originals);
  };
  const personAction = async (action: 'DISABLE' | 'ENABLE' | 'RESET') => {
    await managementPage.goto('/system/user/' + employeeId);
    await managementPage.locator('#enterprise-person-action-' + (action === 'RESET' ? 'CREDENTIAL' : 'STATUS')).click();
    const title = { DISABLE: '禁用账号', ENABLE: '重新启用账号', RESET: '生成恢复凭据' }[action];
    const dialog = managementPage.getByRole('dialog', { name: title, exact: true });
    if (action !== 'RESET') await dialog.getByLabel('准确输入账号 native.employee 确认', { exact: true }).fill('native.employee');
    await dialog.getByLabel('原因', { exact: true }).fill('实际双客户端安全撤销核对 ' + action);
    const submit = dialog.getByRole('button', {
      name: action === 'DISABLE' ? '禁用账号' : action === 'ENABLE' ? '重新启用' : /^保\s*存$/,
      exact: true
    });
    await expect(submit).toBeVisible({ timeout: 15_000 });
    await expect(submit).toBeEnabled({ timeout: 15_000 });
    const [received] = await Promise.all([
      managementPage.waitForResponse(value => value.request().method() === 'POST'
        && new URL(value.url()).pathname.endsWith('/people/' + employeeId + (action === 'RESET' ? '/credentials' : '/status')),
      { timeout: 30_000 }),
      submit.click({ timeout: 30_000 })
    ]);
    expect(received.status()).toBe(200);
    const payload = await received.json();
    expect(payload.code).toBe(200);
    await expect(dialog).toBeHidden();
    return { action, status: received.status(), code: payload.code };
  };
  const assertInvalid = async (pages: Page[], originals: SessionFact[]) => {
    for (const page of pages) expect((await state(page)).status).toBe('signed-out');
    const current = await facts();
    expect(originals.every(row => current.find(value => value.ref === row.ref)?.invalid)).toBe(true);
    await unchanged(originals);
  };

  proof.accepted = false;
  proof.phases = [];
  proof.syntheticUpstreamAndPrices = true;
  proof.mockEnterpriseLicense = !cleanRoom;
  proof.formalAcceptance = false;
  proof.paidSupplierCalls = 0;
  const original = await facts();
  expect(original).toHaveLength(1);
  const first = original[0];
  await rememberNativeExpiry(first);
  const secondPage = await (await launchClient('-security-second')).firstWindow();
  const second = await login(secondPage, 'native.employee');
  await success(secondPage);
  const control = await admin.person('native.control', departmentId);
  await admin.activate(control);
  await provisionUser(control.id);
  const controlPage = await (await launchClient('-security-control')).firstWindow();
  const controlSession = await login(controlPage, 'native.control', control.id);
  const controlUnaffected = async () => {
    expect(await state(controlPage)).toMatchObject({ status: 'authenticated', modelCredential: 'READY' });
    await unchanged([controlSession]);
    await nativeUnchanged([controlSession]);
    expect((await facts(control.id)).find(row => row.ref === controlSession.ref)?.invalid).toBe(false);
    expect((await deployment.nativeKeyFacts(controlSession.ref)).count).toBe(1);
    await success(controlPage);
  };
  await controlUnaffected();
  checkpoint('security-two-employee-clients-and-independent-control-app-server-ready');
  try {
    await deployment.setDeleteUnavailable(true);
    const logoutGate = await arm(primaryPage);
    await loggedOut(primaryPage);
    const logoutPending = await pending([first]);
    const logoutRejection = await rejectGate(logoutGate, first);
    expect((await facts()).find(row => row.ref === first.ref)?.revoked).toBe(true);
    expect((await facts()).find(row => row.ref === second.ref)?.invalid).toBe(false);
    expect((await state(secondPage)).status).toBe('authenticated');
    await unchanged([second]);
    await nativeUnchanged([second]);
    await success(secondPage);
    await controlUnaffected();
    await clean([first]);
    proof.phases.push({ action: 'LOGOUT_CURRENT', rejected: logoutRejection, pending: logoutPending,
      otherEmployeeSessionUnchanged: true, independentEmployeeUnaffected: true, cleanupConfirmed: true });
    checkpoint('security-ui-logout-one-original-key-hook-rejection-other-client-survives');

    const beforeDisable = [second, await login(primaryPage, 'native.employee')];
    await success(primaryPage);
    await deployment.setDeleteUnavailable(true);
    const disableGate = await arm(secondPage);
    const disabled = await personAction('DISABLE');
    const disablePending = await pending(beforeDisable);
    const disableRejection = await rejectGate(disableGate, second);
    await assertInvalid([primaryPage, secondPage], beforeDisable);
    await controlUnaffected();
    const enabled = await personAction('ENABLE');
    await assertInvalid([primaryPage, secondPage], beforeDisable);
    expect((await admin.get('/enterprise/people/' + employeeId)).state).toBe('ACTIVE');
    await clean(beforeDisable);
    proof.phases.push({ action: 'DISABLE_ALL_AND_ENABLE', forms: [disabled, enabled], rejected: disableRejection,
      pending: disablePending, clients: 2, oldSessionsRemainInvalidAfterEnable: true,
      independentEmployeeUnaffected: true, cleanupConfirmed: true });
    checkpoint('security-ui-disable-both-original-keys-and-enable-never-restores-old-sessions');

    const afterEnable = [await login(primaryPage, 'native.employee'), await login(secondPage, 'native.employee')];
    expect(afterEnable.every(row => !beforeDisable.some(old => old.ref === row.ref))).toBe(true);
    await success(primaryPage);
    await success(secondPage);
    await deployment.setDeleteUnavailable(true);
    const resetGate = await arm(primaryPage);
    const reset = await personAction('RESET');
    const resetPending = await pending(afterEnable);
    const resetRejection = await rejectGate(resetGate, afterEnable[0]);
    await assertInvalid([primaryPage, secondPage], afterEnable);
    await controlUnaffected();
    await clean(afterEnable);
    const remaining = await facts();
    expect(remaining).toHaveLength(5);
    expect(remaining.every(row => row.invalid && row.cleanupState === 'CONFIRMED')).toBe(true);
    expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe('1');
    for (const table of [
      'enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
      'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'
    ]) expect(await deployment.sql('select count(*) from ' + table)).toBe('0');
    proof.phases.push({ action: 'PASSWORD_RESET_ALL', form: reset, rejected: resetRejection, pending: resetPending,
      clients: 2, independentEmployeeUnaffected: true, cleanupConfirmed: true });
    checkpoint('security-ui-password-reset-both-original-keys-hook-rejection-and-exact-cleanup');

    const delivery = managementPage.getByRole('dialog', { name: '一次性交付凭据', exact: true });
    await expect(delivery).toBeVisible();
    let resetCode = '';
    try {
      await delivery.getByRole('button', { name: '领取一次', exact: true }).click();
      await delivery.locator('.enterprise-credential').waitFor({ state: 'visible' });
      resetCode = (await delivery.locator('.enterprise-credential').textContent()) ?? '';
    } finally {
      // Clear the one-time display before any assertion or archived failure context.
      await delivery.getByRole('button', { name: '关闭并清除本次显示', exact: true }).click();
    }
    if (!resetCode) throw new Error('Reset delivery did not supply a credential');
    try {
      await loggedOut(primaryPage);
      await primaryPage.getByRole('button', { name: '使用重置码', exact: true }).click();
      await primaryPage.getByLabel('账号', { exact: true }).fill('native.employee');
      await primaryPage.getByLabel('重置码', { exact: true }).fill(resetCode);
      await primaryPage.getByRole('button', { name: '登录', exact: true }).click();
      await expect(primaryPage.getByLabel('新密码', { exact: true })).toBeVisible();
    } finally {
      resetCode = '';
    }
    expect((await state(primaryPage)).status).toBe('password-change');
    expect(await facts()).toHaveLength(5);
    expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe('1');
    expect(await deployment.sql(`select count(*) from enterprise_ai_desktop_session s
      left join enterprise_ai_session_key k on k.session_ref=s.ref
      where s.actor_id=${employeeId} and s.purpose='PASSWORD_CHANGE' and s.revoked_at is null
      and s.expires_at>clock_timestamp() and k.session_ref is null`)).toBe('1');
    checkpoint('security-reset-code-login-restricted-without-native-key');

    const newPassword = password + ' reset';
    await primaryPage.getByLabel('新密码', { exact: true }).fill(newPassword);
    await primaryPage.getByLabel('确认新密码', { exact: true }).fill(newPassword);
    await primaryPage.getByRole('button', { name: '保存密码', exact: true }).click();
    await expect(primaryPage.getByRole('button', { name: '账户', exact: true })).toBeVisible();
    await expect.poll(async () => (await state(primaryPage)).modelCredential, { timeout: 30_000 }).toBe('READY');
    const completed = await facts();
    expect(completed).toHaveLength(6);
    const fresh = completed.filter(row => !remaining.some(old => old.ref === row.ref));
    expect(fresh).toHaveLength(1);
    expect(fresh[0].invalid).toBe(false);
    await rememberNativeExpiry(fresh[0]);
    expect(Date.parse(fresh[0].javaExpires) - Date.parse(fresh[0].issuedAt)).toBe(86_400_000);
    expect((await deployment.nativeKeyFacts(fresh[0].ref)).remaining).toBeGreaterThan(86_300);
    await assertInvalid([secondPage], remaining);
    await success(primaryPage);
    await controlUnaffected();
    expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe('2');
    proof.phases.push({ action: 'RESET_LOGIN_AND_CHANGE_PASSWORD', resetDeliveryClaimedOnce: true,
      noCredentialArchived: true, restrictedLoginKeyCount: 0, explicitPasswordCompletionNewKeys: 1,
      newJavaDurationSeconds: 86400, appServerSucceeded: true, oldSessionsRemainInvalid: true,
      independentEmployeeUnaffected: true });
    proof.originalEmployeeSessionKeys = 5;
    proof.newKeysOnlyFromExplicitLoginOrPasswordCompletion = true;
    proof.originalIdentitiesAndExpiriesUnchangedUntilCleanup = true;
    proof.controlSessionIdentityAndExpiryUnchanged = true;
    proof.zeroLegacyWritesAfterSecurityRevocation = true;
    if (profile) {
      const beforeFinalLogout = await calls();
      await loggedOut(primaryPage);
      await loggedOut(controlPage);
      for (const [actor, original] of [[employeeId, fresh[0]], [control.id, controlSession]] as const) {
        await expect.poll(async () => (await facts(actor)).find(row => row.ref === original.ref)?.cleanupState,
          { timeout: 45_000 }).toBe('CONFIRMED');
        expect((await deployment.nativeKeyFacts(original.ref)).count).toBe(0);
      }
      expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe('0');
      expect(await calls()).toBe(beforeFinalLogout);
      proof.finalLogoutRemovedBothRemainingKeysWithoutInference = true;
    }
    proof.accepted = true;
    checkpoint('security-ui-reset-login-password-completion-new-session-and-app-server-succeed');
  } finally {
    await deployment.setDeleteUnavailable(false);
  }
}
