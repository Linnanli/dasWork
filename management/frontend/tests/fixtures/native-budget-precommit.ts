import { expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { NativeSessionDeployment } from './native-session.js';

type BudgetState = {
  keys: unknown;
  tags: { tag_name: string; budget_id: string; spend: number }[];
  logs: { request_id: string; spend: number; start_time: string; end_time: string;
    organization_id: string; team_id: string; user: string; request_tags: unknown }[];
};

type Inference = { authorizationPresent: boolean; bearerPresent: boolean; status: number; failureClasses: string[];
  tagBudget?: { currentCost: number; maximum: number; estimatedCost: number | null } };

export async function prepareNativeTagBudgetLimit(
  deployment: NativeSessionDeployment, departmentId: string,
  api: (method: string, path: string, body?: object, expected?: number) => Promise<any>, expectedLateSpend: number
) {
  expect(departmentId).toMatch(/^[1-9][0-9]*$/);
  const nativeTag = await deployment.sql(`select native_id from enterprise_ai_native_subject
    where subject_type='DEPARTMENT' and subject_id=${departmentId}`);
  expect(nativeTag).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
  const maxBudget = (expectedLateSpend * 0.75).toFixed(8);
  const maximum = () => deployment.nativeSql(`select b.max_budget from "LiteLLM_TagTable" t
    join "LiteLLM_BudgetTable" b using (budget_id) where t.tag_name='${nativeTag}'`);
  const path = '/budgets/DEPARTMENT/' + departmentId;
  const control = await api('GET', path + '/control');
  const selection = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API',
    expectedVersion: control.version, action: 'LIMIT', maxBudget };
  const preview = await api('POST', path + ':preview', selection);
  expect(preview.blockedReasons).toEqual([]);
  const receipt = await api('POST', path + ':adjust', { ...selection, commandId: randomUUID(),
    previewId: preview.previewId, reason: '隔离跨月迟到费用提交前后预算验收' }, 202);
  await expect.poll(async () => (await api('GET', '/operations/' + receipt.operationId)).state,
    { timeout: 30_000 }).toBe('SUCCEEDED');
  expect(Number(await maximum())).toBe(Number(maxBudget));
  return { nativeTag, maxBudget, operationId: receipt.operationId as string, maximum };
}

