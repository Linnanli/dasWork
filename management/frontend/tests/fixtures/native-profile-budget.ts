import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { expect } from './enterprise.js';
import type { NativeProfileDeployment } from './native-profile-deployment.js';

type Diagnostics = {
  protocolEvents: { direction: string; method: string; threadId: string | null; turnId: string | null }[];
  terminalEvents: { status: string; threadId?: string | null; turnId?: string | null }[];
}[];

export type NativeBudgetControl = (method: string, path: string, body?: object, expected?: number) => Promise<any>;

export async function setNativeDepartmentBudget(native: NativeBudgetControl, departmentId: string, amount: string | null, reason: string) {
  const path = '/budgets/DEPARTMENT/' + departmentId;
  const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
  const current = await native('GET', path + '/control');
  expect(current).toMatchObject({ ...contract, subjectType: 'DEPARTMENT', subjectId: departmentId });
  const selection = { ...contract, expectedVersion: current.version, action: amount === null ? 'REMOVE' : 'LIMIT', maxBudget: amount };
  const preview = await native('POST', path + ':preview', selection);
  expect(preview.blockedReasons).toEqual([]);
  const result = await native('POST', path + ':adjust', { ...selection, commandId: randomUUID(),
    previewId: preview.previewId, reason }, 202);
  let operation: any;
  await expect.poll(async () => {
    operation = await native('GET', '/operations/' + result.operationId);
    return operation.state;
  }, { timeout: 60_000 }).toBe('SUCCEEDED');
  return operation;
}

