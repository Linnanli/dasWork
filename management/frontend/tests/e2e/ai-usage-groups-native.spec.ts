import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-management.js';
import type { UsageOverview } from '../../src/api/enterprise/usageTypes.js';

test.skip(process.env.MANAGEMENT_NATIVE_BROWSER !== 'true' || process.env.MANAGEMENT_NATIVE_TAG_USAGE !== 'true',
  'Requires a pinned installed runtime and isolated diagnostic mapping');

// Real browser/public Java/pinned TLS/native query, with automatic mapping and synthetic daily rows. No model calls.
test('企业缓存与三种原生分组同筛选，跨日多 Key 不截总计，页面排行明细及来源丢失', async ({ page, admin, deployment }, testInfo) => {
  test.setTimeout(240_000);
  const org = await deployment.subject('ORGANIZATION', '1');
  const nativeSql = (sql: string) => deployment.compose(['exec', '-T', 'litellm-postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'native_keys', '-d', 'native_keys', '-At'], sql);
  await nativeSql(`update "LiteLLM_OrganizationTable" set organization_alias='Synthetic usage grouping' where organization_id='${org.nativeId}';
    insert into "LiteLLM_DailyOrganizationSpend"(id,organization_id,date,api_key,model,model_group,custom_llm_provider,spend,prompt_tokens,completion_tokens,api_requests,successful_requests,failed_requests,cache_read_input_tokens,cache_creation_input_tokens,total_response_time_ms,timed_requests,updated_at)
    values('groups-a1','${org.nativeId}','2026-10-21','synthetic-private-a','native-a','route-a','openai',0.125,9007199254740993,2,3,2,1,7,2,1000,2,now()),
    ('groups-a2','${org.nativeId}','2026-10-22','synthetic-private-b','native-a','route-a','openai',0.25,10,2,1,1,0,2,1,900,1,now()),
    ('groups-b','${org.nativeId}','2026-10-22','synthetic-private-c','native-b','route-b','azure',0.000000001,20,3,2,1,1,0,3,300,1,now()),
    ('groups-unassigned','${org.nativeId}','2026-10-22','synthetic-private-d',null,null,null,0.5,2,0,1,1,0,0,0,0,1,now()),
    ('groups-foreign','dw-groups-foreign','2026-10-22','synthetic-private-foreign','foreign-model','foreign-route','foreign-provider',999,999,0,99,99,0,0,0,0,0,now()),
    ('groups-before','${org.nativeId}','2026-09-30','synthetic-private-before','before-model','before-route','before-provider',888,888,0,88,88,0,0,0,0,0,now()),
    ('groups-diagnostic','dw-diagnostic-tag-browser','2026-10-22','synthetic-private-diagnostic','diagnostic-model','diagnostic-route','diagnostic-provider',777,777,0,77,77,0,0,0,0,0,now());`);
  const range = { startDate: '2026-10-21', endDate: '2026-10-22' }, path = deployment.baseURL + '/api/enterprise/ai/overview?' + new URLSearchParams(range);
  const headers = { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' };
  const response = await fetch(path, { headers });expect(response.status).toBe(200);
  const view = (await response.json()).data as UsageOverview, reference = view.nativeReference;
  expect(reference.state).toBe('OBSERVED');expect(reference.totals).toMatchObject({ nativeCalls: '7', successfulCalls: '5', failedCalls: '2', totalTokens: '9007199254741032' });
  expect(reference.cacheTokens).toEqual({ state: 'OBSERVED', readInputTokens: '9', creationInputTokens: '6', reasonCode: null });
  expect(reference.groupings.every(group => group.state === 'OBSERVED')).toBe(true);
  const model = reference.groupings.find(group => group.dimension === 'MODEL')!;
  expect(model.groups.map(group => group.value)).toEqual(['native-a', 'native-b']);
  expect(model.groups[0].totals).toMatchObject({ nativeCalls: '4', totalTokens: '9007199254741007', rawSpend: '0.375' });
  expect(model.groups[0].days.map(day => day.nativeDate)).toEqual(['2026-10-21', '2026-10-22']);
  expect(reference.groupings.find(group => group.dimension === 'MODEL_GROUP')!.groups.map(group => group.value)).toEqual(['route-a', 'route-b']);
  expect(reference.groupings.find(group => group.dimension === 'PROVIDER')!.groups.map(group => group.value)).toEqual(['azure', 'openai', 'unknown']);
  expect(view.nativeCnyCost).toBeNull();expect(view.shanghaiTrendState).toBe('UNAVAILABLE');
  const serialized = JSON.stringify(view);
  for (const forbidden of ['synthetic-private', 'foreign-model', 'before-model', 'diagnostic-model', 'api_key_breakdown', org.nativeId]) expect(serialized).not.toContain(forbidden);
  expect((await fetch(path + '&model=native-a', { headers })).status).toBe(400);
  const department = await admin.department('GROUPS-AUTH'), person = await admin.person('groups.employee', department.id), employee = await admin.activate(person);
  expect((await fetch(path, { headers: { ...headers, Authorization: 'Bearer ' + employee.token } })).status).toBe(403);
  const native = JSON.parse(await deployment.compose(['exec', '-T', 'litellm', 'python', '-c', `
import hashlib,importlib.metadata,json,litellm,os,ssl,urllib.request
from pathlib import Path
from decimal import Decimal
def metrics(row): return {k:format(Decimal(str(v)),'f') for k,v in row.items()}
files=['proxy/management_endpoints/common_daily_activity.py','repositories/daily_activity_sql.py','repositories/daily_activity_repository.py','types/proxy/management_endpoints/common_daily_activity.py']
source={name:hashlib.sha256((Path(litellm.__file__).resolve().parent/name).read_bytes()).hexdigest() for name in files}
r=urllib.request.Request('https://localhost:4000/organization/daily/activity/aggregated?organization_ids=${org.nativeId}&exclude_organization_ids=dw-diagnostic-tag-browser&start_date=2026-10-21&end_date=2026-10-22&api_key_limit=1',headers={'Authorization':'Bearer '+os.environ['LITELLM_MASTER_KEY']})
with urllib.request.urlopen(r,context=ssl.create_default_context(cafile='/test-native/ca.crt'),timeout=15) as response: data=json.load(response)
print(json.dumps({'core':importlib.metadata.version('litellm'),'enterprise':importlib.metadata.version('litellm-enterprise'),'sourceSha256':source,'metadata':{k:(v if isinstance(v,bool) or k=='api_key_limit' else format(Decimal(str(v)),'f')) for k,v in data['metadata'].items() if k.startswith('total_') or k in ['api_key_limit','has_more']},'days':[{'date':d['date'],'metrics':metrics(d['metrics']),'groupings':{name:{label:metrics(row['metrics']) for label,row in d['breakdown'][name].items()} for name in ['models','model_groups','providers']}} for d in data['results']]}))
`]));
  expect(String(native.metadata.total_api_requests)).toBe(reference.totals!.nativeCalls);expect(native.metadata.api_key_limit).toBe(1);
  expect(native.metadata.total_api_keys).toBe('4');
  for (const [name, hash] of Object.entries(native.sourceSha256))
    expect(createHash('sha256').update(await readFile(new URL('../../../../reference-projects/litellm/litellm/' + name, import.meta.url))).digest('hex')).toBe(hash);
  expect(native.days).toHaveLength(reference.days.length);
  const amountUnits = (value: string) => { const [whole, fraction = ''] = value.split('.');return BigInt(whole + fraction.padEnd(18, '0')); };
  for (const day of reference.days) {
    const source = native.days.find((row: { date: string }) => row.date === day.nativeDate);
    expect(String(source.metrics.cache_read_input_tokens)).toBe(day.cacheTokens.readInputTokens);
    for (const [dimension, field] of [['MODEL', 'models'], ['MODEL_GROUP', 'model_groups'], ['PROVIDER', 'providers']]) {
      const groups = reference.groupings.find(group => group.dimension === dimension)!;
      expect(Object.keys(source.groupings[field]).sort()).toEqual(groups.groups.filter(group => group.days.some(row => row.nativeDate === day.nativeDate)).map(group => group.value).sort());
      for (const group of groups.groups) {
        const item = group.days.find(row => row.nativeDate === day.nativeDate);if (!item) continue;
        const raw = source.groupings[field][group.value];
        expect(String(raw.api_requests)).toBe(item.counters.nativeCalls);expect(String(raw.total_tokens)).toBe(item.counters.totalTokens);
        expect(amountUnits(String(raw.spend))).toBe(amountUnits(item.counters.rawSpend));expect(String(raw.cache_creation_input_tokens)).toBe(item.cacheTokens.creationInputTokens);
      }
    }
  }
  await loginPage(page, 'test.admin');await page.goto('/admin/home');
  await page.getByLabel('原生记录起始日期', { exact: true }).fill(range.startDate);await page.getByLabel('原生记录结束日期', { exact: true }).fill(range.endDate);
  await page.getByRole('button', { name: '查询日期', exact: true }).click();
  const groups = page.getByRole('region', { name: '原生分组排行' });
  await expect(groups.getByRole('img', { name: '原生模型名按原生次数排行图', exact: true })).toBeVisible();
  await expect(groups.getByRole('img').locator('svg').first()).toBeVisible();await expect(groups.getByText('9007199254741007', { exact: true })).toBeVisible();
  await groups.getByRole('button', { name: '展开行', exact: true }).first().click();
  const detail = groups.getByRole('region', { name: 'native-a每日明细' });await expect(detail.getByText('2026-10-21', { exact: true })).toBeVisible();await expect(detail.getByText('2026-10-22', { exact: true })).toBeVisible();
  let reads = 0;page.on('request', request => { if (request.url().includes('/enterprise/ai/overview?')) reads++; });
  await groups.getByRole('combobox', { name: '统计分组', exact: true }).click();await page.getByRole('option', { name: '原生 Provider', exact: true }).click();
  await groups.getByRole('combobox', { name: '排行指标', exact: true }).click();await page.getByRole('option', { name: '原始金额（币种未核验）', exact: true }).click();
  await expect(groups.getByRole('img', { name: '原生 Provider按原始金额（币种未核验）排行图', exact: true })).toBeVisible();
  await expect(groups.getByRole('cell', { name: 'unknown', exact: true })).toBeVisible();
  const localChartSwitchReadCount = reads;expect(localChartSwitchReadCount).toBe(0);
  await groups.screenshot({ path: testInfo.outputPath('provider-groups.png') });
  await deployment.compose(['stop', 'litellm']);
  await page.getByRole('button', { name: '刷新统计来源', exact: true }).click();
  await expect(page.getByText('原生来源未知', { exact: true })).toBeVisible();await expect(groups).toHaveCount(0);
  expect(await deployment.sql('select count(*) from enterprise_ai_usage_export')).toBe('0');
  await writeFile(testInfo.outputPath('usage-groups-proof.json'), JSON.stringify({ explicitSyntheticMappingAndDailyRows: true, paidModelCalls: 0, licenseMock: false,
    formalAcceptance: false, native, public: view, exactNativeComparison: true, localChartSwitchReadCount, totalOverviewReadCountIncludingSourceLoss: reads, sourceLossCleared: true }, null, 2));
});
