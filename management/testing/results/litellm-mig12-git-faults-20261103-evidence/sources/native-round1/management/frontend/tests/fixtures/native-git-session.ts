import { expect, type Page } from '@playwright/test';
import { execFile } from 'node:child_process';
import { readdir, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import type { NativeSessionDeployment } from './native-session.js';

const run = promisify(execFile);
const subject = 'session-chain-ok'; // Existing synthetic response; no new model or provider behavior.
const gitEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0'
};
const git = async (workspace: string, ...args: string[]) =>
  (await run('git', args, { cwd: workspace, env: gitEnv, timeout: 30_000 })).stdout.trim();

type CommitState = {
  requestId: string;
  status: string;
  message?: string;
  archived: boolean | null;
  credentialCleanupState: string | null;
};

/** Git writes are confined to the newly created test workspace, never the source checkout. */
export async function prepareNativeGitRepository(workspace: string) {
  const path = await realpath(workspace);
  expect(basename(path)).toBe('workspace');
  expect(basename(dirname(path))).toMatch(/^daswork-native-session-desktop-/);
  expect(await readdir(path)).toEqual([]);
  await git(path, 'init', '--initial-branch=main');
  for (const [name, value] of [
    ['user.name', 'Native Git fixture'], ['user.email', 'native-git@invalid'],
    ['core.hooksPath', '/dev/null'], ['commit.gpgsign', 'false']
  ]) await git(path, 'config', name, value);
  await writeFile(join(path, 'notes.txt'), 'before native Git generation\n');
  await git(path, 'add', 'notes.txt');
  await git(path, 'commit', '-m', 'Initialize isolated native Git fixture');
}