/** Actual production images and ordinary control APIs; inference stays in Renderer/Main/app-server. */
export async function verifyNativeProfileBudget({
  page, deployment, native, departmentId, diagnostics, checkpoint, proof
}: {
  page: Page;
  deployment: NativeProfileDeployment;
  native: NativeBudgetControl;
  departmentId: string;
  diagnostics(): Diagnostics;
  checkpoint(name: string): void;
  proof: Record<string, any>;
}) {
  expect(deployment.profileEvidence.productionImagesUsed).toBe(true);
  expect(deployment.profileEvidence.nativeCoordinationRedisDatabase).toBe(2);
  expect(departmentId).toMatch(/^[1-9][0-9]*$/);
  Object.assign(proof, { accepted: false, formalAcceptance: false, paidSupplierCalls: 0,
    instantFleetPropagationClaimed: false, adjustments: [], requests: [] });
  const protocol = () => diagnostics().flatMap(value => value.protocolEvents);
  const terminals = () => diagnostics().flatMap(value => value.terminalEvents);
  const logs = () => deployment.compose(['logs', '--no-color', 'litellm']);
  const calls = async () => ((await logs()).match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  type Observation = { authorizationPresent: boolean; bearerPresent: boolean; status: number;
    failureClasses: string[]; callId?: string | null };
  const candidate = deployment.profileEvidence.communityProvider !== undefined;
  const observations = async (): Promise<Observation[]> => {
    if (candidate) {
      const observed = deployment.budgetInferenceObservations();
      if (!observed) throw new Error('Candidate budget ingress observations are unavailable');
      return observed;
    }
    return [...(await logs()).matchAll(/DASWORK_SESSION_INFERENCE_AUTH (\{[^\n]*\})/g)]
      .map(match => JSON.parse(match[1]) as Observation);
  };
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
    for (const service of ['backend', 'frontend', 'litellm']) {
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
  expect(originalBudget.maximum).toBeNull();
  proof.originalBudget = originalBudget;
  const candidateFee = async (callId: string | null | undefined, requestStatus: 200 | 422) => {
    const callIdPattern = /^[a-f0-9-]{36}$/;
    if (requestStatus === 200) expect(callId).toMatch(callIdPattern);
    else expect(callId).toBeNull();
    const keys = JSON.parse(original.nativeKeys);
    const [key] = keys;
    expect(key.metadata.tags).toHaveLength(3);
    // Budget denials have no public call ID. The owned deployment handles one request at a time here.
    const selectCall = requestStatus === 200 ? `where litellm_call_id='${callId}'` : 'order by "startTime" desc limit 1';
    const rows = JSON.parse(await deployment.nativeSql(`select coalesce(json_agg(x),'[]')::text from (
      select request_id,litellm_call_id,api_key,organization_id,"user",team_id,request_tags,spend,
        prompt_tokens,completion_tokens,status,metadata->'error_information' as error_information
      from "LiteLLM_SpendLogs" ${selectCall}) x`));
    expect(rows).toHaveLength(1);
    expect(rows[0].litellm_call_id).toMatch(callIdPattern);
    expect(rows[0]).toMatchObject({ request_id: rows[0].litellm_call_id, organization_id: key.organization_id,
      api_key: key.token, user: key.user_id, team_id: key.team_id });
    if (requestStatus === 200) {
      expect(rows[0]).toMatchObject({ status: 'success', request_tags: key.metadata.tags });
      expect(rows[0].spend).toBeGreaterThan(0);
    } else {
      expect(rows[0]).toMatchObject({ status: 'failure', request_tags: [], spend: 0,
        prompt_tokens: 0, completion_tokens: 0,
        error_information: { error_code: '422', error_class: 'BudgetExceededError' } });
    }
    return rows[0];
  };
  if (candidate) {
    await expect.poll(async () => (await observations()).length, { timeout: 15_000 }).toBe(1);
    const [initial] = await observations();
    expect(initial).toMatchObject({ authorizationPresent: true, bearerPresent: true, status: 200 });
    proof.initialFee = await candidateFee(initial!.callId, 200);
  }
  const adjust = async (amount: string | null) => {
    const operation = await setNativeDepartmentBudget(native, departmentId, amount, '生产镜像隔离预算拒绝与原会话恢复验收');
    const observed = await budget();
    for (const field of ['budgetId', 'duration', 'resetAt']) expect(observed[field]).toBe(originalBudget[field]);
    expect(observed.maximum === null ? null : Number(observed.maximum)).toBe(amount === null ? null : Number(amount));
    proof.adjustments.push({ amount, operation, nativeBudget: observed, observedAt: Date.now() });
    await unchanged();
  };
  const send = async (status: 200 | 422 | 503) => {
    const success = status === 200;
    const prompt = {
      200: 'Budget enforcement is ready. Reply with session-chain-ok.',
      422: 'Budget is zero. Reply with session-chain-ok.',
      503: 'Budget Redis is unreachable. Reply with session-chain-ok.'
    }[status];
    const before = { protocol: protocol().length, observations: (await observations()).length,
      fees: candidate ? Number(await deployment.nativeSql('select count(*) from "LiteLLM_SpendLogs"')) : 0,
      upstream: await calls(), answers: await page.getByText('session-chain-ok', { exact: true }).count(), at: Date.now() };
    await page.locator('.aui-lexical-input[contenteditable="true"]').last()
      .fill(prompt);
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
      identitiesUnchanged: false,
      ...(candidate && status !== 503 ? { fee: await candidateFee(observed[0]!.callId, status) } : {}) };
    proof.requests.push(request);
    expect(resumeObserved).toBe(true);
    expect(observed[0]).toMatchObject({ authorizationPresent: true, bearerPresent: true, status });
    expect(observed[0].failureClasses).toEqual({
      200: [], 422: ['NATIVE_BUDGET_EXCEEDED'], 503: ['NATIVE_BUDGET_BACKEND_UNAVAILABLE']
    }[status]);
    expect(upstreamDelta).toBe(success ? 1 : 0);
    if (candidate) {
      const feeCount = Number(await deployment.nativeSql('select count(*) from "LiteLLM_SpendLogs"'));
      expect(feeCount).toBe(before.fees + (status === 503 ? 0 : 1));
    }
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
  await send(422);
  checkpoint('production-images-native-budget-422-failed-terminal-zero-upstream-original-key-thread');
  await adjust(originalBudget.maximum);
  await send(200);
  expect(proof.requests[0].turnId).not.toBe(proof.requests[1].turnId);
  proof.restoredBudget = await budget();
  expect(proof.restoredBudget).toEqual(originalBudget);
  checkpoint('production-images-explicit-original-budget-restore-completes-same-key-thread-without-restart');

  const redis = await deployment.compose(['ps', '-q', 'redis']);
  const network = deployment.project + '_litellm-data';
  const owner = process.env.MANAGEMENT_TEST_RUN_ID;
  expect(owner).toMatch(/^[a-f0-9]{8}$/);
  expect(redis).toMatch(/^[a-f0-9]{64}$/);
  expect(await deployment.docker(['inspect', '--format', '{{index .Config.Labels "com.daswork.test-run"}}', redis])).toBe(owner);
  expect(await deployment.docker(['network', 'inspect', '--format', '{{index .Labels "com.daswork.test-run"}}', network])).toBe(owner);
  const redisRuntime = () => deployment.docker(['inspect', '--format', '{{.Id}} {{.State.Pid}} {{.State.Running}}', redis]);
  const redisBefore = await redisRuntime();
  expect(redisBefore).toMatch(/^[a-f0-9]{64} [1-9][0-9]* true$/);
  const nativeRedisReachable = () => deployment.compose(['exec', '-T', 'litellm', 'python', '-c',
    'import socket\ntry:\n with socket.create_connection(("redis", 6379), 2):\n  print("reachable")\nexcept OSError:\n print("unreachable")']);
  expect(await nativeRedisReachable()).toBe('reachable');
  const recoverySeconds = candidate ? 0 : Number(await deployment.compose(['exec', '-T', 'litellm', 'python', '-c',
    'from litellm.caching.redis_cache import REDIS_CIRCUIT_BREAKER_RECOVERY_TIMEOUT; print(REDIS_CIRCUIT_BREAKER_RECOVERY_TIMEOUT)']));
  if (!candidate) expect(recoverySeconds).toBe(60);
  const redisFault = { disconnected: false, restored: false, recoverySeconds };
  proof.coordinationRedisFault = redisFault;
  // Isolate LiteLLM from the owned Redis. Java keeps its connection over enterprise-data.
  await deployment.docker(['network', 'disconnect', network, redis]);
  try {
    await expect.poll(nativeRedisReachable).toBe('unreachable');
    redisFault.disconnected = true;
    await send(503);
    checkpoint('native-redis-unreachable-rejects-on-original-key-thread-with-zero-upstream');
  } finally {
    await deployment.docker(['network', 'connect', '--alias', 'redis', network, redis]);
  }
  await expect.poll(nativeRedisReachable).toBe('reachable');
  // A TCP probe does not clear the original process-local circuit breaker.
  if (recoverySeconds) await setTimeout((recoverySeconds + 1) * 1000);
  await send(200);
  expect(await redisRuntime()).toBe(redisBefore);
  expect(await budget()).toEqual(originalBudget);
  expect(new Set(proof.requests.map((request: { turnId: string }) => request.turnId)).size).toBe(4);
  redisFault.restored = true;
  proof.accepted = true;
  checkpoint('same-native-and-redis-processes-original-key-thread-recover-after-native-redis-reconnect');
}
