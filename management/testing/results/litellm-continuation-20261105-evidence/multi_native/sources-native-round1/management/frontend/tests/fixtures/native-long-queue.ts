import { expect, type Page } from '@playwright/test';
import { performance } from 'node:perf_hooks';
import type { NativeSessionDeployment } from './native-session.js';

/** Real elapsed active streaming and existing UI queue, with no native protocol emulation. */
export async function verifyNativeLongQueue({
  page: initialPage, deployment, restart, checkpoint, proof
}: {
  page: Page;
  deployment: NativeSessionDeployment;
  restart(): Promise<Page>;
  checkpoint(name: string): void;
  proof: Record<string, any>;
}) {
  let page = initialPage;
  const calls = async () => ((await deployment.compose(['logs', '--no-color', 'native-management']))
    .match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  // Compare original identity, permissions, secret and deadlines only in memory. Spend is mutable.
  const keys = async () => ({
    business: await deployment.sql(`select coalesce(json_agg(x order by x.ref),'[]'::json) from (
      select s.ref,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at
      from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`),
    native: await deployment.nativeSql(`select coalesce(json_agg(x order by x.token),'[]'::json) from (
      select token,expires,user_id,team_id,models from "LiteLLM_VerificationToken") x`)
  });
  const conversations = async (): Promise<{ id: string; threadId?: string }[]> => page.evaluate(async () =>
    (await (window as any).desktopApp.conversations.getConversationList()).conversations);
  await expect.poll(conversations, { timeout: 20_000 }).toHaveLength(1);
  const original = (await conversations())[0];
  expect(original.threadId).toMatch(/^[a-f0-9-]{36}$/);
  const originalKeys = await keys();
  const beforeCalls = await calls();
  const input = () => page.locator('.aui-lexical-input[contenteditable="true"]').last();
  const answer = () => page.getByText('session-chain-ok', { exact: true });
  const rows = () => page.locator('[data-slot="queued-follow-up-row"]');
  const queue = () => page.evaluate(async key => {
    const state = await (window as any).desktopApp.followUps.getState(key);
    return { defaultMode: state.defaultMode, items: state.items.map((item: any) =>
      ({ id: item.id, status: item.status, preferredMode: item.preferredMode })) };
  }, original.threadId!);
  const gate = await deployment.armLongQueueStreamGate();
  proof.streamGate = gate;
  try {
    await input().fill('Keep this synthetic active turn running until its owned stream is released.');
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
    await expect.poll(() => deployment.longQueueStreamState(gate, 'arrived'), { timeout: 60_000 }).not.toBeNull();
    const observedAt = performance.now();
    proof.actualActiveStreamStarted = true;
    expect(await calls()).toBe(beforeCalls + 1);
    await expect(page.getByText(/^long-session-/)).toBeVisible({ timeout: 30_000 });
    await input().fill('This is the explicit queued follow-up after the long turn.');
    await page.getByRole('button', { name: '将追问加入队列', exact: true }).click();
    await expect(rows()).toHaveCount(1);
    const queued = await queue();
    expect(queued.defaultMode).toBe('queue');
    expect(queued.items).toHaveLength(1);
    expect(queued.items[0]).toMatchObject({ status: 'queued', preferredMode: 'queue' });
    proof.queuedItemId = queued.items[0].id;
    checkpoint('actual-long-stream-and-ui-follow-up-queued-without-extra-model-call');
    for (let target = 30_000; target <= 300_000; target += 30_000) {
      const delay = target - (performance.now() - observedAt);
      if (delay > 0) await page.waitForTimeout(delay);
      await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible();
      await expect(rows()).toHaveCount(1);
      if (target % 60_000 === 0) {
        expect(await calls()).toBe(beforeCalls + 1);
        expect(await keys()).toEqual(originalKeys);
        const pending = await queue();
        expect(pending.items).toContainEqual({ ...queued.items[0], status: 'queued' });
        const elapsedSeconds = Math.round((performance.now() - observedAt) / 1000);
        (proof.activeChecks ??= []).push({ elapsedSeconds, modelCallIncrement: 1, queueDepth: 1, originalKeysUnchanged: true });
        checkpoint('active-stream-and-original-key-preserved-at-' + target / 1000 + '-seconds');
      }
    }
    const remaining = 306_000 - (performance.now() - observedAt);
    if (remaining > 0) await page.waitForTimeout(remaining);
    proof.clientActiveElapsedSeconds = (performance.now() - observedAt) / 1000;
    expect(proof.clientActiveElapsedSeconds).toBeGreaterThanOrEqual(306);
    await deployment.releaseLongQueueStreamGate(gate);
    await expect.poll(() => deployment.longQueueStreamState(gate, 'settled'), { timeout: 20_000 }).not.toBeNull();
    const settled = await deployment.longQueueStreamState(gate, 'settled');
    proof.streamSettled = settled;
    expect(settled.state).toBe('RELEASED');
    expect(settled.elapsedSeconds).toBeGreaterThanOrEqual(305);
    expect(settled.contentBeats).toBeGreaterThanOrEqual(20);
    checkpoint('single-actual-active-stream-exceeded-old-300-seconds-without-key-replacement');
    await expect(page.getByText(/^long-session-\.+done$/)).toBeVisible({ timeout: 45_000 });
    await expect(answer()).toHaveCount(2, { timeout: 90_000 });
    await expect(rows()).toHaveCount(0);
    expect(await calls()).toBe(beforeCalls + 2);
    expect(await keys()).toEqual(originalKeys);
    expect((await conversations()).map(value => value.threadId)).toEqual([original.threadId]);
    checkpoint('queued-follow-up-drained-on-original-thread-after-actual-long-terminal');
  } finally {
    await deployment.releaseLongQueueStreamGate(gate);
  }
  const sendOrdinary = async (expectedAnswers: number, expectedCalls: number) => {
    await input().fill('Explicit ordinary continuation: reply with session-chain-ok.');
    await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled({ timeout: 30_000 });
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
    await expect(answer()).toHaveCount(expectedAnswers, { timeout: 90_000 });
    expect(await calls()).toBe(expectedCalls);
    expect(await keys()).toEqual(originalKeys);
    expect((await conversations()).map(value => value.threadId)).toEqual([original.threadId]);
  };
  await sendOrdinary(3, beforeCalls + 3);
  checkpoint('ordinary-continuation-after-long-and-queued-turns-keeps-original-key-and-thread');
  const settledCalls = await calls();
  const inspectOriginal = async (stage: string) => {
    await expect(answer()).toHaveCount(3, { timeout: 30_000 });
    await expect(page.getByText(/^long-session-\.+done$/)).toBeVisible();
    await expect(rows()).toHaveCount(0);
    expect(await calls()).toBe(settledCalls);
    expect(await keys()).toEqual(originalKeys);
    expect((await conversations()).map(value => value.threadId)).toEqual([original.threadId]);
    (proof.readStages ??= []).push(stage);
    checkpoint('long-and-queued-history-read-without-model-replay-' + stage);
  };
  await page.reload();
  await inspectOriginal('renderer-reload');
  page = await restart();
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  await inspectOriginal('cold-main-restart');
  await page.locator('[data-slot="model-selector-trigger"]').last().click();
  await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  await sendOrdinary(4, beforeCalls + 4);
  for (const table of ['enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
    'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'])
    expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  proof.accepted = true;
  proof.actualSyntheticModelCallIncrement = 4;
  proof.originalSessionKeyAndBothDeadlinesPreserved = true;
  proof.originalNativeThreadPreserved = true;
  proof.legacyExecutionWrites = 0;
  proof.formalAcceptance = false;
  checkpoint('actual-chat-after-restart-preserves-original-key-and-zero-legacy-writes');
}
