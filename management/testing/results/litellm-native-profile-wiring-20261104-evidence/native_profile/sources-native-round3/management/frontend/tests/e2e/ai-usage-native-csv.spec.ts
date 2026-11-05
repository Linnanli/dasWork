import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-management.js';

test.skip(process.env.MANAGEMENT_NATIVE_BROWSER !== 'true', 'Requires explicitly pinned installed native runtime');

// Actual public Java/pinned TLS/native CSV and browser download. Seeded business mappings/daily rows are explicit fixtures.
test('原生 CSV 两种分组原文下载、筛选和旧入口退出，安全失败与只读重试不创建文件', async ({ page, admin, deployment }, testInfo) => {
  test.setTimeout(240_000);
  const reset = "(date_trunc('month',clock_timestamp() at time zone 'Asia/Shanghai')+interval '1 month') at time zone 'Asia/Shanghai'";
  await deployment.sql(`begin;
    insert into enterprise_ai_native_subject(id,subject_type,subject_id,native_id,organization_id,budget_id,initial_limit,initial_reset_at)
    values('${randomUUID()}','ORGANIZATION',1,'dw-csv-business','dw-csv-business','dw-csv-budget',100,${reset});
    insert into enterprise_ai_native_write(id,subject_ref,action)
    select gen_random_uuid(),s.id,a.action from enterprise_ai_native_subject s cross join(values('CREATE_BUDGET'),('CREATE_ENTITY')) a(action) where native_id='dw-csv-business';
    update enterprise_ai_native_write set state='SEND_CLAIMED',version=version+1,claimed_at=clock_timestamp();
    update enterprise_ai_native_write set state='OBSERVED',version=version+1,observed_at=clock_timestamp();
    update enterprise_ai_native_subject set state='VERIFIED',version=version+1,verified_at=clock_timestamp();commit;`);
  const nativeSql = (sql: string) => deployment.compose(['exec', '-T', 'native-postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'native_keys', '-d', 'native_keys', '-At'], sql);
  await nativeSql(`insert into "LiteLLM_BudgetTable"(budget_id,max_budget,created_by,updated_by) values('dw-csv-budget',100,'fixture','fixture');
    insert into "LiteLLM_OrganizationTable"(organization_id,organization_alias,budget_id,models,created_by,updated_by)
    values('dw-csv-business','企业,原生 CSV','dw-csv-budget','{}','fixture','fixture');
    insert into "LiteLLM_DailyOrganizationSpend"(id,organization_id,date,api_key,model,spend,prompt_tokens,completion_tokens,api_requests,successful_requests,failed_requests,cache_read_input_tokens,cache_creation_input_tokens,updated_at)
    values('csv-a','dw-csv-business','2026-10-21','synthetic-private-key-a','model-a',12.5,9007199254740993,2,3,2,1,7,2,now()),
    ('csv-b','dw-csv-business','2026-10-22','synthetic-private-key-b','model-b',0.000000001,100,20,1,1,0,2,3,now()),
    ('csv-foreign','dw-csv-foreign','2026-10-22','synthetic-private-foreign','model-foreign',999,999,0,99,99,0,0,0,now()),
    ('csv-before','dw-csv-business','2026-09-30','synthetic-private-before','model-before',888,888,0,88,88,0,0,0,now());`);
  const version = 'LITELLM_NATIVE_USAGE_V2', root = deployment.baseURL + '/api/enterprise/ai/usage/exports';
  const headers = { Authorization: 'Bearer ' + admin.token, 'Content-Type': 'application/json', 'X-Daswork-AI-Contract': version };
  const request = { contractVersion: version, startDate: '2026-10-21', endDate: '2026-10-22', grouping: 'daily' };
  const proof: Record<string, unknown> = { explicitBusinessMappingFixtures: true, explicitSyntheticDailyRows: true, paidInferenceCalls: 0, licenseMock: false, formalAcceptance: false };
  for (const grouping of ['daily', 'daily_with_models']) {
    const native = JSON.parse(await deployment.compose(['exec', '-T', 'native-management', 'python', '-c', `
import base64,hashlib,json,os,ssl,urllib.request
r=urllib.request.Request('https://localhost:4000/organization/daily/activity/export?organization_ids=dw-csv-business&start_date=2026-10-21&end_date=2026-10-22&export_type=${grouping}&format=csv',headers={'Authorization':'Bearer '+os.environ['LITELLM_MASTER_KEY']})
with urllib.request.urlopen(r,context=ssl.create_default_context(cafile='/test-native/ca.crt'),timeout=15) as response:
 raw=response.read(); print(json.dumps({'status':response.status,'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest(),'base64':base64.b64encode(raw).decode()}))
`]));
    const response = await fetch(root, { method: 'POST', headers, body: JSON.stringify({ ...request, grouping }) });
    const raw = Buffer.from(await response.arrayBuffer());expect(response.status, raw.toString('utf8')).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(raw).toEqual(Buffer.from(native.base64, 'base64'));expect(raw.toString()).not.toContain('synthetic-private');expect(raw.toString()).not.toContain('model-foreign');
    expect(raw.toString()).not.toContain('model-before');expect(raw.toString()).not.toContain('UNKNOWN');expect(raw.toString()).not.toContain('currency');
    expect(raw.toString()).toContain('9007199254740993');
    const nativePath = testInfo.outputPath(`native-${grouping}.csv`);await writeFile(nativePath, raw);
    await testInfo.attach(`native-${grouping}.csv`, { path: nativePath, contentType: 'text/csv' });
    proof[grouping] = { bytes: raw.length, sha256: createHash('sha256').update(raw).digest('hex'), nativeSha256: native.sha256, byteIdentical: true, dataRows: raw.toString().split('\r\n').length - 2 };
  }
  for (const extra of [{ organization_ids: 'dw-csv-foreign' }, { snapshot: {} }, { grouping: 'daily_with_keys' }, { grouping: 'daily_with_users' }])
    expect((await fetch(root, { method: 'POST', headers, body: JSON.stringify({ ...request, ...extra }) })).status).toBe(400);
  expect((await fetch(root, { method: 'POST', headers: { ...headers, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1' }, body: '{}' })).status).toBe(410);
  await loginPage(page, 'test.admin');await page.goto('/admin/home');
  await page.getByLabel('原生记录起始日期', { exact: true }).fill(request.startDate);await page.getByLabel('原生记录结束日期', { exact: true }).fill(request.endDate);
  await page.getByRole('button', { name: '查询日期', exact: true }).click();
  const card = page.locator('[aria-label="统计 CSV 导出"]');
  const downloadEvent = page.waitForEvent('download');await card.getByRole('button', { name: '导出原生 CSV', exact: true }).click();
  const download = await downloadEvent, bytes = await readFile((await download.path())!);
  expect(download.suggestedFilename()).toBe('organization-usage-2026-10-21-2026-10-22-daily.csv');
  expect(createHash('sha256').update(bytes).digest('hex')).toBe((proof.daily as { sha256: string }).sha256);
  // Native formula escaping is retained unchanged; native text with leading whitespace bypasses upstream escaping and must fail whole.
  await nativeSql('update "LiteLLM_OrganizationTable" set organization_alias=\' =SUM(1)\' where organization_id=\'dw-csv-business\';');
  const unsafe = await fetch(root, { method: 'POST', headers, body: JSON.stringify(request) });expect(unsafe.status).toBe(502);expect(await unsafe.text()).toContain('NATIVE_USAGE_EXPORT_UNSAFE');
  await card.getByRole('button', { name: '导出原生 CSV', exact: true }).click();
  await expect(card.getByText('原生 CSV 内容未通过安全核验，未下载文件', { exact: true })).toBeVisible();
  await nativeSql('update "LiteLLM_OrganizationTable" set organization_alias=\'企业,原生 CSV\' where organization_id=\'dw-csv-business\';');
  const retry = page.waitForEvent('download');await card.getByRole('button', { name: '导出原生 CSV', exact: true }).click();await retry;
  expect(await deployment.sql('select count(*) from enterprise_ai_usage_export')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_native_request_hold')).toBe('0');
  const id = await deployment.compose(['ps', '-q', 'native-management']);
  proof.imageId = await deployment.docker(['container', 'inspect', '--format', '{{.Image}}', id]);
  proof.runtime = JSON.parse(await deployment.compose(['exec', '-T', 'native-management', 'python', '/app/daswork/verify-runtime.py']));
  const jar = testInfo.outputPath('backend-sha256.txt');await writeFile(jar, await deployment.compose(['exec', '-T', 'backend', 'sha256sum', '/app/app.jar']));
  const proofPath = testInfo.outputPath('native-csv-proof.json');await writeFile(proofPath, JSON.stringify(proof));
  await testInfo.attach('native-csv-proof.json', { path: proofPath, contentType: 'application/json' });
  const screenshot = testInfo.outputPath('native-csv.png');await card.screenshot({ path: screenshot });await testInfo.attach('native-csv.png', { path: screenshot, contentType: 'image/png' });
});

test('响应夹具：只读导出允许手动重试，日期切换和离开页面丢弃迟到文件', async ({ page, admin, deployment }) => {
  void admin;
  const csv = 'date,spend\r\n2026-10-22,12.500\r\n';
  let mode: 'FAIL' | 'SUCCESS' | 'DELAY' = 'FAIL', posts = 0;
  let release!: () => void;
  let signal!: () => void;
  let started = new Promise<void>(resolve => { signal = resolve; });
  await page.route('**/api/enterprise/ai/usage/exports', async route => {
    posts++;expect(route.request().postDataJSON()).not.toHaveProperty('snapshot');
    if (mode === 'FAIL') return route.fulfill({ status: 503, json: { code: 503, errorCode: 'NATIVE_USAGE_EXPORT_UNAVAILABLE', message: '原生 CSV 来源暂不可用，可重新导出' } });
    if (mode === 'DELAY') { signal();await new Promise<void>(resolve => { release = resolve; }); }
    return route.fulfill({ status: 200, contentType: 'text/csv;charset=utf-8', body: csv }).catch(failure => {
      if (!route.request().failure()) throw failure;
    });
  });
  await loginPage(page, 'test.admin');await page.goto('/admin/home');
  const card = page.locator('[aria-label="统计 CSV 导出"]');
  await card.getByRole('button', { name: '导出原生 CSV', exact: true }).click();
  await expect(card.getByText('原生 CSV 来源暂不可用，可重新导出', { exact: true })).toBeVisible();expect(posts).toBe(1);
  mode = 'SUCCESS';let downloads = 0;page.on('download', () => { downloads++; });
  const retry = page.waitForEvent('download');await card.getByRole('button', { name: '导出原生 CSV', exact: true }).click();await retry;
  expect(posts).toBe(2);expect(downloads).toBe(1);
  // Capture URL cleanup in the actual browser, preserving the production saveBlob implementation.
  await page.evaluate(() => {
    const win = window as typeof window & { csvCreated: number; csvRevoked: number };
    win.csvCreated = 0;win.csvRevoked = 0;
    const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = blob => { win.csvCreated++;return create(blob); };
    URL.revokeObjectURL = url => { win.csvRevoked++;revoke(url); };
  });
  const again = page.waitForEvent('download');await card.getByRole('button', { name: '导出原生 CSV', exact: true }).click();await again;
  await expect.poll(() => page.evaluate(() => { const win = window as typeof window & { csvCreated: number; csvRevoked: number };return [win.csvCreated, win.csvRevoked]; })).toEqual([1, 1]);
  mode = 'DELAY';const lateResponse = page.waitForResponse(response => response.url().endsWith('/enterprise/ai/usage/exports'));
  await card.getByRole('button', { name: '导出原生 CSV', exact: true }).click();await started;
  await page.getByLabel('原生记录起始日期', { exact: true }).fill('2026-10-21');await page.getByLabel('原生记录结束日期', { exact: true }).fill('2026-10-22');
  await page.getByRole('button', { name: '查询日期', exact: true }).click();release();await (await lateResponse).finished();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  expect(await page.evaluate(() => (window as typeof window & { csvCreated: number }).csvCreated)).toBe(1);
  expect(downloads).toBe(2);
  started = new Promise<void>(resolve => { signal = resolve; });
  await card.getByRole('button', { name: '导出原生 CSV', exact: true }).click();await started;
  await page.goto('/admin/ai-catalog');release();
  expect(downloads).toBe(2);
  expect(await deployment.sql('select count(*) from enterprise_ai_usage_export')).toBe('0');
});
