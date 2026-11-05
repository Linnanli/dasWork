import { expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import type { NativeSessionDeployment } from './native-session.js';

type Diagnostic = {
  hostApprovalRequests: number;
  hostToolEvents: { method: string; threadId: string | null; namespace: string | null; tool: string | null; success: boolean | null }[];
  hostThreadEvents: { method: string; hasDynamicTools: boolean; nativeHostToolNames: string[] }[];
};

/** Invoke the existing Main registry through an actual app-server dynamic tool request. */
export async function verifyNativeHostTools({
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
  expect(workspace).toMatch(/^\/[A-Za-z0-9/_.-]+\/workspace$/);
  const actionFile = join(workspace, 'host-terminal-action.txt');
  const marker = 'HOST_TOOL_VISIBLE_' + randomUUID().replaceAll('-', '');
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
  const events = () => diagnostics().flatMap(value => value.hostToolEvents);
  const requests = () => events().filter(event => event.method === 'item/tool/call');
  const threadEvents = () => diagnostics().flatMap(value => value.hostThreadEvents);
  const approvals = () => diagnostics().reduce((sum, value) => sum + value.hostApprovalRequests, 0);
  const originalApprovals = approvals();
  expect(requests()).toHaveLength(0);
  expect(threadEvents().filter(event => event.method === 'thread/start')).toHaveLength(1);
  expect(threadEvents().find(event => event.method === 'thread/start')?.nativeHostToolNames)
    .toContain('read_thread_terminal');
  const unchanged = async () => {
    expect(await keys()).toEqual(originalKeys);
    expect((await conversations()).map(value => value.threadId)).toEqual([threadId]);
    expect(await readFile(actionFile, 'utf8')).toBe('HOST_TERMINAL_ACTION\n');
    expect(approvals()).toBe(originalApprovals);
    await expect(page.locator('[data-slot="server-request-panel"]')).toBeHidden();
  };
  const send = async (text: string) => {
    await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill(text);
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
  };
  // Use the same target chosen by the normal workspace UI, rather than supplying
  // a conversation identity from the sidebar list in test setup.
  const openTerminalButton = page.getByRole('button', { name: '打开底部工作区', exact: true });
  await openTerminalButton.focus();
  await openTerminalButton.press('Enter');
  const terminals = () => page.evaluate(async () =>
    (await (window as any).desktopApp.workspace.terminal.list({ version: 2 })).sessions);
  await expect.poll(async () => (await terminals()).length, { timeout: 20_000 }).toBe(1);
  const terminal = (await terminals())[0];
  const sessionId = terminal.sessionId;
  // Sidebar origin metadata is transient. The normal UI's terminal snapshot
  // exposes Main's canonical identity after resolving its native thread target.
  const clientConversationId = terminal.conversationId;
  expect(clientConversationId).toBeTruthy();
  expect(clientConversationId).not.toBe(threadId);
  expect(sessionId).toMatch(/^[a-f0-9-]{36}$/);
  expect(terminal).toMatchObject({ sessionId, conversationId: clientConversationId, threadId, cwd: workspace, hostId: 'local', backendKind: 'local-pty' });
  for (const conversationId of [clientConversationId, threadId]) {
    const matches = await page.evaluate(async target =>
      (await (window as any).desktopApp.workspace.terminal.list({ version: 2, target })).sessions,
    { conversationId, threadId });
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ sessionId, conversationId: clientConversationId, threadId });
  }
  proof.normalTerminalUi = { openedByWorkspaceButton: true, activation: 'keyboard',
    nativeThreadMatches: terminal.threadId === threadId,
    canonicalClientIdentityDistinctFromNativeThread: clientConversationId !== threadId,
    bothAliasesSelectSameSession: true,
    conversationIdentityMatchesNativeThread: terminal.conversationId === threadId,
    localBackend: terminal.backendKind === 'local-pty', cwdMatches: terminal.cwd === workspace };
  const terminalSnapshot = () => page.evaluate(async id =>
    (window as any).desktopApp.workspace.terminal.snapshot({ version: 2, sessionId: id }), sessionId);
  try {
    const command = `printf '\\033[31m${marker}\\033[0m\\n'\nprintf 'HOST_TERMINAL_ACTION\\n' >> '${actionFile}'`;
    await page.evaluate(async ({ id, command }) =>
      (window as any).desktopApp.workspace.terminal.runAction({ version: 2, sessionId: id, command }),
    { id: sessionId, command });
    await expect.poll(async () => (await terminalSnapshot()).session.status, { timeout: 20_000 }).toBe('exited');
    const snapshot = await terminalSnapshot();
    expect(snapshot.session.exitCode).toBe(0);
    expect(snapshot.output).toContain(marker);
    expect(snapshot.output).toContain('\u001b[31m');
    await unchanged();
    checkpoint('actual-owned-terminal-action-completes-once-before-model-host-tool-request');
    const id = await deployment.armNativeHostTool('attached', { workspace, sessionId, marker });
    await send('Use the existing read_thread_terminal host tool to read this task terminal.');
    await expect(page.getByText('native-host-result-ok', { exact: true })).toHaveCount(1, { timeout: 90_000 });
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
    const selected = await deployment.nativeHostObservation(id, 'selected');
    expect(selected).toMatchObject({ id, mode: 'attached', toolName: 'daswork_app__read_thread_terminal', phase: 'ISSUED' });
    const result = await deployment.nativeHostObservation(id, 'result');
    proof.attachedCall = selected;
    proof.attachedResult = result;
    proof.originalKeysPreservedAfterAttachedRead = (JSON.stringify(await keys()) === JSON.stringify(originalKeys));
    proof.actionExecutedOnceAfterAttachedRead = (await readFile(actionFile, 'utf8')) === 'HOST_TERMINAL_ACTION\n';
    expect(result).toEqual({ id, toolResultCount: 1, schemaValid: true, terminalAttached: true,
      sessionMatches: true, cwdMatches: true, markerPresent: true, ansiControlAbsent: true,
      terminalStatus: 'exited', exitCode: 0, detachedHasNoExtraFields: false });
    await expect.poll(() => requests().length).toBe(1);
    expect(requests()[0]).toMatchObject({ threadId, namespace: 'daswork_app', tool: 'read_thread_terminal' });
    expect(events().some(event => event.method === 'item/completed' && event.success === true)).toBe(true);
    expect(await calls()).toBe(baselineCalls + 2);
    await unchanged();
    checkpoint('actual-native-dynamic-tool-reads-current-terminal-with-sanitized-result-and-no-approval');
    await page.reload();
    await expect(page.getByText('native-host-result-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
    expect(requests()).toHaveLength(1);
    expect(await calls()).toBe(baselineCalls + 2);
    await unchanged();
    checkpoint('renderer-reload-reads-completed-host-tool-without-replay-or-terminal-action');
  } finally {
    await page.evaluate(async id =>
      (window as any).desktopApp.workspace.terminal.close({ version: 2, sessionId: id }), sessionId);
  }
  page = await restart();
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  await expect(page.getByText('native-host-result-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  expect(requests()).toHaveLength(1);
  expect(await calls()).toBe(baselineCalls + 2);
  const terminalList = await page.evaluate(async id =>
    (window as any).desktopApp.workspace.terminal.list({ version: 2, target: { conversationId: id, threadId: id } }), threadId);
  expect(terminalList.sessions).toHaveLength(0);
  await unchanged();
  checkpoint('cold-main-restart-preserves-host-tool-history-without-replay-and-no-live-old-terminal');
  await page.locator('[data-slot="model-selector-trigger"]').last().click();
  await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  const detachedId = await deployment.armNativeHostTool('detached', { workspace, sessionId, marker });
  await send('Read the current task terminal again after restart; do not create a new terminal.');
  await expect(page.getByText('native-host-result-ok', { exact: true })).toHaveCount(2, { timeout: 90_000 });
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  const detached = await deployment.nativeHostObservation(detachedId, 'result');
  expect(detached).toEqual({ id: detachedId, toolResultCount: 1, schemaValid: true, terminalAttached: false,
    sessionMatches: false, cwdMatches: false, markerPresent: false, ansiControlAbsent: true,
    terminalStatus: null, exitCode: null, detachedHasNoExtraFields: true });
  expect(requests()).toHaveLength(2);
  expect(requests().every(event => event.threadId === threadId && event.namespace === 'daswork_app' && event.tool === 'read_thread_terminal')).toBe(true);
  expect(threadEvents().filter(event => event.method === 'thread/start')).toHaveLength(1);
  const resumes = threadEvents().filter(event => event.method === 'thread/resume');
  expect(resumes.length).toBeGreaterThan(0);
  expect(resumes.every(event => !event.hasDynamicTools)).toBe(true);
  expect(await calls()).toBe(baselineCalls + 4);
  await unchanged();
  proof.detachedResult = detached;
  checkpoint('resumed-thread-host-tool-reports-no-terminal-without-republishing-snapshot-or-borrowing-old-output');
  await send('Explicit ordinary continuation after native host tools: reply with session-chain-ok.');
  await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(2, { timeout: 90_000 });
  expect(await calls()).toBe(baselineCalls + 5);
  expect(requests()).toHaveLength(2);
  await unchanged();
  for (const table of ['enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
    'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'])
    expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  proof.accepted = true;
  proof.actualSyntheticModelCallIncrement = 5;
  proof.nativeHostToolRequests = 2;
  proof.terminalActionExecutionCount = 1;
  proof.noDynamicToolApproval = true;
  proof.originalSnapshotNotRepublishedOnResume = true;
  proof.originalSessionKeyAndBothDeadlinesPreserved = true;
  proof.originalNativeThreadAndWorkspacePreserved = true;
  proof.legacyExecutionWrites = 0;
  proof.formalAcceptance = false;
  checkpoint('ordinary-chat-after-host-tool-and-restart-keeps-original-key-and-zero-legacy-writes');
}
