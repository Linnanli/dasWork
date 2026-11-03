import { expect, type Page } from '@playwright/test';
import { execFile } from 'node:child_process';
import { realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { openNativeGitDialog } from './native-git-session.js';
import type { NativeSessionDeployment } from './native-session.js';

const run = promisify(execFile);
type Original = { requestId: string; status: string; message?: string;
  credentialCleanupState: string | null; localCacheState?: string | null };

/** Actual partial response, actual Stop or owned app-server crash; no forged workflow state. */
export async function verifyNativeGitFaults({
  page: initialPage, workspace: sourceWorkspace, deployment, restart, interruptAppServer, agentDeltaCount, checkpoint, proof
}: {
  page: Page;
  workspace: string;
  deployment: NativeSessionDeployment;
  restart(): Promise<Page>;
  interruptAppServer(): Promise<void>;
  agentDeltaCount(): number;
  checkpoint(name: string): void;
  proof: Record<string, any>;
}) {
  let page = initialPage;
  const workspace = await realpath(sourceWorkspace);
  const target = { conversationId: 'native-git-fault-original', hostId: 'local', cwd: workspace, gitRoot: workspace };
  const git = async (...args: string[]) => (await run('git', args, { cwd: workspace, timeout: 30_000,
    env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
      GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' } })).stdout.trim();
  const calls = async () => ((await deployment.compose(['logs', '--no-color', 'native-management']))
    .match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  // Identity, secret fingerprints and both deadlines are compared only in memory, never emitted.
  const keys = async () => ({
    business: await deployment.sql(`select coalesce(json_agg(x order by x.ref),'[]'::json) from (
      select s.ref,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at
      from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`),
    native: await deployment.nativeSql(`select coalesce(json_agg(x order by x.token),'[]'::json) from (
      select token,expires,user_id,team_id,models from "LiteLLM_VerificationToken") x`)
  });
  const initialKeys = await keys();
  const head = await git('rev-parse', 'HEAD');
  await writeFile(join(workspace, 'notes.txt'), 'changes must survive cancelled and unknown generation\n');
  const unchanged = async () => {
    expect(await git('rev-parse', 'HEAD')).toBe(head);
    expect(await git('diff', '--cached', '--name-only')).toBe('');
    expect(await git('diff', '--name-only')).toBe('notes.txt');
    expect(await keys()).toEqual(initialKeys);
  };
  const list = (): Promise<Original[]> => page.evaluate(value =>
    (window as any).desktopApp.git.listCommitMessages({ target: value }), target);
  const read = (requestId: string): Promise<Original> => page.evaluate(value =>
    (window as any).desktopApp.git.readCommitMessage(value), { target, requestId });
  const originalIds: string[] = [];
  for (const mode of ['cancel-partial', 'crash-partial'] as const) {
    const beforeCalls = await calls();
    const beforeDeltas = agentDeltaCount();
    const gate = await deployment.armGitStreamGate();
    try {
      const dialog = await openNativeGitDialog(page);
      await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
      await dialog.locator('[data-action="commit"]').click();
      await expect.poll(() => deployment.gitPartialStreamArrived(gate), { timeout: 45_000 }).toBe(true);
      await expect.poll(agentDeltaCount, { timeout: 45_000 }).toBeGreaterThan(beforeDeltas);
      const records = await list();
      expect(records).toHaveLength(originalIds.length + 1);
      const requestId = records[0].requestId;
      expect(originalIds).not.toContain(requestId);
      originalIds.unshift(requestId);
      expect(records[0].status).toBe('generating');
      checkpoint('git-' + mode + '-actual-agent-delta-before-terminal');
      if (mode === 'cancel-partial') {
        await dialog.getByRole('button', { name: '取消生成', exact: true }).click();
      } else {
        await interruptAppServer();
      }
      await expect(dialog.getByLabel('提交信息', { exact: true })).toBeEnabled({ timeout: 45_000 });
      await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
      await expect(dialog.getByRole('button', { name: '填入提交信息', exact: true })).toHaveCount(0);
      await deployment.releaseGitStreamGate(gate);
      // Existing model work may already be billable. Only automatic new calls/replay are excluded.
      expect(await calls()).toBe(beforeCalls + 1);
      const expected = mode === 'cancel-partial' ? 'cancel-requested' : 'unknown';
      if (mode === 'cancel-partial')
        await expect.poll(async () => (await list())[0].localCacheState, { timeout: 20_000 }).toBe('CLEARED');
      const original = await read(requestId);
      expect(original).toMatchObject({ requestId, status: expected, credentialCleanupState: null });
      expect(original.message).toBeUndefined();
      await dialog.getByRole('button', { name: '查询原结果', exact: true }).click();
      await expect(dialog.getByRole('button', { name: '查询原结果', exact: true })).toBeEnabled();
      await expect(dialog.getByRole('button', { name: '填入提交信息', exact: true })).toHaveCount(0);
      await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
      await unchanged();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      (proof.originals ??= []).push({ mode, requestId, status: original.status,
        localCacheState: original.localCacheState, credentialCleanupState: original.credentialCleanupState,
        actualPartialAgentDelta: true, generatedSubjectExposed: false, automaticRetryCalls: 0 });
      checkpoint('git-' + mode + '-no-stage-commit-partial-subject-or-replay');
    } finally {
      await deployment.releaseGitStreamGate(gate);
    }
  }
  const queryCalls = await calls();
  const queryOriginals = async (stage: string) => {
    expect((await list()).map(record => record.requestId)).toEqual(originalIds);
    for (const original of proof.originals) {
      const current = await read(original.requestId);
      expect(current).toMatchObject({ requestId: original.requestId, status: original.status,
        credentialCleanupState: null });
      expect(current.message).toBeUndefined();
    }
    const dialog = await openNativeGitDialog(page);
    await dialog.getByRole('button', { name: '查询原结果', exact: true }).click();
    await expect(dialog.getByRole('button', { name: '查询原结果', exact: true })).toBeEnabled();
    await expect(dialog.getByRole('button', { name: '填入提交信息', exact: true })).toHaveCount(0);
    await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await unchanged();
    expect(await calls()).toBe(queryCalls);
    (proof.originalQueryStages ??= []).push(stage);
    checkpoint('git-fault-originals-read-without-model-or-git-effects-' + stage);
  };
  await queryOriginals('live');
  await page.reload();
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  await queryOriginals('renderer-reload');
  page = await restart();
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  await queryOriginals('cold-main-restart');
  await page.locator('[data-slot="model-selector-trigger"]').last().click();
  await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(2, { timeout: 90_000 });
  expect(await calls()).toBe(queryCalls + 1);
  await unchanged();
  for (const table of ['enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
    'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'])
    expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  proof.accepted = true;
  proof.syntheticGitCalls = 2;
  proof.actualChatAfterRestartCalls = 1;
  proof.originalSessionKeyAndBothDeadlinesPreserved = true;
  proof.legacyExecutionWrites = 0;
  proof.currency = 'UNVERIFIED';
  proof.formalAcceptance = false;
  checkpoint('git-faults-preserve-shared-key-for-actual-chat-after-cold-restart');
}
