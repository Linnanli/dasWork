import { randomUUID } from 'node:crypto';
import { expect, type Page, type TestInfo } from '@playwright/test';
import type { NativeLogView } from '../../src/api/enterprise/nativeLogTypes.js';
import { command, loginPage, type Enterprise } from './enterprise.js';
import type { NativeProfileDeployment } from './native-profile-deployment.js';

type Diagnostics = {
  protocolEvents: { direction: string; method: string; threadId: string | null; turnId: string | null }[];
  terminalEvents: { status: string; threadId?: string | null; turnId?: string | null }[];
}[];
type WriterRow = {
  request_id: string; organization_id: string; native_user: string; team_id: string;
  request_tags: string[]; model_id: string; started_at: string;
  prompt_tokens: string; completion_tokens: string; total_tokens: string;
  litellm_call_id: string | null; spend: string; key_fingerprint: string | null;
};
type RetryDaily = {
  kind: string; subject: string; requests: number; successful: number; failed: number;
  spend: number; input: number; output: number;
};

async function retryDaily(deployment: NativeProfileDeployment, user: string): Promise<RetryDaily[]> {
  const reports = [
    ['organization', 'LiteLLM_DailyOrganizationSpend', 'organization_id'],
    ['team', 'LiteLLM_DailyTeamSpend', 'team_id'],
    ['user', 'LiteLLM_DailyUserSpend', 'user_id'],
    ['tag', 'LiteLLM_DailyTagSpend', 'tag'],
  ].map(([kind, table, subject]) => `select '${kind}' as kind, d.${subject} as subject,
      sum(d.api_requests) as requests, sum(d.successful_requests) as successful,
      sum(d.failed_requests) as failed, sum(d.spend) as spend,
      sum(d.prompt_tokens) as input, sum(d.completion_tokens) as output
    from "${table}" d join owned_key k on d.api_key=k.token group by d.${subject}`);
  return JSON.parse(await deployment.nativeSql(`with owned_key as (
      select token from "LiteLLM_VerificationToken" where user_id='${user}'
    ), reports as (${reports.join(' union all ')})
    select coalesce(json_agg(reports order by kind,subject),'[]'::json) from reports`));
}