export async function verifyNativeBudgetBeforeTagCommit({
  deployment, page, departmentId, api, initial, state, redisTags, releaseLateResponse, boundary, proof, checkpoint,
  expectedLateSpend, beforeResetCounters, staleBudgetRedis, preparedLimit, finishRedisReset
}: {
  deployment: NativeSessionDeployment;
  page: Page;
  departmentId: string;
  api(method: string, path: string, body?: object, expected?: number): Promise<any>;
  initial: BudgetState;
  state(): Promise<BudgetState>;
  redisTags(): Promise<(number | null)[]>;
  releaseLateResponse(): Promise<void>;
  boundary: number;
  proof: Record<string, unknown>;
  checkpoint(name: string): void;
  expectedLateSpend: number;
  beforeResetCounters: number[];
  staleBudgetRedis: boolean;
  preparedLimit?: Awaited<ReturnType<typeof prepareNativeTagBudgetLimit>>;
  finishRedisReset?(): Promise<void>;
}) {
  const { nativeTag, maxBudget, operationId, maximum } = preparedLimit ??
    await prepareNativeTagBudgetLimit(deployment, departmentId, api, expectedLateSpend);
  expect(initial.tags.map(tag => tag.tag_name)).toContain(nativeTag);
  const first = initial.logs[0];
  const tagIndex = initial.tags.findIndex(tag => tag.tag_name === nativeTag);
  const originalReservation = beforeResetCounters[tagIndex] - first.spend;
  expect(originalReservation).toBeGreaterThan(0);
  expect(Number(maxBudget)).toBeGreaterThan(originalReservation);
  expect(Number(maxBudget)).toBeLessThan(expectedLateSpend);
  expect(Number(await maximum())).toBe(Number(maxBudget));
  proof.limit = { nativeTag, maxBudget, operationId, expectedLateSpend, originalReservation };

  const traffic = async () => {
    const logs = await deployment.compose(['logs', '--no-color', 'litellm']);
    return {
      inference: [...logs.matchAll(/DASWORK_SESSION_INFERENCE_AUTH (\{[^\n]*\})/g)]
        .map(match => JSON.parse(match[1]) as Inference),
      upstream: (logs.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length
    };
  };
  const threads = () => page.evaluate(async () =>
    (await (window as any).desktopApp.conversations.getConversationList()).conversations
      .map((row: { threadId: string }) => row.threadId).sort() as string[]);
  const answer = page.getByText('session-chain-ok', { exact: true });
  const stop = page.getByRole('button', { name: '停止生成', exact: true });
  const sendProbe = async (prompt: string) => {
    const before = await traffic();
    const answers = await answer.count();
    await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill(prompt);
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
    await expect.poll(async () => (await traffic()).inference.length, { timeout: 25_000 })
      .toBe(before.inference.length + 1);
    await expect(stop).toHaveCount(0, { timeout: 15_000 });
    const after = await traffic();
    const observed = after.inference.slice(before.inference.length);
    expect(observed).toHaveLength(1);
    const native = observed[0];
    expect(native).toMatchObject({ authorizationPresent: true, bearerPresent: true });
    await expect(answer).toHaveCount(answers + (native.status === 200 ? 1 : 0), { timeout: 15_000 });
    return { native, upstreamDelta: after.upstream - before.upstream };
  };

  // A relation ShareLock allows admission reads while the owned batch writer's UPDATE waits.
  const application = 'daswork-budget-precommit-' + randomUUID().slice(0, 8);
  const lockCondition = `l.locktype='relation' and l.relation='"LiteLLM_TagTable"'::regclass`;
  const holding = () => deployment.nativeSql(`select count(*) from pg_locks l join pg_stat_activity a using(pid)
    where ${lockCondition} and l.mode='ShareLock' and l.granted and a.application_name='${application}'`);
  const waiting = () => deployment.nativeSql(`select count(*) from pg_locks l
    where ${lockCondition} and l.mode='RowExclusiveLock' and not l.granted`).then(Number);
  let lockFailure: Error | undefined;
  const lock = deployment.nativeSql(`set application_name='${application}';
    begin; set local lock_timeout='5s'; lock table "LiteLLM_TagTable" in share mode;
    select pg_sleep(80); rollback;`).then(() => false, (error: Error) => {
    if (/canceling statement due to user request/.test(error.message)) return true;
    lockFailure = error;
    return false;
  });
  let originalThreads: string[];
  let beforeCommit: Awaited<ReturnType<typeof sendProbe>>;
  let redisBefore: (number | null)[];
  try {
    await expect.poll(holding, { timeout: 10_000 }).toBe('1');
    const before = await traffic();
    await releaseLateResponse();
    await expect(answer).toHaveCount(1, { timeout: 25_000 });
    await expect(stop).toHaveCount(0, { timeout: 10_000 });
    await expect.poll(async () => (await traffic()).inference.length, { timeout: 10_000 })
      .toBe(before.inference.length + 1);
    const lateResponse = (await traffic()).inference.at(-1);
    proof.lateResponse = lateResponse;
    expect(lateResponse).toMatchObject({ status: 200, failureClasses: [] });
    await expect.poll(waiting, { timeout: 25_000, message: 'Actual Tag writer waits on the isolated relation lock' })
      .toBeGreaterThan(0);
    const beforeState = await state();
    expect(beforeState.tags).toEqual(initial.tags.map(tag => ({ ...tag, spend: 0 })));
    expect(beforeState.keys).toEqual(initial.keys);
    if (finishRedisReset) {
      const settledRedis = await redisTags();
      proof.redisAfterLateBeforeReset = settledRedis;
      expect(settledRedis.every(amount => amount !== null && amount >= expectedLateSpend - 1e-12)).toBe(true);
      await finishRedisReset();
      expect(await holding()).toBe('1');
      expect(await waiting()).toBeGreaterThan(0);
    }
    originalThreads = await threads();
    expect(originalThreads).toHaveLength(2);
    redisBefore = await redisTags();
    proof.beforeProbe = { redis: redisBefore, tags: beforeState.tags, nativeSpendLogs: beforeState.logs,
      waitingWriters: await waiting(), threadIds: originalThreads };
    checkpoint('late-desktop-response-completed-and-native-tag-writer-is-waiting-to-commit');
    beforeCommit = await sendProbe('Check budget before the Tag writer commits. Reply with session-chain-ok.');
    proof.beforeCommit = beforeCommit;
    expect(await holding()).toBe('1');
    expect(await waiting()).toBeGreaterThan(0);
    const afterState = await state();
    expect(afterState.tags).toEqual(beforeState.tags);
    expect(afterState.keys).toEqual(initial.keys);
    expect(await threads()).toEqual(originalThreads);
    proof.afterProbeBeforeCommit = { redis: await redisTags(), tags: afterState.tags, nativeSpendLogs: afterState.logs };
    checkpoint('next-real-desktop-request-observed-with-tag-write-still-blocked');
  } finally {
    await deployment.nativeSql(`select pg_cancel_backend(pid) from pg_stat_activity
      where application_name='${application}' and pid<>pg_backend_pid()`);
    proof.ownedLockCancelled = await lock;
    if (lockFailure) proof.ownedLockFailed = true;
    expect(await holding()).toBe('0');
  }
  if (lockFailure) throw lockFailure;

  let settled: BudgetState;
  await expect.poll(async () => {
    settled = await state();
    const current = settled.logs.filter(row => row.request_id !== first.request_id);
    // Native can persist a zero-spend record for a request rejected before upstream dispatch.
    const charges = current.filter(row => row.spend > 0);
    const amount = current.reduce((sum, row) => sum + row.spend, 0);
    proof.settlement = { tags: settled.tags, nativeSpendLogs: current };
    return charges.length === 1 + beforeCommit.upstreamDelta &&
      settled.tags.every(tag => Math.abs(tag.spend - amount) < 1e-12);
  }, { timeout: 45_000 }).toBe(true);
  const late = settled!.logs.find(row => row.request_id !== first.request_id &&
    Date.parse(row.start_time.replace(' ', 'T') + 'Z') < boundary)!;
  expect(late?.spend).toBeCloseTo(expectedLateSpend, 12);
  expect(Date.parse(late.end_time.replace(' ', 'T') + 'Z')).toBeGreaterThanOrEqual(boundary);
  for (const field of ['organization_id', 'team_id', 'user', 'request_tags'] as const) expect(late[field]).toEqual(first[field]);
  proof.afterCommit = { late, tags: settled!.tags, redis: await redisTags() };
  expect(Number(await maximum())).toBe(Number(maxBudget));
  const afterCommit = await sendProbe('Check the same budget after the Tag writer commits. Reply with session-chain-ok.');
  proof.committedControl = afterCommit;
  expect(await threads()).toEqual(originalThreads);
  expect((await state()).keys).toEqual(initial.keys);
  const budgetRejected = (probe: typeof afterCommit) => probe.native.status === 422 && probe.upstreamDelta === 0 &&
    probe.native.failureClasses.includes('NATIVE_BUDGET_EXCEEDED');
  const reported = beforeCommit.native.tagBudget;
  const chargedBeforeProbe = (redisBefore[tagIndex] ?? 0) >= expectedLateSpend - 1e-12 ||
    (reported?.maximum === Number(maxBudget) && reported.currentCost >= expectedLateSpend - 1e-12);
  const accepted = budgetRejected(beforeCommit) && budgetRejected(afterCommit) && chargedBeforeProbe;
  proof.postCommitBudgetRejected = budgetRejected(afterCommit);
  proof.result = accepted ? 'LATE_CHARGE_ENFORCED' : beforeCommit.native.status === 200 && beforeCommit.upstreamDelta === 1
    ? 'OVER_BUDGET_REQUEST_ADMITTED' : 'LATE_CHARGE_ENFORCEMENT_NOT_ESTABLISHED';
  checkpoint('same-limit-after-tag-commit-control-observed');
  if (!staleBudgetRedis) return accepted;

  // Only lower the owned, limited leaf counter. Its ancestor is a control.
  const counterKey = 'spend:tag:' + nativeTag;
  const priorRedis = await redisTags();
  const faultValue = first.spend;
  expect(priorRedis[tagIndex]).toBeGreaterThan(faultValue);
  const staleProof: Record<string, unknown> = { accepted: false, nativeTag, counterWrites: 0, priorRedis };
  proof.staleRedis = staleProof;
  const write = await deployment.compose(['exec', '-T', 'redis', 'sh', '-c',
    'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli -n 2 SET "$1" "$2" XX KEEPTTL',
    'redis', counterKey, faultValue.toFixed(8)]);
  expect(write).toBe('OK');
  staleProof.counterWrites = 1;
  const loweredRedis = await redisTags();
  expect(loweredRedis).toEqual(priorRedis.map((amount, index) => index === tagIndex ? faultValue : amount));
  const beforeFaultProbe = await state();
  expect(beforeFaultProbe.tags).toEqual(settled!.tags);
  Object.assign(staleProof, { loweredRedis, tagsBefore: beforeFaultProbe.tags });
  const staleProbe = await sendProbe('Check the committed budget with a stale Redis counter. Reply with session-chain-ok.');
  const repairedRedis = await redisTags();
  const afterFaultProbe = await state();
  const repaired = budgetRejected(staleProbe) &&
    staleProbe.native.tagBudget?.maximum === Number(maxBudget) &&
    Math.abs(staleProbe.native.tagBudget.currentCost - expectedLateSpend) < 1e-12 &&
    repairedRedis.every((amount, index) => index === tagIndex
      ? amount !== null && Math.abs(amount - expectedLateSpend) < 1e-12
      : amount === priorRedis[index]) &&
    afterFaultProbe.tags.length === beforeFaultProbe.tags.length &&
    afterFaultProbe.tags.every((tag, index) => tag.tag_name === beforeFaultProbe.tags[index].tag_name &&
      tag.spend === beforeFaultProbe.tags[index].spend);
  Object.assign(staleProof, { accepted: repaired, request: staleProbe, repairedRedis, tagsAfter: afterFaultProbe.tags });
  expect(await threads()).toEqual(originalThreads);
  expect(afterFaultProbe.keys).toEqual(initial.keys);
  checkpoint('real-admission-observed-after-lowering-the-isolated-redis-tag-counter');
  return accepted && repaired;
}
