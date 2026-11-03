# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/ai-scoped-log-history-native.spec.ts >> 部门历史日志按原直属 Team 与当前授权过滤，分页分组不泄露子部门，调岗和撤权保持边界
- Location: tests/e2e/ai-scoped-log-history-native.spec.ts:10:1

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: getByRole('region', { name: '人员历史日志', exact: true })
Expected substring: "匹配的已核验日志 22 条"
Received string:    "查询此员工的原生日志参考，可按历史部门、模型及状态筛选。日志条数不是完整调用次数，不与当前预算或企业日聚合相加。仅显示发生时直属部门在当前管理授权内的日志当前员工主部门不能授权读取其全部历史；缺少可靠部门标识的记录不展示，空结果不表示未使用。部门日聚合及人员完整统计仍未接入。人员日志起始日期人员日志结束日期按上方日期范围查询，日期采用上海时间。记录为空不能证明未执行或零费用；原生成功不代表业务完成，金额币种与记录完整性尚未核验。当前员工编号：2117170730837925888。历史部门按日志发生时归属筛选，不随当前主部门搬移。员工编号部门编号模型编号请求或调用号原生状态查询原生日志"
Timeout: 15000ms

Call log:
  - Expect "toContainText" getByRole('region', { name: '人员历史日志', exact: true }) with timeout 15000ms
  - waiting for getByRole('region', { name: '人员历史日志', exact: true })
    33 × locator resolved to <section aria-label="人员历史日志">…</section>
       - unexpected value "查询此员工的原生日志参考，可按历史部门、模型及状态筛选。日志条数不是完整调用次数，不与当前预算或企业日聚合相加。仅显示发生时直属部门在当前管理授权内的日志当前员工主部门不能授权读取其全部历史；缺少可靠部门标识的记录不展示，空结果不表示未使用。部门日聚合及人员完整统计仍未接入。人员日志起始日期人员日志结束日期按上方日期范围查询，日期采用上海时间。记录为空不能证明未执行或零费用；原生成功不代表业务完成，金额币种与记录完整性尚未核验。当前员工编号：2117170730837925888。历史部门按日志发生时归属筛选，不随当前主部门搬移。员工编号部门编号模型编号请求或调用号原生状态查询原生日志"

```

```yaml
- region "人员历史日志":
  - text: 查询此员工的原生日志参考，可按历史部门、模型及状态筛选。日志条数不是完整调用次数，不与当前预算或企业日聚合相加。
  - alert: 仅显示发生时直属部门在当前管理授权内的日志 当前员工主部门不能授权读取其全部历史；缺少可靠部门标识的记录不展示，空结果不表示未使用。部门日聚合及人员完整统计仍未接入。
  - text: "人员日志起始日期 :"
  - textbox "人员日志起始日期": 2026-10-22
  - text: "人员日志结束日期 :"
  - textbox "人员日志结束日期": 2026-10-22
  - region "独立原生日志":
    - text: "按上方日期范围查询，日期采用上海时间。记录为空不能证明未执行或零费用；原生成功不代表业务完成，金额币种与记录完整性尚未核验。 当前员工编号：2117170730837925888。历史部门按日志发生时归属筛选，不随当前主部门搬移。 员工编号 :"
    - textbox "日志员工编号" [disabled]: "2117170730837925888"
    - text: "部门编号 :"
    - textbox "日志部门编号"
    - text: "模型编号 :"
    - textbox "日志模型编号"
    - text: "请求或调用号 :"
    - textbox "日志请求或调用号"
    - text: "原生状态 :"
    - combobox "日志原生状态"
    - img "down"
    - button "loading 查询原生日志":
      - img "loading"
      - text: 查询原生日志
