import { expect, type Page, type TestInfo } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import type { NativeLogView } from '../../src/api/enterprise/nativeLogTypes.js';
import { loginPage, type Enterprise } from './enterprise.js';
import type { NativeSessionDeployment } from './native-session.js';
import { verifyNativeWriterCsv } from './native-writer-csv.js';

/** Actual native daily writer only: all SQL here is read-only. No synthetic daily rows. */
export async function verifyNativeDailyWriter({
  deployment,
  admin,
  desktopPage,
  managementPage,
  employeeId,
  departmentId,
  modelId,
  modelName,
  cycleProof,
  testInfo
}: {
  deployment: NativeSessionDeployment;
  admin: Enterprise;
  desktopPage: Page;
  managementPage: Page;
  employeeId: string;
  departmentId: string;
  modelId: string;
  modelName: string;
  cycleProof: Record<string, any>;
  testInfo: TestInfo;
}) {
  const proof: Record<string, any> = {
    accepted: false,
    formalAcceptance: false,
    naturalCalendarWait: false,
    clockMode: 'RUNNING_RELATIVE_OFFSET',
    mockEnterpriseLicense: true,
    syntheticUpstream: true,
    syntheticPrice: true,
    paidSupplierCalls: 0,
    spendRowsInsertedByTest: 0,
    dailyRowsInsertedByTest: 0,
    countersWrittenByTest: 0,
    checkpoints: []
  };
  const checkpoint = (value: string) => {
    proof.checkpoints.push(value);
    console.log('NATIVE_DAILY_WRITER ' + value);
  };
  try {
    expect(process.env.MANAGEMENT_NATIVE_CALENDAR_SCENARIO).toBe('DAILY_WRITER');
    expect(deployment.calendar).toBeDefined();
    expect(cycleProof.accepted).toBe(true);
    // The controlled clock transition must not extend the original Web login.
    const reader = await admin.login('test.admin');
    proof.readSession = 'FRESH_WEB_LOGIN_AFTER_CONTROLLED_CLOCK_TRANSITION';
    for (const id of [employeeId, departmentId, modelId]) expect(id).toMatch(/^[1-9][0-9]*$/);
    const owner = JSON.parse(
      await deployment.sql(`select json_build_object(
      'organization',(select native_id from enterprise_ai_native_subject where subject_type='ORGANIZATION'),
      'employee',(select native_id from enterprise_ai_native_subject where subject_type='USER' and subject_id=${employeeId}),
      'department',(select native_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=${departmentId}),
      'departmentTeam',(select team_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=${departmentId}),
      'deployment',(select native_model_id from enterprise_ai_model where id=${modelId}))`)
    );
    for (const value of Object.values(owner)) expect(value).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    const instant = (value: string) => new Date(value.replace(' ', 'T') + 'Z');
    const shanghaiDay = (value: string) =>
      new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(instant(value));
    const afterDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(
      new Date(deployment.calendar!.after)
    );
    const nativeDay = new Date(deployment.calendar!.before).toISOString().slice(0, 10);
    expect(afterDay).not.toBe(nativeDay);
    const range = { startDate: nativeDay, endDate: afterDay };
    proof.range = range;
    const daily = (
      table: string,
      field: string,
      id: string
    ) => `(select coalesce(json_agg(x order by x.date),'[]'::json)
      from (select date,sum(api_requests)::text as calls,sum(successful_requests)::text as successful,
      sum(failed_requests)::text as failed,sum(prompt_tokens)::text as input_tokens,
      sum(completion_tokens)::text as output_tokens,sum(spend)::text as amount
      from "${table}" where ${field}='${id}' group by date) x)`;
    const state = async () =>
      JSON.parse(
        await deployment.nativeSql(`select json_build_object(
      'organization',${daily('LiteLLM_DailyOrganizationSpend', 'organization_id', owner.organization)},
      'department',${daily('LiteLLM_DailyTagSpend', 'tag', owner.department)},
      'employee',${daily('LiteLLM_DailyUserSpend', 'user_id', owner.employee)},
      'logs',(select coalesce(json_agg(x order by x.start_time),'[]'::json) from (select request_id,model,
        "startTime"::text as start_time,"endTime"::text as end_time,spend::text as amount,
        prompt_tokens::text as input_tokens,completion_tokens::text as output_tokens,organization_id,team_id,request_tags
        from "LiteLLM_SpendLogs" where "user"='${owner.employee}') x),
      'keys',(select json_agg(x order by x.key_alias) from (select md5(token) as token_fingerprint,
        key_alias,expires::text,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken") x))`)
      );
    const accounted = async (count: number) => {
      let current: any;
      await expect
        .poll(
          async () => {
            current = await state();
            proof.lastObserved = current;
            return (
              current.logs.length === count &&
              ['organization', 'department', 'employee'].every(
                kind =>
                  current[kind].length === 1 &&
                  current[kind][0].date === nativeDay &&
                  current[kind][0].calls === String(count)
              )
            );
          },
          { timeout: 45_000, message: 'Actual organization, Tag and User daily writer settle without SQL inserts' }
        )
        .toBe(true);
      for (const kind of ['organization', 'department', 'employee']) {
        expect(current[kind][0]).toMatchObject({
          successful: String(count),
          failed: '0',
          input_tokens: String(count * 10),
          output_tokens: String(count * 5)
        });
        expect(
          Math.abs(
            Number(current[kind][0].amount) -
              current.logs.reduce((sum: number, row: any) => sum + Number(row.amount), 0)
          )
        ).toBeLessThan(1e-12);
      }
      expect(current.keys).toEqual(cycleProof.initial.keys);
      return current;
    };
    proof.beforeNewRequest = await accounted(2);
    checkpoint('actual-pre-boundary-and-late-response-daily-writes-reach-original-start-date');

    await expect(desktopPage.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, {
      timeout: 30_000
    });
    await desktopPage
      .locator('[data-slot="codex-sidebar"]')
      .getByRole('button', { name: '新对话', exact: true })
      .click();
    await desktopPage.locator('[data-slot="model-selector-trigger"]').click();
    await desktopPage.getByRole('option', { name: modelName, exact: true }).click();
    await desktopPage.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
    await desktopPage.getByRole('button', { name: '发送消息', exact: true }).click();
    await expect(desktopPage.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 60_000 });
    const settled = await accounted(3);
    const old = new Set(proof.beforeNewRequest.logs.map((row: any) => row.request_id));
    const fresh = settled.logs.filter((row: any) => !old.has(row.request_id));
    expect(fresh).toHaveLength(1);
    expect(shanghaiDay(fresh[0].start_time)).toBe(afterDay);
    expect(instant(fresh[0].start_time).toISOString().slice(0, 10)).toBe(nativeDay);
    expect(shanghaiDay(fresh[0].end_time)).toBe(afterDay);
    proof.afterNewRequest = settled;
    checkpoint('actual-post-Shanghai-midnight-request-still-belongs-to-original-native-date-label');

    // Read the backend's configured exclusion before querying the native API directly.
    const { organizationId: diagnosticOrganization } = JSON.parse(
      await deployment.compose(['exec', '-T', 'backend', 'cat', '/test-native/diagnostic-subject.json'])
    );
    expect(diagnosticOrganization).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    expect(diagnosticOrganization).not.toBe(owner.organization);
    proof.nativeApi = JSON.parse(await deployment.compose([
      'exec', '-T', 'litellm', '/app/.venv/bin/python', '-c', `
import json,os,ssl,sys,urllib.request,urllib.parse,urllib.error
from decimal import Decimal
if os.environ.get('DASWORK_NATIVE_SESSION_CHAIN_TEST') != '1':
    raise RuntimeError('Owned native session fixture required')
target=json.load(sys.stdin)
context=ssl.create_default_context(cafile='/test-native/ca.crt')
fields=('api_requests','successful_requests','failed_requests','prompt_tokens','completion_tokens','total_tokens','spend')
def metrics(row,prefix=''):
    result={}
    for field in fields:
        name=field if field=='total_tokens' else prefix+field
        value=row.get(name)
        result[name]=value
        if field=='spend' and isinstance(value,(float,int)):
            result[name+'_decimal_scale']=max(0,-Decimal(str(value)).as_tuple().exponent)
            result[name+'_decimal']=format(Decimal(str(value)),'f')
    return result
def read(path,params,entity):
    request=urllib.request.Request('https://localhost:4000'+path+'?'+urllib.parse.urlencode(params),
        headers={'Authorization':'Bearer '+os.environ['LITELLM_MASTER_KEY']})
    try:
        response=urllib.request.urlopen(request,context=context,timeout=30)
    except urllib.error.HTTPError as error:
        body=json.load(error)
        return {'status':error.code,'defaultRouteNotFound':body=={'detail':'Not Found'},
            'hasErrorEnvelope':isinstance(body,dict) and isinstance(body.get('error'),dict)}
    with response:
        body=json.load(response)
        meta=body.get('metadata',{})
        return {'status':response.status,'metadata':{**metrics(meta,'total_'),
            **{k:meta.get(k) for k in ('page','total_pages','has_more','api_key_limit')}},
            'results':[{'date':r.get('date'),'metrics':metrics(r.get('metrics',{})),
                'onlyExpectedEntity':set(r.get('breakdown',{}).get('entities',{}))=={entity}}
                for r in body.get('results',[])]}
params={'start_date':target['startDate'],'end_date':target['endDate']}
print(json.dumps({'organization':read('/organization/daily/activity/aggregated',
    dict(params,organization_ids=target['organization'],exclude_organization_ids=target['diagnosticOrganization'],api_key_limit=1),target['organization']),
    'department':read('/tag/daily/activity',dict(params,tags=target['department'],page=1,page_size=50),target['department'])}))
`
    ], JSON.stringify({ ...range, organization: owner.organization, department: owner.department, diagnosticOrganization })));

    const read = async (path: string, contract: string, params: Record<string, string>) => {
      const response = await fetch(
        deployment.baseURL + '/api/enterprise/ai' + path + '?' + new URLSearchParams(params),
        {
          headers: { Authorization: 'Bearer ' + reader.token, clientid: 'enterprise-web', 'X-Daswork-AI-Contract': contract },
          signal: AbortSignal.timeout(30_000)
        }
      );
      expect(response.status, path).toBe(200);
      return (await response.json()).data;
    };
    proof.overview = await read('/overview', 'LITELLM_NATIVE_V1', range);
    proof.department = await read('/usage/departments/' + departmentId, 'LITELLM_NATIVE_DEPARTMENT_USAGE_V1', range);
    expect(proof.overview.nativeReference).toMatchObject({
      state: 'OBSERVED',
      dayBoundary: 'UNVERIFIED',
      currencyEvidence: 'UNVERIFIED',
      totals: { nativeCalls: '3', inputTokens: '30', outputTokens: '15', totalTokens: '45' }
    });
    expect(proof.overview.nativeReference.totals.rawSpend).toBe(proof.nativeApi.organization.metadata.total_spend_decimal);
    expect(proof.overview.nativeReference.days).toHaveLength(1);
    expect(proof.overview.nativeReference.days[0]).toMatchObject({
      nativeDate: nativeDay,
      counters: { nativeCalls: '3' }
    });
    expect(proof.overview.shanghaiTrendState).toBe('UNAVAILABLE');
    expect(proof.overview.nativeCnyCost).toBeNull();
    expect(proof.department).toMatchObject({
      state: 'OBSERVED',
      dayBoundary: 'UNVERIFIED',
      currencyEvidence: 'UNVERIFIED',
      nativeReference: { totals: { nativeCalls: '3', totalTokens: '45' } }
    });
    expect(proof.department.nativeReference.totals.rawSpend).toBe(proof.nativeApi.department.metadata.total_spend_decimal);
    expect(proof.department.nativeReference.days).toHaveLength(1);
    expect(proof.department.nativeReference.days[0]).toMatchObject({
      nativeDate: nativeDay,
      counters: { nativeCalls: '3' }
    });
    const logs = async (startDate: string, endDate: string) =>
      read('/native-logs', 'LITELLM_NATIVE_LOGS_V1', {
        startDate,
        endDate,
        employeeId,
        departmentId,
        modelId,
        page: '1',
        pageSize: '20'
      }) as Promise<NativeLogView>;
    proof.logs = {
      before: await logs(nativeDay, nativeDay),
      after: await logs(afterDay, afterDay),
      all: await logs(nativeDay, afterDay)
    };
    expect(proof.logs.before.total).toBe(2);
    expect(proof.logs.after.total).toBe(1);
    expect(proof.logs.after.rows[0].nativeRequestId).toBe(fresh[0].request_id);
    for (const row of settled.logs) {
      expect(row.organization_id).toBe(owner.organization);
      expect(row.team_id).toBe(owner.departmentTeam);
      expect(typeof row.request_tags === 'string' ? JSON.parse(row.request_tags) : row.request_tags)
        .toContain(owner.department);
    }
    const userDailyScopeColumns = JSON.parse(await deployment.nativeSql(`select coalesce(json_agg(column_name order by column_name),'[]')
      from information_schema.columns where table_schema=current_schema() and table_name='LiteLLM_DailyUserSpend'
      and column_name in ('date','user_id','team_id','organization_id','department_id','request_tags')`));
    expect(userDailyScopeColumns).toEqual(['date', 'user_id']);
    proof.historicalSource = { loggedDirectTeamAndTag: true, userDailyScopeColumns };
    const groups = proof.logs.all.deployments;
    expect(groups).toMatchObject({ state: 'OBSERVED', dateBasis: 'LOG_START_TIME_ASIA_SHANGHAI' });
    expect(groups.groups).toHaveLength(1);
    expect(groups.groups[0].deploymentId).toBe(owner.deployment);
    expect(groups.groups[0].days.map((day: any) => [day.shanghaiDate, day.metrics.logRows])).toEqual([
      [nativeDay, '2'],
      [afterDay, '1']
    ]);
    checkpoint('actual-private-Java-organization-Tag-native-dates-and-Shanghai-log-filters-do-not-mix');

    await loginPage(managementPage, 'test.admin');
    await managementPage.goto('/admin/home');
    await managementPage.getByLabel('原生记录起始日期', { exact: true }).fill(range.startDate);
    await managementPage.getByLabel('原生记录结束日期', { exact: true }).fill(range.endDate);
    await managementPage.getByRole('button', { name: '查询日期', exact: true }).click();
    await expect(managementPage.getByText('日期采用原生记录的日期标签，日界未核验。', { exact: false })).toBeVisible();
    await expect(
      managementPage.getByRole('img', {
        name: `原生请求次数趋势图，${range.startDate} 至 ${range.endDate}`,
        exact: true
      })
    ).toBeVisible();
    const nativeTable = managementPage.getByRole('table').filter({
      has: managementPage.getByRole('columnheader', { name: '原生日期标签', exact: true })
    });
    const nativeRow = nativeTable.getByRole('row').filter({
      has: managementPage.getByRole('cell', { name: nativeDay, exact: true })
    });
    await expect(nativeRow.getByRole('cell').nth(1)).toHaveText('3');
    const amount = nativeRow.getByRole('cell').nth(10);
    await expect(amount).toHaveText('0.0000606');
    await amount.locator('span').hover();
    await expect(managementPage.getByRole('tooltip')).toHaveText('原生返回值：' + proof.overview.nativeReference.days[0].counters.rawSpend);
    await nativeRow.getByRole('cell').first().hover();
    proof.amountDisplay = { displayed: await amount.innerText(), original: proof.overview.nativeReference.days[0].counters.rawSpend, tooltipVerified: true };
    await expect(nativeTable.getByRole('cell', { name: afterDay, exact: true })).toHaveCount(0);
    const response = managementPage.waitForResponse(
      r => new URL(r.url()).pathname.endsWith('/native-logs') && r.request().method() === 'GET'
    );
    await managementPage.getByRole('button', { name: /查询原生日志/ }).click();
    expect((await response).status()).toBe(200);
    const group = managementPage.getByRole('region', { name: '日志部署分组', exact: true });
    await expect(group).toContainText(owner.deployment);
    await group.getByRole('button', { name: '展开行', exact: true }).click();
    const detail = group.getByRole('region', { name: owner.deployment + '上海日期明细', exact: true });
    const dateRow = (date: string) =>
      detail.getByRole('row').filter({
        has: managementPage.getByRole('cell', { name: date, exact: true })
      });
    await expect(dateRow(nativeDay).getByRole('cell').nth(1)).toHaveText('2');
    await expect(dateRow(afterDay).getByRole('cell').nth(1)).toHaveText('1');
    await managementPage.screenshot({
      path: testInfo.outputPath('actual-native-daily-and-Shanghai-log-dates.png'),
      fullPage: true
    });
    checkpoint('actual-management-browser-keeps-native-trend-and-Shanghai-log-details-separate');

    const written = settled.logs.map((row: { start_time: string; model: string; input_tokens: string;
      output_tokens: string; amount: string }) => ({
      started_at: row.start_time, model: row.model, prompt_tokens: row.input_tokens,
      completion_tokens: row.output_tokens, spend: row.amount
    }));
    proof.csv = [];
    for (const date of [nativeDay, afterDay]) {
      proof.csv.push(await verifyNativeWriterCsv({
        deployment, admin: reader, page: managementPage, organization: owner.organization, written, testInfo,
        selectedRange: { startDate: date, endDate: date }
      }));
    }
    checkpoint('actual-native-java-browser-csv-agrees-by-native-date-across-Shanghai-midnight');

    const files = [
      'proxy/db/db_spend_update_writer.py',
      'proxy/management_endpoints/common_daily_activity.py',
      'repositories/daily_activity_sql.py',
      'repositories/daily_activity_repository.py',
      'proxy/management_endpoints/tag_management_endpoints.py'
    ];
    const hashes: Record<string, string> = JSON.parse(
      await deployment.compose([
        'exec',
        '-T',
        'litellm',
        'python',
        '-c',
        `
import hashlib,json
from importlib.metadata import distribution
root=distribution('litellm').locate_file('litellm')
files=${JSON.stringify(files)}
print(json.dumps({p:hashlib.sha256((root/p).read_bytes()).hexdigest() for p in files}))
`
      ])
    );
    for (const [path, digest] of Object.entries(hashes))
      expect(digest).toBe(
        createHash('sha256')
          .update(await readFile(new URL('../../../../reference-projects/litellm/litellm/' + path, import.meta.url)))
          .digest('hex')
      );
    proof.fixedNativeSourceHashes = hashes;
    proof.accepted = true;
    return proof;
  } finally {
    await writeFile(
      testInfo.outputPath('actual-native-daily-writer-proof.json'),
      JSON.stringify(proof, null, 2) + '\n'
    );
  }
}
