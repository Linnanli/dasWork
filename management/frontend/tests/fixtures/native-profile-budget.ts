import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { expect } from './enterprise.js';
import type { NativeProfileDeployment } from './native-profile-deployment.js';

type Diagnostics = {
  protocolEvents: { direction: string; method: string; threadId: string | null; turnId: string | null }[];
  terminalEvents: { status: string; threadId?: string | null; turnId?: string | null }[];
}[];

/** Actual production images and ordinary control APIs; inference stays in Renderer/Main/app-server. */
export async function verifyNativeProfileBudget({
  page, deployment, native, departmentId, diagnostics, checkpoint, proof
}: {
  page: Page;
  deployment: NativeProfileDeployment;
  native(method: string, path: string, body?: object, expected?: number): Promise<any>;
  departmentId: string;
  diagnostics(): Diagnostics;
  checkpoint(name: string): void;
  proof: Record<string, any>;
}) {
  expect(deployment.profileEvidence.productionImagesUsed).toBe(true);
  expect(departmentId).toMatch(/^[1-9][0-9]*$/);
  Object.assign(proof, { accepted: false, formalAcceptance: false, paidSupplierCalls: 0,
    instantFleetPropagationClaimed: false, adjustments: [], requests: [] });
  const protocol = () => diagnostics().flatMap(value => value.protocolEvents);
  const terminals = () => diagnostics().flatMap(value => value.terminalEvents);
  const logs = () => deployment.compose(['logs', '--no-color', 'native-management']);
  const calls = async () => ((await logs()).match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  const observations = async () => [...(await logs()).matchAll(/DASWORK_SESSION_INFERENCE_AUTH (\{[^\n]*\})/g)]
    .map(match => JSON.parse(match[1]) as { authorizationPresent: boolean; bearerPresent: boolean;
      status: number; failureClasses: string[] });
  const javaKeys = () => deployment.sql(`select json_agg(x order by x.ref)::text from (
    select s.ref,s.auth_version,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at
    from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`);
  const nativeKeys = () => deployment.nativeSql(`select json_agg(x order by x.token)::text from (
    select token,expires,user_id,organization_id,team_id,models,blocked,metadata
    from "LiteLLM_VerificationToken") x`);
  const threads = (): Promise<string[]> => page.evaluate(async () =>
    (await (window as any).desktopApp.conversations.getConversationList()).conversations
      .map((row: { threadId: string }) => row.threadId).sort());
  const runtime = async () => {
    const rows: Record<string, unknown> = {};
    for (const service of ['backend', 'frontend', 'native-management']) {
      const id = await deployment.compose(['ps', '-q', service]);
      const value = JSON.parse(await deployment.docker(['inspect', '--format',
        '{"id":{{json .Id}},"image":{{json .Image}},"pid":{{.State.Pid}},"running":{{.State.Running}},"owner":{{json (index .Config.Labels "com.daswork.test-run")}}}', id]));
      expect(value.owner).toBe(process.env.MANAGEMENT_TEST_RUN_ID);
      expect(value.running).toBe(true);
      expect(value.pid).toBeGreaterThan(0);
      rows[service] = value;
    }
    return rows;
  };
  const original = { javaKeys: await javaKeys(), nativeKeys: await nativeKeys(), threads: await threads(),
    runtime: await runtime(), initializeCount: protocol().filter(event => event.method === 'initialize').length };
  expect(JSON.parse(original.javaKeys)).toHaveLength(1);
  expect(JSON.parse(original.nativeKeys)).toHaveLength(1);
  expect(original.threads).toHaveLength(1);
  const threadId = original.threads[0];
  expect(threadId).toMatch(/^[a-f0-9-]{36}$/);
  expect(original.initializeCount).toBeGreaterThan(0);
  proof.original = original;
  const unchanged = async () => {
    expect(await javaKeys()).toBe(original.javaKeys);
    expect(await nativeKeys()).toBe(original.nativeKeys);
    expect(await threads()).toEqual(original.threads);
    expect(await runtime()).toEqual(original.runtime);
  };

  const nativeId = await deployment.sql("select native_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" + departmentId);
  expect(nativeId).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
  const budget = async () => JSON.parse(await deployment.nativeSql(`select json_build_object(
    'budgetId',b.budget_id,'duration',b.budget_duration,'resetAt',b.budget_reset_at::text,'maximum',b.max_budget::text)
    from "LiteLLM_TagTable" t join "LiteLLM_BudgetTable" b using(budget_id) where t.tag_name='${nativeId}'`));
  const originalBudget = await budget();
  expect(Number(originalBudget.maximum)).toBeGreaterThan(0);
  proof.originalBudget = originalBudget;
  const controlPath = '/budgets/DEPARTMENT/' + departmentId;
  const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
  const adjust = async (amount: string) => {
    const current = await native('GET', controlPath + '/control');
    expect(current).toMatchObject({ ...contract, subjectType: 'DEPARTMENT', subjectId: departmentId });
    const selection = { ...contract, expectedVersion: current.version, action: 'LIMIT', maxBudget: amount };
    const preview = await native('POST', controlPath + ':preview', selection);
    expect(preview.blockedReasons).toEqual([]);
    const result = await native('POST', controlPath + ':adjust', { ...selection, commandId: randomUUID(),
      previewId: preview.previewId, reason: '生产镜像隔离预算拒绝与原会话恢复验收' }, 202);
    let operation: any;
    await expect.poll(async () => {
      operation = await native('GET', '/operations/' + result.operationId);
      return operation.state;
    }, { timeout: 60_000 }).toBe('SUCCEEDED');
    const observed = await budget();
    for (const field of ['budgetId', 'duration', 'resetAt']) expect(observed[field]).toBe(originalBudget[field]);
    expect(Number(observed.maximum)).toBe(Number(amount));
    proof.adjustments.push({ amount, operation, nativeBudget: observed, observedAt: Date.now() });
    await unchanged();
  };
  const send = async (success: boolean) => {
    const before = { protocol: protocol().length, observations: (await observations()).length,
      upstream: await calls(), answers: await page.getByText('session-chain-ok', { exact: true }).count(), at: Date.now() };
    await page.locator('.aui-lexical-input[contenteditable="true"]').last()
      .fill(success ? 'Budget explicitly restored. Reply with session-chain-ok.' : 'Budget is zero. Reply with session-chain-ok.');
    await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
    let started: ReturnType<typeof protocol>[number] | undefined;
    await expect.poll(() => {
      started = protocol().slice(before.protocol).find(event => event.direction === 'inbound'
        && event.method === 'turn/started' && event.threadId === threadId);
      return started?.turnId;
    }, { timeout: 30_000 }).toMatch(/^[a-f0-9-]{36}$/);
    let terminal: ReturnType<typeof terminals>[number] | undefined;
    await expect.poll(() => {
      terminal = terminals().find(event => event.threadId === threadId && event.turnId === started!.turnId);
      return terminal?.status;
    }, { timeout: 90_000 }).toBe(success ? 'completed' : 'failed');
    await expect.poll(async () => (await observations()).length, { timeout: 15_000 }).toBe(before.observations + 1);
    const observed = (await observations()).slice(before.observations);
    const upstreamDelta = (await calls()) - before.upstream;
    const resumeObserved = protocol().slice(before.protocol).some(event => event.direction === 'outbound'
      && event.method === 'thread/resume' && event.threadId === threadId);
    const request = { threadId, turnId: started!.turnId, terminal, native: observed[0], upstreamDelta,
      elapsedMs: Date.now() - before.at, success, resumeObserved,
      initializeCountAfter: protocol().filter(event => event.method === 'initialize').length,
      identitiesUnchanged: false };
    proof.requests.push(request);
    expect(resumeObserved).toBe(true);
    expect(observed[0]).toMatchObject({ authorizationPresent: true, bearerPresent: true, status: success ? 200 : 422 });
    expect(observed[0].failureClasses).toEqual(success ? [] : ['NATIVE_BUDGET_EXCEEDED']);
    expect(upstreamDelta).toBe(success ? 1 : 0);
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
    if (success) await expect.poll(() => page.getByText('session-chain-ok', { exact: true }).count(),
      { timeout: 15_000 }).toBe(before.answers + 1);
    else expect(await page.getByText('session-chain-ok', { exact: true }).count()).toBe(before.answers);
    await unchanged();
    request.identitiesUnchanged = true;
  };

  checkpoint('production-images-original-key-thread-and-processes-recorded-before-budget-adjustment');
  await adjust('0');
  await send(false);
  checkpoint('production-images-native-budget-422-failed-terminal-zero-upstream-original-key-thread');
  await adjust(originalBudget.maximum);
  await send(true);
  expect(proof.requests[0].turnId).not.toBe(proof.requests[1].turnId);
  proof.restoredBudget = await budget();
  expect(proof.restoredBudget).toEqual(originalBudget);
  proof.accepted = true;
  checkpoint('production-images-explicit-original-budget-restore-completes-same-key-thread-without-restart');
}
