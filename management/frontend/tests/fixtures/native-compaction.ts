import { expect, type Page } from '@playwright/test';
import type { NativeSessionDeployment } from './native-session.js';

type CompactionDiagnostic = {
  compactionEvents: { method: string; threadId: string | null; itemId: string | null }[];
};

/** Exercise native auto-compaction with owned synthetic usage, never a fabricated native item. */
export async function verifyNativeCompaction({
  page: initialPage, deployment, restart, checkpoint, diagnostics, proof
}: {
  page: Page;
  deployment: NativeSessionDeployment;
  restart(): Promise<Page>;
  checkpoint(name: string): void;
  diagnostics(): CompactionDiagnostic[];
  proof: Record<string, any>;
}) {
  let page = initialPage;
  const calls = async () => ((await deployment.compose(['logs', '--no-color', 'native-management']))
    .match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  const keys = async () => ({
    business: await deployment.sql(`select coalesce(json_agg(x order by x.ref),'[]'::json) from (
      select s.ref,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at
      from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`),
    native: await deployment.nativeSql(`select coalesce(json_agg(x order by x.token),'[]'::json) from (
      select token,expires,user_id,team_id,models from "LiteLLM_VerificationToken") x`)
  });
  const conversations = async (): Promise<{ threadId?: string }[]> => page.evaluate(async () =>
    (await (window as any).desktopApp.conversations.getConversationList()).conversations);
  await expect.poll(conversations, { timeout: 20_000 }).toHaveLength(1);
  const threadId = (await conversations())[0].threadId!;
  expect(threadId).toMatch(/^[a-f0-9-]{36}$/);
  const originalKeys = await keys();
  const baselineCalls = await calls();
  const events = () => diagnostics().flatMap(value => value.compactionEvents);
  const entries = () => page.locator('[data-slot="context-compaction-entry-unit"]');
  const showCompaction = async () => {
    const group = page.locator('[data-slot="reasoning-group"]');
    // Live compaction belongs to the folded process; history replays it as a
    // standalone entry. Both must expose exactly the same one compaction item.
    if (await group.count()) {
      await expect(group).toHaveCount(1);
      const trigger = group.locator('[data-slot="reasoning-group-trigger"]');
      await expect(trigger).toBeEnabled();
      if (await trigger.getAttribute('aria-expanded') === 'false') await trigger.click();
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    }
    await expect(entries()).toHaveCount(1);
    await expect(entries()).toHaveText('上下文已自动压缩');
  };
  const send = async (text: string) => {
    await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill(text);
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
  };
  const unchanged = async () => {
    expect(await keys()).toEqual(originalKeys);
    expect((await conversations()).map(value => value.threadId)).toEqual([threadId]);
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  };
  expect(events()).toHaveLength(0);
  await expect(entries()).toHaveCount(0);
  const id = await deployment.armNativeCompaction();
  await send('NATIVE_COMPACTION_SEED_' + id.replaceAll('-', ''));
  await expect(page.getByText('compaction-seed-ok', { exact: true })).toHaveCount(1, { timeout: 90_000 });
  proof.seedObservation = await deployment.nativeCompactionObservation(id);
  expect(proof.seedObservation).toMatchObject({ id, phase: 'SEEDED', seededReportedInputTokens: 100010 });
  expect(await calls()).toBe(baselineCalls + 1);
  await expect(entries()).toHaveCount(0);
  await unchanged();
  checkpoint('actual-native-turn-observes-owned-synthetic-usage-above-test-only-compaction-threshold');
  await send('Explicit continuation after the native usage threshold: reply with session-chain-ok.');
  await expect.poll(async () => (await deployment.nativeCompactionObservation(id))?.phase,
    { timeout: 90_000 }).toBe('CONTINUED');
  proof.compactionObservation = await deployment.nativeCompactionObservation(id);
  expect(proof.compactionObservation).toEqual({ id, phase: 'CONTINUED', seededReportedInputTokens: 100010,
    nativeCompactPromptRecognized: true, nativeSummaryReachedNextRequest: true });
  await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(2, { timeout: 30_000 });
  await showCompaction();
  const started = events().filter(event => event.method === 'item/started');
  const completed = events().filter(event => event.method === 'item/completed');
  expect(started).toHaveLength(1);
  expect(completed).toHaveLength(1);
  expect(started[0].threadId).toBe(threadId);
  expect(completed[0]).toMatchObject({ threadId, itemId: started[0].itemId });
  expect(started[0].itemId).not.toBeNull();
  expect(await calls()).toBe(baselineCalls + 3);
  await unchanged();
  checkpoint('actual-app-server-compaction-summary-traverses-litellm-and-original-thread-continues');
  const inspect = async (stage: string) => {
    await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(2, { timeout: 30_000 });
    await expect(page.getByText('compaction-seed-ok', { exact: true })).toHaveCount(1);
    await showCompaction();
    expect(await calls()).toBe(baselineCalls + 3);
    expect(events().filter(event => event.method === 'item/started')).toHaveLength(1);
    expect(events().filter(event => event.method === 'item/completed')).toHaveLength(1);
    await unchanged();
    (proof.historyReadStages ??= []).push(stage);
    checkpoint('native-compaction-history-read-without-model-or-compaction-replay-' + stage);
  };
  await page.reload();
  await inspect('renderer-reload');
  page = await restart();
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  await inspect('cold-main-restart');
  await page.locator('[data-slot="model-selector-trigger"]').last().click();
  await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  await send('Explicit ordinary continuation after compaction and restart: reply with session-chain-ok.');
  await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(3, { timeout: 90_000 });
  await showCompaction();
  expect(await calls()).toBe(baselineCalls + 4);
  expect(events().filter(event => event.method === 'item/started')).toHaveLength(1);
  await unchanged();
  for (const table of ['enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
    'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'])
    expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  proof.accepted = true;
  proof.actualSyntheticModelCallIncrement = 4;
  proof.nativeCompactionCount = 1;
  proof.testOnlyAutoCompactTokenLimit = 100000;
  proof.originalSessionKeyAndBothDeadlinesPreserved = true;
  proof.originalNativeThreadPreserved = true;
  proof.legacyExecutionWrites = 0;
  proof.formalAcceptance = false;
  checkpoint('ordinary-chat-after-compaction-and-restart-keeps-original-key-and-zero-legacy-writes');
}
