import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { command, loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-management.js';
import type { DepartmentUsage } from '../../src/api/enterprise/departmentUsageTypes.js';

test.skip(process.env.MANAGEMENT_NATIVE_BROWSER !== 'true' || process.env.MANAGEMENT_NATIVE_TAG_USAGE !== 'true',
  'Requires an explicitly pinned installed runtime and isolated diagnostic mapping');

// Actual browser/public Java/TLS/native query. Daily rows below are explicit fixtures, not model-derived usage.
test('固定运行时部门单 Tag 完整分页、同日合并与部门历史权限，预算周期独立', async ({ page, admin, deployment }, testInfo) => {
  test.setTimeout(240_000);
  const parent = await admin.department('TAG-PARENT'), leaf = await admin.department('TAG-LEAF', { parentId: parent.id });
  const outside = await admin.department('TAG-OUTSIDE');
  const reset = "(date_trunc('month',clock_timestamp() at time zone 'Asia/Shanghai')+interval '1 month') at time zone 'Asia/Shanghai'";
  // Explicit mapping/observation fixtures, honoring all immutable-state triggers; not subject-provisioning evidence.
  await deployment.sql(`begin;
    insert into enterprise_ai_native_subject(id,subject_type,subject_id,native_id,organization_id,budget_id,team_id,initial_limit,initial_reset_at)
    values('${randomUUID()}','ORGANIZATION',1,'dw-tag-business','dw-tag-business','dw-tag-budget-org',null,100,${reset}),
    ('${randomUUID()}','DEPARTMENT',${parent.id},'dw-tag-parent','dw-tag-business','dw-tag-budget-parent','dw-tag-team-parent',null,${reset}),
    ('${randomUUID()}','DEPARTMENT',${leaf.id},'dw-tag-leaf','dw-tag-business','dw-tag-budget-leaf','dw-tag-team-leaf',null,${reset});
    insert into enterprise_ai_native_write(id,subject_ref,action)
    select gen_random_uuid(),s.id,a.action from enterprise_ai_native_subject s cross join(values('CREATE_BUDGET'),('CREATE_ENTITY'),('CREATE_TEAM')) a(action)
    where s.native_id in('dw-tag-business','dw-tag-parent','dw-tag-leaf') and (a.action<>'CREATE_TEAM' or s.subject_type='DEPARTMENT');
    update enterprise_ai_native_write set state='SEND_CLAIMED',version=version+1,claimed_at=clock_timestamp();
    update enterprise_ai_native_write set state='OBSERVED',version=version+1,observed_at=clock_timestamp();
    update enterprise_ai_native_subject set state='VERIFIED',version=version+1,verified_at=clock_timestamp();commit;`);
  const nativeSql = (sql: string) => deployment.compose(['exec', '-T', 'native-postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'native_keys', '-d', 'native_keys', '-At'], sql);
  await nativeSql(`insert into "LiteLLM_DailyTagSpend"(id,tag,date,api_key,model,custom_llm_provider,prompt_tokens,completion_tokens,cache_read_input_tokens,cache_creation_input_tokens,spend,api_requests,successful_requests,failed_requests,updated_at)
    select tag||'-'||i,tag,case when i<=100 then '2026-10-21' else '2026-10-22' end,'synthetic-private-key-'||i,'synthetic-model','openai',100,20,7,2,0.125,1,1,0,now()
    from generate_series(1,201) i cross join (values('dw-tag-parent'),('dw-tag-leaf')) t(tag);
    insert into "LiteLLM_DailyTagSpend"(id,tag,date,api_key,spend,api_requests,updated_at)
    values('foreign-fixture','dw-tag-foreign','2026-10-22','synthetic-private-foreign',999,999,now()),
    ('date-outside-fixture','dw-tag-parent','2026-09-30','synthetic-private-before',888,888,now());`);
  const root = `/enterprise/ai/usage/departments/${parent.id}`, dates = '?startDate=2026-10-21&endDate=2026-10-22';
  const headers = { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_DEPARTMENT_USAGE_V1' };
  const response = await fetch(deployment.baseURL + '/api' + root + dates, { headers });expect(response.status).toBe(200);
  const raw = await response.text(), view = JSON.parse(raw).data as DepartmentUsage;
  const viewPath = testInfo.outputPath('public-tag-view.json');await writeFile(viewPath, JSON.stringify(view));
  await testInfo.attach('public-tag-view.json', { path: viewPath, contentType: 'application/json' });
  const probe = await deployment.compose(['exec', '-T', 'native-management', 'python', '-c', `
import json,os,ssl,urllib.request,urllib.error
request=urllib.request.Request('https://localhost:4000/tag/daily/activity?tags=dw-tag-parent&start_date=2026-10-21&end_date=2026-10-22&page=1&page_size=50',headers={'Authorization':'Bearer '+os.environ['LITELLM_MASTER_KEY']})
try:
 with urllib.request.urlopen(request,context=ssl.create_default_context(cafile='/test-native/ca.crt'),timeout=15) as response:
  raw=response.read(); body=json.loads(raw)
  print(json.dumps({'status':response.status,'bytes':len(raw),'metadata':body.get('metadata'),'days':[{'date':r.get('date'),'metrics':r.get('metrics'),'entities':list(r.get('breakdown',{}).get('entities',{}))} for r in body.get('results',[])]}))
except urllib.error.HTTPError as error: print(json.dumps({'status':error.code}))
`]);
  const probePath = testInfo.outputPath('native-tag-source-probe.json');await writeFile(probePath, probe);
  await testInfo.attach('native-tag-source-probe.json', { path: probePath, contentType: 'application/json' });
  const backendShaPath = testInfo.outputPath('backend-sha256.txt');await writeFile(backendShaPath, await deployment.compose(['exec', '-T', 'backend', 'sha256sum', '/app/app.jar']));
  await testInfo.attach('backend-sha256.txt', { path: backendShaPath, contentType: 'text/plain' });
  expect(view, JSON.stringify({ reasonCodes: view.reasonCodes, probe: JSON.parse(probe) })).toMatchObject({ state: 'OBSERVED', historicalScope: 'ENTERPRISE_WIDE', dayBoundary: 'UNVERIFIED', currencyEvidence: 'UNVERIFIED', paginationConsistency: 'UNCONFIRMED',
    nativeReference: { pages: 5, totals: { nativeCalls: '201', inputTokens: '20100', outputTokens: '4020', totalTokens: '24120', cacheReadInputTokens: '1407', cacheCreationInputTokens: '402', rawSpend: '25.125' } } });
  expect(view.nativeReference!.days.map(day => [day.nativeDate, day.counters.nativeCalls])).toEqual([['2026-10-21', '100'], ['2026-10-22', '101']]);
  expect(raw).not.toContain('synthetic-private');expect(raw).not.toContain('dw-tag-parent');
  for (const extra of ['&tags=dw-tag-foreign', '&api_key=synthetic-private-foreign', '&page=2', '&startDate=2026-10-20'])
    expect((await fetch(deployment.baseURL + '/api' + root + dates + extra, { headers })).status).toBe(400);

  let person = await admin.person('tag.manager', outside.id);const employeeSession = await admin.activate(person);
  expect((await fetch(deployment.baseURL + '/api' + root + dates, { headers: { ...headers, Authorization: 'Bearer ' + employeeSession.token } })).status).toBe(403);
  person = await admin.get(`/enterprise/people/${person.id}`);
  await admin.api('PUT', `/enterprise/people/${person.id}/role`, command({ expectedVersion: person.version, role: 'DEPARTMENT_ADMIN', managementScopes: [{ departmentId: parent.id, includeChildren: false }] }));
  const manager = await admin.login('tag.manager'), managerHeaders = { ...headers, Authorization: 'Bearer ' + manager.token };
  const scoped = await fetch(deployment.baseURL + '/api' + root + dates, { headers: managerHeaders });expect(scoped.status).toBe(200);
  expect((await scoped.json()).data).toMatchObject({ state: 'UNSUPPORTED', nativeReference: null, historicalScope: 'UNSUPPORTED' });
  expect((await fetch(deployment.baseURL + '/api' + root.replace(parent.id, leaf.id) + dates, { headers: managerHeaders })).status).toBe(404);
  expect((await fetch(deployment.baseURL + '/api' + root.replace(parent.id, outside.id) + dates, { headers: managerHeaders })).status).toBe(404);

  await loginPage(page, 'test.admin');
  await page.goto(deployment.baseURL + `/admin/budgets?subjectType=DEPARTMENT&subjectId=${parent.id}`);
  const card = page.locator('[aria-label="部门日期统计"]');
  await expect(card).toBeVisible();
  await page.getByLabel('部门统计起始日期', { exact: true }).fill('2026-10-21');
  await page.getByLabel('部门统计结束日期', { exact: true }).fill('2026-10-22');
  await page.getByRole('button', { name: '查询部门日期', exact: true }).click();
  await expect(card.getByText('25.125', { exact: true })).toBeVisible();await expect(card.getByText('1407', { exact: true })).toBeVisible();
  await expect(card.getByText('已读取 5 页；', { exact: false })).toBeVisible();
  const screenshotPath = testInfo.outputPath('department-usage.png');await card.screenshot({ path: screenshotPath });
  await testInfo.attach('department-usage.png', { path: screenshotPath, contentType: 'image/png' });
  const budgetResponse = await fetch(deployment.baseURL + `/api/enterprise/ai/budgets/effective?subjectType=DEPARTMENT&subjectId=${parent.id}`,
    { headers: { ...headers, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' } });
  expect(budgetResponse.status).toBe(200);const budget = (await budgetResponse.json()).data;
  expect(budget.cycleMode).toBe('CURRENT');expect(budget.layers.at(-1).nativeSpend).toBeNull();

  await nativeSql('delete from "LiteLLM_DailyTagSpend" where tag=\'dw-tag-parent\' and date=\'2026-10-22\';');
  await page.getByRole('button', { name: '刷新部门统计', exact: true }).click();
  await expect(card.getByText(/^12\.50*$/).first()).toBeVisible();await expect(card.getByText('25.125', { exact: true })).toHaveCount(0);
  const nativeId = await deployment.compose(['ps', '-q', 'native-management']);
  const proof = { imageId: await deployment.docker(['container', 'inspect', '--format', '{{.Image}}', nativeId]),
    runtime: JSON.parse(await deployment.compose(['exec', '-T', 'native-management', 'python', '/app/daswork/verify-runtime.py'])),
    initialView: view, explicitSyntheticDailyRows: true, explicitBusinessMappingFixtures: true, actualNativePublicQuery: true, pagesRead: 5, scopedHistoryUnsupported: true,
    paidInferenceCalls: 0, licenseMock: false, formalLicensedEnterpriseAcceptance: false };
  const path = testInfo.outputPath('native-tag-usage-proof.json');await writeFile(path, JSON.stringify(proof));
  await testInfo.attach('native-tag-usage-proof.json', { path, contentType: 'application/json' });
  await deployment.compose(['stop', 'native-management']);
  await page.getByRole('button', { name: '刷新部门统计', exact: true }).click();
  await expect(card.getByText(/^12\.50*$/)).toHaveCount(0);
  await expect(card.getByText('部门原生统计来源未知', { exact: true })).toBeVisible();
  await expect(card.getByText('原生统计服务暂时不可用，请稍后重试。', { exact: true })).toBeVisible();
  await expect(card.getByText('NATIVE_SOURCE_UNAVAILABLE', { exact: false })).toHaveCount(0);
  const unknownPath = testInfo.outputPath('department-usage-unknown.png');await card.screenshot({ path: unknownPath });
  await testInfo.attach('department-usage-unknown.png', { path: unknownPath, contentType: 'image/png' });
});
