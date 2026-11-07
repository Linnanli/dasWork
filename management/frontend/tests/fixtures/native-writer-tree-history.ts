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
};

/** Actual inference/writer and business tree mutation; no spend inserts or synthetic mapping receipts. */
export async function verifyNativeWriterTreeHistory({
  page, managementPage, testInfo, deployment, admin, employeeId, departmentId, modelId,
  originalParentId, destinationParentId, diagnostics, checkpoint, proof
}: {
  page: Page; managementPage: Page; testInfo: TestInfo; deployment: NativeProfileDeployment; admin: Enterprise;
  employeeId: string; departmentId: string; modelId: string; originalParentId: string; destinationParentId: string;
  diagnostics(): Diagnostics; checkpoint(value: string): void; proof: Record<string, any>;
}) {
  Object.assign(proof, { accepted: false, formalAcceptance: false, paidSupplierCalls: 0, spendRowsInsertedByTest: 0,
    completePersonnelAggregationClaimed: false, completeness: 'UNCONFIRMED', currencyEvidence: 'UNVERIFIED', reads: [] });
  expect(deployment.profileEvidence.productionImagesUsed).toBe(true);
  for (const id of [employeeId, departmentId, modelId, originalParentId, destinationParentId]) expect(id).toMatch(/^[1-9][0-9]*$/);
  const mappings: Record<string, { native_id: string; team_id: string }> = Object.fromEntries(JSON.parse(await deployment.sql(
    `select json_agg(x) from (select subject_id::text,native_id,team_id from enterprise_ai_native_subject
      where subject_type='DEPARTMENT') x`)).map((row: { subject_id: string; native_id: string; team_id: string }) => [row.subject_id, row]));
  const user = await deployment.sql(`select native_id from enterprise_ai_native_subject where subject_type='USER' and subject_id=${employeeId}`);
  expect(user).toMatch(/^[A-Za-z0-9_-]+$/);
  const rows = async (): Promise<WriterRow[]> => JSON.parse(await deployment.nativeSql(`select coalesce(json_agg(x order by x.request_id),'[]'::json) from
    (select request_id,organization_id,"user" as native_user,team_id,request_tags,model_id,"startTime"::text as started_at,
      prompt_tokens::text,completion_tokens::text,total_tokens::text from "LiteLLM_SpendLogs" where "user"='${user}') x`));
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
  await expect.poll(async () => (await rows()).length, { timeout: 45_000 }).toBe(1);
  const originalRows = await rows(), originalKey = await key(), originalJava = await java();
  expect(originalKey.tags).toContain(mappings[originalParentId]!.native_id);
  expect(originalKey.tags).not.toContain(mappings[destinationParentId]!.native_id);
  proof.before = { rows: originalRows, key: originalKey, java: JSON.parse(originalJava), threadId };
  const shanghai = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' });
  // Both requests are within this owned run; allow a midnight crossing without changing native timestamps.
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

  const beforeProtocol = protocol().length, beforeAnswers = await page.getByText('session-chain-ok', { exact: true }).count();
  const beforeCalls = ((await deployment.compose(['logs', '--no-color', 'native-management'])).match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Tree moved. Reply with session-chain-ok.');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  let started: ReturnType<typeof protocol>[number] | undefined;
  await expect.poll(() => {
    started = protocol().slice(beforeProtocol).find(event => event.direction === 'inbound' && event.method === 'turn/started' && event.threadId === threadId);
    return started?.turnId;
  }, { timeout: 30_000 }).toMatch(/^[a-f0-9-]{36}$/);
  await expect.poll(() => terminals().find(event => event.threadId === threadId && event.turnId === started!.turnId)?.status,
    { timeout: 90_000 }).toBe('completed');
  await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(beforeAnswers + 1);
  const afterCalls = ((await deployment.compose(['logs', '--no-color', 'native-management'])).match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  expect(afterCalls - beforeCalls).toBe(1);
  await expect.poll(async () => (await rows()).length, { timeout: 45_000 }).toBe(2);
  const after = await rows(), second = after.find(row => row.request_id !== firstId)!;
  expect(after.find(row => row.request_id === firstId)).toEqual(originalRows[0]);
  for (const row of after) {
    expect(row.team_id).toBe(mappings[departmentId]!.team_id);
    expect(row.organization_id).toBe(originalKey.organization_id);
    expect(row.native_user).toBe(user);
    expect(row.request_tags.filter(tag => tag.startsWith('dw-department-')))
      .toEqual(row.request_id === firstId ? originalKey.tags : movedKey.tags);
    expect([row.prompt_tokens, row.completion_tokens, row.total_tokens]).toEqual(['10', '5', '15']);
  }
  expect(await java()).toBe(originalJava);
  expect(await key()).toEqual(movedKey);
  proof.afterInference = { rows: after, threadId, turnId: started!.turnId, status: 'completed', upstreamDelta: 1,
    originalKeySecretAndExpiryUnchanged: true, originalDesktopSessionAndExpiryUnchanged: true };
  const both = after.map(row => row.request_id).sort();
  expect(ids(await read(admin))).toEqual(both);
  expect(ids(await read(admin, { departmentId: originalParentId }))).toEqual([firstId]);
  expect(ids(await read(admin, { departmentId: destinationParentId }))).toEqual([second.request_id]);
  expect(ids(await read(newManager.actor))).toEqual(both);
  expect(ids(await read(newManager.actor, { departmentId }))).toEqual(both);
  expect(ids(await read(newManager.actor, { departmentId: destinationParentId }))).toEqual([second.request_id]);
  await read(newManager.actor, { departmentId: originalParentId }, 404);
  checkpoint('actual-writer-two-recorded-paths-original-key-thread-and-current-direct-team-history-after-tree-move');

  await loginPage(managementPage, newManager.login);
  await managementPage.goto(`/system/user/${employeeId}?tab=usage`);
  await panel.getByLabel('人员日志起始日期', { exact: true }).fill(range.startDate);
  await panel.getByLabel('人员日志结束日期', { exact: true }).fill(range.endDate);
  await panel.getByRole('button', { name: /查询原生日志/ }).click();
  for (const id of both) await expect(panel).toContainText(id);
  await managementPage.screenshot({ path: testInfo.outputPath('writer-tree-new-manager-history.png'), fullPage: true });
  const person = await admin.get('/enterprise/people/' + newManager.id);
  await admin.api('PUT', '/enterprise/people/' + newManager.id + '/role', command({
    expectedVersion: person.version, role: 'EMPLOYEE', managementScopes: []
  }));
  await read(newManager.actor, {}, 401);
  await panel.getByRole('button', { name: /查询原生日志/ }).click();
  await expect(managementPage.getByLabel('登录账号', { exact: true })).toBeVisible();
  for (const id of both) await expect(managementPage.locator('body')).not.toContainText(id);
  await managementPage.screenshot({ path: testInfo.outputPath('writer-tree-grant-revoked-cleared.png'), fullPage: true });
  proof.newManagerPageClearedAfterRoleRevocation = true;
  await loginPage(managementPage, 'test.admin');
  proof.accepted = true;
  checkpoint('actual-writer-current-grant-revocation-clears-both-history-rows-in-manager-browser');
}
