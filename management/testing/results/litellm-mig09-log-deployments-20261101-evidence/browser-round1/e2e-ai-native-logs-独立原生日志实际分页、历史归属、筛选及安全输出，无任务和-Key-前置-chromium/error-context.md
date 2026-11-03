# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/ai-native-logs.spec.ts >> 独立原生日志实际分页、历史归属、筛选及安全输出，无任务和 Key 前置
- Location: tests/e2e/ai-native-logs.spec.ts:8:1

# Error details

```
Error: expect(received).toMatchObject(expected)

- Expected  - 1
+ Received  + 1

  Object {
    "inputTokens": "100",
    "logRows": "10",
-   "rawAmount": "0.000000010",
+   "rawAmount": "0.00000001",
  }
```

# Test source

```ts
  1   | import { createHash, randomUUID } from 'node:crypto';
  2   | import { readFile, writeFile } from 'node:fs/promises';
  3   | import { loginPage } from '../fixtures/enterprise.js';
  4   | import { test, expect } from '../fixtures/native-management.js';
  5   | 
  6   | test.skip(process.env.MANAGEMENT_NATIVE_BROWSER !== 'true', 'Requires explicitly pinned installed native runtime');
  7   | 
  8   | test('独立原生日志实际分页、历史归属、筛选及安全输出，无任务和 Key 前置', async ({ page, admin, deployment }, testInfo) => {
  9   |   test.setTimeout(240_000);
  10  |   const rootId = await deployment.sql('select root_dept_id from enterprise_instance where id=1');
  11  |   const userId = await deployment.sql('select first_admin_id from enterprise_instance where id=1');
  12  |   expect(rootId).toMatch(/^[1-9][0-9]*$/);expect(userId).toMatch(/^[1-9][0-9]*$/);
  13  |   const reset = "(date_trunc('month',clock_timestamp() at time zone 'Asia/Shanghai')+interval '1 month') at time zone 'Asia/Shanghai'";
  14  |   await deployment.sql(`begin;
  15  |     insert into enterprise_ai_native_subject(id,subject_type,subject_id,native_id,organization_id,budget_id,team_id,initial_limit,initial_reset_at)
  16  |     values('${randomUUID()}','ORGANIZATION',1,'dw-log-org','dw-log-org','dw-log-org-budget',null,100,${reset}),
  17  |     ('${randomUUID()}','DEPARTMENT',${rootId},'dw-log-root','dw-log-org','dw-log-root-budget','dw-log-current-team',100,${reset}),
  18  |     ('${randomUUID()}','USER',${userId},'dw-log-user','dw-log-org',null,null,null,${reset});
  19  |     insert into enterprise_ai_native_write(id,subject_ref,action)
  20  |     select gen_random_uuid(),s.id,a.action from enterprise_ai_native_subject s cross join(values('CREATE_BUDGET'),('CREATE_ENTITY'),('CREATE_TEAM')) a(action)
  21  |     where a.action='CREATE_ENTITY' or a.action='CREATE_BUDGET' and subject_type<>'USER' or a.action='CREATE_TEAM' and subject_type='DEPARTMENT';
  22  |     update enterprise_ai_native_write set state='SEND_CLAIMED',version=version+1,claimed_at=clock_timestamp();
  23  |     update enterprise_ai_native_write set state='OBSERVED',version=version+1,observed_at=clock_timestamp();
  24  |     update enterprise_ai_native_subject set state='VERIFIED',version=version+1,verified_at=clock_timestamp();
  25  |     insert into enterprise_ai_model(id,alias,display_name,native_model_id,native_model_route)
  26  |     values(51,'log-model','日志模型','${randomUUID()}','dw-model-51');commit;`);
  27  |   const nativeSql = (sql: string) => deployment.compose(['exec', '-T', 'native-postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'native_keys', '-d', 'native_keys', '-At'], sql);
  28  |   await nativeSql(`insert into "LiteLLM_SpendLogs"(request_id,litellm_call_id,call_type,api_key,spend,prompt_tokens,completion_tokens,total_tokens,"startTime","endTime",request_duration_ms,model,model_group,model_id,"user",organization_id,team_id,request_tags,status,metadata,messages,response)
  29  |     select 'log-'||i,'call-'||i,'acompletion','synthetic-private-key',0.000000001,10,2,12,'2026-10-22 00:00:00'::timestamp+i*interval '1 second','2026-10-22 00:00:01'::timestamp+i*interval '1 second',1000,'private-provider-model','dw-model-51',case when i<=12 then 'deployment-a' else 'deployment-b' end,'dw-log-user','dw-log-org','dw-log-old-team',
  30  |     '["dw-log-root","dw-log-child"]'::jsonb,case when i=1 then 'failure' else 'success' end,
  31  |     '{"error_information":{"error_code":"429","error_message":"private-canary"}}','{"prompt":"private-canary"}','{"answer":"private-canary"}' from generate_series(1,22) i;
  32  |     update "LiteLLM_SpendLogs" set request_tags='["dw-log-root","dw-log-child"]'::jsonb;
  33  |     insert into "LiteLLM_SpendLogs"(request_id,call_type,api_key,"startTime","endTime",organization_id,request_tags,status)
  34  |     values('foreign-request','acompletion','synthetic-private-foreign','2026-10-22 00:05:00','2026-10-22 00:05:01','foreign-org','[]','success'),
  35  |     ('before-start','acompletion','','2026-10-21 15:59:59.999','2026-10-21 16:00:00','dw-log-org','[]','success'),
  36  |     ('next-midnight','acompletion','','2026-10-22 16:00:00','2026-10-22 16:00:01','dw-log-org','[]','success');`);
  37  |   const headers = { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_LOGS_V1' };
  38  |   const url = deployment.baseURL + '/api/enterprise/ai/native-logs?startDate=2026-10-22&endDate=2026-10-22';
  39  |   const read = async (suffix: string) => {
  40  |     const response = await fetch(url + suffix, { headers });const text = await response.text();expect(response.status, text).toBe(200);
  41  |     expect(response.headers.get('cache-control')).toBe('no-store');expect(text).not.toContain('private-canary');expect(text).not.toContain('synthetic-private');
  42  |     expect(text).not.toContain('api_key');expect(text).not.toContain('foreign-org');expect(text).not.toContain('foreign-request');
  43  |     return JSON.parse(text).data;
  44  |   };
  45  |   const first = await read('&page=1&pageSize=20');expect(first.total).toBe(22);expect(first.rows).toHaveLength(20);
  46  |   const last = await read('&page=2&pageSize=20');expect(last.total).toBe(22);expect(last.rows).toHaveLength(2);
  47  |   expect(first.deployments).toEqual(last.deployments);expect(first.deployments).toMatchObject({ state: 'OBSERVED', dateBasis: 'LOG_START_TIME_ASIA_SHANGHAI', unassignedRows: '0' });
  48  |   const nativeProof = JSON.parse(await deployment.compose(['exec', '-T', 'native-management', 'python', '-c', `
  49  | import os,json,ssl,urllib.request,urllib.parse,hashlib
  50  | from decimal import Decimal
  51  | from importlib.metadata import distribution
  52  | source=distribution('litellm').locate_file('litellm/proxy/spend_tracking/spend_management_endpoints.py')
  53  | rows=[]
  54  | for page in (1,2):
  55  |     query=urllib.parse.urlencode(dict(start_date='2026-10-21 16:00:00',end_date='2026-10-22 16:00:00',page=page,page_size=20,sort_by='startTime',sort_order='desc'))
  56  |     request=urllib.request.Request('https://localhost:4000/spend/logs/v2?'+query,headers={'Authorization':'Bearer '+os.environ['LITELLM_MASTER_KEY']})
  57  |     data=json.load(urllib.request.urlopen(request,context=ssl.create_default_context(cafile='/test-native/ca.crt'),timeout=10))
  58  |     rows.extend(r for r in data['data'] if r.get('organization_id')=='dw-log-org' and r['request_id'].startswith('log-'))
  59  | groups=[]
  60  | for deployment in sorted(set(r['model_id'] for r in rows)):
  61  |     selected=[r for r in rows if r['model_id']==deployment]
  62  |     groups.append(dict(deploymentId=deployment,logRows=str(len(selected)),inputTokens=str(sum(r['prompt_tokens'] for r in selected)),rawAmount=format(sum((Decimal(str(r['spend'])) for r in selected),Decimal(0)),'f')))
  63  | print(json.dumps(dict(sourceSha256=hashlib.sha256(source.read_bytes()).hexdigest(),rows=len(rows),groups=groups)))
  64  | ` ]));
  65  |   expect(nativeProof.rows).toBe(22);
  66  |   const fixedSource = new URL('../../../../reference-projects/litellm/litellm/proxy/spend_tracking/spend_management_endpoints.py', import.meta.url);
  67  |   expect(nativeProof.sourceSha256).toBe(createHash('sha256').update(await readFile(fixedSource)).digest('hex'));
  68  |   for (const expected of nativeProof.groups) {
  69  |     const group = first.deployments.groups.find((g: { deploymentId: string }) => g.deploymentId === expected.deploymentId);
> 70  |     expect(group.totals).toMatchObject({ logRows: expected.logRows, inputTokens: expected.inputTokens, rawAmount: expected.rawAmount });
      |                          ^ Error: expect(received).toMatchObject(expected)
  71  |     expect(group.days).toHaveLength(1);expect(group.days[0].shanghaiDate).toBe('2026-10-22');expect(group.days[0].metrics).toEqual(group.totals);
  72  |   }
  73  |   const filtered = await read(`&employeeId=${userId}&departmentId=${rootId}&modelId=51&status=failure&requestId=call-1`);
  74  |   expect(filtered.total).toBe(1);expect(filtered.rows[0]).toMatchObject({ nativeRequestId: 'log-1', nativeCallId: 'call-1', model: 'dw-model-51', deploymentId: 'deployment-a', status: 'failure', errorCategory: 'RATE_LIMIT', durationMs: '1000', inputTokens: '10', outputTokens: '2', totalTokens: '12', currencyEvidence: 'UNVERIFIED' });
  75  |   expect(filtered.deployments.groups).toHaveLength(1);expect(filtered.deployments.groups[0].totals).toMatchObject({ logRows: '1', failedRows: '1' });
  76  |   expect(Number(filtered.rows[0].rawAmount)).toBe(1e-9);expect(filtered.completeness).toBe('UNCONFIRMED');
  77  |   const forbidden = await fetch(url + '&api_key=foreign', { headers });expect(forbidden.status).toBe(400);
  78  |   expect(await deployment.sql('select count(*) from enterprise_ai_native_request_hold')).toBe('0');
  79  |   expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('0');
  80  |   await loginPage(page, 'test.admin');await page.goto('/admin/home');
  81  |   let logReads = 0;page.on('request', request => { if (request.url().includes('/enterprise/ai/native-logs?')) logReads++; });
  82  |   await page.getByLabel('原生记录起始日期', { exact: true }).fill('2026-10-22');await page.getByLabel('原生记录结束日期', { exact: true }).fill('2026-10-22');
  83  |   await page.getByRole('button', { name: '查询日期', exact: true }).click();
  84  |   const panel = page.locator('section[aria-label="独立原生日志"]');
  85  |   await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();await expect(panel).toContainText('匹配的已核验日志 22 条');
  86  |   const groups = panel.locator('section[aria-label="日志部署分组"]');
  87  |   await expect(groups.getByRole('img', { name: '部署日志条数前十排行图', exact: true })).toBeVisible();
  88  |   const deploymentA = groups.locator('tr.ant-table-row').filter({ hasText: 'deployment-a' });
  89  |   await expect(deploymentA.getByRole('cell', { name: '12', exact: true })).toHaveCount(1);
  90  |   const beforeExpand = logReads;await deploymentA.locator('.ant-table-row-expand-icon').click();
  91  |   await expect(groups.locator('section[aria-label="deployment-a上海日期明细"]')).toContainText('2026-10-22');
  92  |   expect(logReads).toBe(beforeExpand);
  93  |   await panel.getByRole('button', { name: '下一页日志', exact: true }).click();await expect(panel).toContainText('第 2 页 / 2 页');
  94  |   await panel.getByLabel('日志请求或调用号', { exact: true }).fill('call-1');await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  95  |   await expect(panel).toContainText('匹配的已核验日志 1 条');await expect(panel).toContainText('RATE_LIMIT');await expect(panel).not.toContainText('private-canary');
  96  |   await page.screenshot({ path: testInfo.outputPath('native-logs.png'), fullPage: true });
  97  |   const proof = { explicitBusinessMappingFixtures: true, explicitSyntheticSpendLogs: true, paidInferenceCalls: 0, licenseMock: false, formalAcceptance: false,
  98  |     firstPageRows: first.rows.length, lastPageRows: last.rows.length, organizationTotal: first.total, historicalTagsMatched: filtered.total === 1,
  99  |     shanghaiRangeExcludesAdjacentRecords: first.total === 22, errorCategory: filtered.rows[0].errorCategory, currencyEvidence: filtered.currencyEvidence,
  100 |     noTaskOrSessionKeyPrerequisite: true, rawPrivateFieldsDisclosed: false, deploymentsCoverBothBusinessPages: true,
  101 |     deploymentSource: nativeProof, deploymentReference: first.deployments, chartAndShanghaiDayVisible: true, expansionReadCount: 0 };
  102 |   await writeFile(testInfo.outputPath('native-logs-proof.json'), JSON.stringify(proof, null, 2));
  103 |   await testInfo.attach('native-logs-proof', { path: testInfo.outputPath('native-logs-proof.json'), contentType: 'application/json' });
  104 | });
  105 | 
  106 | // Explicit public-response fixtures verify view lifetime only; they are not evidence of the native source.
  107 | test('日志读取失败隐藏旧值，筛选编辑和离开页面拒绝迟到响应，可手动重查', async ({ page, admin }) => {
  108 |   void admin;test.setTimeout(90_000);
  109 |   let mode: 'OK' | 'ERROR' | 'DELAY' = 'OK', release!: () => void, signal!: () => void;
  110 |   let started = new Promise<void>(resolve => { signal = resolve; });
  111 |   await page.route('**/api/enterprise/ai/native-logs?**', async route => {
  112 |     const params = new URL(route.request().url()).searchParams;
  113 |     if (mode === 'DELAY') { signal();await new Promise<void>(resolve => { release = resolve; }); }
  114 |     if (mode === 'ERROR') { await route.fulfill({ status: 503, json: { code: 503, errorCode: 'NATIVE_LOG_SOURCE_UNAVAILABLE', message: '日志暂不可用' } });return; }
  115 |     await route.fulfill({ json: { code: 200, data: { contractVersion: 'LITELLM_NATIVE_LOGS_V1',
  116 |       query: { startDate: params.get('startDate'), endDate: params.get('endDate'), employeeId: params.get('employeeId'), departmentId: params.get('departmentId'), modelId: params.get('modelId'), status: params.get('status'), requestId: params.get('requestId'), page: Number(params.get('page')), pageSize: Number(params.get('pageSize')) },
  117 |       rows: [{ nativeRequestId: 'fixture-request', nativeCallId: null, model: 'fixture-model', deploymentId: 'fixture-deployment', status: 'success', errorCategory: null,
  118 |         startedAt: params.get('startDate') + 'T01:00:00Z', endedAt: params.get('startDate') + 'T01:00:01Z', durationMs: '1000', inputTokens: '3', outputTokens: '2', totalTokens: '5', rawAmount: '0.1', currencyEvidence: 'UNVERIFIED', ttftState: 'STREAMING_MODE_UNVERIFIED' }],
  119 |       total: 1, totalPages: 1, source: 'LITELLM_SPEND_LOGS_V2', timezone: 'Asia/Shanghai', completeness: 'UNCONFIRMED', currencyEvidence: 'UNVERIFIED', observedAt: '2026-11-01T00:00:00Z', reasonCodes: [],
  120 |       deployments: { state: 'OBSERVED', dateBasis: 'LOG_START_TIME_ASIA_SHANGHAI', unassignedRows: '0', reasonCode: null, groups: [{ deploymentId: 'fixture-deployment',
  121 |         totals: { logRows: '1', successfulRows: '1', failedRows: '0', unrecognizedRows: '0', inputTokens: '3', outputTokens: '2', totalTokens: '5', rawAmount: '0.1' },
  122 |         days: [{ shanghaiDate: params.get('startDate'), metrics: { logRows: '1', successfulRows: '1', failedRows: '0', unrecognizedRows: '0', inputTokens: '3', outputTokens: '2', totalTokens: '5', rawAmount: '0.1' } }] }] }
  123 |       } } }).catch(failure => {
  124 |       if (!route.request().failure()) throw failure;
  125 |     });
  126 |   });
  127 |   await loginPage(page, 'test.admin');await page.goto('/admin/home');const panel = page.locator('section[aria-label="独立原生日志"]');
  128 |   const button = panel.getByRole('button', { name: /查询原生日志/ });
  129 |   await button.click();await expect(panel).toContainText('fixture-request');
  130 |   await expect(panel.locator('section[aria-label="日志部署分组"]')).toContainText('fixture-deployment');
  131 |   await expect(button).not.toHaveClass(/ant-btn-loading/);
  132 |   mode = 'ERROR';await button.click();await expect(panel).toContainText('日志读取失败，旧结果已隐藏');await expect(panel).not.toContainText('fixture-request');
  133 |   await expect(panel.locator('section[aria-label="日志部署分组"]')).toHaveCount(0);
  134 |   mode = 'OK';await button.click();await expect(panel).toContainText('fixture-request');
  135 |   mode = 'DELAY';let response = page.waitForResponse(r => r.url().includes('/enterprise/ai/native-logs?'));
  136 |   await button.click();await started;await panel.getByLabel('日志员工编号', { exact: true }).fill('123');release();await (await response).finished();
  137 |   await expect(panel).not.toContainText('fixture-request');
  138 |   await expect(panel.locator('section[aria-label="日志部署分组"]')).toHaveCount(0);
  139 |   started = new Promise<void>(resolve => { signal = resolve; });
  140 |   await button.click();await started;await page.goto('/admin/ai-catalog');release();
  141 |   await expect(page.locator('section[aria-label="独立原生日志"]')).toHaveCount(0);
  142 | });
  143 | 
```