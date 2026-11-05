import { expect, type Page } from '@playwright/test';
import type { NativeSessionDeployment } from './native-session.js';

/** Exercise the existing preload history/catalog APIs after a real Main restart. */
export async function verifyNativeColdHistory({ page: initialPage, deployment, restart, checkpoint, proof }: {
  page: Page;
  deployment: NativeSessionDeployment;
  restart(): Promise<Page>;
  checkpoint(name: string): void;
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
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  await expect.poll(conversations, { timeout: 20_000 }).toHaveLength(1);
  const threadId = (await conversations())[0].threadId!;
  expect(threadId).toMatch(/^[a-f0-9-]{36}$/);
  const originalKeys = await keys();
  const baselineCalls = await calls();
  const unchanged = async () => {
    expect(await keys()).toEqual(originalKeys);
    expect((await conversations()).map(value => value.threadId)).toEqual([threadId]);
  };
  const inspect = async (stage: string) => {
    const started = Date.now();
    await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
    const goal = await page.evaluate(async id =>
      (window as any).desktopApp.conversations.getConversationGoal({ conversationId: id }), threadId);
    expect(goal).toMatchObject({ status: 'loaded', goal: null });
    // Enterprise catalog discovery is business metadata, not a raw model/list RPC.
    const catalog = await page.evaluate(async () => (window as any).desktopApp.codex.listModels());
    expect(catalog.models.filter((model: { displayName: string }) => model.displayName === '本地会话整链模型'))
      .toHaveLength(1);
    await unchanged();
    expect(await calls()).toBe(baselineCalls);
    (proof.readStages ??= []).push({ stage, elapsedMs: Date.now() - started,
      goalLoaded: true, enterpriseCatalogLoaded: true, modelCallIncrement: 0 });
    checkpoint('actual-read-only-history-goal-and-enterprise-catalog-zero-replay-' + stage);
  };
  await page.reload();
  await inspect('renderer-reload');
  page = await restart();
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  await inspect('cold-main-restart');
  await page.locator('[data-slot="model-selector-trigger"]').last().click();
  await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  await page.locator('.aui-lexical-input[contenteditable="true"]').last()
    .fill('Explicit continuation after cold history and catalog reads: reply with session-chain-ok.');
  await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(2, { timeout: 90_000 });
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  expect(await calls()).toBe(baselineCalls + 1);
  await unchanged();
  for (const table of ['enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
    'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'])
    expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  Object.assign(proof, { accepted: true, actualSyntheticModelCallIncrement: 1,
    originalSessionKeyAndBothDeadlinesPreserved: true, originalNativeThreadPreserved: true,
    rawModelListRpcTested: false, legacyExecutionWrites: 0, formalAcceptance: false });
  checkpoint('actual-cold-main-resume-keeps-original-key-thread-and-zero-legacy-writes');
}
