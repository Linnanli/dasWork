import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { command, loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-management.js';
import type { NativeLogView } from '../../src/api/enterprise/nativeLogTypes.js';

test.skip(process.env.MANAGEMENT_NATIVE_BROWSER !== 'true', 'Requires the pinned native runtime');

// Real native/Java/browser reads over explicit synthetic logs and mapping receipts, never writer evidence.
test('部门历史日志按原直属 Team 与当前授权过滤，分页分组不泄露子部门，调岗和撤权保持边界', async ({ page, admin, deployment }, testInfo) => {
  test.setTimeout(300_000);
  const parent = await admin.department('HISTORY-PARENT');
  const child = await admin.department('HISTORY-CHILD', { parentId: parent.id });
  const outside = await admin.department('HISTORY-OUTSIDE');
  let employee = await admin.person('history.employee', parent.id);
  employee = await admin.api('PUT', `/enterprise/people/${employee.id}`, command({ expectedVersion: employee.version, name: employee.name, departmentId: child.id }));
  employee = await admin.api('PUT', `/enterprise/people/${employee.id}`, command({ expectedVersion: employee.version, name: employee.name, departmentId: parent.id }));
  let managerPerson = await admin.person('history.manager', outside.id);
  await admin.activate(managerPerson);
  managerPerson = await admin.get(`/enterprise/people/${managerPerson.id}`);
  await admin.api('PUT', `/enterprise/people/${managerPerson.id}/role`, command({ expectedVersion: managerPerson.version,
    role: 'DEPARTMENT_ADMIN', managementScopes: [{ departmentId: parent.id, includeChildren: false }] }));
  const manager = await admin.login('history.manager');
  const reset = "(date_trunc('month',clock_timestamp() at time zone 'Asia/Shanghai')+interval '1 month') at time zone 'Asia/Shanghai'";
  await deployment.sql(`begin;
    insert into enterprise_ai_native_subject(id,subject_type,subject_id,native_id,organization_id,budget_id,team_id,initial_limit,initial_reset_at)
    values('${randomUUID()}','ORGANIZATION',1,'dw-history-org','dw-history-org','dw-history-org-budget',null,100,${reset}),
    ('${randomUUID()}','DEPARTMENT',${parent.id},'dw-history-parent','dw-history-org','dw-history-parent-budget','dw-history-parent-team',null,${reset}),
    ('${randomUUID()}','DEPARTMENT',${child.id},'dw-history-child','dw-history-org','dw-history-child-budget','dw-history-child-team',null,${reset}),
    ('${randomUUID()}','USER',${employee.id},'dw-history-user','dw-history-org',null,null,null,${reset});
    insert into enterprise_ai_native_write(id,subject_ref,action)
    select gen_random_uuid(),s.id,a.action from enterprise_ai_native_subject s cross join(values('CREATE_BUDGET'),('CREATE_ENTITY'),('CREATE_TEAM')) a(action)
    where a.action='CREATE_ENTITY' or a.action='CREATE_BUDGET' and subject_type<>'USER' or a.action='CREATE_TEAM' and subject_type='DEPARTMENT';
    update enterprise_ai_native_write set state='SEND_CLAIMED',version=version+1,claimed_at=clock_timestamp();
    update enterprise_ai_native_write set state='OBSERVED',version=version+1,observed_at=clock_timestamp();
    update enterprise_ai_native_subject set state='VERIFIED',version=version+1,verified_at=clock_timestamp();commit;`);
  const nativeSql = (sql: string) => deployment.compose(['exec', '-T', 'litellm-postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'native_keys', '-d', 'native_keys', '-At'], sql);
  await nativeSql(`insert into "LiteLLM_SpendLogs"(request_id,call_type,api_key,spend,prompt_tokens,completion_tokens,total_tokens,"startTime","endTime",model_group,model_id,"user",organization_id,team_id,request_tags,status)
    select 'history-'||i,'acompletion','synthetic-private-key',0.000000001,10,2,12,'2026-10-22 00:00:00'::timestamp+i*interval '1 second','2026-10-22 00:00:01'::timestamp+i*interval '1 second','history-route',
    case when i<=22 then 'allowed-deployment' else 'private-deployment' end,'dw-history-user','dw-history-org',
    case when i<=22 then 'dw-history-parent-team' else 'dw-history-child-team' end,
    '["dw-history-parent","dw-history-child"]'::jsonb,'success' from generate_series(1,32) i;
    insert into "LiteLLM_SpendLogs"(request_id,call_type,api_key,"startTime","endTime","user",organization_id,team_id,request_tags,status)
    values('unknown-team','acompletion','','2026-10-22 00:05:00','2026-10-22 00:05:01','dw-history-user','dw-history-org','unknown-team','["dw-history-parent"]','success'),
    ('missing-direct-tag','acompletion','','2026-10-22 00:05:02','2026-10-22 00:05:03','dw-history-user','dw-history-org','dw-history-parent-team','[]','success'),
    ('foreign-org','acompletion','','2026-10-22 00:05:04','2026-10-22 00:05:05','dw-history-user','foreign-org','dw-history-parent-team','["dw-history-parent"]','success');`);
  const beforeWrites = await deployment.sql('select (select count(*) from enterprise_command)+(select count(*) from enterprise_audit)+(select count(*) from enterprise_ai_origin_session)');
  const path = `/api/enterprise/ai/native-logs?startDate=2026-10-22&endDate=2026-10-22&employeeId=${employee.id}`;
  const headers = { Authorization: 'Bearer ' + manager.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_LOGS_V1' };
  const read = async (suffix = '') => {
    const response = await fetch(deployment.baseURL + path + suffix, { headers });
    expect(response.status).toBe(200);expect(response.headers.get('cache-control')).toBe('no-store');
    const raw = await response.text();
    for (const privateValue of ['private-deployment', 'synthetic-private-key', 'dw-history-parent-team', 'dw-history-child-team', 'foreign-org', 'unknown-team', 'missing-direct-tag']) expect(raw).not.toContain(privateValue);
    return JSON.parse(raw).data as NativeLogView;
  };
  const first = await read('&page=1&pageSize=20'), last = await read('&page=2&pageSize=20');
  expect(first.total).toBe(22);expect(first.rows).toHaveLength(20);expect(last.rows).toHaveLength(2);
  expect(first.deployments).toEqual(last.deployments);expect(first.deployments?.groups).toHaveLength(1);
  expect(first.deployments?.groups[0]?.totals.logRows).toBe('22');
  expect((await read(`&departmentId=${parent.id}`)).total).toBe(22);
  expect((await fetch(deployment.baseURL + path + `&departmentId=${child.id}`, { headers })).status).toBe(404);
  expect(await deployment.sql('select (select count(*) from enterprise_command)+(select count(*) from enterprise_audit)+(select count(*) from enterprise_ai_origin_session)')).toBe(beforeWrites);
  await loginPage(page, 'history.manager');await page.goto(`/system/user/${employee.id}?tab=usage`);
  const panel = page.getByRole('region', { name: '人员历史日志', exact: true });
  await expect(panel).toContainText('仅显示发生时直属部门在当前管理授权内的日志');
  await panel.getByLabel('人员日志起始日期', { exact: true }).fill('2026-10-22');
  await panel.getByLabel('人员日志结束日期', { exact: true }).fill('2026-10-22');
  const browserStarted = Date.now();
  const browserRead = page.waitForResponse(response => response.url().includes('/enterprise/ai/native-logs?'), { timeout: 45_000 });
  await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  const browserResponse = await browserRead;
  await browserResponse.finished();
  const browserBody = await browserResponse.json();
  await writeFile(testInfo.outputPath('scoped-browser-response.json'), JSON.stringify({
    status: browserResponse.status(), elapsedMs: Date.now() - browserStarted, body: browserBody
  }, null, 2));
  expect(browserResponse.status()).toBe(200);expect(browserBody.data.total).toBe(22);
  await expect(panel).toContainText('匹配的已核验日志 22 条');await expect(panel).not.toContainText('private-deployment');
  await panel.getByRole('button', { name: '下一页日志', exact: true }).click();await expect(panel).toContainText('第 2 页 / 2 页');
  await page.screenshot({ path: testInfo.outputPath('scoped-history.png'), fullPage: true });
  // A real business transfer removes the current person-detail entry, while original authorized history stays available.
  employee = await admin.api('PUT', `/enterprise/people/${employee.id}`, command({ expectedVersion: employee.version, name: employee.name, departmentId: outside.id }));
  await page.goto(`/system/user/${employee.id}?tab=usage`);
  await expect(page.getByText('人员不存在或不在当前管理范围', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: '人员历史日志', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '查询此人员的受权历史日志', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === '/admin/native-logs' && url.searchParams.get('employeeId') === employee.id);
  await expect(page.getByRole('menuitem', { name: /历史日志/ })).toBeVisible();
  const history = page.getByRole('main', { name: '受权历史日志', exact: true });
  await expect(history.getByLabel('日志员工编号', { exact: true })).toHaveValue(employee.id);
  await expect(history.getByLabel('日志员工编号', { exact: true })).toBeDisabled();
  await history.getByLabel('历史日志起始日期', { exact: true }).fill('2026-10-22');
  await history.getByLabel('历史日志结束日期', { exact: true }).fill('2026-10-22');
  await history.getByRole('button', { name: '查询原生日志', exact: true }).click();
  await expect(history).toContainText('匹配的已核验日志 22 条');
  await expect(history).not.toContainText('private-deployment');
  await history.getByRole('button', { name: '下一页日志', exact: true }).click();
  await expect(history).toContainText('第 2 页 / 2 页');
  await history.getByRole('button', { name: '取消固定员工筛选', exact: true }).click();
  await expect(history).not.toContainText('匹配的已核验日志');
  await expect(history.getByLabel('日志员工编号', { exact: true })).toBeEnabled();
  await history.getByLabel('历史日志起始日期', { exact: true }).fill('2026-10-22');
  await history.getByLabel('历史日志结束日期', { exact: true }).fill('2026-10-22');
  await history.getByRole('button', { name: '查询原生日志', exact: true }).click();
  await expect(history).toContainText('匹配的已核验日志 22 条');
  await history.getByLabel('日志员工编号', { exact: true }).fill(employee.id);
  await expect(history).not.toContainText('匹配的已核验日志');
  await history.getByRole('button', { name: '查询原生日志', exact: true }).click();
  await expect(history).toContainText('匹配的已核验日志 22 条');
  await page.screenshot({ path: testInfo.outputPath('moved-person-history-entry.png'), fullPage: true });
  // Explicit current-grant revocation without changing organization/auth versions exercises the post-read source.
  await deployment.sql(`delete from enterprise_management_scope where user_id=${managerPerson.id}`);
  expect((await fetch(deployment.baseURL + path, { headers })).status).toBe(404);
  await history.getByRole('button', { name: '查询原生日志', exact: true }).click();
  await expect(history).toContainText('日志读取失败，旧结果已隐藏');await expect(history).not.toContainText('匹配的已核验日志');
  await writeFile(testInfo.outputPath('scoped-history-proof.json'), JSON.stringify({
    accepted: true, explicitSyntheticLogs: 35, explicitMappingReceipts: true, nativeWriterEvidence: false, paidCalls: 0,
    formalAcceptance: false, selectedEmployee: employee.id, authorizedRows: first.total, pages: [first.rows.length, last.rows.length],
    directGrantExcludesDescendants: true, missingOwnershipExcluded: true, sameAncestorTagInsufficient: true,
    businessEmployeeTransfers: 3, movedOutPersonDetailDenied: true, standaloneHistoryEntryWorks: true, currentPersonLookupNotRequiredForLogQuery: true, currentOwnDepartmentGrantsNothing: true, scopeRevocationClearsBrowser: true,
    readPersistedNoCommandsOrAuditOrOrigin: true, deployments: first.deployments
  }, null, 2));
});
