import { createHash, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { command, Enterprise } from '../fixtures/enterprise.js';
import { test, expect } from '../fixtures/native-session.js';

test.skip(process.env.MANAGEMENT_NATIVE_COMMUNITY_PROVIDER !== 'true', 'Requires an immutable community candidate and production Java image');

test('真实 Java 和候选网关验证 CSV 行数、字节上限和导出期间的授权', async ({ admin, deployment }, testInfo) => {
  test.setTimeout(180_000);
  const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
  const subjects = '/api/enterprise/ai/native-subjects';
  const orgRequest = async (method: string, path: string, status: number, body?: object) => {
    const response = await fetch(deployment.baseURL + path, { method,
      headers: { Authorization: 'Bearer ' + admin.token, clientid: 'enterprise-web',
        'Content-Type': 'application/json', 'X-Daswork-AI-Contract': contract.contractVersion },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    const result = await response.json();
    expect(response.status, result.errorCode ?? result.code).toBe(status);
    return result.data;
  };
  const mapping = await orgRequest('POST', subjects, 201, { ...contract, commandId: randomUUID(),
    reason: '独立 CSV 验收企业', subject: 'ORGANIZATION', subjectId: '1', initialBudgetAction: 'LIMIT', initialLimit: '1' });
  await orgRequest('POST', `${subjects}/${mapping.id}:provision`, 202, { ...contract, commandId: randomUUID(),
    reason: '独立 CSV 验收企业初始化', expectedVersion: mapping.version });
  await expect.poll(async () => (await orgRequest('GET', `${subjects}/${mapping.id}`, 200)).subject.state,
    { timeout: 45_000 }).toBe('VERIFIED');
  const org = await deployment.sql("select native_id from enterprise_ai_native_subject where subject_type='ORGANIZATION' and subject_id=1");
  expect(org).toMatch(/^[a-zA-Z0-9_-]+$/);

  const request = { contractVersion: 'LITELLM_NATIVE_USAGE_V2', startDate: '2026-10-21', endDate: '2026-10-21', grouping: 'daily_with_models' };
  const download = (actor: Enterprise) => fetch(deployment.baseURL + '/api/enterprise/ai/usage/exports', {
    method: 'POST', headers: { Authorization: 'Bearer ' + actor.token, clientid: 'enterprise-web',
      'Content-Type': 'application/json', 'X-Daswork-AI-Contract': request.contractVersion },
    body: JSON.stringify(request), signal: AbortSignal.timeout(20_000) });
  const maxBytes = 4 * 1024 * 1024;
  const native = async (): Promise<{ status: number; bytes: number; rows: number; sha256: string }> =>
    JSON.parse(await deployment.compose(['exec', '-T', 'litellm', 'python', '-c', `
import csv,hashlib,io,json,os,ssl,urllib.parse,urllib.request
params=urllib.parse.urlencode(dict(organization_ids='${org}',start_date='${request.startDate}',end_date='${request.endDate}',export_type='daily_with_models',format='csv'))
req=urllib.request.Request('https://localhost:4000/organization/daily/activity/export?'+params,headers={'Authorization':'Bearer '+os.environ['LITELLM_MASTER_KEY']})
with urllib.request.urlopen(req,context=ssl.create_default_context(cafile='/test-native/ca.crt'),timeout=15) as response:
    raw=response.read(6*1024*1024)
    rows=list(csv.DictReader(io.StringIO(raw.decode('utf-8'))))
    assert all(row['entity_id']=='${org}' and row['date']=='${request.startDate}' for row in rows)
    print(json.dumps(dict(status=response.status,bytes=len(raw),rows=len(rows),sha256=hashlib.sha256(raw).hexdigest())))
`]));
  const observations: unknown[] = [];
  const success = async (expectedRows: number) => {
    const source = await native(), response = await download(admin);
    const content = Buffer.from(await response.arrayBuffer());
    expect(source).toMatchObject({ status: 200, rows: expectedRows });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toMatch(/^attachment;/);
    expect(content.length).toBe(source.bytes);
    expect(createHash('sha256').update(content).digest('hex')).toBe(source.sha256);
    observations.push({ source, javaStatus: response.status, attachment: true, bytesEqual: true });
  };
  const rejectLimit = async (expectedRows: number, bytesExceeded: boolean) => {
    const source = await native(), started = performance.now(), response = await download(admin);
    const errorCode = response.headers.get('content-type')?.startsWith('application/json')
      ? (await response.json()).errorCode
      : undefined;
    expect(source).toMatchObject({ status: 200, rows: expectedRows });
    expect(source.bytes > maxBytes).toBe(bytesExceeded);
    expect(response.status, `CSV ${expectedRows} rows, ${source.bytes} bytes, ${Math.round(performance.now() - started)} ms: ${errorCode}`).toBe(413);
    expect(response.headers.get('content-disposition')).toBeNull();
    expect(errorCode).toBe('NATIVE_USAGE_EXPORT_LIMIT');
    observations.push({ source, javaStatus: response.status, attachment: false });
  };
  const seed = (from: number, to: number) => deployment.nativeSql(`insert into "LiteLLM_DailyOrganizationSpend"
    (id, organization_id, date, api_key, model, custom_llm_provider, mcp_namespaced_tool_name, endpoint,
     prompt_tokens, completion_tokens, spend, api_requests, successful_requests, updated_at)
    select 'csv-limit-'||i, '${org}', '${request.startDate}', 'csv-fixture-key', 'fixture-model-'||i,
      'openai', '', '/responses', 20, 3, 0.026, 1, 1, now() from generate_series(${from},${to}) as n(i);`);
  await success(0);
  await seed(1, 10_000);
  await success(10_000);
  await seed(10_001, 10_001);
  await rejectLimit(10_001, false);
  await deployment.nativeSql(`delete from "LiteLLM_DailyOrganizationSpend" where id='csv-limit-10001';
    update "LiteLLM_OrganizationTable" set organization_alias=repeat('x', 440) where organization_id='${org}';`);
  await rejectLimit(10_000, true);
  await deployment.nativeSql(`delete from "LiteLLM_DailyOrganizationSpend" where organization_id='${org}' and id<>'csv-limit-1';
    update "LiteLLM_OrganizationTable" set organization_alias='csv fixture' where organization_id='${org}';`);

  const pending = async (change: (actor: Enterprise) => Promise<unknown>, expected: number, errorCode: string) => {
    const actor = await admin.login('test.admin');
    const label = 'csv_boundary_' + randomUUID().replaceAll('-', '');
    const lock = deployment.nativeSql(`set application_name='${label}';begin;
      lock table "LiteLLM_DailyOrganizationSpend" in access exclusive mode;select pg_sleep(25);commit;`).catch(() => undefined);
    let outgoing: Promise<Response> | undefined;
    try {
      await expect.poll(() => deployment.nativeSql(`select count(*) from pg_stat_activity where application_name='${label}' and wait_event='PgSleep'`), { timeout: 3_000 }).toBe('1');
      outgoing = download(actor);
      void outgoing.catch(() => undefined);
      await expect.poll(() => deployment.nativeSql(`select count(*) from pg_stat_activity
        where wait_event_type='Lock' and query like '%WITH%usage_rows AS%'
          and query like '%LiteLLM_DailyOrganizationSpend%'`), { timeout: 3_000 }).toBe('1');
      await change(actor);
    } finally {
      await deployment.nativeSql(`select pg_terminate_backend(pid) from pg_stat_activity where application_name='${label}'`);
      await lock;
    }
    const response = await outgoing!;
    expect(response.headers.get('content-disposition')).toBeNull();
    const payload = await response.json();
    expect.soft(response.status, payload.errorCode).toBe(expected);
    expect.soft(payload.errorCode).toBe(errorCode);
    observations.push({ javaStatus: response.status, attachment: false, errorCode: payload.errorCode });
  };
  // Revoke the current token or change the organization while Java waits for the real candidate SQL read.
  await pending(actor => actor.post('/enterprise/auth/logout', {}), 401, 'AUTH_REVOKED');
  await pending(() => admin.post('/enterprise/departments', command({ code: 'CSV-BOUNDARY', name: 'CSV boundary' })),
    409, 'USAGE_SCOPE_CHANGED');
  expect(await deployment.sql('select count(*) from enterprise_ai_usage_export')).toBe('0');
  const container = await deployment.compose(['ps', '-q', 'litellm']);
  const image = await deployment.docker(['inspect', '--format', '{{.Image}}', container]);
  expect(image).toBe(process.env.MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID);
  await writeFile(testInfo.outputPath('clean-room-java-csv-proof.json'), JSON.stringify({ image, observations }, null, 2));
});
