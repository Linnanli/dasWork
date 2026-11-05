import { expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { NativeSessionDeployment } from './native-session.js';

type Diagnostic = { mcpToolEvents: { method: string; server: string | null; tool: string | null; status: string | null }[] };
type McpEvent = { pid: number; kind: string; tool?: string; marker?: string };
async function events(root: string): Promise<McpEvent[]> {
  return readFile(join(root, 'mcp-events.jsonl'), 'utf8').then(raw => raw.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)))
    .catch(error => { if (error.code === 'ENOENT') return []; throw error; });
}

/** Configure only this isolated account through the actual Main/preload MCP management API. */
export async function prepareNativeMcpTools(page: Page, root: string) {
  await writeFile(join(root, 'mcp-owned-mode'), '1\n', { mode: 0o600 });
  const result = await page.evaluate(async input => (window as any).desktopApp.plugins.upsertMcpServer({
    version: 1, cwd: input.cwd, displayName: 'owned_mcp',
    server: { transport: 'stdio', command: input.command, args: input.args }
  }), { cwd: join(root, 'workspace'), command: process.execPath,
    args: [fileURLToPath(new URL('./native-mcp-stdio.mjs', import.meta.url)), root] });
  expect(result.status).toBe('applied');
  expect(result.changedItemId).toBe('owned_mcp');
  return { configuredThroughPreloadAndMain: true, serverId: 'owned_mcp', configMutationStatus: result.status };
}

