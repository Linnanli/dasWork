import { expect, type Page } from '@playwright/test';
import { readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import type { NativeSessionDeployment } from './native-session.js';

type Diagnostic = {
  terminalEvents: { status: string }[];
  protocolEvents: { direction: string; method: string }[];
  commandEvents: { method: string; status: string | null; exitCode: number | null }[];
};

/** Actual native command and approval UI, with file effects confined to the owned workspace. */
export async function verifyNativeCommandTools({
  page: initialPage, workspace: sourceWorkspace, deployment, restart, checkpoint, diagnostics, proof
}: {
  page: Page;
  workspace: string;
  deployment: NativeSessionDeployment;
  restart(): Promise<Page>;
  checkpoint(name: string): void;
  diagnostics(): Diagnostic[];
  proof: Record<string, any>;
}) {
  let page = initialPage;
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 30_000 });
  const workspace = await realpath(sourceWorkspace);
  const approved = join(workspace, 'native-command-approved.txt');
  const denied = join(workspace, 'native-command-denied.txt');
  const file = async (path: string) => {
    try { return await readFile(path, 'utf8'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  };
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
  const commands = () => diagnostics().flatMap(value => value.commandEvents);
  const approvals = () => commands().filter(event => event.method === 'item/commandExecution/requestApproval').length;
  const turns = () => diagnostics().flatMap(value => value.protocolEvents).filter(event =>
    event.direction === 'inbound' && event.method === 'turn/started').length;
  const beforeApprovals = approvals();
  const beforeTurns = turns();
  const panel = () => page.locator('[data-slot="server-request-panel"]');
  const input = () => page.locator('.aui-lexical-input[contenteditable="true"]').last();
  const send = async (text: string) => {
    await input().fill(text);
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
  };
  const unchanged = async () => {
    expect(await keys()).toEqual(originalKeys);
    expect((await conversations()).map(value => value.threadId)).toEqual([threadId]);
  };
  const noEffects = async () => {
    expect(await file(approved)).toBeNull();
    expect(await file(denied)).toBeNull();
    await unchanged();
  };
  const allowId = await deployment.armNativeCommandTool('allow', workspace);
  await send('Request one native command in this isolated workspace and wait for my explicit approval.');
  await expect(panel()).toContainText('是否允许执行以下命令？', { timeout: 60_000 });
  await expect.poll(() => deployment.nativeCommandObservation(allowId, 'selected')).not.toBeNull();
  const selected = await deployment.nativeCommandObservation(allowId, 'selected');
  expect(selected).toMatchObject({ id: allowId, mode: 'allow', phase: 'ISSUED' });
  expect(selected.toolName).toMatch(/(?:^|__)(?:shell_command|exec_command)$/);
  await expect.poll(approvals).toBe(beforeApprovals + 1);
  expect(turns()).toBe(beforeTurns + 1);
  expect(await calls()).toBe(baselineCalls + 1);
  await noEffects();
  proof.approvedCall = selected;
  checkpoint('actual-native-command-awaits-user-approval-without-file-effect-or-key-change');
  await page.reload();
  await expect(panel()).toContainText('是否允许执行以下命令？', { timeout: 30_000 });
  expect(approvals()).toBe(beforeApprovals + 1);
  expect(turns()).toBe(beforeTurns + 1);
  expect(await calls()).toBe(baselineCalls + 1);
  await noEffects();
  checkpoint('renderer-reload-restores-one-pending-approval-without-command-or-model-replay');
  await panel().getByRole('button', { name: '允许一次', exact: true }).click();
  await expect(page.getByText('native-command-result-ok', { exact: true })).toHaveCount(1, { timeout: 90_000 });
  await expect(panel()).toBeHidden();
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  expect(await file(approved)).toBe('NATIVE_TOOL_EXECUTED\n');
  expect(await file(denied)).toBeNull();
  const observed = await deployment.nativeCommandObservation(allowId, 'result');
  expect(observed).toEqual({ id: allowId, toolResultCount: 1, markerPresent: true, cwdMatches: true });
  await expect.poll(() => commands().some(event => event.method === 'item/completed' &&
    event.status === 'completed' && event.exitCode === 0)).toBe(true);
  expect(await calls()).toBe(baselineCalls + 2);
  expect(turns()).toBe(beforeTurns + 1);
  await unchanged();
  proof.approvedResult = observed;
  checkpoint('actual-approved-native-command-executes-once-and-result-reaches-litellm-continuation');

  const denyId = await deployment.armNativeCommandTool('deny', workspace);
  await send('Request the second isolated native command; I will refuse it and stop this turn.');
  await expect(panel()).toContainText('是否允许执行以下命令？', { timeout: 60_000 });
  await expect.poll(() => deployment.nativeCommandObservation(denyId, 'selected')).not.toBeNull();
  proof.deniedCall = await deployment.nativeCommandObservation(denyId, 'selected');
  await expect.poll(approvals).toBe(beforeApprovals + 2);
  expect(await calls()).toBe(baselineCalls + 3);
  expect(await file(denied)).toBeNull();
  await panel().getByRole('button', { name: '拒绝并停止', exact: true }).click();
  await expect(panel()).toBeHidden();
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  await expect.poll(() => diagnostics().flatMap(value => value.terminalEvents).at(-1)?.status,
    { timeout: 20_000 }).toBe('interrupted');
  expect(await file(approved)).toBe('NATIVE_TOOL_EXECUTED\n');
  expect(await file(denied)).toBeNull();
  expect(await deployment.nativeCommandObservation(denyId, 'result')).toBeNull();
  expect(await calls()).toBe(baselineCalls + 3);
  await unchanged();
  checkpoint('actual-native-command-refusal-stops-turn-without-execution-tool-result-or-extra-model-call');

  const inspect = async (stage: string) => {
    await expect(page.getByText('native-command-result-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
    await expect(panel()).toBeHidden();
    expect(await file(approved)).toBe('NATIVE_TOOL_EXECUTED\n');
    expect(await file(denied)).toBeNull();
    expect(await calls()).toBe(baselineCalls + 3);
    const history = await page.evaluate(async id => {
      const value = await (window as any).desktopApp.conversations.openConversation({ conversationId: id });
      return { threadId: value.threadId, cwd: value.cwd };
    }, threadId);
    expect(history).toEqual({ threadId, cwd: workspace });
    await unchanged();
    (proof.readStages ??= []).push(stage);
    checkpoint('native-command-history-and-file-effects-preserved-with-zero-replay-' + stage);
  };
  await page.reload();
  await inspect('renderer-reload');
  page = await restart();
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  await inspect('cold-main-restart');
  await page.locator('[data-slot="model-selector-trigger"]').last().click();
  await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  await send('Explicit ordinary continuation after command approval, refusal and cold restart.');
  await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(2, { timeout: 90_000 });
  expect(await calls()).toBe(baselineCalls + 4);
  expect(await file(approved)).toBe('NATIVE_TOOL_EXECUTED\n');
  expect(await file(denied)).toBeNull();
  await unchanged();
  for (const table of ['enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
    'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'])
    expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  proof.accepted = true;
  proof.actualSyntheticModelCallIncrement = 4;
  proof.approvedExecutionCount = 1;
  proof.deniedExecutionCount = 0;
  proof.originalSessionKeyAndBothDeadlinesPreserved = true;
  proof.originalNativeThreadAndWorkspacePreserved = true;
  proof.legacyExecutionWrites = 0;
  proof.formalAcceptance = false;
  checkpoint('ordinary-chat-after-native-command-and-restart-keeps-original-key-and-zero-legacy-writes');
}
