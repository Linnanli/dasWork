import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expect, type Enterprise } from './enterprise.js';
import type { NativeProfileDeployment } from './native-profile-deployment.js';

type SyncState = {
  batchId: string;
  sessions: number;
  nativeReadbackMatched: number;
  failureCodes: string[];
  teams: { total: number; applied: number; writeUnknown: number };
};

export async function verifyNativeTeamTransport({ page, managementPage, deployment, admin, native, departmentId, modelIds, checkpoint, proof }: {
  page: Page;
  managementPage: Page;
  deployment: NativeProfileDeployment;
  admin: Enterprise;
  native(method: string, path: string, body?: object): Promise<unknown>;
  departmentId: string;
  modelIds: [string, string];
  checkpoint(name: string): void;
  proof: Record<string, unknown>;
}) {
  expect(deployment.profileEvidence.productionImagesUsed).toBe(true);
  expect(departmentId).toMatch(/^\d+$/);
  const subject = 'DEPARTMENT/' + departmentId;
  const grantPath = '/grants/' + subject;
  const syncPath = '/api/enterprise/ai' + grantPath + '/session-sync';
  const state = async (): Promise<SyncState | null> => {
    const response = await fetch(deployment.baseURL + syncPath, {
      headers: { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_SESSION_V1' },
      signal: AbortSignal.timeout(10_000)
    });
    const payload = await response.json();
    if (response.status === 409 && (payload.errorCode ?? payload.code) === 'SESSION_ACCESS_SOURCE_UNAVAILABLE') return null;
    expect(response.status).toBe(200);
    return payload.data;
  };
  const grant = async (allowModelIds: string[]) => {
    const current = await admin.get('/enterprise/ai' + grantPath);
    const selection = { expectedVersion: current.version, allowMode: 'EXPLICIT', allowModelIds, denyModelIds: [] };
    const preview = await admin.post('/enterprise/ai/grants:preview', {
      subjectType: 'DEPARTMENT', subjectId: departmentId, ...selection
    });
    await native('PUT', grantPath, {
      ...selection, commandId: randomUUID(), reason: '隔离 Team 传输故障验收', previewId: preview.previewId
    });
  };
  const logs = async () => {
    const output = await deployment.compose(['logs', '--no-color', 'litellm']);
    return {
      team: [...output.matchAll(/DASWORK_TEST_TEAM_TRANSPORT (\{[^\n]*\})/g)]
        .map(match => JSON.parse(match[1]) as { phase: 'request' | 'response'; mode: string; status?: number }),
      upstream: (output.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length
    };
  };
  const identity = () => Promise.all([
    deployment.sql(`select count(*)::text || ':' || md5(string_agg(
      concat_ws('|', s.ref, s.auth_version, s.expires_at, s.revoked_at, k.native_fingerprint, k.native_expires_at),
      ',' order by s.ref)) from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref`),
    deployment.nativeSql(`select count(*)::text || ':' || md5(string_agg(
      concat_ws('|', token, expires, user_id, team_id, blocked), ',' order by token)) from "LiteLLM_VerificationToken"`)
  ]);
  const threads = (): Promise<string[]> => page.evaluate(async () =>
    (await (window as any).desktopApp.conversations.getConversationList()).conversations
      .map((row: { threadId: string }) => row.threadId));
  const teamId = await deployment.sql(`select team_id from enterprise_ai_native_subject
    where subject_type='DEPARTMENT' and subject_id=${departmentId}`);
  expect(teamId).toMatch(/^[a-zA-Z0-9_-]+$/);
  const routes = async () => (JSON.parse(await deployment.nativeSql(`select to_json(models)
    from "LiteLLM_TeamTable" where team_id='${teamId}'`)) as string[]).sort();
  const memberRetained = () => deployment.nativeSql(`select exists(
    select 1 from "LiteLLM_TeamTable" t join "LiteLLM_VerificationToken" k on k.team_id=t.team_id
    cross join lateral jsonb_array_elements(t.members_with_roles::jsonb) m
    where t.team_id='${teamId}' and m->>'user_id'=k.user_id)`);
  const applied = async () => {
    const view = await state();
    return view && [view.sessions, view.nativeReadbackMatched, view.teams.total, view.teams.applied];
  };
  await expect.poll(applied, { timeout: 20_000 }).toEqual([1, 1, 1, 1]);
  expect(await routes()).toEqual(modelIds.map(id => 'dw-model-' + id).sort());
  expect(await memberRetained()).toBe('t');
  const original = await identity();
  expect(original.every(value => /^1:[a-f0-9]{32}$/.test(value))).toBe(true);
  const originalThreads = await threads();
  expect(originalThreads).toHaveLength(1);
  await managementPage.goto('/admin/models?tab=grants&subjectType=' + subject.replace('/', '&subjectId='));
  const panel = managementPage.locator('.ant-card').filter({
    has: managementPage.getByText('会话 Key 授权同步', { exact: true })
  }).last();
  const refresh = panel.getByRole('button', { name: '刷新会话同步状态', exact: true });
  const reconcile = panel.getByRole('button', { name: '核对并重试会话授权', exact: true });
  const incomplete = panel.getByText('授权同步未完成，请核对重试', { exact: true });
  const replies = page.getByText('session-chain-ok', { exact: true });
  const rounds: Record<string, unknown>[] = [];
  proof.rounds = rounds;

  for (const [mode, desired] of [['TIMEOUT', modelIds.slice(0, 1)], ['DISCONNECT', modelIds]] as const) {
    const previousBatch = (await state())?.batchId;
    const before = await logs();
    await deployment.armTeamTransport(mode);
    await grant(desired);
    await expect.poll(async () => {
      const view = await state();
      return view && view.batchId !== previousBatch && view.failureCodes.includes('NATIVE_RESULT_UNKNOWN')
        ? [view.sessions, view.nativeReadbackMatched, view.teams.applied, view.teams.writeUnknown] : null;
    }, { timeout: 35_000 }).toEqual([1, 0, 0, 1]);
    const afterFault = (await logs()).team.slice(before.team.length);
    expect(afterFault).toEqual([{ phase: 'request', mode }, { phase: 'response', mode, status: 200 }]);
    expect(await routes()).toEqual(desired.map(id => 'dw-model-' + id).sort());
    expect(await memberRetained()).toBe('t');
    await refresh.click();
    await expect(incomplete).toBeVisible();
    expect((await logs()).team.slice(before.team.length)).toEqual(afterFault);
    checkpoint('team-' + mode.toLowerCase() + '-reported-unknown-with-one-write-and-no-refresh-replay');

    const replyCount = await replies.count();
    const upstreamBefore = (await logs()).upstream;
    await page.locator('.aui-lexical-input[contenteditable="true"]').last()
      .fill('Owned Team ' + mode + '. Reply with session-chain-ok.');
    const send = page.getByRole('button', { name: '发送消息', exact: true });
    await expect(send).toBeEnabled();
    await send.click();
    await expect(replies).toHaveCount(replyCount + 1, { timeout: 65_000 });
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
    expect(await threads()).toEqual(originalThreads);
    expect(await identity()).toEqual(original);
    expect((await logs()).upstream - upstreamBefore).toBe(1);
    expect((await logs()).team.slice(before.team.length)).toEqual(afterFault);

    const retryResponse = managementPage.waitForResponse(response => response.url().endsWith(syncPath + ':reconcile')
      && response.request().method() === 'POST');
    await reconcile.click();
    expect((await retryResponse).status()).toBe(200);
    await expect.poll(applied, { timeout: 20_000 }).toEqual([1, 1, 1, 1]);
    await expect(incomplete).toHaveCount(0);
    expect((await logs()).team.slice(before.team.length)).toEqual([...afterFault,
      { phase: 'request', mode: 'NORMAL' }, { phase: 'response', mode: 'NORMAL', status: 200 }]);
    expect(await identity()).toEqual(original);
    rounds.push({ mode, nativeStatus: 200, writesBeforeRetry: 1, explicitRetryWrites: 1, upstream: 1,
      memberRetained: true, originalDesktopSessionAndThreadRetained: true });
    checkpoint('team-' + mode.toLowerCase() + '-original-thread-continued-and-admin-reconciled');
  }
  proof.accepted = true;
}