export async function verifyNativeMcpTools({ page: initialPage, root, deployment, restart, checkpoint, diagnostics, proof }: {
  page: Page; root: string; deployment: NativeSessionDeployment; restart(): Promise<Page>;
  checkpoint(name: string): void; diagnostics(): Diagnostic[]; proof: Record<string, any>;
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
  await expect.poll(conversations).toHaveLength(1);
  const originalThread = (await conversations())[0].threadId!;
  const originalKeys = await keys();
  const baseline = await calls();
  const executions = async () => (await events(root)).filter(event => event.kind === 'CALLED');
  await expect.poll(async () => (await events(root)).some(event => event.kind === 'LISTED')).toBe(true);
  const unchanged = async () => {
    expect(await keys()).toEqual(originalKeys);
    expect((await conversations()).map(value => value.threadId)).toEqual([originalThread]);
  };
  const send = async (text: string) => {
    await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill(text);
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
  };
  const arm = async (mode: 'echo' | 'error') => {
    const id = randomUUID(), marker = randomUUID().replaceAll('-', '');
    const faults = join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'session-faults');
    await writeFile(join(faults, 'native-mcp-arm.json'), JSON.stringify({ id, mode, marker }), { mode: 0o600 });
    return { id, marker, result: async () => readFile(join(faults, id + '.native-mcp-result.json'), 'utf8')
      .then(raw => JSON.parse(raw)).catch(error => { if (error.code === 'ENOENT') return null; throw error; }) };
  };
  const echo = await arm('echo');
  await send('Use the registered read-only MCP echo tool once.');
  await expect(page.getByText('native-mcp-echo-result-ok', { exact: true })).toHaveCount(1, { timeout: 90_000 });
  expect(await echo.result()).toMatchObject({ id: echo.id, mode: 'echo', toolResultCount: 1, expectedMarkerSeen: true });
  expect(await executions()).toMatchObject([{ tool: 'echo_marker', marker: echo.marker }]);
  expect(await calls()).toBe(baseline + 2);
  await unchanged();
  checkpoint('actual-manual-mcp-main-config-and-read-only-stdio-tool-complete-on-original-key');

  await page.reload();
  await expect(page.getByText('native-mcp-echo-result-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  expect(await executions()).toHaveLength(1);
  expect(await calls()).toBe(baseline + 2);
  await unchanged();
  checkpoint('renderer-reload-keeps-mcp-result-with-zero-tool-or-inference-replay');
  page = await restart();
  await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  await expect(page.getByText('native-mcp-echo-result-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  expect(await executions()).toHaveLength(1);
  expect(await calls()).toBe(baseline + 2);
  await unchanged();
  checkpoint('cold-main-mcp-history-read-retains-thread-and-key-with-zero-replay');

  await page.locator('[data-slot="model-selector-trigger"]').last().click();
  await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  const failure = await arm('error');
  await send('Call the read-only MCP controlled-error tool once and report the observed error.');
  await expect(page.getByText('native-mcp-error-result-ok', { exact: true })).toHaveCount(1, { timeout: 90_000 });
  expect(await failure.result()).toMatchObject({ id: failure.id, mode: 'error', toolResultCount: 1, expectedMarkerSeen: true });
  expect(await executions()).toMatchObject([{ tool: 'echo_marker', marker: echo.marker }, { tool: 'fail_marker', marker: failure.marker }]);
  expect(await calls()).toBe(baseline + 4);
  const completed = diagnostics().flatMap(value => value.mcpToolEvents).filter(event => event.method === 'item/completed');
  expect(completed.filter(event => event.server === 'owned_mcp' && event.tool === 'echo_marker')).toHaveLength(1);
  expect(completed.filter(event => event.server === 'owned_mcp' && event.tool === 'fail_marker')).toHaveLength(1);
  await unchanged();
  checkpoint('actual-mcp-controlled-tool-error-is-returned-through-native-continuation-without-key-change');

  await writeFile(join(root, 'mcp-unavailable'), '1\n', { mode: 0o600 });
  const pids = [...new Set((await events(root)).map(event => event.pid))];
  for (const pid of pids) {
    const command = await promisify(execFile)('ps', ['-p', String(pid), '-o', 'command='])
      .then(result => result.stdout).catch(error => { if (error.code === 1) return ''; throw error; });
    if (!command) continue;
    expect(command).toContain(fileURLToPath(new URL('./native-mcp-stdio.mjs', import.meta.url)));
    expect(command).toContain(root);
    try { process.kill(pid, 'SIGTERM'); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error; }
  }
  await send('Explicit ordinary continuation while the optional MCP server is unavailable: reply with session-chain-ok.');
  await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(2, { timeout: 90_000 });
  expect(await executions()).toHaveLength(2);
  expect(await calls()).toBe(baseline + 5);
  await unchanged();
  checkpoint('unavailable-optional-mcp-keeps-original-thread-ordinary-chat-available');
  await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
  await page.locator('[data-slot="model-selector-trigger"]').last().click();
  await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  await send('New ordinary conversation with the optional MCP server unavailable: reply with session-chain-ok.');
  await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 90_000 });
  await expect.poll(conversations).toHaveLength(2);
  expect((await conversations()).map(value => value.threadId)).toContain(originalThread);
  expect(await keys()).toEqual(originalKeys);
  expect(await executions()).toHaveLength(2);
  expect(await calls()).toBe(baseline + 6);
  await expect.poll(async () => (await events(root)).some(event => event.kind === 'UNAVAILABLE')).toBe(true);
  for (const table of ['enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
    'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'])
    expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  Object.assign(proof, { accepted: true, originalSessionKeyAndBothDeadlinesPreserved: true,
    actualSyntheticModelCallIncrement: 6, actualMcpToolExecutions: 2,
    optionalMcpOutageKeepsOriginalAndNewOrdinaryChatsAvailable: true,
    originalThreadHistoryPreserved: true, legacyExecutionWrites: 0, formalAcceptance: false });
  checkpoint('new-ordinary-thread-with-unavailable-mcp-keeps-original-key-and-zero-legacy-writes');
}

export async function collectNativeMcpCleanup(root: string) {
  const observations = await events(root);
  const pids = [...new Set(observations.map(event => event.pid))];
  const living = () => pids.filter(pid => {
    try { process.kill(pid, 0); return true; } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false; throw error;
    }
  });
  await expect.soft.poll(living, { timeout: 10_000 }).toHaveLength(0);
  return { observations, processesRemaining: living(), observedProcessCount: pids.length };
}
