import { randomUUID } from 'node:crypto';
import type { TaskKeyDiagnostic, TaskKeySummary } from '../../src/api/enterprise/taskKeyTypes.js';
import { test, expect, loginPage } from '../fixtures/enterprise.js';

test('真实 HTTP：管理员读取所选任务空列表，查询无写入且未知任务不可见', async ({ admin, deployment }) => {
  const taskId = randomUUID();
  await deployment.sql(`insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id)
    values('${taskId}',1,'USER','1','${randomUUID()}','${randomUUID()}')`);
  const url = deployment.baseURL + '/api/enterprise/ai/tasks/' + taskId + '/execution-keys';
  const headers = { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' };
  const response = await fetch(url, { headers });
  expect(response.status).toBe(200);
  expect((await response.json()).data).toMatchObject({ items: [], total: 0, page: 1, pageSize: 20 });
  expect((await fetch(url + '?unexpected=1', { headers })).status).toBe(400);
  expect((await fetch(url.replace(taskId, randomUUID()), { headers })).status).toBe(404);
  const traceUrl = deployment.baseURL + '/api/enterprise/ai/traces/tasks/' + taskId;
  expect((await (await fetch(traceUrl, { headers })).json()).data).toMatchObject({ taskId, nativeAssociationState: 'UNLINKED', businessResultState: 'NOT_INTEGRATED', watermark: null });
  for (const path of ['/generations', '/requests']) {
    const result = await fetch(traceUrl + path, { headers }); expect(result.status).toBe(200);
    expect((await result.json()).data).toMatchObject({ items: [], total: 0 });
  }
  const nativeUrl = deployment.baseURL + '/api/enterprise/ai/traces/requests/' + randomUUID() + '/native-log';
  expect((await fetch(nativeUrl, { headers })).status).toBe(404);
  expect((await fetch(nativeUrl + '?api_key=override', { headers })).status).toBe(400);
  expect(await deployment.sql('select count(*) from enterprise_ai_native_credential')).toBe('0');
});

test('响应夹具：任务凭据代次、分页、错绑、未知、错误和失权均不泄漏旧事实', async ({ page, deployment }) => {
  const taskId = randomUUID(), credentialId = randomUUID(), otherTaskId = randomUUID(), at = new Date().toISOString();
  await deployment.sql(`insert into enterprise_ai_task(id,instance_id,subject_type,subject_id,created_session_ref,created_instance_id)
    values('${taskId}',1,'USER','1','${randomUUID()}','${randomUUID()}')`);
  const summary: TaskKeySummary = {
    businessCredentialId: credentialId, taskId, generation: '3', bindingId: randomUUID(), leaseId: randomUUID(),
    version: '4', state: 'ACTIVE', createdAt: at, sendStartedAt: at,
    nativeExpiresAt: '2026-10-22T11:22:33Z', businessRevokedAt: null, nativeCleanupState: 'PENDING'
  };
  const view: TaskKeyDiagnostic = {
    contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API', purpose: 'BUSINESS', credential: summary,
    businessUserId: '123',
    issuedSubjects: { organizationId: 'dw-task-org', userId: 'dw-task-user', teamId: 'dw-task-team', ancestorTags: ['dw-root', 'dw-parent', 'dw-leaf'], organizationVersion: '7', policyEpoch: '9' },
    issuedModel: { modelId: '200', modelRevision: '1', priceRevision: '2', route: 'dw-model-200-r1-p2', allowedEndpoints: ['/responses', '/v1/responses'] },
    currentSubjects: { state: 'MATCHED', subjects: { organizationId: 'dw-task-org', userId: 'dw-task-user', teamId: 'dw-task-team', ancestorTags: ['dw-root', 'dw-parent', 'dw-leaf'], organizationVersion: '7', policyEpoch: '9' }, reasonCodes: [], source: 'TRUSTED_BUSINESS_PG', observedAt: at },
    currentModelAuthorization: { state: 'ALLOWED', modelId: '200', policyEpoch: '9', organizationVersion: '7', controlVersion: '3', reasons: [], source: 'CURRENT_D01_POLICY', observedAt: at },
    currentModelMapping: { state: 'MATCHED', modelRevision: '1', priceRevision: '2', route: 'dw-model-200-r1-p2', source: 'TRUSTED_BUSINESS_PG', observedAt: at },
    currentAuthorizationState: 'NOT_CHECKED',
    nativeObservation: { visibility: 'PRESENT', identityState: 'MATCHED', expiresAt: '2026-10-22T12:34:56Z', observedAt: at, source: 'LITELLM_KEY_LIST' },
    reasonCodes: [], asOf: at
  };
  let mode: 'PRESENT' | 'UNKNOWN' | 'MISSING' | 'REVOKED' | 'MISMATCH' | 'FAILURE' | 'FORBIDDEN' | 'CURRENT_CHANGED' | 'CURRENT_UNKNOWN' | 'POLICY_DENIED' | 'BAD_CURRENT' = 'PRESENT';
  let listMismatch = false;
  const requests: string[] = [];
  page.on('request', request => { if (request.url().includes('/api/enterprise/ai/tasks/')) requests.push(request.method()); });
  await page.route('**/api/enterprise/ai/tasks/*/execution-keys*', route => {
    const request = route.request(), url = new URL(request.url());
    expect(request.method()).toBe('GET');
    expect(request.headers()['x-daswork-ai-contract']).toBe('LITELLM_NATIVE_V1');
    expect(url.searchParams.get('generation')).toBe('3');
    const current = Number(url.searchParams.get('page') ?? 1);
    return route.fulfill({ json: { code: 200, data: { items: current === 1 ? [{ ...summary, ...(listMismatch ? { taskId: otherTaskId } : {}) }] : [], total: 21, page: current, pageSize: 20, asOf: at } } });
  });
  await page.route('**/api/enterprise/ai/tasks/*/execution-keys/' + credentialId, route => {
    expect(route.request().method()).toBe('GET');
    if (mode === 'FAILURE') return route.fulfill({ status: 503, json: { code: 503, message: '任务凭据暂不可读' } });
    if (mode === 'FORBIDDEN') return route.fulfill({ status: 403, json: { code: 'FORBIDDEN', message: '管理员权限已撤销' } });
    const data: TaskKeyDiagnostic = {
      ...view,
      credential: { ...summary, ...(mode === 'MISMATCH' ? { taskId: otherTaskId } : {}), ...(mode === 'REVOKED' ? { state: 'REVOKED', businessRevokedAt: at } : {}) },
      ...(mode === 'UNKNOWN' || mode === 'MISSING' ? { nativeObservation: { ...view.nativeObservation, visibility: mode, identityState: 'NOT_VISIBLE', expiresAt: null } } : {})
    };
    if (mode === 'CURRENT_CHANGED') {
      data.currentSubjects = { ...view.currentSubjects, state: 'MISMATCH', subjects: { ...view.issuedSubjects, teamId: 'dw-current-team', ancestorTags: ['dw-root', 'dw-moved'], organizationVersion: '9007199254740993', policyEpoch: '9007199254740995' }, reasonCodes: ['CURRENT_SUBJECT_PATH_CHANGED', 'CURRENT_SUBJECT_SNAPSHOT_VERSION_CHANGED'] };
      data.currentModelAuthorization = { ...view.currentModelAuthorization, organizationVersion: '9007199254740993', policyEpoch: '9007199254740995' };
      data.currentModelMapping = { ...view.currentModelMapping, state: 'CHANGED', modelRevision: '2', priceRevision: '4', route: 'dw-model-200-r2-p4' };
    }
    if (mode === 'CURRENT_UNKNOWN') {
      data.currentSubjects = { ...view.currentSubjects, state: 'UNKNOWN', subjects: null, source: null, reasonCodes: ['CURRENT_SUBJECT_MAPPING_UNAVAILABLE'] };
      data.currentModelAuthorization = { ...view.currentModelAuthorization, state: 'UNKNOWN', policyEpoch: null, organizationVersion: null, controlVersion: null, source: null, reasons: [{ code: 'CURRENT_MODEL_POLICY_UNAVAILABLE', sourceType: 'MODEL', sourceId: '200' }] };
      data.currentModelMapping = { ...view.currentModelMapping, state: 'UNAVAILABLE', modelRevision: null, priceRevision: null, route: null };
    }
    if (mode === 'POLICY_DENIED') data.currentModelAuthorization = { ...view.currentModelAuthorization, state: 'DENIED', reasons: [{ code: 'DENIED_BY_SUBJECT', sourceType: 'DEPARTMENT', sourceId: '10' }] };
    if (mode === 'BAD_CURRENT') data.currentModelAuthorization = { ...view.currentModelAuthorization, modelId: '999' };
    return route.fulfill({ json: { code: 200, data } });
  });
  await loginPage(page, 'test.admin');
  await page.goto('/admin/task-keys?taskId=' + taskId + '&generation=3');
  await expect(page.getByRole('menuitem', { name: '任务追踪与凭据' })).toBeVisible();
  const list = page.locator('.ant-card').filter({ has: page.getByText('所选任务的凭据记录', { exact: true }) }).last();
  await expect(page.getByRole('columnheader', { name: '签发回执到期时间（历史）', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: credentialId, exact: true })).toBeVisible();
  await list.getByTitle('2', { exact: true }).click();
  await expect(list.getByText('暂无记录', { exact: true })).toBeVisible();
  await list.getByTitle('1', { exact: true }).click();
  await page.getByRole('button', { name: credentialId, exact: true }).click();
  const card = page.locator('.ant-card').filter({ has: page.getByText('执行凭据诊断', { exact: true }) }).last();
  await expect(card.getByText('dw-task-user', { exact: true })).toBeVisible();
  await expect(card.getByText('dw-root → dw-parent → dw-leaf', { exact: true })).toBeVisible();
  await expect(card.getByText('2026-10-22T12:34:56Z', { exact: true })).toBeVisible();
  await expect(card.getByRole('button')).toHaveCount(1);
  const refresh = card.getByRole('button', { name: '重新查回所选凭据', exact: true });
  await expect(card.getByText('与签发主体快照一致', { exact: true })).toBeVisible();
  await expect(card.getByText('当前模型授权允许', { exact: true })).toBeVisible();
  await expect(card.getByText('尚未核验（仍需实际调用准入）', { exact: true })).toBeVisible();
  mode = 'CURRENT_CHANGED'; await refresh.click();
  await expect(card.getByText('签发主体快照已变化', { exact: true })).toBeVisible();
  await expect(card.getByText('当前路径：dw-root → dw-moved', { exact: true })).toBeVisible();
  await expect(card.getByText('9007199254740993 / 9007199254740995', { exact: true })).toBeVisible();
  await expect(card.getByText('活动版本与签发版本不同', { exact: true })).toBeVisible();
  await expect(card.getByText('dw-root → dw-parent → dw-leaf', { exact: true })).toBeVisible();
  mode = 'CURRENT_UNKNOWN'; await refresh.click();
  await expect(card.getByText('当前受信映射不可核验', { exact: true })).toBeVisible();
  await expect(card.getByText('当前模型授权未知', { exact: true })).toBeVisible();
  await expect(card.getByText('9007199254740993 / 9007199254740995', { exact: true })).toHaveCount(0);
  await expect(card.getByText('当前路径：dw-root → dw-moved', { exact: true })).toHaveCount(0);
  mode = 'POLICY_DENIED'; await refresh.click();
  await expect(card.getByText('当前模型授权拒绝', { exact: true })).toBeVisible();
  await expect(card.getByText('DENIED_BY_SUBJECT（DEPARTMENT:10）', { exact: true })).toBeVisible();
  mode = 'BAD_CURRENT'; await refresh.click();
  await expect(card.getByText('凭据响应与所选任务或代次不符，已隐藏')).toBeVisible();
  await expect(card.getByText('dw-task-user', { exact: true })).toHaveCount(0);
  mode = 'UNKNOWN'; await refresh.click();
  await expect(card.getByText('查回未知', { exact: true })).toBeVisible();
  await expect(card.getByText('2026-10-22T12:34:56Z', { exact: true })).toHaveCount(0);
  mode = 'MISSING'; await refresh.click();
  await expect(card.getByText('查回缺失', { exact: true })).toBeVisible();
  await expect(card.getByText('业务状态 / 版本', { exact: true })).toBeVisible();
  mode = 'REVOKED'; await refresh.click();
  await expect(card.getByText('REVOKED / 4', { exact: true })).toBeVisible();
  await expect(card.getByText('查回存在', { exact: true })).toBeVisible();
  mode = 'MISMATCH'; await refresh.click();
  await expect(card.getByText('凭据响应与所选任务或代次不符，已隐藏')).toBeVisible();
  await expect(card.getByText('dw-task-user', { exact: true })).toHaveCount(0);
  mode = 'FAILURE'; await refresh.click();
  await expect(card.getByText('任务凭据暂不可读')).toBeVisible();
  await expect(card.getByText('dw-task-user', { exact: true })).toHaveCount(0);
  mode = 'PRESENT'; await refresh.click();
  await expect(card.getByText('dw-task-user', { exact: true })).toBeVisible();
  listMismatch = true;
  await page.getByRole('button', { name: '刷新凭据列表', exact: true }).click();
  await expect(page.getByText('凭据响应与所选任务或代次不符，已隐藏')).toBeVisible();
  await expect(page.getByText('dw-task-user', { exact: true })).toHaveCount(0);
  listMismatch = false;
  await page.getByRole('button', { name: '刷新凭据列表', exact: true }).click();
  await expect(card.getByText('dw-task-user', { exact: true })).toBeVisible();
  mode = 'FORBIDDEN'; await refresh.click();
  await expect(page.getByText('任务凭据查询权限已失效', { exact: true })).toBeVisible();
  await expect(page.getByText('dw-task-user', { exact: true })).toHaveCount(0);
  expect(requests.length).toBeGreaterThanOrEqual(12);
  expect(requests.every(method => method === 'GET')).toBe(true);
  expect(await deployment.sql('select count(*) from enterprise_ai_native_credential')).toBe('0');
});