export async function openNativeGitDialog(page: Page) {
  const open = page.getByRole('button', { name: '打开工作区', exact: true });
  if (await open.isVisible().catch(() => false)) await open.press('Enter');
  if (!(await page.locator('[data-slot="review-workspace"]').isVisible().catch(() => false))) {
    const tab = page.getByRole('button', { name: 'Open workspace tab', exact: true });
    if (await tab.isVisible().catch(() => false)) {
      await tab.click();
      await page.getByRole('menuitem', { name: /^Review/ }).click();
    } else {
      const review = page.getByRole('button', { name: /^审阅/ });
      if (await review.isVisible().catch(() => false)) await review.click();
    }
  }
  const trigger = page.locator('[data-slot="review-workspace"]')
    .getByRole('button', { name: '提交或推送', exact: true });
  await expect(trigger).toBeEnabled({ timeout: 20_000 });
  await trigger.click();
  const dialog = page.locator('[data-slot="commit-or-push-dialog"]');
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Actual UI -> preload/Main -> app-server -> native authentication/Hook -> synthetic upstream. */
export async function verifyNativeGitSession({
  page: originalPage, workspace: sourceWorkspace, deployment, restart, checkpoint, proof
}: {
  page: Page;
  workspace: string;
  deployment: NativeSessionDeployment;
  restart(): Promise<Page>;
  checkpoint(name: string): void;
  proof: Record<string, any>;
}) {
  let page = originalPage;
  const workspace = await realpath(sourceWorkspace);
  const target = { conversationId: 'native-git-original-query', hostId: 'local', cwd: workspace, gitRoot: workspace };
  const calls = async () => ((await deployment.compose(['logs', '--no-color', 'native-management']))
    .match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  // Compare only identity and original deadlines, excluding mutable spend/delivery observations.
  const keys = async () => ({
    business: await deployment.sql(`select coalesce(json_agg(x order by x.ref),'[]'::json) from (
      select s.ref,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at
      from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`),
    native: await deployment.nativeSql(`select coalesce(json_agg(x order by x.token),'[]'::json) from (
      select token,expires,user_id,team_id,models from "LiteLLM_VerificationToken") x`)
  });
  const originalKeys = await keys();
  const initialHead = await git(workspace, 'rev-parse', 'HEAD');
  await writeFile(join(workspace, 'notes.txt'), 'after native Git generation\n');
  const openDialog = () => openNativeGitDialog(page);
  const beforeCalls = await calls();
  let dialog = await openDialog();
  await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
  await dialog.locator('[data-action="commit"]').click();
  await expect.poll(() => git(workspace, 'rev-parse', 'HEAD'), { timeout: 90_000 }).not.toBe(initialHead);
  const committed = await git(workspace, 'rev-parse', 'HEAD');
  expect(await git(workspace, 'log', '-1', '--format=%s')).toBe(subject);
  expect(await git(workspace, 'status', '--porcelain')).toBe('');
  expect(await calls()).toBe(beforeCalls + 1);
  expect(await keys()).toEqual(originalKeys);
  await expect(dialog).toHaveCount(0);
  checkpoint('actual-git-ui-generated-subject-and-committed-only-owned-repository');
  const records: CommitState[] = await page.evaluate(value =>
    (window as any).desktopApp.git.listCommitMessages({ target: value }), target);
  expect(records).toHaveLength(1);
  const requestId = records[0].requestId;
  const listOriginal = () => page.evaluate(value =>
    (window as any).desktopApp.git.listCommitMessages({ target: value }), target);
  const readOriginal = (): Promise<CommitState> => page.evaluate(value =>
    (window as any).desktopApp.git.readCommitMessage(value), { target, requestId });
  const original = await readOriginal();
  expect(original).toMatchObject({ requestId, status: 'generated', message: subject, archived: true,
    credentialCleanupState: null }); // The shared session Key must remain active.
  proof.original = { requestId, status: original.status, archived: original.archived,
    credentialCleanupState: original.credentialCleanupState };
  await writeFile(join(workspace, 'notes.txt'), 'later changes remain uncommitted during all original queries\n');
  const queryCalls = await calls();
  const queryOriginal = async (stage: string) => {
    expect(await listOriginal()).toHaveLength(1);
    expect(await readOriginal()).toMatchObject(original);
    dialog = await openDialog();
    await expect(dialog.getByRole('button', { name: '查询原结果', exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: '查询原结果', exact: true }).click();
    await expect(dialog).toContainText(subject);
    await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
    await dialog.getByRole('button', { name: '填入提交信息', exact: true }).click();
    await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue(subject);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(await git(workspace, 'rev-parse', 'HEAD')).toBe(committed);
    expect(await git(workspace, 'diff', '--cached', '--name-only')).toBe('');
    expect(await git(workspace, 'diff', '--name-only')).toBe('notes.txt');
    expect(await calls()).toBe(queryCalls);
    expect(await keys()).toEqual(originalKeys);
    (proof.originalQueryStages ??= []).push(stage);
    checkpoint('git-original-query-zero-model-and-git-effects-' + stage);
  };
  await queryOriginal('live');
  await page.reload();
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  // The account shell precedes conversation restoration; a changing target correctly closes the dialog.
  await expect(page.getByText(subject, { exact: true })).toHaveCount(1, { timeout: 30_000 });
  await queryOriginal('renderer-reload');
  page = await restart();
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  // Active selection uses sessionStorage; a cold Main restart requires opening the persisted chat.
  await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  await expect(page.getByText(subject, { exact: true })).toHaveCount(1, { timeout: 30_000 });
  await queryOriginal('cold-main-restart');
  await page.locator('[data-slot="model-selector-trigger"]').last().click();
  await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  const replyCount = await page.getByText(subject, { exact: true }).count();
  const chatCalls = await calls();
  await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await expect(page.getByText(subject, { exact: true })).toHaveCount(replyCount + 1, { timeout: 90_000 });
  expect(await calls()).toBe(chatCalls + 1);
  expect(await keys()).toEqual(originalKeys);
  expect(await git(workspace, 'rev-parse', 'HEAD')).toBe(committed);
  expect(await git(workspace, 'diff', '--cached', '--name-only')).toBe('');
  for (const table of ['enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
    'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'])
    expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  proof.accepted = true;
  proof.syntheticGitCalls = 1;
  proof.syntheticChatAfterRestartCalls = 1;
  proof.originalSessionKeyAndBothDeadlinesPreserved = true;
  proof.legacyExecutionWrites = 0;
  proof.currency = 'UNVERIFIED';
  proof.formalAcceptance = false;
  checkpoint('git-archive-and-queries-preserve-shared-key-for-actual-chat-after-restart');
}
