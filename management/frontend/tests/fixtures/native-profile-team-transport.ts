import type { Page } from '@playwright/test';
import { expect } from './enterprise.js';
import { observeExistingSessionAccess, seedExistingGrant } from './existing-model-grants.js';
import type { NativeProfileDeployment } from './native-profile-deployment.js';

export async function verifyNativeTeamTransport({ page, managementPage, deployment, departmentId, modelIds, checkpoint, proof }: {
  page: Page;
  managementPage: Page;
  deployment: NativeProfileDeployment;
  departmentId: string;
  modelIds: [string, string];
  checkpoint(name: string): void;
  proof: Record<string, unknown>;
}) {
  expect(deployment.profileEvidence.productionImagesUsed).toBe(true);
  expect(departmentId).toMatch(/^\d+$/);
  const state = () => observeExistingSessionAccess(deployment, 'DEPARTMENT', departmentId);
  const grant = (allowModelIds: string[]) => seedExistingGrant(deployment, 'DEPARTMENT', departmentId, allowModelIds);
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
  await managementPage.goto('/admin/models?tab=grants&subjectType=DEPARTMENT&subjectId=' + departmentId);
  const refresh = managementPage.getByRole('button', { name: '刷新列表', exact: true });
  await expect(refresh).toBeVisible();
  await expect(managementPage.getByRole('tab', { name: '授权', exact: true })).toHaveCount(0);
  const replies = page.getByText('session-chain-ok', { exact: true });
  const rounds: Record<string, unknown>[] = [];
  proof.rounds = rounds;

  for (const mode of ['TIMEOUT', 'DISCONNECT'] as const) {
    const desired = modelIds.slice(0, 1);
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
    expect((await state())?.teams.writeUnknown).toBe(1);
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

    await grant(modelIds);
    await expect.poll(applied, { timeout: 20_000 }).toEqual([1, 1, 1, 1]);
    expect((await logs()).team.slice(before.team.length)).toEqual([...afterFault,
      { phase: 'request', mode: 'NORMAL' }, { phase: 'response', mode: 'NORMAL', status: 200 }]);
    expect(await identity()).toEqual(original);
    rounds.push({ mode, nativeStatus: 200, writesBeforePolicyChange: 1, newPolicyWrites: 1, upstream: 1,
      memberRetained: true, originalDesktopSessionAndThreadRetained: true });
    checkpoint('team-' + mode.toLowerCase() + '-original-thread-continued-and-new-policy-applied');
  }
  proof.accepted = true;
}
