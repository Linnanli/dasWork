import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import type { AiAccepted, OperationView } from '../../src/api/enterprise/aiTypes.js';
import { loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-session.js';

test.skip(process.env.MANAGEMENT_NATIVE_BUDGET_RECOVERY !== 'true', 'Explicit owned actual budget recovery only');
test('actual native budget ACK/read faults, restart and concurrent commands retain original send ownership', async ({
  admin,
  deployment,
  page
}, testInfo) => {
  test.setTimeout(600_000);
  expect(process.env.MANAGEMENT_NATIVE_SESSION).toBe('true');
  for (const flag of [
    'MANAGEMENT_NATIVE_SESSION_FAULTS',
    'MANAGEMENT_NATIVE_SESSION_ACCESS',
    'MANAGEMENT_NATIVE_SESSION_BUDGET'
  ])
    expect(process.env[flag]).not.toBe('true');
  const proof: Record<string, any> = {
    accepted: false,
    checkpoints: [],
    scope: 'actual Java/native authenticated budget handlers and management browser; owned transport fault injection',
    mockEnterpriseLicense: true,
    modelCalls: 0,
    paidSupplierCalls: 0,
    formalAcceptance: false
  };
  const checkpoint = (value: string) => {
    proof.checkpoints.push(value);
    console.log('NATIVE_BUDGET_RECOVERY ' + value);
  };
  const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
  const api = async <T = any>(method: string, path: string, body?: object, expected = 200): Promise<T> => {
    const response = await fetch(deployment.baseURL + '/api/enterprise' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1',
        Authorization: 'Bearer ' + admin.token
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000)
    });
    const value = await response.json();
    expect(response.status, method + ' ' + path + ': ' + (value.errorCode ?? value.code)).toBe(expected);
    return expected >= 400 ? value : value.data;
  };
  const operation = (id: string) => api<OperationView>('GET', '/ai/operations/' + id);
  const waitState = async (id: string, state: string) => {
    await expect.poll(async () => (await operation(id)).state, { timeout: 45_000 }).toBe(state);
    return operation(id);
  };
  const path = (id: string) => '/ai/budgets/DEPARTMENT/' + id;
  const control = (id: string) =>
    api<{ version: string; writeState: string; cacheState: string; operationId: string | null }>(
      'GET',
      path(id) + '/control'
    );
  const provision = async (subject: string, id: string) => {
    const created = await api<any>(
      'POST',
      '/ai/native-subjects',
      {
        ...contract,
        commandId: randomUUID(),
        reason: '明确隔离预算恢复主体',
        subject,
        subjectId: id,
        initialBudgetAction: 'LIMIT',
        initialLimit: '100'
      },
      201
    );
    await api(
      'POST',
      '/ai/native-subjects/' + created.id + ':provision',
      { ...contract, commandId: randomUUID(), expectedVersion: created.version, reason: '明确原生预算初始化' },
      202
    );
    await expect
      .poll(async () => (await api<any>('GET', '/ai/native-subjects/' + created.id)).subject.state, { timeout: 45_000 })
      .toBe('VERIFIED');
    return created.id as string;
  };
  const mapping = async (id: string) => {
    expect(id).toMatch(/^[1-9][0-9]*$/);
    const nativeId = await deployment.sql(
      "select native_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" + id
    );
    expect(nativeId).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    return nativeId;
  };
  const intent = async (id: string) => {
    expect(id).toMatch(/^[a-f0-9-]{36}$/);
    return JSON.parse(
      await deployment.sql(`select json_build_object('operationId',operation_id,'sendState',send_state,
      'sendClaim',send_claim,'writeAckPresent',write_ack_at is not null,'lastCheck',last_check_state,'baseline',baseline)
      from enterprise_ai_native_budget_intent where operation_id='${id}'`)
    );
  };
  const nativeFacts = async (id: string) =>
    JSON.parse(
      await deployment.nativeSql(`select json_build_object(
    'nativeId',t.tag_name,'budgetId',t.budget_id,'duration',b.budget_duration,'resetAt',b.budget_reset_at::text,
    'maxBudget',b.max_budget::numeric(38,18)::text) from "LiteLLM_TagTable" t join "LiteLLM_BudgetTable" b using(budget_id)
    where t.tag_name='${id}'`)
    );
  const writes = async (nativeId: string) =>
    (await deployment.budgetRecoveryObservations()).filter(row => row.nativeId === nativeId && row.action === 'WRITE');
  const unchangedCycle = (before: any, after: any) => {
    expect(after.budgetId).toBe(before.budgetId);
    expect(after.duration).toBe(before.duration);
    expect(after.resetAt).toBe(before.resetAt);
  };
  const open = (id: string, operationId?: string) =>
    page.goto(
      '/admin/budgets?subjectType=DEPARTMENT&subjectId=' + id + (operationId ? '&operationId=' + operationId : '')
    );
  const submit = async (id: string, amount: string) => {
    await open(id);
    await page.getByRole('button', { name: '调整额度', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '调整当前预算上限', exact: true });
    await dialog.getByLabel('新上限（原生数值）', { exact: true }).fill(amount);
    await dialog.getByLabel('操作原因', { exact: true }).fill('明确实际原生预算恢复联验');
    await dialog.getByRole('button', { name: '预览影响', exact: true }).click();
    await dialog.getByRole('checkbox').check();
    const result = page.waitForResponse(
      r => new URL(r.url()).pathname.endsWith(path(id) + ':adjust') && r.request().method() === 'POST'
    );
    await dialog.getByRole('button', { name: '确认提交调额', exact: true }).click();
    const response = await result;
    expect(response.status()).toBe(202);
    const payload = response.request().postDataJSON();
    const receipt = (await response.json()).data as AiAccepted;
    expect(receipt.commandId).toBe(payload.commandId);
    expect(receipt.targetId).toBe(id);expect(receipt.targetType).toBe('DEPARTMENT');
    proof.latestAcceptedReceipt = receipt;
    await expect(dialog).toHaveCount(0);
    return { payload, receipt };
  };
  const recover = async (id: string, operationId: string) => {
    await open(id, operationId);
    await page.getByRole('button', { name: '只核对原调额结果', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '只核对原调额结果', exact: true });
    await dialog.getByLabel('操作原因', { exact: true }).fill('明确核对原编号，禁止重发');
    const result = page.waitForResponse(
      r =>
        new URL(r.url()).pathname.endsWith('/operations/' + operationId + '/recover') && r.request().method() === 'POST'
    );
    await dialog.getByRole('button', { name: '确认本次动作', exact: true }).click();
    const response = await result;
    expect(response.status()).toBe(202);
    expect(response.request().postDataJSON().mode).toBe('RECONCILE');
    await expect(dialog).toHaveCount(0);
  };
  const blocked = async (id: string) => {
    const current = await control(id);
    const preview = await api<any>('POST', path(id) + ':preview', {
      ...contract,
      expectedVersion: current.version,
      action: 'LIMIT',
      maxBudget: '90'
    });
    expect(preview.blockedReasons).toContain('BUDGET_OPERATION_IN_PROGRESS');
    const denial = await api<any>(
      'POST',
      path(id) + ':adjust',
      {
        ...contract,
        commandId: randomUUID(),
        expectedVersion: current.version,
        action: 'LIMIT',
        maxBudget: '90',
        previewId: preview.previewId,
        reason: '核对新命令不能越过未知原操作'
      },
      422
    );
    expect(denial.errorCode).toBe('IMPACT_BLOCKED');
  };
  try {
    const ack = await admin.department('RECOVERY-ACK');
    const unknown = await admin.department('RECOVERY-UNKNOWN');
    const concurrent = await admin.department('RECOVERY-CONCURRENT');
    await provision('ORGANIZATION', '1');
    const rootId = await deployment.sql('select root_dept_id::text from enterprise_instance where id=1');
    await provision('DEPARTMENT', rootId);
    for (const target of [ack, unknown, concurrent]) await provision('DEPARTMENT', target.id);
    await loginPage(page, 'test.admin');
    checkpoint('real-native-budget-subjects-and-browser-ready');

    const ackNative = await mapping(ack.id);
    const ackBefore = await nativeFacts(ackNative);
    await deployment.setBudgetRecoveryFault({ nativeId: ackNative, mode: 'READ_AFTER_WRITE' });
    const first = await submit(ack.id, '20');
    await waitState(first.receipt.operationId, 'UNKNOWN');
    const firstIntent = await intent(first.receipt.operationId);
    expect(firstIntent).toMatchObject({ sendState: 'SEND_CLAIMED', writeAckPresent: true, lastCheck: 'UNKNOWN' });
    expect((await control(ack.id)).writeState).toBe('ACKNOWLEDGED');
    expect(await writes(ackNative)).toEqual([
      { nativeId: ackNative, action: 'WRITE', nativeStatus: 200, deliveredStatus: 200, injected: false }
    ]);
    await blocked(ack.id);
    const ackAfterWrite = await nativeFacts(ackNative);
    expect(Number(ackAfterWrite.maxBudget)).toBe(20);
    unchangedCycle(ackBefore, ackAfterWrite);
    await deployment.restartBackend();
    await deployment.waitReady();
    expect(await intent(first.receipt.operationId)).toEqual(firstIntent);
    await deployment.setBudgetRecoveryFault(null);
    await recover(ack.id, first.receipt.operationId);
    await waitState(first.receipt.operationId, 'SUCCEEDED');
    await page.getByRole('button', { name: '刷新原调额进度', exact: true }).click();
    await expect(page.getByText('额度已更新', { exact: true })).toBeVisible();
    expect(await writes(ackNative)).toHaveLength(1);
    const recoveredIntent = await intent(first.receipt.operationId);
    expect(recoveredIntent.sendClaim).toBe(firstIntent.sendClaim);
    expect(recoveredIntent.baseline).toEqual(firstIntent.baseline);
    const second = await submit(ack.id, '30');
    await waitState(second.receipt.operationId, 'SUCCEEDED');
    expect((await control(ack.id)).cacheState).toBe('UNKNOWN');
    expect((await control(ack.id)).operationId).toBe(second.receipt.operationId);
    expect(await api('POST', path(ack.id) + ':adjust', first.payload, 202)).toEqual(first.receipt);
    const old = await operation(first.receipt.operationId);
    expect(old.allowedActions).toEqual([]);
    const oldDenial = await api<any>(
      'POST',
      '/ai/operations/' + old.id + '/recover',
      { commandId: randomUUID(), reason: '旧成功不能重新取得发送权', expectedVersion: old.version, mode: 'RECONCILE' },
      409
    );
    expect(oldDenial.errorCode).toBe('RECOVERY_ACTION_NOT_ALLOWED');
    expect((await control(ack.id)).operationId).toBe(second.receipt.operationId);
    const ackFinal = await nativeFacts(ackNative);
    expect(Number(ackFinal.maxBudget)).toBe(30);
    unchangedCycle(ackBefore, ackFinal);
    expect(await writes(ackNative)).toHaveLength(2);
    proof.ackReadRecovery = {
      first,
      second,
      firstIntent,
      recoveredIntent,
      before: ackBefore,
      after: ackFinal,
      javaRestarted: true,
      originalReceiptReplayedWithoutSend: true,
      oldRecoveryRejected: true
    };
    checkpoint('known-ACK-read-fault-restart-manual-reconcile-and-next-adjustment');

    const unknownNative = await mapping(unknown.id);
    const unknownBefore = await nativeFacts(unknownNative);
    await deployment.setBudgetRecoveryFault({ nativeId: unknownNative, mode: 'MASK_ACK' });
    const lost = await submit(unknown.id, '40');
    await waitState(lost.receipt.operationId, 'UNKNOWN');
    const lostIntent = await intent(lost.receipt.operationId);
    expect(lostIntent).toMatchObject({ writeAckPresent: false, lastCheck: 'MATCHED' });
    expect((await control(unknown.id)).writeState).toBe('OBSERVED_WITHOUT_ACK');
    expect(await writes(unknownNative)).toEqual([
      { nativeId: unknownNative, action: 'WRITE', nativeStatus: 200, deliveredStatus: 503, injected: true }
    ]);
    await recover(unknown.id, lost.receipt.operationId);
    await waitState(lost.receipt.operationId, 'UNKNOWN');
    await blocked(unknown.id);
    await deployment.setBudgetRecoveryFault(null);
    await deployment.restartBackend();
    await deployment.waitReady();
    await recover(unknown.id, lost.receipt.operationId);
    await waitState(lost.receipt.operationId, 'UNKNOWN');
    const lostAfterRestart = await intent(lost.receipt.operationId);
    expect(lostAfterRestart).toEqual(lostIntent);
    await blocked(unknown.id);
    expect(await api('POST', path(unknown.id) + ':adjust', lost.payload, 202)).toEqual(lost.receipt);
    await page.getByRole('button', { name: '刷新原调额进度', exact: true }).click();
    await expect(page.getByText('结果不明', { exact: true })).toBeVisible();
    await expect(page.getByText('额度已更新', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /重发调额|重试调额|取消尚未发送/ })).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath('actual-native-budget-unknown-after-restart.png'),
      fullPage: true
    });
    expect(await writes(unknownNative)).toHaveLength(1);
    const unknownAfter = await nativeFacts(unknownNative);
    expect(Number(unknownAfter.maxBudget)).toBe(40);
    unchangedCycle(unknownBefore, unknownAfter);
    proof.lostAck = {
      receipt: lost.receipt,
      originalIntent: lostIntent,
      afterRestart: lostAfterRestart,
      before: unknownBefore,
      after: unknownAfter,
      twoManualReconciliations: true,
      transportRestoredWithoutInventingACK: true,
      stateRemainsUnknown: true,
      newAdjustmentBlocked: true
    };
    checkpoint('actual-write-lost-ACK-matching-read-restart-and-zero-resend');

    const concurrentNative = await mapping(concurrent.id);
    const concurrentBefore = await nativeFacts(concurrentNative);
    const version = (await control(concurrent.id)).version;
    const proposals = await Promise.all(
      ['50', '60'].map(async maxBudget => {
        const proposal = { ...contract, expectedVersion: version, action: 'LIMIT', maxBudget };
        const preview = await api<any>('POST', path(concurrent.id) + ':preview', proposal);
        expect(preview.blockedReasons).toEqual([]);
        return { ...proposal, previewId: preview.previewId, commandId: randomUUID(), reason: '同版本并发实际原生调额' };
      })
    );
    const submissions = await Promise.all(
      proposals.map(async input => {
        const response = await fetch(deployment.baseURL + '/api/enterprise' + path(concurrent.id) + ':adjust', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1',
            Authorization: 'Bearer ' + admin.token
          },
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(60_000)
        });
        const value = await response.json();
        return {
          status: response.status,
          commandId: input.commandId,
          maxBudget: input.maxBudget,
          receipt: value.data as AiAccepted | undefined,
          errorCode: value.errorCode
        };
      })
    );
    expect(submissions.map(row => row.status).sort()).toEqual([202, 409]);
    const winner = submissions.find(row => row.status === 202)!;
    const loser = submissions.find(row => row.status === 409)!;
    expect(loser.errorCode).toBe('VERSION_CONFLICT');
    await waitState(winner.receipt!.operationId, 'SUCCEEDED');
    expect(await writes(concurrentNative)).toHaveLength(1);
    const concurrentAfter = await nativeFacts(concurrentNative);
    expect(Number(concurrentAfter.maxBudget)).toBe(Number(winner.maxBudget));
    unchangedCycle(concurrentBefore, concurrentAfter);
    expect((await control(concurrent.id)).version).toBe(String(Number(version) + 1));
    proof.concurrent = { submissions, before: concurrentBefore, after: concurrentAfter, irreversibleWrites: 1 };
    checkpoint('concurrent-same-version-commands-one-accepted-one-conflict-one-native-write');
    expect(await deployment.nativeSql('select count(*) from "LiteLLM_SpendLogs"')).toBe('0');
    expect(await deployment.sql('select count(*) from enterprise_ai_native_budget_intent')).toBe('4');
    proof.accepted = true;
  } finally {
    await deployment.setBudgetRecoveryFault(null);
    proof.observations = await deployment.budgetRecoveryObservations();
    await writeFile(
      testInfo.outputPath('actual-native-budget-recovery-proof.json'),
      JSON.stringify(proof, null, 2) + '\n'
    );
  }
});