```

# Test source

```ts
  1  | import { randomUUID } from 'node:crypto';
  2  | import { writeFile } from 'node:fs/promises';
  3  | import { command, loginPage } from '../fixtures/enterprise.js';
  4  | import { test, expect } from '../fixtures/native-management.js';
  5  | import type { NativeLogView } from '../../src/api/enterprise/nativeLogTypes.js';
  6  | 
  7  | test.skip(process.env.MANAGEMENT_NATIVE_BROWSER !== 'true', 'Requires the pinned native runtime');
  8  | 
  9  | // Real native/Java/browser reads over explicit synthetic logs and mapping receipts, never writer evidence.
  10 | test('部门历史日志按原直属 Team 与当前授权过滤，分页分组不泄露子部门，调岗和撤权保持边界', async ({ page, admin, deployment }, testInfo) => {
  11 |   test.setTimeout(300_000);
  12 |   const parent = await admin.department('HISTORY-PARENT');
  13 |   const child = await admin.department('HISTORY-CHILD', { parentId: parent.id });
  14 |   const outside = await admin.department('HISTORY-OUTSIDE');
  15 |   let employee = await admin.person('history.employee', parent.id);
  16 |   employee = await admin.api('PUT', `/enterprise/people/${employee.id}`, command({ expectedVersion: employee.version, name: employee.name, departmentId: child.id }));
  17 |   employee = await admin.api('PUT', `/enterprise/people/${employee.id}`, command({ expectedVersion: employee.version, name: employee.name, departmentId: parent.id }));
  18 |   let managerPerson = await admin.person('history.manager', outside.id);
  19 |   await admin.activate(managerPerson);
  20 |   managerPerson = await admin.get(`/enterprise/people/${managerPerson.id}`);
  21 |   await admin.api('PUT', `/enterprise/people/${managerPerson.id}/role`, command({ expectedVersion: managerPerson.version,
  22 |     role: 'DEPARTMENT_ADMIN', managementScopes: [{ departmentId: parent.id, includeChildren: false }] }));
  23 |   const manager = await admin.login('history.manager');
  24 |   const reset = "(date_trunc('month',clock_timestamp() at time zone 'Asia/Shanghai')+interval '1 month') at time zone 'Asia/Shanghai'";
  25 |   await deployment.sql(`begin;
  26 |     insert into enterprise_ai_native_subject(id,subject_type,subject_id,native_id,organization_id,budget_id,team_id,initial_limit,initial_reset_at)
  27 |     values('${randomUUID()}','ORGANIZATION',1,'dw-history-org','dw-history-org','dw-history-org-budget',null,100,${reset}),
  28 |     ('${randomUUID()}','DEPARTMENT',${parent.id},'dw-history-parent','dw-history-org','dw-history-parent-budget','dw-history-parent-team',null,${reset}),
  29 |     ('${randomUUID()}','DEPARTMENT',${child.id},'dw-history-child','dw-history-org','dw-history-child-budget','dw-history-child-team',null,${reset}),
  30 |     ('${randomUUID()}','USER',${employee.id},'dw-history-user','dw-history-org',null,null,null,${reset});
  31 |     insert into enterprise_ai_native_write(id,subject_ref,action)
  32 |     select gen_random_uuid(),s.id,a.action from enterprise_ai_native_subject s cross join(values('CREATE_BUDGET'),('CREATE_ENTITY'),('CREATE_TEAM')) a(action)
  33 |     where a.action='CREATE_ENTITY' or a.action='CREATE_BUDGET' and subject_type<>'USER' or a.action='CREATE_TEAM' and subject_type='DEPARTMENT';
  34 |     update enterprise_ai_native_write set state='SEND_CLAIMED',version=version+1,claimed_at=clock_timestamp();
  35 |     update enterprise_ai_native_write set state='OBSERVED',version=version+1,observed_at=clock_timestamp();
  36 |     update enterprise_ai_native_subject set state='VERIFIED',version=version+1,verified_at=clock_timestamp();commit;`);
  37 |   const nativeSql = (sql: string) => deployment.compose(['exec', '-T', 'native-postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'native_keys', '-d', 'native_keys', '-At'], sql);
  38 |   await nativeSql(`insert into "LiteLLM_SpendLogs"(request_id,call_type,api_key,spend,prompt_tokens,completion_tokens,total_tokens,"startTime","endTime",model_group,model_id,"user",organization_id,team_id,request_tags,status)
  39 |     select 'history-'||i,'acompletion','synthetic-private-key',0.000000001,10,2,12,'2026-10-22 00:00:00'::timestamp+i*interval '1 second','2026-10-22 00:00:01'::timestamp+i*interval '1 second','history-route',
  40 |     case when i<=22 then 'allowed-deployment' else 'private-deployment' end,'dw-history-user','dw-history-org',
  41 |     case when i<=22 then 'dw-history-parent-team' else 'dw-history-child-team' end,
  42 |     '["dw-history-parent","dw-history-child"]'::jsonb,'success' from generate_series(1,32) i;
  43 |     insert into "LiteLLM_SpendLogs"(request_id,call_type,api_key,"startTime","endTime","user",organization_id,team_id,request_tags,status)
  44 |     values('unknown-team','acompletion','','2026-10-22 00:05:00','2026-10-22 00:05:01','dw-history-user','dw-history-org','unknown-team','["dw-history-parent"]','success'),
  45 |     ('missing-direct-tag','acompletion','','2026-10-22 00:05:02','2026-10-22 00:05:03','dw-history-user','dw-history-org','dw-history-parent-team','[]','success'),
  46 |     ('foreign-org','acompletion','','2026-10-22 00:05:04','2026-10-22 00:05:05','dw-history-user','foreign-org','dw-history-parent-team','["dw-history-parent"]','success');`);
  47 |   const beforeWrites = await deployment.sql('select (select count(*) from enterprise_command)+(select count(*) from enterprise_audit)+(select count(*) from enterprise_ai_origin_session)');
  48 |   const path = `/api/enterprise/ai/native-logs?startDate=2026-10-22&endDate=2026-10-22&employeeId=${employee.id}`;
  49 |   const headers = { Authorization: 'Bearer ' + manager.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_LOGS_V1' };
  50 |   const read = async (suffix = '') => {
  51 |     const response = await fetch(deployment.baseURL + path + suffix, { headers });
  52 |     expect(response.status).toBe(200);expect(response.headers.get('cache-control')).toBe('no-store');
  53 |     const raw = await response.text();
  54 |     for (const privateValue of ['private-deployment', 'synthetic-private-key', 'dw-history-parent-team', 'dw-history-child-team', 'foreign-org', 'unknown-team', 'missing-direct-tag']) expect(raw).not.toContain(privateValue);
  55 |     return JSON.parse(raw).data as NativeLogView;
  56 |   };
  57 |   const first = await read('&page=1&pageSize=20'), last = await read('&page=2&pageSize=20');
  58 |   expect(first.total).toBe(22);expect(first.rows).toHaveLength(20);expect(last.rows).toHaveLength(2);
  59 |   expect(first.deployments).toEqual(last.deployments);expect(first.deployments?.groups).toHaveLength(1);
  60 |   expect(first.deployments?.groups[0]?.totals.logRows).toBe('22');
  61 |   expect((await read(`&departmentId=${parent.id}`)).total).toBe(22);
  62 |   expect((await fetch(deployment.baseURL + path + `&departmentId=${child.id}`, { headers })).status).toBe(404);
  63 |   expect(await deployment.sql('select (select count(*) from enterprise_command)+(select count(*) from enterprise_audit)+(select count(*) from enterprise_ai_origin_session)')).toBe(beforeWrites);
  64 |   await loginPage(page, 'history.manager');await page.goto(`/system/user/${employee.id}?tab=usage`);
  65 |   const panel = page.getByRole('region', { name: '人员历史日志', exact: true });
  66 |   await expect(panel).toContainText('仅显示发生时直属部门在当前管理授权内的日志');
  67 |   await panel.getByLabel('人员日志起始日期', { exact: true }).fill('2026-10-22');
  68 |   await panel.getByLabel('人员日志结束日期', { exact: true }).fill('2026-10-22');
  69 |   const browserStarted = Date.now();
  70 |   const browserRead = page.waitForResponse(response => response.url().includes('/enterprise/ai/native-logs?'), { timeout: 45_000 });
  71 |   await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  72 |   const browserResponse = await browserRead;
  73 |   await browserResponse.finished();
  74 |   const browserBody = await browserResponse.json();
  75 |   await writeFile(testInfo.outputPath('scoped-browser-response.json'), JSON.stringify({
  76 |     status: browserResponse.status(), elapsedMs: Date.now() - browserStarted, body: browserBody
  77 |   }, null, 2));
  78 |   expect(browserResponse.status()).toBe(200);expect(browserBody.data.total).toBe(22);
> 79 |   await expect(panel).toContainText('匹配的已核验日志 22 条');await expect(panel).not.toContainText('private-deployment');
     |                       ^ Error: expect(locator).toContainText(expected) failed
  80 |   await panel.getByRole('button', { name: '下一页日志', exact: true }).click();await expect(panel).toContainText('第 2 页 / 2 页');
  81 |   await page.screenshot({ path: testInfo.outputPath('scoped-history.png'), fullPage: true });
  82 |   // Explicit current-grant revocation without changing organization/auth versions exercises the post-read source.
  83 |   await deployment.sql(`delete from enterprise_management_scope where user_id=${managerPerson.id}`);
  84 |   expect((await fetch(deployment.baseURL + path, { headers })).status).toBe(404);
  85 |   await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  86 |   await expect(panel).toHaveCount(0);await expect(page.getByText('没有权限查看此人员', { exact: true })).toBeVisible();
  87 |   await writeFile(testInfo.outputPath('scoped-history-proof.json'), JSON.stringify({
  88 |     accepted: true, explicitSyntheticLogs: 35, explicitMappingReceipts: true, nativeWriterEvidence: false, paidCalls: 0,
  89 |     formalAcceptance: false, selectedEmployee: employee.id, authorizedRows: first.total, pages: [first.rows.length, last.rows.length],
  90 |     directGrantExcludesDescendants: true, missingOwnershipExcluded: true, sameAncestorTagInsufficient: true,
  91 |     businessEmployeeTransfers: 2, currentOwnDepartmentGrantsNothing: true, scopeRevocationClearsBrowser: true,
  92 |     readPersistedNoCommandsOrAuditOrOrigin: true, deployments: first.deployments
  93 |   }, null, 2));
  94 | });
  95 | 
```