import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import type { NativeBudgetDebugger } from '../fixtures/native-budget-jdwp.js';
import { loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-budget-late-ack.js';

const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
test.skip(process.env.MANAGEMENT_NATIVE_BUDGET_LATE_ACK !== 'true', 'Explicit owned two-process late budget ACK only');

test('真实成功回执在双 Java worker 接管后落库、只核对完成及旧 worker 不覆盖', async ({
  admin,
  deployment,
  page
}, testInfo) => {
  test.setTimeout(900_000);
  const proof: Record<string, any> = {
    accepted: false,
    stage: 'SETUP',
    scenarios: [],
    scope: 'Real native HTTP 200 before debugger suspension; late ACK persistence after natural worker lease takeover',
    mockEnterpriseLicense: true,
    businessResponsesMocked: false,
    modelCalls: 0,
    paidSupplierCalls: 0,
    formalAcceptance: false
  };
  let debuggerDriver: NativeBudgetDebugger | undefined;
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
  const allEvents = async (id: string) => {
    expect(id).toMatch(/^[a-f0-9-]{36}$/);
    return JSON.parse(
      await deployment.sql(
        `select coalesce(json_agg(json_build_object('id',id,'worker',worker_id,'fence',fence,'attempts',attempts,'state',state,'eventType',event_type,'aggregateVersion',aggregate_version::text) order by created_at,id),'[]'::json) from enterprise_ai_integration_outbox where operation_id='${id}'`
      )
    );
  };
  const claimIdentity = (before: any, after: any) => {
    for (const key of ['sendClaim', 'senderEvent', 'senderWorker', 'senderFence', 'baseline', 'sendState'])
      expect(after[key]).toEqual(before[key]);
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
    const target = await admin.department('LATE-ACK');
    const witnessTarget = await admin.department('LATE-ACK-WITNESS');
    await provision('ORGANIZATION', '1');
    await provision(
      'DEPARTMENT',
      await deployment.sql('select root_dept_id::text from enterprise_instance where id=1')
    );
    for (const item of [target, witnessTarget]) await provision('DEPARTMENT', item.id);
    await loginPage(page, 'test.admin');
    const immutableContainers = await Promise.all(
      ['native-management', 'postgres', 'native-postgres'].map(service => deployment.compose(['ps', '-q', service]))
    );
    proof.processes = await deployment.startPeer();
    await deployment.pauseJava('backend-peer');
    debuggerDriver = await deployment.debugger();
    const source = await readFile(
      new URL(
        '../../../backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/gateway/NativeBudgetAdjustmentHandler.java',
        import.meta.url
      ),
      'utf8'
    );
    const lines = source
      .split('\n')
      .flatMap((line, index) =>
        line.includes('lease.requireCurrent();plan=budgets.get(work.operation().id())') ? [index + 1] : []
      );
    expect(lines).toHaveLength(1);
    const beforeAck = await debuggerDriver.breakpoint('NativeBudgetIntentRepository', 'acknowledge');
    // Once the lease is already lost, only the stale sender must stop. Leave unrelated DB/HTTP threads running.
    const afterAck = await debuggerDriver.breakpoint(
      'NativeBudgetAdjustmentHandler',
      'perform',
      lines[0],
      'EVENT_THREAD'
    );
    const nativeId = await nativeIdFor(target.id);
    const before = await facts(nativeId);
    const holdId = await deployment.armLease(nativeId, 'BEFORE_COMMIT');
    proof.stage = 'REAL_NATIVE_HTTP';
    const command = await submit(target.id, '30');
    proof.original = { nativeId, before, holdId, payload: command.payload, receipt: command.receipt };
    await held(holdId);
    // Release well within the unchanged 10s transport deadline. The VM stops only after that real response.
    await deployment.releaseLease(holdId);
    proof.beforeAckStop = await debuggerDriver.waitStopped(beforeAck);
    proof.stage = 'BEFORE_ACK_VM_SUSPENDED';
    proof.original.claimed = await intent(command.receipt.operationId);
    proof.original.outboxBefore = await outbox(command.receipt.operationId);
    expect(proof.original.outboxBefore.state).toBe('CLAIMED');
    expect(proof.original.outboxBefore.attempts).toBe(1);
    expect(proof.original.outboxBefore.worker).toBe(proof.original.claimed.senderWorker);
    expect(proof.original.claimed.writeAckPresent).toBe(false);
    const nativeCompleted = (await deployment.leaseEvents()).filter(
      e => e.id === holdId && e.stage === 'NATIVE_COMPLETED'
    );
    expect(nativeCompleted.map(e => e.nativeStatus)).toEqual([200]);
    proof.original.nativeCompleted = nativeCompleted[0];
    const atStop = await facts(nativeId);
    assertCycle(before, atStop);
    expect(Number(atStop.maxBudget)).toBe(30);
    await deployment.resumeJava('backend-peer');
    await deployment.routeTo('backend-peer');
    proof.original.handoff = await handoff(command.receipt.operationId, proof.original.claimed);
    proof.original.afterHandoff = await intent(command.receipt.operationId);
    assertClaim(proof.original.claimed, proof.original.afterHandoff);
    expect(proof.original.afterHandoff.lastCheck).toBe('MATCHED');
    await assertBlocked(target.id);
    expect(await api('POST', path(target.id) + ':adjust', command.payload, 202)).toEqual(command.receipt);
    proof.original.browserBeforeAck = await reconcileInBrowser(target.id, command.receipt.operationId);
    proof.original.eventsBeforeAck = await allEvents(command.receipt.operationId);
    const operationBeforeAck = await operation(command.receipt.operationId);
    proof.stage = 'ACK_AFTER_LEASE_LOSS';
    await debuggerDriver.clear(beforeAck);
    await debuggerDriver.resume();
    proof.afterAckStop = await debuggerDriver.waitStopped(afterAck);
    // The original sender stops before its obsolete lease check; its single-thread dispatcher remains occupied.
    proof.original.withAck = await intent(command.receipt.operationId);
    claimIdentity(proof.original.claimed, proof.original.withAck);
    expect(proof.original.withAck.writeAckPresent).toBe(true);
    const timing = JSON.parse(
      await deployment.sql(
        `select json_build_object('ackAt',write_ack_at::text,'ackAfterLease',write_ack_at > '${proof.original.outboxBefore.leaseUntil}'::timestamptz) from enterprise_ai_native_budget_intent where operation_id='${command.receipt.operationId}'`
      )
    );
    expect(timing.ackAfterLease).toBe(true);
    proof.original.ackTiming = timing;
    proof.original.eventsImmediatelyAfterAck = await allEvents(command.receipt.operationId);
    await expect
      .poll(async () => (await operation(command.receipt.operationId)).state, { timeout: 45_000 })
      .toBe('SUCCEEDED');
    const finished = await operation(command.receipt.operationId);
    expect(BigInt(finished.version)).toBeGreaterThan(BigInt(operationBeforeAck.version));
    expect(finished.allowedActions).toEqual([]);
    const finishedIntent = await intent(command.receipt.operationId);
    claimIdentity(proof.original.claimed, finishedIntent);
    expect(finishedIntent.writeAckPresent).toBe(true);
    expect(finishedIntent.lastCheck).toBe('MATCHED');
    const eventsAfterAck = await allEvents(command.receipt.operationId);
    const previousIds = new Set(proof.original.eventsBeforeAck.map((e: any) => e.id));
    const wake = eventsAfterAck.filter((e: any) => !previousIds.has(e.id));
    expect(wake).toHaveLength(1);
    expect(wake[0]).toMatchObject({
      worker: proof.original.handoff.worker,
      eventType: 'RECONCILE',
      state: 'DONE',
      attempts: 1
    });
    proof.original.finished = finished;
    proof.original.finishedIntent = finishedIntent;
    proof.original.wakeEvent = wake[0];
    expect((await control(target.id)).writeState).toBe('VERIFIED');
    await page.reload();
    await expect(page.getByText('额度已更新', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '只核对原调额结果', exact: true })).toHaveCount(0);
    const originalOutbox = await outbox(command.receipt.operationId);
    await debuggerDriver.clear(afterAck);
    await deployment.pauseJava('backend-peer');
    await debuggerDriver.resume();
    await deployment.routeTo('backend');
    proof.stage = 'STALE_SENDER_EXIT_WITNESS';
    const witness = await submit(witnessTarget.id, '25');
    await expect
      .poll(async () => (await operation(witness.receipt.operationId)).state, { timeout: 45_000 })
      .toBe('SUCCEEDED');
    const witnessIntent = await intent(witness.receipt.operationId);
    expect(witnessIntent.senderWorker).toBe(proof.original.claimed.senderWorker);
    expect(witnessIntent.writeAckPresent).toBe(true);
    expect(await operation(command.receipt.operationId)).toEqual(finished);
    expect(await intent(command.receipt.operationId)).toEqual(finishedIntent);
    expect(await outbox(command.receipt.operationId)).toEqual(originalOutbox);
    expect(await allEvents(command.receipt.operationId)).toEqual(eventsAfterAck);
    proof.witness = {
      receipt: witness.receipt,
      intent: witnessIntent,
      nativeId: await nativeIdFor(witnessTarget.id),
      originalUnchanged: true
    };
    await debuggerDriver.close();
    debuggerDriver = undefined;
    await deployment.resumeJava('backend-peer');
    await deployment.pauseJava('backend');
    await deployment.routeTo('backend-peer');
    proof.stage = 'RELEASED_OCCUPANCY_NEW_COMMAND';
    const followup = await submit(target.id, '70');
    await expect
      .poll(async () => (await operation(followup.receipt.operationId)).state, { timeout: 45_000 })
      .toBe('SUCCEEDED');
    const followupIntent = await intent(followup.receipt.operationId);
    expect(followupIntent.senderWorker).toBe(proof.original.handoff.worker);
    expect(followupIntent.writeAckPresent).toBe(true);
    expect(followupIntent.lastCheck).toBe('MATCHED');
    expect(await api('POST', path(target.id) + ':adjust', command.payload, 202)).toEqual(command.receipt);
    expect(await operation(command.receipt.operationId)).toEqual(finished);
    expect(await intent(command.receipt.operationId)).toEqual(finishedIntent);
    const finalControl = await control(target.id);
    expect(finalControl.operationId).toBe(followup.receipt.operationId);
    const finalFacts = await facts(nativeId);
    assertCycle(before, finalFacts);
    expect(Number(finalFacts.maxBudget)).toBe(70);
    proof.followup = {
      receipt: followup.receipt,
      intent: followupIntent,
      control: finalControl,
      facts: finalFacts,
      oldCommandReplayReadOnly: true
    };
    await deployment.resumeJava('backend');
    const events = await deployment.leaseEvents();
    expect(events.filter(e => e.stage === 'WRITE_ENTERED')).toHaveLength(3);
    expect(events.filter(e => e.stage === 'WRITE_ENTERED' && e.nativeId === nativeId)).toHaveLength(2);
    expect(events.some(e => ['INFERENCE_ENTERED', 'HOLD_EXPIRED', 'ACK_MASKED'].includes(String(e.stage)))).toBe(false);
    expect(
      await deployment.sql(
        'select count(*) from enterprise_ai_native_budget_intent; select count(*) from enterprise_ai_native_budget_intent where write_ack_at is not null;'
      )
    ).toBe('3\n3');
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
    expect(
      await Promise.all(
        ['native-management', 'postgres', 'native-postgres'].map(service => deployment.compose(['ps', '-q', service]))
      )
    ).toEqual(immutableContainers);
    proof.accepted = true;
    proof.stage = 'PASSED';
    console.log(
      'NATIVE_BUDGET_LATE_ACK natural-takeover-real-ACK-peer-reconcile-old-worker-exit-new-adjustment-passed'
    );
  } finally {
    if (!proof.accepted && proof.original) {
      // Read-only failure evidence must precede debugger release and compose teardown.
      try {
        const id = proof.original.receipt.operationId;
        proof.failureSnapshot = {
          operation: JSON.parse(
            await deployment.sql(
              `select json_build_object('id',id,'version',version::text,'state',state,'phase',phase) from enterprise_ai_operation where id='${id}'`
            )
          ),
          events: await allEvents(id),
          intent: await intent(id),
          native: await facts(proof.original.nativeId),
          databaseWaits: JSON.parse(
            await deployment.sql(
              "select coalesce(json_agg(json_build_object('pid',pid,'state',state,'waitType',wait_event_type,'waitEvent',wait_event,'blockers',pg_blocking_pids(pid))),'[]'::json) from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid()"
            )
          )
        };
      } catch {
        proof.failureSnapshotError = 'Read-only failure observation unavailable';
      }
    }
    try {
      await debuggerDriver?.close();
    } catch {
      proof.debuggerCleanupError = 'Owned debugger close failed; compose teardown owns container cleanup';
    }
    proof.nativeEvents = await deployment.leaseEvents();
    const file = testInfo.outputPath('native-budget-late-ack-proof.json');
    await writeFile(file, JSON.stringify(proof, null, 2));
    await testInfo.attach('native-budget-late-ack-proof.json', { path: file, contentType: 'application/json' });
  }
});