/** Actual inference/writer and business tree mutation; no spend inserts or synthetic mapping receipts. */
export async function verifyNativeWriterTreeHistory({
  page, managementPage, testInfo, deployment, admin, native, employeeId, departmentId, modelId,
  originalParentId, destinationParentId, diagnostics, onGate, checkpoint, proof
}: {
  page: Page; managementPage: Page; testInfo: TestInfo; deployment: NativeProfileDeployment; admin: Enterprise;
  native(method: string, path: string, body?: object): Promise<unknown>;
  employeeId: string; departmentId: string; modelId: string; originalParentId: string; destinationParentId: string;
  diagnostics(): Diagnostics; onGate(id: string | undefined): void; checkpoint(value: string): void; proof: Record<string, any>;
}) {
  Object.assign(proof, { accepted: false, formalAcceptance: false, paidSupplierCalls: 0, spendRowsInsertedByTest: 0,
    completePersonnelAggregationClaimed: false, completeness: 'UNCONFIRMED', currencyEvidence: 'UNVERIFIED', reads: [] });
  expect(deployment.profileEvidence.productionImagesUsed).toBe(true);
  const cleanRoom = Boolean(deployment.profileEvidence.cleanRoom);
  for (const id of [employeeId, departmentId, modelId, originalParentId, destinationParentId]) expect(id).toMatch(/^[1-9][0-9]*$/);
  const mappings: Record<string, { native_id: string; team_id: string }> = Object.fromEntries(JSON.parse(await deployment.sql(
    `select json_agg(x) from (select subject_id::text,native_id,team_id from enterprise_ai_native_subject
      where subject_type='DEPARTMENT') x`)).map((row: { subject_id: string; native_id: string; team_id: string }) => [row.subject_id, row]));
  const user = await deployment.sql(`select native_id from enterprise_ai_native_subject where subject_type='USER' and subject_id=${employeeId}`);
  expect(user).toMatch(/^[A-Za-z0-9_-]+$/);
  const rows = async (): Promise<WriterRow[]> => JSON.parse(await deployment.nativeSql(`select coalesce(json_agg(x order by x.request_id),'[]'::json) from
    (select request_id,organization_id,"user" as native_user,team_id,request_tags,model_id,"startTime"::text as started_at,
      prompt_tokens::text,completion_tokens::text,total_tokens::text,litellm_call_id,spend::text,
      md5(api_key) as key_fingerprint from "LiteLLM_SpendLogs" where "user"='${user}') x`));
  const key = async () => {
    const keys = JSON.parse(await deployment.nativeSql(`select json_agg(x) from (select md5(token) as secret_fingerprint,
      key_alias,expires::text,user_id,organization_id,team_id,models,blocked,metadata->'tags' as tags,
      metadata->>'dw_session_ref' as session_ref from "LiteLLM_VerificationToken" where user_id='${user}') x`));
    expect(keys).toHaveLength(1);
    return keys[0];
  };
  const java = () => deployment.sql(`select json_agg(x order by x.ref)::text from (select s.ref,s.auth_version,s.issued_at,
    s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at from enterprise_ai_desktop_session s
    join enterprise_ai_session_key k on k.session_ref=s.ref where s.actor_id=${employeeId}) x`);
  const protocol = () => diagnostics().flatMap(value => value.protocolEvents);
  const terminals = () => diagnostics().flatMap(value => value.terminalEvents);
  const threadId = protocol().find(event => event.direction === 'inbound' && event.method === 'turn/started')?.threadId;
  expect(threadId).toMatch(/^[a-f0-9-]{36}$/);
  const calls = async () => ((await deployment.compose(['logs', '--no-color', 'litellm'])).match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  const databaseSpendCount = () => deployment.nativeSql('select count(*) from "LiteLLM_SpendLogs"');
  const submit = async (prompt: string, hold = false) => {
    const beforeProtocol = protocol().length;
    const answers = await page.getByText('session-chain-ok', { exact: true }).count();
    const upstream = await calls();
    const observations = deployment.budgetInferenceObservations()?.length ?? 0;
    const gate = hold ? await deployment.armInferenceGate() : undefined;
    if (gate) onGate(gate);
    await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill(prompt);
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
    let turnId: string | null | undefined;
    await expect.poll(() => {
      turnId = protocol().slice(beforeProtocol).find(event => event.direction === 'inbound' && event.method === 'turn/started' && event.threadId === threadId)?.turnId;
      return turnId;
    }, { timeout: 30_000 }).toMatch(/^[a-f0-9-]{36}$/);
    if (gate) await expect.poll(() => deployment.gateArrived(gate), { timeout: 20_000 }).toBe(true);
    return { gate, turnId: turnId!, answers, upstream, observations };
  };
  const complete = async ({ gate, turnId, answers, upstream, observations }: Awaited<ReturnType<typeof submit>>) => {
    if (gate) {
      expect(deployment.retainedInferenceObservation(gate)).toBeUndefined();
      expect(await calls()).toBe(upstream);
      await deployment.releaseInferenceGate(gate);
      onGate(undefined);
    }
    await expect.poll(() => terminals().find(event => event.threadId === threadId && event.turnId === turnId)?.status,
      { timeout: 90_000 }).toBe('completed');
    await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(answers + 1);
    expect(await calls() - upstream).toBe(1);
    if (!cleanRoom) return { turnId, upstreamDelta: 1 };
    const observed = deployment.budgetInferenceObservations()!.slice(observations);
    expect(observed).toHaveLength(1);
    expect(observed[0]).toMatchObject({ status: 200, authorizationPresent: true, bearerPresent: true, failureClasses: [] });
    expect(observed[0]!.callId).toMatch(/^[a-f0-9-]{36}$/);
    if (gate) expect(deployment.retainedInferenceObservation(gate)).toEqual(observed[0]);
    return { turnId, callId: observed[0]!.callId!, status: observed[0]!.status, upstreamDelta: 1 };
  };
  await expect.poll(async () => (await rows()).length, { timeout: 45_000 }).toBe(1);
  const originalRows = await rows(), originalKey = await key(), originalJava = await java();
  const validateRow = (row: WriterRow, tags: string[], directDepartmentId = departmentId) => {
    expect(row.team_id).toBe(mappings[directDepartmentId]!.team_id);
    expect(row.organization_id).toBe(originalKey.organization_id);
    expect(row.native_user).toBe(user);
    expect(row.request_tags.filter(tag => tag.startsWith('dw-department-'))).toEqual(tags);
    expect([row.prompt_tokens, row.completion_tokens, row.total_tokens]).toEqual(['10', '5', '15']);
    if (cleanRoom) {
      expect(row.key_fingerprint).toBe(originalKey.secret_fingerprint);
      expect(Number(row.spend)).toBeGreaterThan(0);
      expect(row.spend).toBe(originalRows[0]!.spend);
    }
  };
  const matchedRow = async (count: number, callId: string) => {
    await expect.poll(async () => (await rows()).length, { timeout: 45_000 }).toBe(count);
    const matched = (await rows()).filter(row => row.litellm_call_id === callId);
    expect(matched).toHaveLength(1);
    return matched[0]!;
  };
  expect(originalKey.tags).toContain(mappings[originalParentId]!.native_id);
  expect(originalKey.tags).not.toContain(mappings[destinationParentId]!.native_id);
  proof.before = { rows: originalRows, key: originalKey, java: JSON.parse(originalJava), threadId };
  const shanghai = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' });
  // Allow this owned run to cross midnight without changing native timestamps.
  const dates = [shanghai.format(new Date(originalRows[0]!.started_at.replace(' ', 'T') + 'Z')),
    shanghai.format(new Date(Date.now() + 600_000))].sort();
  const range = { startDate: dates[0]!, endDate: dates.at(-1)! };
  const read = async (actor: Enterprise, filters: Record<string, string> = {}, expected = 200) => {
    const response = await fetch(deployment.baseURL + '/api/enterprise/ai/native-logs?' + new URLSearchParams({
      ...range, employeeId, modelId, page: '1', pageSize: '20', ...filters
    }), { headers: { Authorization: 'Bearer ' + actor.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_LOGS_V1' },
      signal: AbortSignal.timeout(30_000) });
    const body = await response.json();
    proof.reads.push({ filters, status: response.status, total: body.data?.total, ids: body.data?.rows?.map((row: any) => row.nativeRequestId),
      errorCode: body.errorCode ?? body.code });
    expect(response.status, 'actual Java history read').toBe(expected);
    if (expected !== 200) return undefined;
    expect(response.headers.get('cache-control')).toBe('no-store');
    const view = body.data as NativeLogView;
    expect(view.completeness).toBe('UNCONFIRMED');
    expect(view.currencyEvidence).toBe('UNVERIFIED');
    expect(view.timezone).toBe('Asia/Shanghai');
    return view;
  };
  const ids = (view: NativeLogView | undefined) => view!.rows.map(row => row.nativeRequestId).sort();
  const manager = async (login: string, parentId: string) => {
    const rootId = await deployment.sql('select root_dept_id::text from enterprise_instance where id=1');
    let person = await admin.person(login, rootId);
    await admin.activate(person);
    person = await admin.get('/enterprise/people/' + person.id);
    await admin.api('PUT', '/enterprise/people/' + person.id + '/role', command({ expectedVersion: person.version,
      role: 'DEPARTMENT_ADMIN', managementScopes: [{ departmentId: parentId, includeChildren: true }] }));
    return { id: person.id as string, login, actor: await admin.login(login) };
  };
  const oldManager = await manager('tree.history.old.manager', originalParentId);
  const newManager = await manager('tree.history.new.manager', destinationParentId);
  const firstId = originalRows[0]!.request_id;
  expect(ids(await read(oldManager.actor))).toEqual([firstId]);
  expect((await read(newManager.actor))!.total).toBe(0);
  await loginPage(managementPage, oldManager.login);
  await managementPage.goto(`/system/user/${employeeId}?tab=usage`);
  const panel = managementPage.getByRole('region', { name: '人员历史日志', exact: true });
  await panel.getByLabel('人员日志起始日期', { exact: true }).fill(range.startDate);
  await panel.getByLabel('人员日志结束日期', { exact: true }).fill(range.endDate);
  await panel.getByRole('button', { name: /查询原生日志/ }).click();
  await expect(panel).toContainText(firstId);
  await managementPage.screenshot({ path: testInfo.outputPath('writer-tree-before-move.png'), fullPage: true });
  checkpoint('actual-writer-original-tags-and-parent-include-children-history-before-tree-move');

  const organizationVersion = () => deployment.sql('select organization_version::text from enterprise_instance where id=1');
  const orgBefore = cleanRoom ? await organizationVersion() : undefined;
  const treeTurn = cleanRoom ? await submit('Request before department move. Reply with session-chain-ok.', true) : undefined;
  const current = (await admin.get('/enterprise/departments')).items.find((item: { id: string }) => item.id === departmentId);
  expect(current).toBeDefined();
  proof.movedDepartment = await admin.api('PUT', '/enterprise/departments/' + departmentId, command({
    expectedVersion: current.version, name: current.name, parentId: destinationParentId
  }));
  expect(proof.movedDepartment.parentId).toBe(destinationParentId);
  await expect.poll(async () => (await key()).tags, { timeout: 60_000 }).toEqual(
    originalKey.tags.map((tag: string) => tag === mappings[originalParentId]!.native_id ? mappings[destinationParentId]!.native_id : tag));
  const movedKey = await key();
  expect({ ...movedKey, tags: originalKey.tags }).toEqual(originalKey);
  expect(await java()).toBe(originalJava);
  expect(await rows()).toEqual(originalRows);
  proof.afterMove = { key: movedKey, java: JSON.parse(await java()), oldRowsUnchanged: true };
  const oldIds = [firstId];
  if (treeTurn) {
    const orgAfter = await organizationVersion();
    expect(BigInt(orgAfter)).toBeGreaterThan(BigInt(orgBefore!));
    const result = await complete(treeTurn);
    const row = await matchedRow(2, result.callId!);
    validateRow(row, originalKey.tags);
    oldIds.push(row.request_id);
    proof.inFlightTree = { orgBefore, orgAfter, ...result, row, checkpoint: 'pre-call callback after reservation' };
    checkpoint('actual-desktop-in-flight-tree-move-retains-reservation-tags-and-one-spend-row');
  }
  // The existing security rule invalidates both affected inherited management sessions.
  await read(oldManager.actor, {}, 401);
  await read(newManager.actor, {}, 401);
  await panel.getByRole('button', { name: /查询原生日志/ }).click();
  await expect(managementPage.getByLabel('登录账号', { exact: true })).toBeVisible();
  await expect(managementPage.locator('body')).not.toContainText(firstId);
  proof.oldManagerPageClearedAfterTreeRevocation = true;
  await managementPage.screenshot({ path: testInfo.outputPath('writer-tree-old-manager-cleared.png'), fullPage: true });
  oldManager.actor = await admin.login(oldManager.login);
  newManager.actor = await admin.login(newManager.login);
  expect((await read(oldManager.actor))!.total).toBe(0);
  // An original ancestor Tag cannot authorize a direct Team now outside the manager's current subtree.
  expect((await read(oldManager.actor, { departmentId: originalParentId }))!.total).toBe(0);

  const moved = await complete(await submit('Tree moved. Reply with session-chain-ok.'));
  await expect.poll(async () => (await rows()).length, { timeout: 45_000 }).toBe(oldIds.length + 1);
  const after = await rows(), second = after.find(row => !oldIds.includes(row.request_id))!;
  if (cleanRoom) expect(second.litellm_call_id).toBe(moved.callId);
  expect(after.find(row => row.request_id === firstId)).toEqual(originalRows[0]);
  for (const row of after) validateRow(row, oldIds.includes(row.request_id) ? originalKey.tags : movedKey.tags);
  expect(await java()).toBe(originalJava);
  expect(await key()).toEqual(movedKey);
  proof.afterInference = { rows: after, threadId, turnId: moved.turnId, status: 'completed', upstreamDelta: 1,
    originalKeySecretAndExpiryUnchanged: true, originalDesktopSessionAndExpiryUnchanged: true };
  const allIds = after.map(row => row.request_id).sort();
  expect(ids(await read(admin))).toEqual(allIds);
  expect(ids(await read(admin, { departmentId: originalParentId }))).toEqual(oldIds.sort());
  expect(ids(await read(admin, { departmentId: destinationParentId }))).toEqual([second.request_id]);
  expect(ids(await read(newManager.actor))).toEqual(allIds);
  expect(ids(await read(newManager.actor, { departmentId }))).toEqual(allIds);
  expect(ids(await read(newManager.actor, { departmentId: destinationParentId }))).toEqual([second.request_id]);
  await read(newManager.actor, { departmentId: originalParentId }, 404);
  checkpoint('actual-writer-two-recorded-paths-original-key-thread-and-current-direct-team-history-after-tree-move');

  await loginPage(managementPage, newManager.login);
  await managementPage.goto(`/system/user/${employeeId}?tab=usage`);
  await panel.getByLabel('人员日志起始日期', { exact: true }).fill(range.startDate);
  await panel.getByLabel('人员日志结束日期', { exact: true }).fill(range.endDate);
  await panel.getByRole('button', { name: /查询原生日志/ }).click();
  for (const id of allIds) await expect(panel).toContainText(id);
  await managementPage.screenshot({ path: testInfo.outputPath('writer-tree-new-manager-history.png'), fullPage: true });
  const person = await admin.get('/enterprise/people/' + newManager.id);
  await admin.api('PUT', '/enterprise/people/' + newManager.id + '/role', command({
    expectedVersion: person.version, role: 'EMPLOYEE', managementScopes: []
  }));
  await read(newManager.actor, {}, 401);
  await panel.getByRole('button', { name: /查询原生日志/ }).click();
  await expect(managementPage.getByLabel('登录账号', { exact: true })).toBeVisible();
  for (const id of allIds) await expect(managementPage.locator('body')).not.toContainText(id);
  await managementPage.screenshot({ path: testInfo.outputPath('writer-tree-grant-revoked-cleared.png'), fullPage: true });
  proof.newManagerPageClearedAfterRoleRevocation = true;
  await loginPage(managementPage, 'test.admin');
  if (cleanRoom) {
    const policyEpoch = () => deployment.sql('select policy_epoch::text from enterprise_ai_control_state where instance_id=1');
    const grantPath = '/grants/USER/' + employeeId;
    const changeGrant = async (allowModelIds: string[]) => {
      const current = await admin.get('/enterprise/ai' + grantPath);
      const selection = { expectedVersion: current.version, allowMode: 'EXPLICIT', allowModelIds, denyModelIds: [] };
      const preview = await admin.post('/enterprise/ai/grants:preview', { subjectType: 'USER', subjectId: employeeId, ...selection });
      await native('PUT', grantPath, command({ ...selection, previewId: preview.previewId }));
    };
    const epochBefore = await policyEpoch();
    const policyTurn = await submit('Request before model grant change. Reply with session-chain-ok.', true);
    await changeGrant([]);
    await expect.poll(async () => (await key()).blocked, { timeout: 45_000 }).toBe(true);
    const blockedKey = await key(), epochBlocked = await policyEpoch();
    expect(BigInt(epochBlocked)).toBeGreaterThan(BigInt(epochBefore));
    expect({ ...blockedKey, blocked: movedKey.blocked, models: movedKey.models }).toEqual(movedKey);
    expect(await java()).toBe(originalJava);
    expect(await rows()).toEqual(after);
    const result = await complete(policyTurn);
    const settled = await matchedRow(after.length + 1, result.callId!);
    validateRow(settled, movedKey.tags);
    const beforeProbeSpendCount = await databaseSpendCount();
    const beforeProbeCalls = await calls();
    const beforeProbeRows = await rows();
    const rejection = await deployment.probeOriginalDesktopPolicy('dw-model-' + modelId);
    expect(rejection).toEqual({ status: 401, errorType: 'auth_error' });
    expect(await calls()).toBe(beforeProbeCalls);
    const beforeProbeIds = new Set(beforeProbeRows.map(row => row.request_id));
    const failureRows = (await rows()).filter(row => !beforeProbeIds.has(row.request_id));
    expect(failureRows).toHaveLength(1);
    const failure = failureRows[0]!;
    expect(failure).toMatchObject({
      organization_id: originalKey.organization_id, native_user: user, team_id: blockedKey.team_id,
      request_tags: [], prompt_tokens: '0', completion_tokens: '0', total_tokens: '0',
      key_fingerprint: blockedKey.secret_fingerprint
    });
    expect(Number(failure.spend)).toBe(0);
    expect(BigInt(await databaseSpendCount())).toBe(BigInt(beforeProbeSpendCount) + 1n);
    expect(await key()).toEqual(blockedKey);
    expect(await java()).toBe(originalJava);
    await changeGrant([modelId]);
    await expect.poll(async () => (await key()).blocked, { timeout: 45_000 }).toBe(false);
    const epochRestored = await policyEpoch();
    expect(BigInt(epochRestored)).toBeGreaterThan(BigInt(epochBlocked));
    expect(await key()).toEqual(movedKey);
    expect(await java()).toBe(originalJava);
    const restored = await complete(await submit('Model granted again. Reply with session-chain-ok.'));
    const restoredRow = await matchedRow(after.length + 3, restored.callId!);
    validateRow(restoredRow, movedKey.tags);
    expect(BigInt(await databaseSpendCount())).toBe(BigInt(beforeProbeSpendCount) + 2n);
    proof.inFlightModelPolicy = { epochBefore, epochBlocked, epochRestored, inFlight: { ...result, row: settled },
      fresh: { ...rejection, upstreamDelta: 0, spendRowDelta: 1, row: failure }, restored: { ...restored, row: restoredRow },
      originalKeyAndSessionRetained: true, checkpoint: 'pre-call callback after reservation' };
    checkpoint('actual-desktop-in-flight-model-revocation-fresh-key-denial-same-thread-restoration');

    if (deployment.retryRevocationEnabled) {
      const attempts = async () => (await deployment.compose(['logs', '--no-color', 'litellm']))
        .split('DASWORK_SESSION_RETRY_WAIT_503').length - 1;
      expect(await attempts()).toBe(0);
      const beforeCalls = await calls();
      const countsBefore = await databaseSpendCount();
      const dailyBefore = await retryDaily(deployment, user);
      const deploymentId = restoredRow.model_id;
      await deployment.setOwnedRetryProviderRoute(deploymentId, true);
      const runRetry = async () => {
        const started = performance.now();
        const [reply, blockedWithinMs] = await Promise.all([
          deployment.probeOriginalDesktopRetry('dw-model-' + modelId),
          (async () => {
            await expect.poll(attempts, { timeout: 15_000 }).toBe(1);
            await changeGrant([]);
            await expect.poll(async () => (await key()).blocked, { timeout: 25_000 }).toBe(true);
            return Math.round(performance.now() - started);
          })(),
        ]);
        return { reply, blockedWithinMs, elapsedMs: Math.round(performance.now() - started) };
      };
      const { reply, blockedWithinMs, elapsedMs } = await runRetry()
        .finally(() => deployment.setOwnedRetryProviderRoute(deploymentId, false));
      const physicalSends = await calls() - beforeCalls;
      const retryLogs = (await deployment.compose(['logs', '--no-color', 'litellm']))
        .split('\n').filter(line => reply.callId && line.includes(`call=${reply.callId}`));
      proof.retryRevocation = { ...reply, blockedWithinMs, elapsedMs, physicalSends,
        checkpoints: retryLogs.flatMap(line => Array.from(line.matchAll(/\bcheckpoint=([a-z_]+)\b/g), match => match[1])) };
      expect(blockedWithinMs).toBeLessThan(45_000);
      expect(elapsedMs).toBeGreaterThanOrEqual(49_000);
      expect(reply).toMatchObject({ status: 400, errorType: 'daswork_policy_rejected',
        errorMessage: 'NATIVE_SESSION_CHECK_UNAVAILABLE', callId: expect.stringMatching(/^[a-f0-9-]{36}$/) });
      expect(physicalSends).toBe(1);
      await expect.poll(async () => BigInt(await databaseSpendCount()), { timeout: 20_000 })
        .toBe(BigInt(countsBefore) + 1n);
      const fee = (await rows()).filter(row => row.litellm_call_id === reply.callId);
      expect(fee).toHaveLength(1);
      expect(fee[0]).toMatchObject({ organization_id: movedKey.organization_id, native_user: user, team_id: movedKey.team_id,
        key_fingerprint: movedKey.secret_fingerprint, model_id: deploymentId, request_tags: movedKey.tags,
        prompt_tokens: '0', completion_tokens: '0', total_tokens: '0' });
      expect(Number(fee[0]!.spend)).toBe(0);
      expect(BigInt(await databaseSpendCount())).toBe(BigInt(countsBefore) + 1n);
      const dailyAfter = await retryDaily(deployment, user);
      proof.retryRevocation = { ...proof.retryRevocation, row: fee[0], dailyBefore, dailyAfter };
      const affected = new Set([
        `organization/${movedKey.organization_id}`, `team/${movedKey.team_id}`, `user/${user}`,
        ...fee[0]!.request_tags.map(tag => `tag/${tag}`),
      ]);
      const expectedDaily = dailyBefore.map(before => affected.delete(`${before.kind}/${before.subject}`)
        ? { ...before, requests: before.requests + 1, failed: before.failed + 1 }
        : before);
      expect(affected.size).toBe(0);
      expect(dailyAfter).toEqual(expectedDaily);
      expect(retryLogs.some(line =>
        line.includes(`checkpoint=retry_admission call=${reply.callId} category=SessionAuthenticationError`)))
        .toBe(true);
      await changeGrant([modelId]);
      await expect.poll(async () => (await key()).blocked, { timeout: 45_000 }).toBe(false);
      checkpoint('actual-java-revocation-during-provider-retry-wait-prevents-second-physical-send');
    }

    if (deployment.countCredentialRevocationEnabled) {
      const feesBefore = await databaseSpendCount();
      const dailyBefore = await retryDaily(deployment, user);
      const model = 'dw-model-' + modelId;
      const cases = [];
      await deployment.setOwnedCountCredential(restoredRow.model_id, true);
      try {
        for (const path of ['/responses/input_tokens', '/v1/responses/input_tokens'] as const) {
          const revokedId = randomUUID();
          const epochBefore = await policyEpoch();
          let epochBlocked = '';
          const revoked = await deployment.probeOriginalDesktopCount(model, path, revokedId, async () => {
            await changeGrant([]);
            await expect.poll(async () => (await key()).blocked, { timeout: 25_000 }).toBe(true);
            epochBlocked = await policyEpoch();
            expect(BigInt(epochBlocked)).toBeGreaterThan(BigInt(epochBefore));
          }).finally(async () => {
            await changeGrant([modelId]);
            await expect.poll(async () => (await key()).blocked, { timeout: 25_000 }).toBe(false);
          });
          const restoredId = randomUUID();
          const restored = await deployment.probeOriginalDesktopCount(model, path, restoredId, async () => undefined);
          cases.push({ path, revokedId, restoredId, epochBefore, epochBlocked, revoked, restored });
        }
      } finally {
        await deployment.setOwnedCountCredential(restoredRow.model_id, false);
      }
      const feesAfter = await databaseSpendCount();
      const dailyAfter = await retryDaily(deployment, user);
      proof.countCredentialRevocation = { cases, feesBefore, feesAfter, dailyBefore, dailyAfter };
      expect(feesAfter).toBe(feesBefore);
      expect(dailyAfter).toEqual(dailyBefore);
      expect(await key()).toEqual(movedKey);
      expect(await java()).toBe(originalJava);
      for (const scenario of cases) {
        expect(scenario.revoked).toMatchObject({ status: 400, errorType: 'daswork_policy_rejected',
          errorMessage: 'NATIVE_SESSION_CHECK_UNAVAILABLE', callId: expect.stringMatching(/^[a-f0-9-]{36}$/), actualSends: 0 });
        expect(scenario.restored).toMatchObject({ status: 200, inputTokens: 19, actualSends: 1 });
      }
      checkpoint('actual-java-revocation-while-count-provider-credential-is-pending');
    }

    const rowsBeforeTransfer = await rows();
    const versionBeforeTransfer = await organizationVersion();
    const transferTurn = await submit('Request before transferring to a different department. Reply with session-chain-ok.', true);
    const employee = await admin.get('/enterprise/people/' + employeeId);
    const transferred = await admin.api('PUT', '/enterprise/people/' + employeeId, command({
      expectedVersion: employee.version, name: employee.name, departmentId: destinationParentId
    }));
    expect(transferred.departmentId).toBe(destinationParentId);
    await expect.poll(async () => (await key()).team_id, { timeout: 60_000 }).toBe(mappings[destinationParentId]!.team_id);
    const transferredKey = await key();
    const transferredTags = movedKey.tags.filter((tag: string) => tag !== mappings[departmentId]!.native_id);
    expect(transferredKey.tags).toEqual(transferredTags);
    expect({ ...transferredKey, team_id: movedKey.team_id, tags: movedKey.tags }).toEqual(movedKey);
    expect(await java()).toBe(originalJava);
    const versionAfterTransfer = await organizationVersion();
    expect(BigInt(versionAfterTransfer)).toBeGreaterThan(BigInt(versionBeforeTransfer));
    expect(await rows()).toEqual(rowsBeforeTransfer);
    const inFlight = await complete(transferTurn);
    const inFlightRow = await matchedRow(rowsBeforeTransfer.length + 1, inFlight.callId!);
    validateRow(inFlightRow, movedKey.tags);
    const fresh = await complete(await submit('Transfer completed. Reply with session-chain-ok.'));
    const freshRow = await matchedRow(rowsBeforeTransfer.length + 2, fresh.callId!);
    validateRow(freshRow, transferredTags, destinationParentId);
    const rowsAfterTransfer = await rows();
    expect(rowsAfterTransfer).toHaveLength(rowsBeforeTransfer.length + 2);
    expect(rowsAfterTransfer).toEqual(expect.arrayContaining([...rowsBeforeTransfer, inFlightRow, freshRow]));
    expect(await key()).toEqual(transferredKey);
    expect(await java()).toBe(originalJava);
    proof.inFlightDirectTeamTransfer = { versionBeforeTransfer, versionAfterTransfer,
      inFlight: { ...inFlight, row: inFlightRow }, fresh: { ...fresh, row: freshRow },
      originalKeyAndSessionRetained: true, checkpoint: 'pre-call callback after reservation' };
    checkpoint('actual-desktop-in-flight-person-transfer-retains-original-team-and-fresh-request-uses-destination-team');
  }
  proof.accepted = true;
  checkpoint('actual-writer-current-grant-revocation-clears-both-history-rows-in-manager-browser');
}
