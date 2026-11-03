import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-management.js';

test.skip(process.env.MANAGEMENT_NATIVE_BROWSER !== 'true', 'Requires explicitly pinned installed native runtime');

test('独立原生日志实际分页、历史归属、筛选及安全输出，无任务和 Key 前置', async ({ page, admin, deployment }, testInfo) => {
  test.setTimeout(240_000);
  const rootId = await deployment.sql('select root_dept_id from enterprise_instance where id=1');
  const userId = await deployment.sql('select first_admin_id from enterprise_instance where id=1');
  expect(rootId).toMatch(/^[1-9][0-9]*$/);expect(userId).toMatch(/^[1-9][0-9]*$/);
  const reset = "(date_trunc('month',clock_timestamp() at time zone 'Asia/Shanghai')+interval '1 month') at time zone 'Asia/Shanghai'";
  await deployment.sql(`begin;
    insert into enterprise_ai_native_subject(id,subject_type,subject_id,native_id,organization_id,budget_id,team_id,initial_limit,initial_reset_at)
    values('${randomUUID()}','ORGANIZATION',1,'dw-log-org','dw-log-org','dw-log-org-budget',null,100,${reset}),
    ('${randomUUID()}','DEPARTMENT',${rootId},'dw-log-root','dw-log-org','dw-log-root-budget','dw-log-current-team',100,${reset}),
    ('${randomUUID()}','USER',${userId},'dw-log-user','dw-log-org',null,null,null,${reset});
    insert into enterprise_ai_native_write(id,subject_ref,action)
    select gen_random_uuid(),s.id,a.action from enterprise_ai_native_subject s cross join(values('CREATE_BUDGET'),('CREATE_ENTITY'),('CREATE_TEAM')) a(action)
    where a.action='CREATE_ENTITY' or a.action='CREATE_BUDGET' and subject_type<>'USER' or a.action='CREATE_TEAM' and subject_type='DEPARTMENT';
    update enterprise_ai_native_write set state='SEND_CLAIMED',version=version+1,claimed_at=clock_timestamp();
    update enterprise_ai_native_write set state='OBSERVED',version=version+1,observed_at=clock_timestamp();
    update enterprise_ai_native_subject set state='VERIFIED',version=version+1,verified_at=clock_timestamp();
    insert into enterprise_ai_model(id,alias,display_name,native_model_id,native_model_route)
    values(51,'log-model','日志模型','${randomUUID()}','dw-model-51');commit;`);
  const nativeSql = (sql: string) => deployment.compose(['exec', '-T', 'native-postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'native_keys', '-d', 'native_keys', '-At'], sql);
  await nativeSql(`insert into "LiteLLM_SpendLogs"(request_id,litellm_call_id,call_type,api_key,spend,prompt_tokens,completion_tokens,total_tokens,"startTime","endTime",request_duration_ms,model,model_group,"user",organization_id,team_id,request_tags,status,metadata,messages,response)
    select 'log-'||i,'call-'||i,'acompletion','synthetic-private-key',0.000000001,10,2,12,'2026-10-22 00:00:00'::timestamp+i*interval '1 second','2026-10-22 00:00:01'::timestamp+i*interval '1 second',1000,'private-provider-model','dw-model-51','dw-log-user','dw-log-org','dw-log-old-team',
    '["dw-log-root","dw-log-child"]'::jsonb,case when i=1 then 'failure' else 'success' end,
    '{"error_information":{"error_code":"429","error_message":"private-canary"}}','{"prompt":"private-canary"}','{"answer":"private-canary"}' from generate_series(1,22) i;
    update "LiteLLM_SpendLogs" set request_tags='["dw-log-root","dw-log-child"]'::jsonb;
    insert into "LiteLLM_SpendLogs"(request_id,call_type,api_key,"startTime","endTime",organization_id,request_tags,status)
    values('foreign-request','acompletion','synthetic-private-foreign','2026-10-22 00:05:00','2026-10-22 00:05:01','foreign-org','[]','success'),
    ('before-start','acompletion','','2026-10-21 15:59:59.999','2026-10-21 16:00:00','dw-log-org','[]','success'),
    ('next-midnight','acompletion','','2026-10-22 16:00:00','2026-10-22 16:00:01','dw-log-org','[]','success');`);
  const headers = { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_LOGS_V1' };
  const url = deployment.baseURL + '/api/enterprise/ai/native-logs?startDate=2026-10-22&endDate=2026-10-22';
  const read = async (suffix: string) => {
    const response = await fetch(url + suffix, { headers });const text = await response.text();expect(response.status, text).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');expect(text).not.toContain('private-canary');expect(text).not.toContain('synthetic-private');
    expect(text).not.toContain('api_key');expect(text).not.toContain('foreign-org');expect(text).not.toContain('foreign-request');
    return JSON.parse(text).data;
  };
  const first = await read('&page=1&pageSize=20');expect(first.total).toBe(22);expect(first.rows).toHaveLength(20);
  const last = await read('&page=2&pageSize=20');expect(last.total).toBe(22);expect(last.rows).toHaveLength(2);
  const filtered = await read(`&employeeId=${userId}&departmentId=${rootId}&modelId=51&status=failure&requestId=call-1`);
  expect(filtered.total).toBe(1);expect(filtered.rows[0]).toMatchObject({ nativeRequestId: 'log-1', nativeCallId: 'call-1', model: 'dw-model-51', status: 'failure', errorCategory: 'RATE_LIMIT', durationMs: '1000', inputTokens: '10', outputTokens: '2', totalTokens: '12', currencyEvidence: 'UNVERIFIED' });
  expect(Number(filtered.rows[0].rawAmount)).toBe(1e-9);expect(filtered.completeness).toBe('UNCONFIRMED');
  const forbidden = await fetch(url + '&api_key=foreign', { headers });expect(forbidden.status).toBe(400);
  expect(await deployment.sql('select count(*) from enterprise_ai_native_request_hold')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('0');
  await loginPage(page, 'test.admin');await page.goto('/admin/home');
  await page.getByLabel('原生记录起始日期', { exact: true }).fill('2026-10-22');await page.getByLabel('原生记录结束日期', { exact: true }).fill('2026-10-22');
  await page.getByRole('button', { name: '查询日期', exact: true }).click();
  const panel = page.locator('section[aria-label="独立原生日志"]');
  await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();await expect(panel).toContainText('匹配的已核验日志 22 条');
  await panel.getByRole('button', { name: '下一页日志', exact: true }).click();await expect(panel).toContainText('第 2 页 / 2 页');
  await panel.getByLabel('日志请求或调用号', { exact: true }).fill('call-1');await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  await expect(panel).toContainText('匹配的已核验日志 1 条');await expect(panel).toContainText('RATE_LIMIT');await expect(panel).not.toContainText('private-canary');
  await page.screenshot({ path: testInfo.outputPath('native-logs.png'), fullPage: true });
  const proof = { explicitBusinessMappingFixtures: true, explicitSyntheticSpendLogs: true, paidInferenceCalls: 0, licenseMock: false, formalAcceptance: false,
    firstPageRows: first.rows.length, lastPageRows: last.rows.length, organizationTotal: first.total, historicalTagsMatched: filtered.total === 1,
    shanghaiRangeExcludesAdjacentRecords: first.total === 22, errorCategory: filtered.rows[0].errorCategory, currencyEvidence: filtered.currencyEvidence,
    noTaskOrSessionKeyPrerequisite: true, rawPrivateFieldsDisclosed: false };
  await writeFile(testInfo.outputPath('native-logs-proof.json'), JSON.stringify(proof, null, 2));
  await testInfo.attach('native-logs-proof', { path: testInfo.outputPath('native-logs-proof.json'), contentType: 'application/json' });
});

// Explicit public-response fixtures verify view lifetime only; they are not evidence of the native source.
test('日志读取失败隐藏旧值，筛选编辑和离开页面拒绝迟到响应，可手动重查', async ({ page, admin }) => {
  void admin;test.setTimeout(90_000);
  let mode: 'OK' | 'ERROR' | 'DELAY' = 'OK', release!: () => void, signal!: () => void;
  let started = new Promise<void>(resolve => { signal = resolve; });
  await page.route('**/api/enterprise/ai/native-logs?**', async route => {
    const params = new URL(route.request().url()).searchParams;
    if (mode === 'DELAY') { signal();await new Promise<void>(resolve => { release = resolve; }); }
    if (mode === 'ERROR') { await route.fulfill({ status: 503, json: { code: 503, errorCode: 'NATIVE_LOG_SOURCE_UNAVAILABLE', message: '日志暂不可用' } });return; }
    await route.fulfill({ json: { code: 200, data: { contractVersion: 'LITELLM_NATIVE_LOGS_V1',
      query: { startDate: params.get('startDate'), endDate: params.get('endDate'), employeeId: params.get('employeeId'), departmentId: params.get('departmentId'), modelId: params.get('modelId'), status: params.get('status'), requestId: params.get('requestId'), page: Number(params.get('page')), pageSize: Number(params.get('pageSize')) },
      rows: [{ nativeRequestId: 'fixture-request', nativeCallId: null, model: 'fixture-model', status: 'success', errorCategory: null,
        startedAt: params.get('startDate') + 'T01:00:00Z', endedAt: params.get('startDate') + 'T01:00:01Z', durationMs: '1000', inputTokens: '3', outputTokens: '2', totalTokens: '5', rawAmount: '0.1', currencyEvidence: 'UNVERIFIED', ttftState: 'STREAMING_MODE_UNVERIFIED' }],
      total: 1, totalPages: 1, source: 'LITELLM_SPEND_LOGS_V2', timezone: 'Asia/Shanghai', completeness: 'UNCONFIRMED', currencyEvidence: 'UNVERIFIED', observedAt: '2026-11-01T00:00:00Z', reasonCodes: [] } } }).catch(failure => {
      if (!route.request().failure()) throw failure;
    });
  });
  await loginPage(page, 'test.admin');await page.goto('/admin/home');const panel = page.locator('section[aria-label="独立原生日志"]');
  const button = panel.getByRole('button', { name: /查询原生日志/ });
  await button.click();await expect(panel).toContainText('fixture-request');
  await expect(button).not.toHaveClass(/ant-btn-loading/);
  mode = 'ERROR';await button.click();await expect(panel).toContainText('日志读取失败，旧结果已隐藏');await expect(panel).not.toContainText('fixture-request');
  mode = 'OK';await button.click();await expect(panel).toContainText('fixture-request');
  mode = 'DELAY';let response = page.waitForResponse(r => r.url().includes('/enterprise/ai/native-logs?'));
  await button.click();await started;await panel.getByLabel('日志员工编号', { exact: true }).fill('123');release();await (await response).finished();
  await expect(panel).not.toContainText('fixture-request');
  started = new Promise<void>(resolve => { signal = resolve; });
  await button.click();await started;await page.goto('/admin/ai-catalog');release();
  await expect(page.locator('section[aria-label="独立原生日志"]')).toHaveCount(0);
});
