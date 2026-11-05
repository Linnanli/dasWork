import { expect, type Page } from '@playwright/test';
import { execFile } from 'node:child_process';
import { realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { openNativeGitDialog } from './native-git-session.js';
import type { NativeSessionDeployment } from './native-session.js';

const run = promisify(execFile);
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
  const modes = ['cancel-partial', 'dismiss-partial', 'reload-partial', 'timeout-partial', 'crash-partial'] as const;
  for (const mode of modes) {
    const beforeCalls = await calls();
    const beforeDeltas = agentDeltaCount();
    const gate = await deployment.armGitStreamGate();
    try {
      const dialog = await openNativeGitDialog(page);
      await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
      await dialog.locator('[data-action="commit"]').click();
      await expect.poll(() => deployment.gitPartialStreamArrived(gate), { timeout: 45_000 }).toBe(true);
      await expect.poll(agentDeltaCount, { timeout: 45_000 }).toBeGreaterThan(beforeDeltas);
      checkpoint('git-' + mode + '-actual-agent-delta-before-terminal');
      if (mode === 'cancel-partial') {
        await dialog.getByRole('button', { name: '取消生成', exact: true }).click();
      } else if (mode === 'dismiss-partial') {
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
      } else if (mode === 'reload-partial') {
        await page.reload();
        await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
        await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1);
        await page.locator('[data-slot="model-selector-trigger"]').last().click();
        await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
      } else if (mode === 'crash-partial') {
        await interruptAppServer();
      }
      if (mode !== 'dismiss-partial' && mode !== 'reload-partial') {
        await expect(dialog.getByLabel('提交信息', { exact: true })).toBeEnabled({ timeout: 45_000 });
        await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
        await expect(dialog.getByRole('alert')).toContainText(mode === 'timeout-partial' ? '超时' : /取消|未完成/);
      }
      await deployment.releaseGitStreamGate(gate);
      // Existing model work may already be billable. Only automatic new calls/replay are excluded.
      expect(await calls()).toBe(beforeCalls + 1);
      await expect(dialog.getByRole('button', { name: '查询原结果', exact: true })).toHaveCount(0);
      await unchanged();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      (proof.failures ??= []).push({ mode, actualPartialAgentDelta: true,
        partialSubjectUsed: false, automaticReplayCalls: 0 });
      checkpoint('git-' + mode + '-ends-without-staging-or-commit');
    } finally {
      await deployment.releaseGitStreamGate(gate);
    }
  }
  const queryCalls = await calls();
  const reopen = async (stage: string) => {
    const dialog = await openNativeGitDialog(page);
    await expect(dialog.getByRole('button', { name: '查询原结果', exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: '填入提交信息', exact: true })).toHaveCount(0);
    await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await unchanged();
    expect(await calls()).toBe(queryCalls);
    checkpoint('git-no-recovery-or-replay-' + stage);
  };
  await reopen('live');
  await page.reload();
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  await reopen('renderer-reload');
  page = await restart();
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  await reopen('cold-main-restart');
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
  proof.syntheticGitCalls = modes.length;
  proof.actualChatAfterRestartCalls = 1;
  proof.originalSessionKeyAndBothDeadlinesPreserved = true;
  proof.legacyExecutionWrites = 0;
  proof.currency = 'UNVERIFIED';
  proof.formalAcceptance = false;
  checkpoint('git-faults-preserve-shared-key-for-actual-chat-after-cold-restart');
}
