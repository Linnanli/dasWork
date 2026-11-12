import { createHash, randomUUID } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { loginPage } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-management.js';
import type { NativeLogView } from '../../src/api/enterprise/nativeLogTypes.js';

// Synthetic stored logs only. This does not exercise inference, the writer or full personnel statistics.
test.skip(process.env.MANAGEMENT_NATIVE_BROWSER !== 'true', 'Requires explicitly pinned installed native runtime');

test('上海午夜毫秒边界、跨日迟到记录及跨分页日汇总保持实际开始日期', async ({ page, admin, deployment }, testInfo) => {
  test.setTimeout(300_000);
  const proof: Record<string, unknown> = { explicitSyntheticSpendLogs: true, explicitBusinessMappingFixtures: true,
    paidInferenceCalls: 0, modelCalls: 0, writerExercised: false, licenseMock: false, formalAcceptance: false,
    day: '2026-11-06', lowerInclusiveUtc: '2026-11-05T16:00:00Z', upperExclusiveUtc: '2026-11-06T16:00:00Z' };
  let checkpoint = 'runtime';
  try {
    const sha = (raw: Uint8Array) => createHash('sha256').update(raw).digest('hex');
    const nativeIdentity = async () => {
      const id = await deployment.compose(['ps', '-q', 'litellm']);
      return JSON.parse(await deployment.docker(['inspect', '--format', '{"id":"{{.Id}}","image":"{{.Image}}","pid":{{.State.Pid}}}', id]));
    };
    const beforeIdentity = await nativeIdentity();
    expect(beforeIdentity.image).toBe(process.env.MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID);
    const jar = await deployment.compose(['exec', '-T', 'backend', 'sha256sum', '/app/app.jar']);
    expect(jar.split(/\s+/)[0]).toBe(sha(await readFile(new URL('../../../backend/ruoyi-admin/target/ruoyi-admin.jar', import.meta.url))));
    const dist = new URL('../../dist/', import.meta.url);
    const frontendFiles = (await readdir(dist, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile() && entry.name !== '.DS_Store');
    const frontend: Record<string, string> = {};
    for (const entry of frontendFiles) {
      const relative = entry.parentPath.slice(dist.pathname.length) + (entry.parentPath.endsWith('/') ? '' : '/') + entry.name;
      const name = relative.replace(/^\//, '');
      frontend[name] = sha(await readFile(new URL(name, dist)));
    }
    const installedFrontend = await deployment.compose(['exec', '-T', 'frontend', 'sha256sum', ...Object.keys(frontend).map(name => '/usr/share/nginx/html/' + name)]);
    expect(Object.fromEntries(installedFrontend.split('\n').map(line => {
      const [digest, name] = line.trim().split(/\s+/);return [name.replace('/usr/share/nginx/html/', ''), digest];
    }))).toEqual(frontend);
    proof.runtime = { nativeBefore: beforeIdentity, jarSha256: jar.split(/\s+/)[0], frontend, frontendFiles: frontendFiles.length };

    checkpoint = 'mapping-and-storage';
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
      values(51,'boundary-model','午夜日志模型','${randomUUID()}','dw-model-51');commit;`);
    const nativeSql = (sql: string) => deployment.compose(['exec', '-T', 'litellm-postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'native_keys', '-d', 'native_keys', '-At'], sql);
    proof.storagePrecision = JSON.parse(await nativeSql(`select json_object_agg(column_name,datetime_precision) from information_schema.columns
      where table_name='LiteLLM_SpendLogs' and column_name in('startTime','endTime');`));
    expect(proof.storagePrecision).toEqual({ startTime: 3, endTime: 3 });
    const insert = (rows: string) => nativeSql(`insert into "LiteLLM_SpendLogs"(request_id,litellm_call_id,call_type,api_key,spend,prompt_tokens,completion_tokens,total_tokens,"startTime","endTime",model,model_group,model_id,"user",organization_id,team_id,request_tags,status,metadata,messages,response)
      select id,'call-'||id,'acompletion','synthetic-private-key',0.000000001,10,2,12,started,ended,'private-provider-model','dw-model-51','boundary-deployment','dw-log-user',org,'dw-log-old-team',
      '["dw-log-root","dw-log-child"]'::jsonb,case when id='middle-01' then 'failure' else 'success' end,
      '{"error_information":{"error_code":"429","error_message":"boundary-private-canary"}}','{"prompt":"boundary-private-canary"}','{"answer":"boundary-private-canary"}'
      from (${rows}) fixtures(id,started,ended,org);`);
    await insert(`values
      ('before-lower','2026-11-05 15:59:59.999'::timestamp,'2026-11-05 16:00:01'::timestamp,'dw-log-org'),
      ('exact-lower','2026-11-05 16:00:00'::timestamp,'2026-11-05 16:00:01'::timestamp,'dw-log-org'),
      ('after-lower','2026-11-05 16:00:00.001'::timestamp,'2026-11-05 16:00:01'::timestamp,'dw-log-org'),
      ('before-upper','2026-11-06 15:59:59.999'::timestamp,'2026-11-06 16:00:01'::timestamp,'dw-log-org'),
      ('exact-upper','2026-11-06 16:00:00'::timestamp,'2026-11-06 16:00:01'::timestamp,'dw-log-org'),
      ('foreign-request','2026-11-06 00:05:00'::timestamp,'2026-11-06 00:05:01'::timestamp,'foreign-org')
      union all select 'middle-'||lpad(i::text,2,'0'),'2026-11-06 00:00:00'::timestamp+i*interval '1 second',
      '2026-11-06 00:00:01'::timestamp+i*interval '1 second','dw-log-org' from generate_series(1,19) i`);
    const stored = async () => JSON.parse(await nativeSql(`select json_agg(t order by id) from(select request_id id,"startTime"::text started,"endTime"::text ended,organization_id organization from "LiteLLM_SpendLogs")t;`));
    proof.initialStored = await stored();
    const headers = { clientid: 'enterprise-web', Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_LOGS_V1' };
    const read = async (start: string, end: string, number = 1): Promise<NativeLogView> => {
      const params = new URLSearchParams({ startDate: start, endDate: end, page: String(number), pageSize: '20' });
      const response = await fetch(deployment.baseURL + '/api/enterprise/ai/native-logs?' + params, { headers });
      const text = await response.text();expect(response.status, text).toBe(200);expect(response.headers.get('cache-control')).toBe('no-store');
      for (const secret of ['boundary-private-canary', 'synthetic-private', 'api_key', 'foreign-org', 'foreign-request', 'private-provider-model']) expect(text).not.toContain(secret);
      const view: NativeLogView = JSON.parse(text).data;
      expect(view).toMatchObject({ contractVersion: 'LITELLM_NATIVE_LOGS_V1', source: 'LITELLM_SPEND_LOGS_V2', timezone: 'Asia/Shanghai', completeness: 'UNCONFIRMED', currencyEvidence: 'UNVERIFIED' });
      return view;
    };
    const initialIds = ['exact-lower', 'after-lower', 'before-upper', ...Array.from({ length: 19 }, (_, i) => 'middle-' + String(i + 1).padStart(2, '0'))];
    const verifyPages = async (ids: string[]) => {
      const first = await read('2026-11-06', '2026-11-06'), last = await read('2026-11-06', '2026-11-06', 2);
      proof.latestPages = { first, last };
      expect(first.total).toBe(ids.length);expect(last.total).toBe(ids.length);expect(first.rows).toHaveLength(20);expect(last.rows).toHaveLength(ids.length - 20);
      expect([...first.rows, ...last.rows].map(row => row.nativeRequestId).sort()).toEqual([...ids].sort());
      expect(first.deployments).toEqual(last.deployments);
      const group = first.deployments.groups[0];expect(first.deployments.groups).toHaveLength(1);
      expect(first.deployments).toMatchObject({ state: 'OBSERVED', dateBasis: 'LOG_START_TIME_ASIA_SHANGHAI', unassignedRows: '0' });
      expect(group.totals).toMatchObject({ logRows: String(ids.length), successfulRows: String(ids.length - 1), failedRows: '1', inputTokens: String(ids.length * 10), totalTokens: String(ids.length * 12) });
      expect(Number(group.totals.rawAmount)).toBeCloseTo(ids.length * 1e-9, 15);
      expect(group.days).toEqual([{ shanghaiDate: '2026-11-06', metrics: group.totals }]);
      expect(first.organizationDays).toEqual(group.days);expect(last.organizationDays).toEqual(first.organizationDays);
      return { first, last };
    };
    checkpoint = 'initial-api';proof.initialPages = await verifyPages(initialIds);
    checkpoint = 'initial-browser';
    await loginPage(page, 'test.admin');await page.goto('/admin/home');
    await page.getByLabel('原生记录起始日期', { exact: true }).fill('2026-11-06');await page.getByLabel('原生记录结束日期', { exact: true }).fill('2026-11-06');
    await page.getByRole('button', { name: '查询日期', exact: true }).click();
    const panel = page.locator('section[aria-label="独立原生日志"]');
    await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();await expect(panel).toContainText('匹配的已核验日志 22 条');
    const organizationDays = panel.getByRole('region', { name: '企业日志上海日汇总', exact: true });
    await expect(organizationDays.getByRole('cell', { name: '22', exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('before-late.png'), fullPage: true });

    checkpoint = 'late-insert';
    await insert(`values('late-old-start','2026-11-05 16:00:00.002'::timestamp,'2026-11-07 16:00:00.001'::timestamp,'dw-log-org')`);
    proof.finalStored = await stored();
    // A new source record does not alter the old manual view until another explicit read.
    await expect(panel).toContainText('匹配的已核验日志 22 条');
    const final = await verifyPages([...initialIds, 'late-old-start']);
    proof.finalPages = final;
    const late = [...final.first.rows, ...final.last.rows].find(row => row.nativeRequestId === 'late-old-start');
    expect(late).toMatchObject({ startedAt: '2026-11-05T16:00:00.002Z', endedAt: '2026-11-07T16:00:00.001Z' });
    const previous = await read('2026-11-05', '2026-11-05'), next = await read('2026-11-07', '2026-11-07');
    proof.adjacentDays = { previous, next };
    expect(previous.rows.map(row => row.nativeRequestId)).toEqual(['before-lower']);expect(previous.total).toBe(1);
    expect(next.rows.map(row => row.nativeRequestId)).toEqual(['exact-upper']);expect(next.total).toBe(1);
    const combinedFirst = await read('2026-11-06', '2026-11-07'), combinedLast = await read('2026-11-06', '2026-11-07', 2);
    proof.combined = { first: combinedFirst, last: combinedLast };
    expect(combinedFirst.total).toBe(24);expect(combinedLast.rows).toHaveLength(4);expect(combinedFirst.deployments).toEqual(combinedLast.deployments);
    expect([...combinedFirst.rows, ...combinedLast.rows].map(row => row.nativeRequestId).sort()).toEqual([...initialIds, 'late-old-start', 'exact-upper'].sort());
    expect(combinedFirst.deployments.groups[0].days.map(day => [day.shanghaiDate, day.metrics.logRows])).toEqual([['2026-11-06', '23'], ['2026-11-07', '1']]);
    expect(combinedFirst.organizationDays).toEqual(combinedFirst.deployments.groups[0].days);
    expect(combinedLast.organizationDays).toEqual(combinedFirst.organizationDays);

    checkpoint = 'native-source';
    const native = JSON.parse(await deployment.compose(['exec', '-T', 'litellm', 'python', '-c', `
import os,json,ssl,urllib.request,urllib.parse,hashlib
from importlib.metadata import distribution
source=distribution('litellm').locate_file('litellm/proxy/spend_tracking/spend_management_endpoints.py')
pages=[]
for page in (1,2):
    query=urllib.parse.urlencode(dict(start_date='2026-11-05 16:00:00',end_date='2026-11-06 16:00:00',page=page,page_size=20,sort_by='startTime',sort_order='desc'))
    request=urllib.request.Request('https://localhost:4000/spend/logs/v2?'+query,headers={'Authorization':'Bearer '+os.environ['LITELLM_MASTER_KEY']})
    data=json.load(urllib.request.urlopen(request,context=ssl.create_default_context(cafile='/test-native/ca.crt'),timeout=10))
    pages.append(dict(page=page,rows=[dict(id=r['request_id'],started=r['startTime'],ended=r['endTime']) for r in data['data']]))
print(json.dumps(dict(sourceSha256=hashlib.sha256(source.read_bytes()).hexdigest(),pages=pages)))
` ]));
    proof.native = native;
    const source = new URL('../../../../reference-projects/litellm/litellm/proxy/spend_tracking/spend_management_endpoints.py', import.meta.url);
    expect(native.sourceSha256).toBe(sha(await readFile(source)));
    const nativeIds = native.pages.flatMap((entry: { rows: { id: string }[] }) => entry.rows.map(row => row.id));
    expect(native.pages.map((entry: { rows: unknown[] }) => entry.rows.length)).toEqual([20, 5]);
    expect([...nativeIds].sort()).toEqual([...initialIds, 'late-old-start', 'exact-upper', 'foreign-request'].sort());

    checkpoint = 'final-browser';
    const observed: NativeLogView[] = [];
    page.on('response', async response => {
      if (response.url().includes('/enterprise/ai/native-logs?') && response.ok()) observed.push((await response.json()).data);
    });
    await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();await expect(panel).toContainText('匹配的已核验日志 23 条');
    await expect(organizationDays.getByRole('cell', { name: '23', exact: true })).toBeVisible();
    const groups = panel.locator('section[aria-label="日志部署分组"]');
    await expect(groups.getByRole('img', { name: '部署日志条数前十排行图', exact: true })).toBeVisible();
    const deploymentRow = groups.locator('tr.ant-table-row').filter({ hasText: 'boundary-deployment' });
    await expect(deploymentRow.getByRole('cell', { name: '23', exact: true })).toHaveCount(1);
    await deploymentRow.locator('.ant-table-row-expand-icon').click();
    const days = groups.locator('section[aria-label="boundary-deployment上海日期明细"]');
    await expect(days).toContainText('2026-11-06');await expect(days.getByRole('cell', { name: '23', exact: true })).toHaveCount(1);
    await page.screenshot({ path: testInfo.outputPath('after-late-day.png'), fullPage: true });
    await panel.getByRole('button', { name: '下一页日志', exact: true }).click();await expect(panel).toContainText('第 2 页 / 2 页');
    await expect(organizationDays.getByRole('cell', { name: '23', exact: true })).toBeVisible();
    await expect(panel).toContainText('late-old-start');await expect(panel).toContainText('exact-lower');await expect(panel).not.toContainText('boundary-private-canary');
    await expect.poll(() => observed.length).toBe(2);
    expect(observed.map(view => view.rows.length)).toEqual([20, 3]);expect(observed[0].deployments).toEqual(observed[1].deployments);
    proof.browser = { responses: observed, explicitRefreshRequired: true, chartVisible: true, dayDetailVisible: true };
    await panel.getByLabel('日志请求或调用号').fill('exact-lower');
    await expect(organizationDays).toHaveCount(0);
    await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
    await expect(panel).toContainText('匹配的已核验日志 1 条');await expect(organizationDays).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('after-late-page2.png'), fullPage: true });
    expect(await deployment.sql('select count(*) from enterprise_ai_native_request_hold')).toBe('0');
    expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('0');
    proof.noTaskOrKeyPrerequisite = true;
    const afterIdentity = await nativeIdentity();proof.nativeAfter = afterIdentity;expect(afterIdentity).toEqual(beforeIdentity);
    checkpoint = 'accepted';proof.selectedAcceptance = true;
  } finally {
    proof.checkpoint = checkpoint;
    await writeFile(testInfo.outputPath('shanghai-boundary-proof.json'), JSON.stringify(proof, null, 2) + '\n');
    await testInfo.attach('shanghai-boundary-proof', { path: testInfo.outputPath('shanghai-boundary-proof.json'), contentType: 'application/json' });
  }
});
