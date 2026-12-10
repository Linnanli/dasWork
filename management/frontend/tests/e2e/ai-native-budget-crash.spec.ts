import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-budget-crash.js';

const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
test.skip(process.env.MANAGEMENT_NATIVE_BUDGET_CRASH !== 'true', 'Explicit owned native budget process crash only');

test('原生预算进程在发送前后崩溃，重启及页面核对保留原 claim 和 UNKNOWN 且不重发', async ({
  admin,
  deployment,
  page
}, testInfo) => {
  test.setTimeout(720_000);
  const proof: Record<string, any> = {
    accepted: false,
    stage: 'SETUP',
    scenarios: [],
    scope: 'Actual Java/native budget/PG/browser; kill exact owned native container',
    mockEnterpriseLicense: true,
    businessResponsesMocked: false,
    modelCalls: 0,
    paidSupplierCalls: 0,
    formalAcceptance: false
  };
  const api = async (method: string, path: string, body?: unknown, expected = 200) => {
    const response = await fetch(deployment.baseURL + '/api/enterprise' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        clientid: 'enterprise-web',
        'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1',
        Authorization: 'Bearer ' + admin.token
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000)
    });
    const payload = await response.json();
    expect(response.status, method + ' ' + path + ': ' + (payload.errorCode ?? payload.code)).toBe(expected);
    if (expected >= 400) {
      expect(payload.correlationId).toBe(response.headers.get('x-correlation-id'));
      return payload;
    }
    return payload.data;
  };
  const provision = async (subject: string, id: string) => {
    const value = await api(
      'POST',
      '/ai/native-subjects',
      {
        ...contract,
        commandId: randomUUID(),
        reason: '明确隔离原生崩溃预算主体',
        subject,
        subjectId: id,
        initialBudgetAction: 'LIMIT',
        initialLimit: '100'
      },
      201
    );
    await api(
      'POST',
      '/ai/native-subjects/' + value.id + ':provision',
      {
        ...contract,
        commandId: randomUUID(),
        expectedVersion: value.version,
        reason: '明确原生预算初始化'
      },
      202
    );
    await expect
      .poll(async () => (await api('GET', '/ai/native-subjects/' + value.id)).subject.state, { timeout: 45_000 })
      .toBe('VERIFIED');
  };
  const path = (id: string) => '/ai/budgets/DEPARTMENT/' + id;
  const control = (id: string) => api('GET', path(id) + '/control');
  const operation = (id: string) => api('GET', '/ai/operations/' + id);
  const unknown = async (id: string) => {
    await expect.poll(async () => (await operation(id)).state, { timeout: 45_000 }).toBe('UNKNOWN');
    const value = await operation(id);
    expect(value.allowedActions).toEqual(['RECONCILE']);
    return value;
  };
  const intent = async (id: string) => {
    expect(id).toMatch(/^[a-f0-9-]{36}$/);
    return JSON.parse(
      await deployment.sql(`select json_build_object('version',version::text,'sendState',send_state,'sendClaim',send_claim,
      'writeAckPresent',write_ack_at is not null,'lastCheck',last_check_state,'baseline',baseline)
      from enterprise_ai_native_budget_intent where operation_id='${id}'`)
    );
  };
  const facts = async (nativeId: string) => {
    expect(nativeId).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    return JSON.parse(
      await deployment.nativeSql(`select json_build_object('nativeId',t.tag_name,'budgetId',t.budget_id,
      'duration',b.budget_duration,'resetAt',b.budget_reset_at::text,'maxBudget',b.max_budget::numeric(38,18)::text)
      from "LiteLLM_TagTable" t join "LiteLLM_BudgetTable" b using(budget_id) where t.tag_name='${nativeId}'`)
    );
  };
  const assertCycle = (before: any, after: any) => {
    for (const key of ['nativeId', 'budgetId', 'duration', 'resetAt']) expect(after[key]).toBe(before[key]);
  };
  const assertBlocked = async (id: string) => {
    const version = (await control(id)).version;
    const preview = await api('POST', path(id) + ':preview', {
      ...contract,
      expectedVersion: version,
      action: 'LIMIT',
      maxBudget: '90'
    });
    expect(preview.blockedReasons).toContain('BUDGET_OPERATION_IN_PROGRESS');
    const denied = await api(
      'POST',
      path(id) + ':adjust',
      {
        ...contract,
        commandId: randomUUID(),
        reason: '验证不能越过在途或未知操作',
        expectedVersion: version,
        action: 'LIMIT',
        maxBudget: '90',
        previewId: preview.previewId
      },
      422
    );
    expect(denied.errorCode).toBe('IMPACT_BLOCKED');
  };
  const reconcileInBrowser = async (id: string, operationId: string) => {
    const intentBefore = await intent(operationId);
    await page.goto('/admin/budgets?subjectType=DEPARTMENT&subjectId=' + id + '&operationId=' + operationId);
    await page.getByRole('button', { name: '只核对原调额结果', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '只核对原调额结果', exact: true });
    await dialog.getByLabel('操作原因', { exact: true }).fill('原生崩溃后明确只读核对，禁止重发');
    const pending = page.waitForResponse(
      r =>
        new URL(r.url()).pathname.endsWith('/operations/' + operationId + '/recover') && r.request().method() === 'POST'
    );
    await dialog.getByRole('button', { name: '确认本次动作', exact: true }).click();
    const response = await pending;
    expect(response.status()).toBe(202);
    const request = response.request().postDataJSON();
    expect(request.mode).toBe('RECONCILE');
    await expect(dialog).toHaveCount(0);
    // Recovery acceptance retains UNKNOWN until the asynchronous worker claims the new version.
    // Wait for that worker's completed observation, rather than accepting the prior UNKNOWN.
    await expect
      .poll(
        async () => {
          const current = await operation(operationId);
          return {
            advanced: BigInt(current.version) > BigInt(request.expectedVersion) + 1n,
            state: current.state,
            observed: BigInt((await intent(operationId)).version) > BigInt(intentBefore.version)
          };
        },
        { timeout: 45_000 }
      )
      .toEqual({ advanced: true, state: 'UNKNOWN', observed: true });
    await unknown(operationId);
    await page.getByRole('button', { name: '刷新原调额进度', exact: true }).click();
    await expect(page.getByText('结果不明', { exact: true })).toBeVisible();
    await expect(page.getByText('额度已更新', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /重发调额|重试调额|取消尚未发送/ })).toHaveCount(0);
    return {
      commandId: request.commandId,
      expectedVersion: request.expectedVersion,
      completedVersion: (await operation(operationId)).version,
      intentVersionBefore: intentBefore.version,
      intentVersionAfter: (await intent(operationId)).version
    };
  };
  try {
    for (const flag of [
      'MANAGEMENT_NATIVE_SESSION_FAULTS',
      'MANAGEMENT_NATIVE_SESSION_ACCESS',
      'MANAGEMENT_NATIVE_SESSION_BUDGET',
      'MANAGEMENT_NATIVE_BUDGET_CYCLE',
      'MANAGEMENT_NATIVE_CALENDAR'
    ])
      expect(process.env[flag]).not.toBe('true');
    const targets = [await admin.department('CRASH-BEFORE'), await admin.department('CRASH-AFTER')];
    await provision('ORGANIZATION', '1');
    await provision(
      'DEPARTMENT',
      await deployment.sql('select root_dept_id::text from enterprise_instance where id=1')
    );
    for (const target of targets) await provision('DEPARTMENT', target.id);
    await loginPage(page, 'test.admin');
    const backendId = await deployment.compose(['ps', '-q', 'backend']);
    const pgId = await deployment.compose(['ps', '-q', 'litellm-postgres']);
    for (const [index, phase] of (['BEFORE_NATIVE', 'AFTER_NATIVE'] as const).entries()) {
      const target = targets[index];
      proof.stage = phase;
      const nativeId = await deployment.sql(
        "select native_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" + target.id
      );
      const before = await facts(nativeId);
      const preview = await api('POST', path(target.id) + ':preview', {
        ...contract,
        expectedVersion: (await control(target.id)).version,
        action: 'LIMIT',
        maxBudget: '30'
      });
      expect(preview.blockedReasons).toEqual([]);
      const holdId = await deployment.armBudgetCrash(nativeId, phase);
      const payload = {
        ...contract,
        commandId: randomUUID(),
        expectedVersion: (await control(target.id)).version,
        action: 'LIMIT',
        maxBudget: '30',
        previewId: preview.previewId,
        reason: '明确原生进程崩溃预算联验'
      };
      const receipt = await api('POST', path(target.id) + ':adjust', payload, 202);
      const scenario: Record<string, any> = { phase, holdId, receipt, before };
      proof.scenarios.push(scenario);
      await expect
        .poll(async () => (await deployment.budgetCrashEvents()).some(e => e.id === holdId && e.stage === 'HELD'), {
          timeout: 15_000,
          intervals: [50, 100, 200]
        })
        .toBe(true);
      const claimed = await intent(receipt.operationId);
      scenario.claimed = claimed;
      expect(claimed.sendState).toBe('SEND_CLAIMED');
      expect(claimed.writeAckPresent).toBe(false);
      await assertBlocked(target.id);
      expect(await api('POST', path(target.id) + ':adjust', payload, 202)).toEqual(receipt);
      scenario.oldProcess = await deployment.killOwnedNative();
      scenario.operationAfterCrash = (await unknown(receipt.operationId)).state;
      const whileDown = await facts(nativeId);
      scenario.whileNativeDown = whileDown;
      assertCycle(before, whileDown);
      expect(Number(whileDown.maxBudget)).toBe(phase === 'BEFORE_NATIVE' ? 100 : 30);
      scenario.newProcess = await deployment.restartOwnedNative();
      expect(scenario.newProcess.containerId).toBe(scenario.oldProcess.containerId);
      expect(scenario.newProcess.startedAt).not.toBe(scenario.oldProcess.startedAt);
      expect(await deployment.compose(['ps', '-q', 'backend'])).toBe(backendId);
      expect(await deployment.compose(['ps', '-q', 'litellm-postgres'])).toBe(pgId);
      await unknown(receipt.operationId);
      await assertBlocked(target.id);
      scenario.browserReconcile = await reconcileInBrowser(target.id, receipt.operationId);
      const after = await intent(receipt.operationId);
      scenario.afterReconcile = after;
      expect(after.sendClaim).toBe(claimed.sendClaim);
      expect(after.baseline).toEqual(claimed.baseline);
      expect(after.sendState).toBe('SEND_CLAIMED');
      expect(after.writeAckPresent).toBe(false);
      expect(after.lastCheck).toBe(phase === 'BEFORE_NATIVE' ? 'UNKNOWN' : 'MATCHED');
      expect((await control(target.id)).writeState).toBe(
        phase === 'BEFORE_NATIVE' ? 'UNKNOWN' : 'OBSERVED_WITHOUT_ACK'
      );
      await assertBlocked(target.id);
      expect(await api('POST', path(target.id) + ':adjust', payload, 202)).toEqual(receipt);
      expect(await facts(nativeId)).toEqual(whileDown);
      const events = await deployment.budgetCrashEvents();
      expect(events.filter(e => e.nativeId === nativeId && e.stage === 'WRITE_ENTERED')).toHaveLength(1);
      expect(events.filter(e => e.id === holdId && e.stage === 'NATIVE_COMPLETED')).toHaveLength(
        phase === 'AFTER_NATIVE' ? 1 : 0
      );
      expect(
        events.some(
          e => e.stage === 'HOLD_EXPIRED' || e.stage === 'RELEASED_WITHOUT_ACK' || e.stage === 'INFERENCE_ENTERED'
        )
      ).toBe(false);
      scenario.passed = true;
      console.log('NATIVE_BUDGET_CRASH ' + phase + ' original-claim-unknown-zero-resend');
    }
    proof.stage = 'FINAL_READBACK';
    expect(
      await deployment.sql(
        'select count(*) from enterprise_ai_native_budget_intent; select count(*) from enterprise_ai_native_budget_intent where write_ack_at is not null;'
      )
    ).toBe('2\n0');
    expect(
      await deployment.nativeSql(
        'select count(*) from "LiteLLM_VerificationToken"; select count(*) from "LiteLLM_SpendLogs";'
      )
    ).toBe('0\n0');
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
    proof.accepted = true;
    proof.stage = 'PASSED';
  } finally {
    proof.nativeEvents = await deployment.budgetCrashEvents();
    const path = testInfo.outputPath('native-budget-crash-proof.json');
    await writeFile(path, JSON.stringify(proof, null, 2));
    await testInfo.attach('native-budget-crash-proof.json', { path, contentType: 'application/json' });
  }
});
