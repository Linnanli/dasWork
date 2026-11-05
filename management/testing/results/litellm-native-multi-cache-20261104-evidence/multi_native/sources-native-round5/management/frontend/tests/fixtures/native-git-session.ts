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
  proof.oneShot = true;
  await writeFile(join(workspace, 'notes.txt'), 'later changes remain uncommitted after one-shot generation\n');
  const queryCalls = await calls();
  const reopen = async (stage: string) => {
    dialog = await openDialog();
    await expect(dialog.getByRole('button', { name: '查询原结果', exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: '填入提交信息', exact: true })).toHaveCount(0);
    await expect(dialog.getByLabel('提交信息', { exact: true })).toHaveValue('');
    expect(await page.evaluate(() => 'readCommitMessage' in (window as any).desktopApp.git ||
      'listCommitMessages' in (window as any).desktopApp.git)).toBe(false);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(await git(workspace, 'rev-parse', 'HEAD')).toBe(committed);
    expect(await git(workspace, 'diff', '--cached', '--name-only')).toBe('');
    expect(await calls()).toBe(queryCalls);
    expect(await keys()).toEqual(originalKeys);
    (proof.reopenStages ??= []).push(stage);
    checkpoint('git-reopen-zero-model-and-git-effects-' + stage);
  };
  // Exercise native denial on the same actual Desktop path; never replace or extend the login Key.
  const nativeKeys: Array<{token: string; models: string[]; max_budget: number | null}> = JSON.parse(
    await deployment.nativeSql(`select coalesce(json_agg(x),'[]'::json) from (select token,models,max_budget from "LiteLLM_VerificationToken") x`));
  expect(nativeKeys).toHaveLength(1);
  const nativeKey = nativeKeys[0];
  const updateNativeKey = async (patch: Record<string, unknown>) => {
    const script = [
      'import json,os,re,ssl,sys,urllib.request',
      'data=json.load(sys.stdin)',
      'assert re.fullmatch("[a-f0-9]{64}",data["key"])',
      'context=ssl.create_default_context(cafile="/test-native/ca.crt")',
      'request=urllib.request.Request("https://localhost:4000/key/update",data=json.dumps(data).encode(),headers={"Content-Type":"application/json","Authorization":"Bearer "+os.environ["LITELLM_MASTER_KEY"]})',
      'with urllib.request.urlopen(request,context=context,timeout=10) as response: print(response.status)'
    ].join('\n');
    expect((await deployment.compose(['exec', '-T', 'native-management', 'python', '-c', script],
      JSON.stringify({ key: nativeKey.token, ...patch }))).trim()).toBe('200');
  };
  for (const [kind, patch] of [
    ['model-permission', { models: ['git-fixture-unavailable-model'] }],
    ['native-budget', { max_budget: 0 }]
  ] as const) {
    try {
      await updateNativeKey(patch);
      dialog = await openDialog();
      await dialog.locator('[data-action="commit"]').click();
      await expect(dialog.getByRole('alert')).toBeVisible({ timeout: 45_000 });
      await expect(dialog.getByLabel('提交信息', { exact: true })).toBeEnabled();
      await page.keyboard.press('Escape');
      expect(await calls()).toBe(queryCalls);
      expect(await git(workspace, 'rev-parse', 'HEAD')).toBe(committed);
      expect(await git(workspace, 'diff', '--cached', '--name-only')).toBe('');
      checkpoint('git-native-' + kind + '-denies-zero-upstream-and-no-commit');
    } finally {
      await updateNativeKey({ models: nativeKey.models, max_budget: nativeKey.max_budget });
    }
  }
  await reopen('live');
  await page.reload();
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
  await expect(page.getByText(subject, { exact: true })).toHaveCount(1, { timeout: 30_000 });
  await reopen('renderer-reload');
  page = await restart();
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  await expect(page.getByText(subject, { exact: true })).toHaveCount(1, { timeout: 30_000 });
  await reopen('cold-main-restart');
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
  checkpoint('git-original-key-chat-after-cold-main-restart');
  // Inject invalidity only into the owned session's revocation state, after all Key/deadline comparisons.
  // Original expiry is immutable. Main/Java still perform their actual session admission check.
  const sessions: Array<{ref: string}> = JSON.parse(originalKeys.business);
  expect(sessions).toHaveLength(1);
  expect(sessions[0].ref).toMatch(/^[a-f0-9-]{36}$/);
  dialog = await openDialog();
  const beforeExpiryCalls = await calls();
  await deployment.sql("update enterprise_ai_desktop_session set revoked_at=clock_timestamp() where ref='" + sessions[0].ref + "'");
  await dialog.locator('[data-action="commit"]').click();
  await expect.poll(async () => (await dialog.getByRole('alert').count()) > 0 ||
    !(await page.getByRole('button', { name: '账户', exact: true }).isVisible()), { timeout: 45_000 }).toBe(true);
  expect(await calls()).toBe(beforeExpiryCalls);
  expect(await git(workspace, 'rev-parse', 'HEAD')).toBe(committed);
  expect(await git(workspace, 'diff', '--cached', '--name-only')).toBe('');
  proof.businessSessionInvalidity = { ownedRevocationStateInjected: true, originalExpiryUnchanged: true, newModelCalls: 0, gitWrites: 0 };
  checkpoint('git-revoked-business-session-denies-without-model-or-git-writes');
  proof.accepted = true;
  proof.syntheticGitCalls = 1;
  proof.syntheticChatAfterRestartCalls = 1;
  proof.originalSessionKeyAndBothDeadlinesPreserved = true;
  proof.legacyExecutionWrites = 0;
  proof.currency = 'UNVERIFIED';
  proof.formalAcceptance = false;
  checkpoint('git-one-shot-preserves-shared-key-for-actual-chat-after-restart');
}
