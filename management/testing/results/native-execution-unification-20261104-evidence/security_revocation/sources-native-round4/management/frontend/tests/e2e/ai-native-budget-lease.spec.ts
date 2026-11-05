import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-budget-lease.js';

const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
test.skip(process.env.MANAGEMENT_NATIVE_BUDGET_LEASE !== 'true', 'Explicit owned two-process budget worker lease only');

test('两个实际 Java worker 自然租约接管、在途迟到提交及旧进程恢复均不重发', async ({
  admin,
  deployment,
  page
}, testInfo) => {
  test.setTimeout(900_000);
  const proof: Record<string, any> = {
    accepted: false,
    stage: 'SETUP',
    scenarios: [],
    scope: 'Two actual Java containers, natural 30-second lease handoff, real native budget and browser',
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
        reason: '明确隔离双 worker 租约预算主体',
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
      await deployment.sql(`select json_build_object('version',version::text,'sendState',send_state,'sendClaim',send_claim,'senderEvent',sender_event_id,'senderWorker',sender_worker_id,'senderFence',sender_fence,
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
    await dialog.getByLabel('操作原因', { exact: true }).fill('双 worker 租约后明确只读核对，禁止重发');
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
  const outbox = async (operationId: string) => {
    expect(operationId).toMatch(/^[a-f0-9-]{36}$/);
    return JSON.parse(
      await deployment.sql(`select json_build_object('id',e.id,'worker',e.worker_id,'fence',e.fence,
      'attempts',e.attempts,'state',e.state,'leaseUntil',e.lease_until::text,'eventType',e.event_type)
      from enterprise_ai_integration_outbox e join enterprise_ai_native_budget_intent i on i.sender_event_id=e.id
      where i.operation_id='${operationId}'`)
    );
  };
  const assertClaim = (before: any, after: any) => {
    for (const key of ['sendClaim', 'senderEvent', 'senderWorker', 'senderFence', 'baseline'])
      expect(after[key]).toEqual(before[key]);
    expect(after.sendState).toBe('SEND_CLAIMED');
    expect(after.writeAckPresent).toBe(false);
  };
  const held = (id: string) =>
    expect
      .poll(async () => (await deployment.leaseEvents()).some(e => e.id === id && e.stage === 'HELD'), {
        timeout: 15_000,
        intervals: [50, 100, 200]
      })
      .toBe(true);
  const handoff = async (operationId: string, claimed: any) => {
    await expect
      .poll(
        async () => {
          const current = await outbox(operationId);
          return (
            current.worker !== claimed.senderWorker &&
            current.fence > claimed.senderFence &&
            current.attempts >= 2 &&
            current.state === 'DONE'
          );
        },
        { timeout: 75_000, intervals: [500, 1000] }
      )
      .toBe(true);
    await unknown(operationId);
    return outbox(operationId);
  };
  const nativeIdFor = (id: string) =>
    deployment.sql(
      "select native_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" + id
    );
  const submit = async (id: string, amount: string) => {
    const version = (await control(id)).version;
    const preview = await api('POST', path(id) + ':preview', {
      ...contract,
      expectedVersion: version,
      action: 'LIMIT',
      maxBudget: amount
    });
    expect(preview.blockedReasons).toEqual([]);
    const payload = {
      ...contract,
      commandId: randomUUID(),
      reason: '明确两个实际 worker 在途租约联验',
      expectedVersion: version,
      action: 'LIMIT',
      maxBudget: amount,
      previewId: preview.previewId
    };
    return { payload, receipt: await api('POST', path(id) + ':adjust', payload, 202) };
  };
  try {
    for (const flag of [
      'MANAGEMENT_NATIVE_SESSION_FAULTS',
      'MANAGEMENT_NATIVE_SESSION_ACCESS',
      'MANAGEMENT_NATIVE_SESSION_BUDGET',
      'MANAGEMENT_NATIVE_BUDGET_CYCLE',
      'MANAGEMENT_NATIVE_CALENDAR',
      'MANAGEMENT_NATIVE_BUDGET_CRASH'
    ])
      expect(process.env[flag]).not.toBe('true');
    const targets = [
      await admin.department('LEASE-BEFORE'),
      await admin.department('LEASE-AFTER'),
      await admin.department('LEASE-WITNESS')
    ];
    await provision('ORGANIZATION', '1');
    await provision(
      'DEPARTMENT',
      await deployment.sql('select root_dept_id::text from enterprise_instance where id=1')
    );
    for (const target of targets) await provision('DEPARTMENT', target.id);
    await loginPage(page, 'test.admin');
    const nativeContainer = await deployment.compose(['ps', '-q', 'native-management']);
    const pgContainer = await deployment.compose(['ps', '-q', 'postgres']);
    const nativePgContainer = await deployment.compose(['ps', '-q', 'native-postgres']);
    proof.processes = await deployment.startPeer();
    await deployment.pauseJava('backend-peer');
    for (const [index, phase] of (['BEFORE_COMMIT', 'AFTER_COMMIT'] as const).entries()) {
      proof.stage = phase;
      const target = targets[index];
      if (index === 1) {
        proof.restartedOriginal = await deployment.startOriginal();
        await deployment.pauseJava('backend-peer');
        await deployment.routeTo('backend');
      }
      const nativeId = await nativeIdFor(target.id);
      const before = await facts(nativeId);
      const holdId = await deployment.armLease(nativeId, phase);
      const command = await submit(target.id, '30');
      const scenario: Record<string, any> = { phase, nativeId, holdId, before, receipt: command.receipt };
      proof.scenarios.push(scenario);
      await held(holdId);
      if (index === 0) scenario.oldProcess = await deployment.killOriginal();
      else scenario.oldProcess = await deployment.pauseJava('backend');
      const claimed = await intent(command.receipt.operationId);
      scenario.claimed = claimed;
      scenario.outboxBefore = await outbox(command.receipt.operationId);
      expect(scenario.outboxBefore.state).toBe('CLAIMED');
      expect(scenario.outboxBefore.worker).toBe(claimed.senderWorker);
      expect(scenario.outboxBefore.attempts).toBe(1);
      expect(claimed.writeAckPresent).toBe(false);
      await deployment.resumeJava('backend-peer');
      await deployment.routeTo('backend-peer');
      scenario.handoff = await handoff(command.receipt.operationId, claimed);
      const afterHandoff = await intent(command.receipt.operationId);
      scenario.afterHandoff = afterHandoff;
      assertClaim(claimed, afterHandoff);
      expect(afterHandoff.lastCheck).toBe(index === 0 ? 'UNKNOWN' : 'MATCHED');
      const atHandoff = await facts(nativeId);
      scenario.nativeAtHandoff = atHandoff;
      assertCycle(before, atHandoff);
      expect(Number(atHandoff.maxBudget)).toBe(index === 0 ? 100 : 30);
      await assertBlocked(target.id);
      expect(await api('POST', path(target.id) + ':adjust', command.payload, 202)).toEqual(command.receipt);
      await deployment.releaseLease(holdId);
      await expect
        .poll(
          async () =>
            (await deployment.leaseEvents()).some(
              e => e.id === holdId && e.stage === (index === 0 ? 'RESPONSE_FORWARDED' : 'ACK_MASKED')
            ),
          { timeout: 15_000 }
        )
        .toBe(true);
      await expect.poll(async () => Number((await facts(nativeId)).maxBudget)).toBe(30);
      scenario.browserReconcile = await reconcileInBrowser(target.id, command.receipt.operationId);
      const reconciled = await intent(command.receipt.operationId);
      scenario.afterReconcile = reconciled;
      assertClaim(claimed, reconciled);
      expect(reconciled.lastCheck).toBe('MATCHED');
      expect((await control(target.id)).writeState).toBe('OBSERVED_WITHOUT_ACK');
      await assertBlocked(target.id);
      expect(await api('POST', path(target.id) + ':adjust', command.payload, 202)).toEqual(command.receipt);
      assertCycle(before, await facts(nativeId));
      if (index === 1) {
        // Freeze the successor so only the resumed old scheduler can execute the independent witness.
        const operationBeforeResume = await operation(command.receipt.operationId);
        const outboxBeforeResume = await outbox(command.receipt.operationId);
        await deployment.pauseJava('backend-peer');
        await deployment.resumeJava('backend');
        await deployment.routeTo('backend');
        proof.stage = 'RESUMED_WORKER_WITNESS';
        const witness = await submit(targets[2].id, '25');
        await expect
          .poll(async () => (await operation(witness.receipt.operationId)).state, { timeout: 45_000 })
          .toBe('SUCCEEDED');
        const witnessIntent = await intent(witness.receipt.operationId);
        expect(witnessIntent.senderWorker).toBe(claimed.senderWorker);
        expect(witnessIntent.writeAckPresent).toBe(true);
        expect(witnessIntent.lastCheck).toBe('MATCHED');
        expect(await intent(command.receipt.operationId)).toEqual(reconciled);
        expect(await operation(command.receipt.operationId)).toEqual(operationBeforeResume);
        expect(await outbox(command.receipt.operationId)).toEqual(outboxBeforeResume);
        proof.witness = {
          receipt: witness.receipt,
          intent: witnessIntent,
          nativeId: await nativeIdFor(targets[2].id),
          originalOperationUnchanged: true
        };
        await deployment.resumeJava('backend-peer');
      }
      const events = await deployment.leaseEvents();
      expect(events.filter(e => e.nativeId === nativeId && e.stage === 'WRITE_ENTERED')).toHaveLength(1);
      expect(events.filter(e => e.id === holdId && e.stage === 'NATIVE_COMPLETED').map(e => e.nativeStatus)).toEqual([
        200
      ]);
      scenario.passed = true;
      console.log('NATIVE_BUDGET_WORKER_LEASE ' + phase + ' natural-handoff-original-claim-zero-resend');
    }
    proof.stage = 'FINAL_READBACK';
    expect(proof.scenarios[0].handoff.worker).toBe(proof.scenarios[1].handoff.worker);
    expect(proof.scenarios[0].claimed.senderWorker).not.toBe(proof.scenarios[1].claimed.senderWorker);
    const events = await deployment.leaseEvents();
    expect(events.filter(e => e.stage === 'WRITE_ENTERED')).toHaveLength(3);
    expect(events.filter(e => e.nativeId === proof.witness.nativeId && e.stage === 'WRITE_ENTERED')).toHaveLength(1);
    expect(events.some(e => e.stage === 'INFERENCE_ENTERED' || e.stage === 'HOLD_EXPIRED')).toBe(false);
    expect(
      await deployment.sql(
        'select count(*) from enterprise_ai_native_budget_intent; select count(*) from enterprise_ai_native_budget_intent where write_ack_at is not null;'
      )
    ).toBe('3\n1');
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
    expect(await deployment.compose(['ps', '-q', 'native-management'])).toBe(nativeContainer);
    expect(await deployment.compose(['ps', '-q', 'postgres'])).toBe(pgContainer);
    expect(await deployment.compose(['ps', '-q', 'native-postgres'])).toBe(nativePgContainer);
    proof.accepted = true;
    proof.stage = 'PASSED';
  } finally {
    proof.nativeEvents = await deployment.leaseEvents();
    const file = testInfo.outputPath('native-budget-worker-lease-proof.json');
    await writeFile(file, JSON.stringify(proof, null, 2));
    await testInfo.attach('native-budget-worker-lease-proof.json', { path: file, contentType: 'application/json' });
  }
});
