import { expect, type Page } from '@playwright/test';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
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

/** Existing UI Stop and actual native interrupt, with two independently held synthetic streams. */
export async function verifyNativeStopIsolation({
  page: initialPage,
  deployment,
  restart,
  checkpoint,
  diagnostics,
  proof
}: {
  page: Page;
  deployment: NativeSessionDeployment;
  restart(): Promise<Page>;
  checkpoint(name: string): void;
  diagnostics(): Diagnostics;
  proof: Record<string, any>;
}) {
  if (process.env.MANAGEMENT_NATIVE_SESSION_SCENARIO !== 'STOP_ISOLATION')
    throw new Error('Explicit owned Stop isolation scenario required');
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
      (await deployment.compose(['logs', '--no-color', 'native-management'])).match(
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
    const firstTurn = startedTurn(first)!;
    expect(firstTurn).toMatch(/^[a-f0-9-]{36}$/);
    await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
    await chooseModel();
    const secondGate = await arm();
    await send(secondPrompt);
    await expect.poll(() => observed(secondGate, 'arrived'), { timeout: 60_000 }).toBe(true);
    await expect(page.getByText(marker(secondGate), { exact: true })).toBeVisible({ timeout: 30_000 });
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
  } finally {
    for (const id of gates) await released(id);
  }
}
