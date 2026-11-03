# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/ai-department-usage-native.spec.ts >> 固定运行时部门单 Tag 完整分页、同日合并与部门历史权限，预算周期独立
- Location: tests/e2e/ai-department-usage-native.spec.ts:11:1

# Error details

```
Error: expect(received).toMatchObject(expected)

- Expected  - 13
+ Received  +  2

  Object {
    "currencyEvidence": "UNVERIFIED",
    "dayBoundary": "UNVERIFIED",
    "historicalScope": "ENTERPRISE_WIDE",
-   "nativeReference": Object {
-     "pages": 3,
-     "totals": Object {
-       "cacheCreationInputTokens": "402",
-       "cacheReadInputTokens": "1407",
-       "inputTokens": "20100",
-       "nativeCalls": "201",
-       "outputTokens": "4020",
-       "rawSpend": "25.125",
-       "totalTokens": "24120",
-     },
-   },
+   "nativeReference": null,
    "paginationConsistency": "UNCONFIRMED",
-   "state": "OBSERVED",
+   "state": "UNKNOWN",
  }
```

# Test source

```ts
  1  | import { randomUUID } from 'node:crypto';
  2  | import { writeFile } from 'node:fs/promises';
  3  | import { command, loginPage } from '../fixtures/enterprise.js';
  4  | import { test, expect } from '../fixtures/native-management.js';
  5  | import type { DepartmentUsage } from '../../src/api/enterprise/departmentUsageTypes.js';
  6  | 
  7  | test.skip(process.env.MANAGEMENT_NATIVE_BROWSER !== 'true' || process.env.MANAGEMENT_NATIVE_TAG_USAGE !== 'true',
  8  |   'Requires an explicitly pinned installed runtime and isolated diagnostic mapping');
  9  | 
  10 | // Actual browser/public Java/TLS/native query. Daily rows below are explicit fixtures, not model-derived usage.
  11 | test('固定运行时部门单 Tag 完整分页、同日合并与部门历史权限，预算周期独立', async ({ page, admin, deployment }, testInfo) => {
  12 |   test.setTimeout(240_000);
  13 |   const parent = await admin.department('TAG-PARENT'), leaf = await admin.department('TAG-LEAF', { parentId: parent.id });
  14 |   const outside = await admin.department('TAG-OUTSIDE');
  15 |   const reset = "(date_trunc('month',clock_timestamp() at time zone 'Asia/Shanghai')+interval '1 month') at time zone 'Asia/Shanghai'";
  16 |   // Explicit mapping/observation fixtures, honoring all immutable-state triggers; not subject-provisioning evidence.
  17 |   await deployment.sql(`begin;
  18 |     insert into enterprise_ai_native_subject(id,subject_type,subject_id,native_id,organization_id,budget_id,team_id,initial_limit,initial_reset_at)
  19 |     values('${randomUUID()}','ORGANIZATION',1,'dw-tag-business','dw-tag-business','dw-tag-budget-org',null,100,${reset}),
  20 |     ('${randomUUID()}','DEPARTMENT',${parent.id},'dw-tag-parent','dw-tag-business','dw-tag-budget-parent','dw-tag-team-parent',null,${reset}),
  21 |     ('${randomUUID()}','DEPARTMENT',${leaf.id},'dw-tag-leaf','dw-tag-business','dw-tag-budget-leaf','dw-tag-team-leaf',null,${reset});
  22 |     insert into enterprise_ai_native_write(id,subject_ref,action)
  23 |     select gen_random_uuid(),s.id,a.action from enterprise_ai_native_subject s cross join(values('CREATE_BUDGET'),('CREATE_ENTITY'),('CREATE_TEAM')) a(action)
  24 |     where s.native_id in('dw-tag-business','dw-tag-parent','dw-tag-leaf') and (a.action<>'CREATE_TEAM' or s.subject_type='DEPARTMENT');
  25 |     update enterprise_ai_native_write set state='SEND_CLAIMED',version=version+1,claimed_at=clock_timestamp();
  26 |     update enterprise_ai_native_write set state='OBSERVED',version=version+1,observed_at=clock_timestamp();
  27 |     update enterprise_ai_native_subject set state='VERIFIED',version=version+1,verified_at=clock_timestamp();commit;`);
  28 |   const nativeSql = (sql: string) => deployment.compose(['exec', '-T', 'native-postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'native_keys', '-d', 'native_keys', '-At'], sql);
  29 |   await nativeSql(`insert into "LiteLLM_DailyTagSpend"(id,tag,date,api_key,model,custom_llm_provider,prompt_tokens,completion_tokens,cache_read_input_tokens,cache_creation_input_tokens,spend,api_requests,successful_requests,failed_requests,updated_at)
  30 |     select tag||'-'||i,tag,case when i<=100 then '2026-10-21' else '2026-10-22' end,'synthetic-private-key-'||i,'synthetic-model','openai',100,20,7,2,0.125,1,1,0,now()
  31 |     from generate_series(1,201) i cross join (values('dw-tag-parent'),('dw-tag-leaf')) t(tag);
  32 |     insert into "LiteLLM_DailyTagSpend"(id,tag,date,api_key,spend,api_requests,updated_at)
  33 |     values('foreign-fixture','dw-tag-foreign','2026-10-22','synthetic-private-foreign',999,999,now()),
  34 |     ('date-outside-fixture','dw-tag-parent','2026-09-30','synthetic-private-before',888,888,now());`);
  35 |   const root = `/enterprise/ai/usage/departments/${parent.id}`, dates = '?startDate=2026-10-21&endDate=2026-10-22';
  36 |   const headers = { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_DEPARTMENT_USAGE_V1' };
  37 |   const response = await fetch(deployment.baseURL + '/api' + root + dates, { headers });expect(response.status).toBe(200);
  38 |   const raw = await response.text(), view = JSON.parse(raw).data as DepartmentUsage;
  39 |   await testInfo.attach('public-tag-view.json', { body: JSON.stringify(view), contentType: 'application/json' });
  40 |   const probe = await deployment.compose(['exec', '-T', 'native-management', 'python', '-c', `
  41 | import json,os,ssl,urllib.request,urllib.error
  42 | request=urllib.request.Request('https://localhost:4000/tag/daily/activity?tags=dw-tag-parent&start_date=2026-10-21&end_date=2026-10-22&page=1&page_size=100',headers={'Authorization':'Bearer '+os.environ['LITELLM_MASTER_KEY']})
  43 | try:
  44 |  with urllib.request.urlopen(request,context=ssl.create_default_context(cafile='/test-native/ca.crt'),timeout=15) as response:
  45 |   raw=response.read(); body=json.loads(raw)
  46 |   print(json.dumps({'status':response.status,'bytes':len(raw),'metadata':body.get('metadata'),'days':[{'date':r.get('date'),'metrics':r.get('metrics'),'entities':list(r.get('breakdown',{}).get('entities',{}))} for r in body.get('results',[])]}))
  47 | except urllib.error.HTTPError as error: print(json.dumps({'status':error.code}))
  48 | `]);
  49 |   await testInfo.attach('native-tag-source-probe.json', { body: probe, contentType: 'application/json' });
> 50 |   expect(view).toMatchObject({ state: 'OBSERVED', historicalScope: 'ENTERPRISE_WIDE', dayBoundary: 'UNVERIFIED', currencyEvidence: 'UNVERIFIED', paginationConsistency: 'UNCONFIRMED',
     |                ^ Error: expect(received).toMatchObject(expected)
  51 |     nativeReference: { pages: 3, totals: { nativeCalls: '201', inputTokens: '20100', outputTokens: '4020', totalTokens: '24120', cacheReadInputTokens: '1407', cacheCreationInputTokens: '402', rawSpend: '25.125' } } });
  52 |   expect(view.nativeReference!.days.map(day => [day.nativeDate, day.counters.nativeCalls])).toEqual([['2026-10-21', '100'], ['2026-10-22', '101']]);
  53 |   expect(raw).not.toContain('synthetic-private');expect(raw).not.toContain('dw-tag-parent');
  54 |   for (const extra of ['&tags=dw-tag-foreign', '&api_key=synthetic-private-foreign', '&page=2', '&startDate=2026-10-20'])
  55 |     expect((await fetch(deployment.baseURL + '/api' + root + dates + extra, { headers })).status).toBe(400);
  56 | 
  57 |   let person = await admin.person('tag.manager', outside.id);const employeeSession = await admin.activate(person);
  58 |   expect((await fetch(deployment.baseURL + '/api' + root + dates, { headers: { ...headers, Authorization: 'Bearer ' + employeeSession.token } })).status).toBe(403);
  59 |   person = await admin.get(`/enterprise/people/${person.id}`);
  60 |   await admin.api('PUT', `/enterprise/people/${person.id}/role`, command({ expectedVersion: person.version, role: 'DEPARTMENT_ADMIN', managementScopes: [{ departmentId: parent.id, includeChildren: false }] }));
  61 |   const manager = await admin.login('tag.manager'), managerHeaders = { ...headers, Authorization: 'Bearer ' + manager.token };
  62 |   const scoped = await fetch(deployment.baseURL + '/api' + root + dates, { headers: managerHeaders });expect(scoped.status).toBe(200);
  63 |   expect((await scoped.json()).data).toMatchObject({ state: 'UNSUPPORTED', nativeReference: null, historicalScope: 'UNSUPPORTED' });
  64 |   expect((await fetch(deployment.baseURL + '/api' + root.replace(parent.id, leaf.id) + dates, { headers: managerHeaders })).status).toBe(404);
  65 |   expect((await fetch(deployment.baseURL + '/api' + root.replace(parent.id, outside.id) + dates, { headers: managerHeaders })).status).toBe(404);
  66 | 
  67 |   await loginPage(page, deployment.baseURL);
  68 |   await page.goto(deployment.baseURL + `/admin/budgets?subjectType=DEPARTMENT&subjectId=${parent.id}`);
  69 |   const card = page.locator('[aria-label="部门日期统计"]');
  70 |   await expect(card).toBeVisible();
  71 |   await page.getByLabel('部门统计起始日期', { exact: true }).fill('2026-10-21');
  72 |   await page.getByLabel('部门统计结束日期', { exact: true }).fill('2026-10-22');
  73 |   await page.getByRole('button', { name: '查询部门日期', exact: true }).click();
  74 |   await expect(card.getByText('25.125', { exact: true })).toBeVisible();await expect(card.getByText('1407', { exact: true })).toBeVisible();
  75 |   await expect(card.getByText('已读取 3 页；', { exact: false })).toBeVisible();
  76 |   await testInfo.attach('department-usage.png', { body: await card.screenshot(), contentType: 'image/png' });
  77 |   const budgetResponse = await fetch(deployment.baseURL + `/api/enterprise/ai/budgets/effective?subjectType=DEPARTMENT&subjectId=${parent.id}`,
  78 |     { headers: { ...headers, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' } });
  79 |   expect(budgetResponse.status).toBe(200);const budget = (await budgetResponse.json()).data;
  80 |   expect(budget.cycleMode).toBe('CURRENT');expect(budget.layers.at(-1).nativeSpend).toBeNull();
  81 | 
  82 |   await nativeSql('delete from "LiteLLM_DailyTagSpend" where tag=\'dw-tag-parent\' and date=\'2026-10-22\';');
  83 |   await page.getByRole('button', { name: '刷新部门统计', exact: true }).click();
  84 |   await expect(card.getByText('12.5', { exact: true })).toBeVisible();await expect(card.getByText('25.125', { exact: true })).toHaveCount(0);
  85 |   const nativeId = await deployment.compose(['ps', '-q', 'native-management']);
  86 |   const proof = { imageId: await deployment.docker(['container', 'inspect', '--format', '{{.Image}}', nativeId]),
  87 |     runtime: JSON.parse(await deployment.compose(['exec', '-T', 'native-management', 'python', '/app/daswork/verify-runtime.py'])),
  88 |     initialView: view, explicitSyntheticDailyRows: true, explicitBusinessMappingFixtures: true, actualNativePublicQuery: true, pagesRead: 3, scopedHistoryUnsupported: true,
  89 |     paidInferenceCalls: 0, licenseMock: false, formalLicensedEnterpriseAcceptance: false };
  90 |   const path = testInfo.outputPath('native-tag-usage-proof.json');await writeFile(path, JSON.stringify(proof));
  91 |   await testInfo.attach('native-tag-usage-proof.json', { path, contentType: 'application/json' });
  92 | });
  93 | 
```