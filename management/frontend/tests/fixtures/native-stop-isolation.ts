import { expect, type Page } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import type { NativeSessionDeployment } from './native-session.js';

type ProtocolEvent = { direction: string; method: string; threadId: string | null; turnId: string | null };
type Diagnostics = {
  protocolEvents: ProtocolEvent[];
  terminalEvents: {
    status: string;
    threadId?: string | null;
    turnId?: string | null;
  }[];
}[];
type Conversation = { threadId?: string };
type NativeReservation = { callbackBound: boolean; finalized: boolean; reservedCost: number; inputCost: number; entryCount: number };
type NativeStreamObservation = {
  status: number | null;
  clientDisconnected?: boolean;
  responseEnded?: boolean;
  partialBillingDispatchedSuccess?: boolean;
  reservationAtRequestEnd?: NativeReservation | null;
  streamCleanup?: {
    responseType: string;
    streamCompleted: boolean;
    clientDisconnected: boolean;
    chunkListLength: number | null;
    providerCompletedResponse: boolean;
    callIdSha256: string | null;
    before: NativeReservation | null;
    after: NativeReservation | null;
  };
};
type CounterSnapshot = { counter: number | null; ttlMs: number };
type SpendRows = { rows: number; chargedRows: number; spend: number };

/** Existing UI Stop and actual native interrupt, with two independently held synthetic streams. */
export async function verifyNativeStopIsolation({
  page: initialPage,
  deployment,
  restart,
  checkpoint,
  diagnostics,
  proof,
  budgetDepartmentId
}: {
  page: Page;
  deployment: NativeSessionDeployment;
  restart(): Promise<Page>;
  checkpoint(name: string): void;
  diagnostics(): Diagnostics;
  proof: Record<string, any>;
  budgetDepartmentId?: string;
}) {
  const scenario = process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO;
  const observeBudget = scenario === 'NATIVE_PROFILE' && process.env.MANAGEMENT_NATIVE_PROFILE_SCENARIO === 'BUDGET_CANCELLATION';
  if (scenario !== 'STOP_ISOLATION' && !observeBudget)
    throw new Error('Explicit owned Stop isolation scenario required');
  if (observeBudget && !budgetDepartmentId?.match(/^[1-9][0-9]*$/))
    throw new Error('Explicit owned Stop budget department required');
  let page = initialPage;
  const faults = join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'session-faults');
  const gates: string[] = [];
  const arm = async () => {
    const id = randomUUID();
    await writeFile(join(faults, 'stop-stream-arm.json'), JSON.stringify({ id }), { mode: 0o600 });
    gates.push(id);
    return id;
  };
  const released = (id: string) => writeFile(join(faults, id + '.stop-release'), '', { mode: 0o600 });
  const observed = (id: string, stage: 'arrived' | 'released') =>
    readFile(join(faults, id + '.stop-' + stage), 'utf8')
      .then(() => true)
      .catch(error => {
        if (error.code === 'ENOENT') return false;
        throw error;
      });
  const marker = (id: string) => 'stop-isolation-' + id.replaceAll('-', '');
  const calls = async () =>
    (
      (await deployment.compose(['logs', '--no-color', 'litellm'])).match(
        /DASWORK_SESSION_SYNTHETIC_CALL /g
      ) ?? []
    ).length;
  // Keep native token/identity fields in memory; failed assertions expose only a digest.
  const keysDigest = async () =>
    createHash('sha256')
      .update(
        JSON.stringify({
          business: await deployment.sql(`select coalesce(json_agg(x order by x.ref),'[]'::json) from (
      select s.ref,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at,k.cleanup_state
      from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`),
          native: await deployment.nativeSql(`select coalesce(json_agg(x order by x.token),'[]'::json) from (
      select token,expires,user_id,team_id,models,blocked from "LiteLLM_VerificationToken") x`)
        })
      )
      .digest('hex');
  const conversations = async (): Promise<Conversation[]> =>
    page.evaluate(async () => (await (window as any).desktopApp.conversations.getConversationList()).conversations);
  const events = () => diagnostics().flatMap(value => value.protocolEvents);
  const terminals = () => diagnostics().flatMap(value => value.terminalEvents);
  const startedTurn = (threadId: string) =>
    events()
      .filter(event => event.direction === 'inbound' && event.method === 'turn/started' && event.threadId === threadId)
      .at(-1)?.turnId;
  const terminal = (threadId: string, turnId: string, status: string) =>
    terminals().some(event => event.threadId === threadId && event.turnId === turnId && event.status === status);
  const input = () => page.locator('.aui-lexical-input[contenteditable="true"]').last();
  const send = async (prompt: string) => {
    await input().fill(prompt);
    await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
  };
  const select = async (title: RegExp) => {
    await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: title }).click();
  };
  const chooseModel = async () => {
    await page.locator('[data-slot="model-selector-trigger"]').last().click();
    await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  };
  const budget = budgetDepartmentId ? await observeDepartmentBudget(deployment, budgetDepartmentId) : undefined;
  if (budget) proof.budgetCancellation = budget.evidence;
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  await expect.poll(conversations).toHaveLength(1);
  const first = (await conversations())[0].threadId!;
  expect(first).toMatch(/^[a-f0-9-]{36}$/);
  const originalKeys = await keysDigest();
  const baseline = await calls();
  const secondPrompt = 'stop-isolation-selected-' + randomUUID().replaceAll('-', '');
  const firstTitle = /^Reply with session-chain-ok\./;
  const secondTitle = new RegExp('^' + secondPrompt);
  const firstRunning = () =>
    page.locator('[data-slot="codex-sidebar"]').getByRole('button', {
      name: /^Reply with session-chain-ok\., running/
    });
  const secondRunning = () =>
    page.locator('[data-slot="codex-sidebar"]').getByRole('button', {
      name: new RegExp('^' + secondPrompt + ', running')
    });
  try {
    const firstGate = await arm();
    await send('Keep the background turn streaming until its owned synthetic gate is released.');
    await expect.poll(() => observed(firstGate, 'arrived'), { timeout: 60_000 }).toBe(true);
    await expect(page.getByText(marker(firstGate), { exact: true })).toBeVisible({ timeout: 30_000 });
    await budget?.recordHeld('background');
    const firstTurn = startedTurn(first)!;
    expect(firstTurn).toMatch(/^[a-f0-9-]{36}$/);
    await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
    await chooseModel();
    const secondGate = await arm();
    await send(secondPrompt);
    await expect.poll(() => observed(secondGate, 'arrived'), { timeout: 60_000 }).toBe(true);
    await expect(page.getByText(marker(secondGate), { exact: true })).toBeVisible({ timeout: 30_000 });
    await budget?.recordHeld('both');
    await expect.poll(conversations).toHaveLength(2);
    const second = (await conversations()).find(value => value.threadId !== first)!.threadId!;
    expect(second).toMatch(/^[a-f0-9-]{36}$/);
    const secondTurn = startedTurn(second)!;
    expect(secondTurn).toMatch(/^[a-f0-9-]{36}$/);
    await expect(firstRunning()).toBeVisible();
    await expect(secondRunning()).toBeVisible();
    expect(terminals().filter(event => event.turnId === firstTurn || event.turnId === secondTurn)).toHaveLength(0);
    expect(await calls()).toBe(baseline + 2);
    expect(await keysDigest()).toBe(originalKeys);
    Object.assign(proof, {
      backgroundThread: first,
      backgroundTurn: firstTurn,
      selectedThread: second,
      selectedTurn: secondTurn,
      simultaneousNativeStreams: 2
    });
    checkpoint('two-actual-native-turns-stream-concurrently-on-one-original-session-key');

    const stopAt = performance.now();
    await page.getByRole('button', { name: '停止生成', exact: true }).click();
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
    await expect.poll(() => terminal(second, secondTurn, 'interrupted'), { timeout: 30_000 }).toBe(true);
    const interrupts = events().filter(event => event.direction === 'outbound' && event.method === 'turn/interrupt');
    expect(interrupts).toHaveLength(1);
    expect(interrupts.every(event => event.threadId === second && event.turnId === secondTurn)).toBe(true);
    // Cold history/list is not the authority for another live connection's activity.
    await expect(firstRunning()).toBeVisible();
    await expect(secondRunning()).toHaveCount(0);
    expect(terminals().filter(event => event.turnId === firstTurn)).toHaveLength(0);
    expect(await calls()).toBe(baseline + 2);
    expect(await keysDigest()).toBe(originalKeys);
    proof.nativeInterrupts = interrupts;
    checkpoint('normal-ui-stop-interrupts-only-selected-native-turn-and-keeps-background-running');

    if (budget) {
      await budget.recordAfterStop(stopAt);
      expect(await observed(firstGate, 'released')).toBe(false);
      expect(await observed(secondGate, 'released')).toBe(false);
      expect(terminals().filter(event => event.turnId === firstTurn)).toHaveLength(0);
      checkpoint('selected-reservation-observed-after-stop-with-background-and-upstream-gates-held');
    }

    await released(firstGate);
    await select(firstTitle);
    await expect(page.getByText(marker(firstGate) + '-done', { exact: true })).toBeVisible({ timeout: 45_000 });
    await expect.poll(() => terminal(first, firstTurn, 'completed')).toBe(true);
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
    // Release the synthetic server after cancellation; this does not assert upstream work was aborted.
    await released(secondGate);
    await expect.poll(() => observed(secondGate, 'released'), { timeout: 20_000 }).toBe(true);
    await select(secondTitle);
    await expect(page.getByText(marker(secondGate), { exact: true })).toBeVisible();
    await expect(page.getByText(marker(secondGate) + '-done', { exact: true })).toHaveCount(0);
    expect(await calls()).toBe(baseline + 2);
    expect(await keysDigest()).toBe(originalKeys);
    checkpoint('background-native-turn-completes-after-other-conversation-stop-without-key-revocation');
    if (budget) {
      await budget.recordAfterBothEnded(stopAt);
      expect(await calls()).toBe(baseline + 2);
      checkpoint('native-cancellation-spend-and-shared-counter-lifetime-observed-before-any-continuation');
    }

    const continueOrdinary = async (expectedAnswers: number, expectedCalls: number) => {
      await send('Explicit continuation after Stop isolation: reply with session-chain-ok.');
      await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(expectedAnswers, {
        timeout: 90_000
      });
      await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
      expect(await calls()).toBe(expectedCalls);
      expect(await keysDigest()).toBe(originalKeys);
    };
    await continueOrdinary(1, baseline + 3);
    await select(firstTitle);
    await continueOrdinary(2, baseline + 4);
    checkpoint('both-original-native-threads-accept-explicit-continuation-after-selected-stop');

    const readHistory = async (stage: string) => {
      await select(firstTitle);
      await expect(page.getByText(marker(firstGate) + '-done', { exact: true })).toBeVisible({ timeout: 30_000 });
      await select(secondTitle);
      // The native interrupted turn persists its user input, but an unfinished output
      // item's streaming delta is not committed to native history (real session probe 9).
      await expect(page.locator('[data-role="user"]').filter({ hasText: secondPrompt }))
        .toBeVisible({ timeout: 30_000 });
      await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1);
      await expect(page.getByText(marker(secondGate) + '-done', { exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
      expect((await conversations()).map(value => value.threadId).sort()).toEqual([first, second].sort());
      expect(await calls()).toBe(baseline + 4);
      expect(await keysDigest()).toBe(originalKeys);
      (proof.readStages ??= []).push(stage);
      checkpoint('stopped-and-completed-native-history-read-with-zero-replay-' + stage);
    };
    await page.reload();
    await readHistory('renderer-reload');
    page = await restart();
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
    await readHistory('cold-main-restart');
    await chooseModel();
    await continueOrdinary(2, baseline + 5);
    await budget?.verifyProcess();
    for (const table of [
      'enterprise_ai_execution_instance',
      'enterprise_ai_task',
      'enterprise_ai_generation',
      'enterprise_ai_binding',
      'enterprise_ai_binding_lease',
      'enterprise_ai_native_credential'
    ])
      expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
    Object.assign(proof, {
      accepted: true,
      originalSessionKeyAndBothDeadlinesPreserved: true,
      actualSyntheticModelCallIncrement: 5,
      legacyExecutionWrites: 0,
      formalAcceptance: false
    });
    checkpoint('explicit-stopped-thread-resume-after-cold-restart-keeps-original-key-and-zero-legacy-writes');
    return page;
  } finally {
    for (const id of gates) await released(id);
  }
}

async function observeDepartmentBudget(deployment: NativeSessionDeployment, departmentId: string) {
  const tag = await deployment.sql(`select native_id from enterprise_ai_native_subject
    where subject_type='DEPARTMENT' and subject_id=${departmentId}`);
  expect(tag).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
  const container = await deployment.compose(['ps', '-q', 'litellm']);
  expect(container).toMatch(/^[a-f0-9]{64}$/);
  const processIdentity = () => deployment.docker(['inspect', '--format', '{{.Id}} {{.State.Pid}} {{.State.Running}}', container]);
  const originalProcess = await processIdentity();
  expect(originalProcess).toMatch(/^[a-f0-9]{64} [1-9][0-9]* true$/);
  const settled = async () => Number(await deployment.nativeSql(`select spend::text from "LiteLLM_TagTable" where tag_name='${tag}'`));
  const snapshot = async (): Promise<CounterSnapshot> => {
    const value = await deployment.compose(['exec', '-T', 'redis', 'sh', '-c',
      `REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli -n 2 --json EVAL_RO 'return {redis.call("GET",KEYS[1]),redis.call("PTTL",KEYS[1])}' 1 "$1"`,
      'redis', 'spend:tag:' + tag]);
    const [amount, ttlMs] = JSON.parse(value) as [string | null, number];
    expect(Number.isInteger(ttlMs)).toBe(true);
    if (amount !== null) expect(amount).toMatch(/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i);
    return { counter: amount === null ? null : Number(amount), ttlMs };
  };
  const counter = async () => {
    const { counter } = await snapshot();
    expect(counter).not.toBeNull();
    return counter!;
  };
  const spendRows = async (callId: string | null | undefined): Promise<SpendRows> => {
    if (!callId?.match(/^[a-f0-9]{64}$/)) throw new Error('Native stream call digest unavailable');
    return JSON.parse(await deployment.nativeSql(`select json_build_object('rows',count(*),
      'chargedRows',count(*) filter (where spend>0),'spend',coalesce(sum(spend),0)) from "LiteLLM_SpendLogs"
      where encode(sha256(convert_to(litellm_call_id,'UTF8')),'hex')='${callId}'`));
  };
  const close = (first: number, second: number) => Math.abs(first - second) < 1e-10;
  await expect.poll(settled, { timeout: 90_000 }).toBeGreaterThan(0);
  const baseline = await settled();
  expect(close(await counter(), baseline)).toBe(true);
  const observations = async () => [...(await deployment.compose(['logs', '--no-color', 'litellm']))
    .matchAll(/DASWORK_SESSION_INFERENCE_AUTH (\{[^\n]*\})/g)]
    .map(match => JSON.parse(match[1]) as NativeStreamObservation);
  const originalObservations = (await observations()).length;
  const currentObservations = async () => (await observations()).slice(originalObservations);
  const held = { background: baseline, both: baseline };
  const disconnected = async () => (await currentObservations())
    .filter(row => row.status === 200 && row.clientDisconnected && !row.responseEnded);
  const elapsedSnapshot = async (startedAt: number) => ({
    ...await snapshot(), elapsedMs: Math.round(performance.now() - startedAt)
  });
  const evidence = {
    coordinationRedisDatabase: 2, settledBeforeStop: baseline, held,
    samples: [] as Awaited<ReturnType<typeof elapsedSnapshot>>[],
    afterBothEnded: [] as Awaited<ReturnType<typeof elapsedSnapshot>>[],
    selected: null as NativeStreamObservation | null,
    background: null as NativeStreamObservation | null,
    selectedSpend: null as SpendRows | null,
    backgroundSpend: null as SpendRows | null,
    settledAfterBoth: null as number | null,
    releasedWithin30Seconds: false, nativeDisconnectedAfterStreamStarted: false, nativeProcessPreserved: false
  };
  return {
    evidence,
    async recordHeld(stage: keyof typeof held) {
      held[stage] = await counter();
      expect(held[stage]).toBeGreaterThan(stage === 'background' ? baseline : held.background);
      expect(await settled()).toBe(baseline);
    },
    async recordAfterStop(startedAt: number) {
      while (true) {
        const sample = await elapsedSnapshot(startedAt);
        evidence.samples.push(sample);
        const { counter: spend, elapsedMs } = sample;
        if (spend === null) throw new Error('Department counter expired with the background reservation active');
        if (close(spend, held.background)) {
          evidence.releasedWithin30Seconds = elapsedMs <= 30_000;
          break;
        }
        expect(close(spend, held.both), 'both streams stay reserved until only the stopped stream releases').toBe(true);
        if (elapsedMs >= 30_000) break;
        await setTimeout(Math.min(1000, 30_000 - elapsedMs));
      }
      expect(await settled()).toBe(baseline);
      await expect.poll(async () => (await disconnected()).length, { timeout: 10_000 }).toBe(1);
      evidence.selected = (await disconnected())[0];
      expect(evidence.selected.streamCleanup).toBeDefined();
      expect(evidence.selected.streamCleanup?.before?.entryCount ?? 0).toBeGreaterThan(0);
      evidence.nativeDisconnectedAfterStreamStarted = true;
    },
    async recordAfterBothEnded(startedAt: number) {
      const completed = async () => (await currentObservations())
        // The ASGI connection can close after the final body of a normally completed stream.
        .filter(row => row.status === 200 && row.responseEnded && row.streamCleanup?.streamCompleted &&
          !row.streamCleanup.clientDisconnected);
      await expect.poll(async () => (await completed()).length, { timeout: 10_000 }).toBe(1);
      evidence.background = (await completed())[0];
      const first = await elapsedSnapshot(startedAt);
      evidence.afterBothEnded.push(first);
      // Leave Redis untouched and wait until the actual expiry, with a bounded observation window.
      const expiryDeadline = performance.now() + Math.min(Math.max(first.ttlMs + 5_000, 5_000), 90_000);
      while (evidence.afterBothEnded.at(-1)!.counter !== null && performance.now() < expiryDeadline) {
        await setTimeout(1_000);
        evidence.afterBothEnded.push(await elapsedSnapshot(startedAt));
      }
      await expect.poll(async () => {
        evidence.backgroundSpend = await spendRows(evidence.background?.streamCleanup?.callIdSha256);
        return evidence.backgroundSpend.chargedRows;
      }, { timeout: 60_000 }).toBe(1);
      evidence.selectedSpend = await spendRows(evidence.selected?.streamCleanup?.callIdSha256);
      evidence.settledAfterBoth = await settled();
    },
    async verifyProcess() {
      expect(await processIdentity()).toBe(originalProcess);
      evidence.nativeProcessPreserved = true;
    }
  };
}
