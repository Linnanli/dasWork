# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/ai-usage-groups-native.spec.ts >> 企业缓存与三种原生分组同筛选，跨日多 Key 不截总计，页面排行明细及来源丢失
- Location: tests/e2e/ai-usage-groups-native.spec.ts:11:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: "0.0000000010"
Received: "0.000000001"
```

# Test source

```ts
  1   | import { createHash, randomUUID } from 'node:crypto';
  2   | import { readFile, writeFile } from 'node:fs/promises';
  3   | import { loginPage } from '../fixtures/enterprise.js';
  4   | import { test, expect } from '../fixtures/native-management.js';
  5   | import type { UsageOverview } from '../../src/api/enterprise/usageTypes.js';
  6   | 
  7   | test.skip(process.env.MANAGEMENT_NATIVE_BROWSER !== 'true' || process.env.MANAGEMENT_NATIVE_TAG_USAGE !== 'true',
  8   |   'Requires a pinned installed runtime and isolated diagnostic mapping');
  9   | 
  10  | // Real browser/public Java/pinned TLS/native query, with explicit synthetic mapping and daily rows. No model calls.
  11  | test('企业缓存与三种原生分组同筛选，跨日多 Key 不截总计，页面排行明细及来源丢失', async ({ page, admin, deployment }, testInfo) => {
  12  |   test.setTimeout(240_000);
  13  |   const reset = "(date_trunc('month',clock_timestamp() at time zone 'Asia/Shanghai')+interval '1 month') at time zone 'Asia/Shanghai'";
  14  |   await deployment.sql(`begin;
  15  |     insert into enterprise_ai_native_subject(id,subject_type,subject_id,native_id,organization_id,budget_id,initial_limit,initial_reset_at)
  16  |     values('${randomUUID()}','ORGANIZATION',1,'dw-groups-business','dw-groups-business','dw-groups-budget',100,${reset});
  17  |     insert into enterprise_ai_native_write(id,subject_ref,action)
  18  |     select gen_random_uuid(),s.id,a.action from enterprise_ai_native_subject s cross join(values('CREATE_BUDGET'),('CREATE_ENTITY')) a(action) where native_id='dw-groups-business';
  19  |     update enterprise_ai_native_write set state='SEND_CLAIMED',version=version+1,claimed_at=clock_timestamp();
  20  |     update enterprise_ai_native_write set state='OBSERVED',version=version+1,observed_at=clock_timestamp();
  21  |     update enterprise_ai_native_subject set state='VERIFIED',version=version+1,verified_at=clock_timestamp();commit;`);
  22  |   const nativeSql = (sql: string) => deployment.compose(['exec', '-T', 'native-postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'native_keys', '-d', 'native_keys', '-At'], sql);
  23  |   await nativeSql(`insert into "LiteLLM_BudgetTable"(budget_id,max_budget,created_by,updated_by) values('dw-groups-budget',100,'fixture','fixture');
  24  |     insert into "LiteLLM_OrganizationTable"(organization_id,organization_alias,budget_id,models,created_by,updated_by)
  25  |     values('dw-groups-business','Synthetic usage grouping','dw-groups-budget','{}','fixture','fixture');
  26  |     insert into "LiteLLM_DailyOrganizationSpend"(id,organization_id,date,api_key,model,model_group,custom_llm_provider,spend,prompt_tokens,completion_tokens,api_requests,successful_requests,failed_requests,cache_read_input_tokens,cache_creation_input_tokens,total_response_time_ms,timed_requests,updated_at)
  27  |     values('groups-a1','dw-groups-business','2026-10-21','synthetic-private-a','native-a','route-a','openai',0.125,9007199254740993,2,3,2,1,7,2,1000,2,now()),
  28  |     ('groups-a2','dw-groups-business','2026-10-22','synthetic-private-b','native-a','route-a','openai',0.25,10,2,1,1,0,2,1,900,1,now()),
  29  |     ('groups-b','dw-groups-business','2026-10-22','synthetic-private-c','native-b','route-b','azure',0.000000001,20,3,2,1,1,0,3,300,1,now()),
  30  |     ('groups-unassigned','dw-groups-business','2026-10-22','synthetic-private-d',null,null,null,0.5,2,0,1,1,0,0,0,0,1,now()),
  31  |     ('groups-foreign','dw-groups-foreign','2026-10-22','synthetic-private-foreign','foreign-model','foreign-route','foreign-provider',999,999,0,99,99,0,0,0,0,0,now()),
  32  |     ('groups-before','dw-groups-business','2026-09-30','synthetic-private-before','before-model','before-route','before-provider',888,888,0,88,88,0,0,0,0,0,now()),
  33  |     ('groups-diagnostic','dw-diagnostic-tag-browser','2026-10-22','synthetic-private-diagnostic','diagnostic-model','diagnostic-route','diagnostic-provider',777,777,0,77,77,0,0,0,0,0,now());`);
  34  |   const range = { startDate: '2026-10-21', endDate: '2026-10-22' }, path = deployment.baseURL + '/api/enterprise/ai/overview?' + new URLSearchParams(range);
  35  |   const headers = { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' };
  36  |   const response = await fetch(path, { headers });expect(response.status).toBe(200);
  37  |   const view = (await response.json()).data as UsageOverview, reference = view.nativeReference;
  38  |   expect(reference.state).toBe('OBSERVED');expect(reference.totals).toMatchObject({ nativeCalls: '7', successfulCalls: '5', failedCalls: '2', totalTokens: '9007199254741032' });
  39  |   expect(reference.cacheTokens).toEqual({ state: 'OBSERVED', readInputTokens: '9', creationInputTokens: '6', reasonCode: null });
  40  |   expect(reference.groupings.every(group => group.state === 'OBSERVED')).toBe(true);
  41  |   const model = reference.groupings.find(group => group.dimension === 'MODEL')!;
  42  |   expect(model.groups.map(group => group.value)).toEqual(['native-a', 'native-b']);
  43  |   expect(model.groups[0].totals).toMatchObject({ nativeCalls: '4', totalTokens: '9007199254741007', rawSpend: '0.375' });
  44  |   expect(model.groups[0].days.map(day => day.nativeDate)).toEqual(['2026-10-21', '2026-10-22']);
  45  |   expect(reference.groupings.find(group => group.dimension === 'MODEL_GROUP')!.groups.map(group => group.value)).toEqual(['route-a', 'route-b']);
  46  |   expect(reference.groupings.find(group => group.dimension === 'PROVIDER')!.groups.map(group => group.value)).toEqual(['azure', 'openai', 'unknown']);
  47  |   expect(view.nativeCnyCost).toBeNull();expect(view.shanghaiTrendState).toBe('UNAVAILABLE');
  48  |   const serialized = JSON.stringify(view);
  49  |   for (const forbidden of ['synthetic-private', 'foreign-model', 'before-model', 'diagnostic-model', 'api_key_breakdown', 'dw-groups-business']) expect(serialized).not.toContain(forbidden);
  50  |   expect((await fetch(path + '&model=native-a', { headers })).status).toBe(400);
  51  |   const department = await admin.department('GROUPS-AUTH'), person = await admin.person('groups.employee', department.id), employee = await admin.activate(person);
  52  |   expect((await fetch(path, { headers: { ...headers, Authorization: 'Bearer ' + employee.token } })).status).toBe(403);
  53  |   const native = JSON.parse(await deployment.compose(['exec', '-T', 'native-management', 'python', '-c', `
  54  | import hashlib,importlib.metadata,json,litellm,os,ssl,urllib.request
  55  | from pathlib import Path
  56  | from decimal import Decimal
  57  | def metrics(row): return {k:format(Decimal(str(v)),'f') for k,v in row.items()}
  58  | files=['proxy/management_endpoints/common_daily_activity.py','repositories/daily_activity_sql.py','repositories/daily_activity_repository.py','types/proxy/management_endpoints/common_daily_activity.py']
  59  | source={name:hashlib.sha256((Path(litellm.__file__).resolve().parent/name).read_bytes()).hexdigest() for name in files}
  60  | r=urllib.request.Request('https://localhost:4000/organization/daily/activity/aggregated?organization_ids=dw-groups-business&exclude_organization_ids=dw-diagnostic-tag-browser&start_date=2026-10-21&end_date=2026-10-22&api_key_limit=1',headers={'Authorization':'Bearer '+os.environ['LITELLM_MASTER_KEY']})
  61  | with urllib.request.urlopen(r,context=ssl.create_default_context(cafile='/test-native/ca.crt'),timeout=15) as response: data=json.load(response)
  62  | print(json.dumps({'core':importlib.metadata.version('litellm'),'enterprise':importlib.metadata.version('litellm-enterprise'),'sourceSha256':source,'metadata':{k:(v if isinstance(v,bool) or k=='api_key_limit' else format(Decimal(str(v)),'f')) for k,v in data['metadata'].items() if k.startswith('total_') or k in ['api_key_limit','has_more']},'days':[{'date':d['date'],'metrics':metrics(d['metrics']),'groupings':{name:{label:metrics(row['metrics']) for label,row in d['breakdown'][name].items()} for name in ['models','model_groups','providers']}} for d in data['results']]}))
  63  | `]));
  64  |   expect(String(native.metadata.total_api_requests)).toBe(reference.totals!.nativeCalls);expect(native.metadata.api_key_limit).toBe(1);
  65  |   expect(native.metadata.total_api_keys).toBe('4');
  66  |   for (const [name, hash] of Object.entries(native.sourceSha256))
  67  |     expect(createHash('sha256').update(await readFile(new URL('../../../../reference-projects/litellm/litellm/' + name, import.meta.url))).digest('hex')).toBe(hash);
  68  |   expect(native.days).toHaveLength(reference.days.length);
  69  |   for (const day of reference.days) {
  70  |     const source = native.days.find((row: { date: string }) => row.date === day.nativeDate);
  71  |     expect(String(source.metrics.cache_read_input_tokens)).toBe(day.cacheTokens.readInputTokens);
  72  |     for (const [dimension, field] of [['MODEL', 'models'], ['MODEL_GROUP', 'model_groups'], ['PROVIDER', 'providers']]) {
  73  |       const groups = reference.groupings.find(group => group.dimension === dimension)!;
  74  |       expect(Object.keys(source.groupings[field]).sort()).toEqual(groups.groups.filter(group => group.days.some(row => row.nativeDate === day.nativeDate)).map(group => group.value).sort());
  75  |       for (const group of groups.groups) {
  76  |         const item = group.days.find(row => row.nativeDate === day.nativeDate);if (!item) continue;
  77  |         const raw = source.groupings[field][group.value];
  78  |         expect(String(raw.api_requests)).toBe(item.counters.nativeCalls);expect(String(raw.total_tokens)).toBe(item.counters.totalTokens);
> 79  |         expect(String(raw.spend)).toBe(item.counters.rawSpend);expect(String(raw.cache_creation_input_tokens)).toBe(item.cacheTokens.creationInputTokens);
      |                                   ^ Error: expect(received).toBe(expected) // Object.is equality
  80  |       }
  81  |     }
  82  |   }
  83  |   await loginPage(page, 'test.admin');await page.goto('/admin/home');
  84  |   await page.getByLabel('原生记录起始日期', { exact: true }).fill(range.startDate);await page.getByLabel('原生记录结束日期', { exact: true }).fill(range.endDate);
  85  |   await page.getByRole('button', { name: '查询日期', exact: true }).click();
  86  |   const groups = page.getByRole('region', { name: '原生分组排行' });
  87  |   await expect(groups.getByRole('img', { name: '原生模型名按原生次数排行图', exact: true })).toBeVisible();
  88  |   await expect(groups.getByRole('img').locator('svg').first()).toBeVisible();await expect(groups.getByText('9007199254741007', { exact: true })).toBeVisible();
  89  |   await groups.getByRole('button', { name: '展开行', exact: true }).first().click();
  90  |   const detail = groups.getByRole('region', { name: 'native-a每日明细' });await expect(detail.getByText('2026-10-21', { exact: true })).toBeVisible();await expect(detail.getByText('2026-10-22', { exact: true })).toBeVisible();
  91  |   let reads = 0;page.on('request', request => { if (request.url().includes('/enterprise/ai/overview?')) reads++; });
  92  |   await groups.getByRole('combobox', { name: '统计分组', exact: true }).click();await page.getByRole('option', { name: '原生 Provider', exact: true }).click();
  93  |   await groups.getByRole('combobox', { name: '排行指标', exact: true }).click();await page.getByRole('option', { name: '原始金额（币种未核验）', exact: true }).click();
  94  |   await expect(groups.getByRole('img', { name: '原生 Provider按原始金额（币种未核验）排行图', exact: true })).toBeVisible();
  95  |   await expect(groups.getByText('unknown', { exact: true })).toBeVisible();expect(reads).toBe(0);
  96  |   await groups.screenshot({ path: testInfo.outputPath('provider-groups.png') });
  97  |   await deployment.compose(['stop', 'native-management']);
  98  |   await page.getByRole('button', { name: '刷新统计来源', exact: true }).click();
  99  |   await expect(page.getByText('原生来源未知', { exact: true })).toBeVisible();await expect(groups).toHaveCount(0);
  100 |   expect(await deployment.sql('select count(*) from enterprise_ai_usage_export')).toBe('0');
  101 |   await writeFile(testInfo.outputPath('usage-groups-proof.json'), JSON.stringify({ explicitSyntheticMappingAndDailyRows: true, paidModelCalls: 0, licenseMock: false,
  102 |     formalAcceptance: false, native, public: view, exactNativeComparison: true, localChartSwitchReadCount: reads, sourceLossCleared: true }, null, 2));
  103 | });
  104 | 
```