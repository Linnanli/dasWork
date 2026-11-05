import { expect, type Page, type TestInfo } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import type { NativeLogView } from '../../src/api/enterprise/nativeLogTypes.js';
import type { Enterprise } from './enterprise.js';
import { command, loginPage } from './enterprise.js';
import type { NativeSessionDeployment } from './native-session.js';
import { verifyNativeWriterCsv } from './native-writer-csv.js';

type WriterRow = {
  request_id: string;
  model_id: string;
  model_group: string;
  model: string;
  spend: string;
  prompt_tokens: string;
  completion_tokens: string;
  total_tokens: string;
  organization_id: string;
  native_user: string;
  team_id: string;
  request_tags: string[] | string;
  started_at: string;
};

/** Reads only the actual writer's safe fields after app-server inference; never inserts spend rows. */
export async function verifyNativeLogWriter({
  deployment,
  admin,
  page,
  employeeId,
  departmentId,
  modelId,
  testInfo
}: {
  deployment: NativeSessionDeployment;
  admin: Enterprise;
  page: Page;
  employeeId: string;
  departmentId: string;
  modelId: string;
  testInfo: TestInfo;
}) {
  const proof: Record<string, any> = {
    accepted: false,
    spendRowsInsertedByTest: 0,
    source: 'actual pinned native writer after actual Desktop/app-server inference',
    syntheticUpstream: true,
    syntheticPrice: true,
    mockEnterpriseLicense: true,
    formalAcceptance: false,
    currencyEvidence: 'UNVERIFIED',
    checks: []
  };
  try {
    for (const id of [employeeId, departmentId, modelId]) expect(id).toMatch(/^[1-9][0-9]*$/);
    const owner = JSON.parse(
      await deployment.sql(`select json_build_object(
      'organization',(select native_id from enterprise_ai_native_subject where subject_type='ORGANIZATION'),
      'employee',(select native_id from enterprise_ai_native_subject where subject_type='USER' and subject_id=${employeeId}),
      'department',(select native_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=${departmentId}),
      'team',(select team_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=${departmentId}),
      'deployment',(select native_model_id from enterprise_ai_model where id=${modelId}))`)
    );
    expect(owner.employee).toMatch(/^[A-Za-z0-9_-]+$/);
    let written: WriterRow[] = [];
    await expect
      .poll(
        async () => {
          written = JSON.parse(
            await deployment.nativeSql(`select coalesce(json_agg(x order by x.request_id),'[]'::json) from
        (select request_id,model_id,model_group,model,spend::numeric(38,18)::text as spend,
          prompt_tokens::text,completion_tokens::text,total_tokens::text,organization_id,"user" as native_user,
          team_id,request_tags,"startTime"::text as started_at from "LiteLLM_SpendLogs"
          where "user"='${owner.employee}') x`)
          );
          return written.length;
        },
        { timeout: 45_000, message: 'Actual native writer persists the Desktop employee log' }
      )
      .toBeGreaterThan(0);
    for (const row of written) {
      expect(row.organization_id).toBe(owner.organization);
      expect(row.native_user).toBe(owner.employee);
      expect(row.team_id).toBe(owner.team);
      expect(row.model_id).toBe(owner.deployment);
      expect(row.model_group).toBe('dw-model-' + modelId);
      const tags = typeof row.request_tags === 'string' ? JSON.parse(row.request_tags) : row.request_tags;
      expect(tags).toContain(owner.department);
      expect([row.prompt_tokens, row.completion_tokens, row.total_tokens]).toEqual(['10', '5', '15']);
    }
    proof.writerRows = written;
    proof.checks.push('actual-writer-organization-user-deployment-and-historical-tag');
    const instant = (value: string) => new Date(value.endsWith('Z') ? value : value.replace(' ', 'T') + 'Z');
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' });
    const dates = written.map(row => day.format(instant(row.started_at))).sort();
    const range = { startDate: dates[0]!, endDate: dates.at(-1)! };
    const read = async (filters: Record<string, string> = {}, principal = admin) => {
      const params = new URLSearchParams({ ...range, employeeId, page: '1', pageSize: '20', ...filters });
      const response = await fetch(deployment.baseURL + '/api/enterprise/ai/native-logs?' + params, {
        headers: { Authorization: 'Bearer ' + principal.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_LOGS_V1' },
        signal: AbortSignal.timeout(30_000)
      });
      expect(response.status, 'Java native log read HTTP status').toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const body = await response.json();
      const result = body.data as NativeLogView;
      expect(result.contractVersion).toBe('LITELLM_NATIVE_LOGS_V1');
      expect(result.completeness).toBe('UNCONFIRMED');
      expect(result.currencyEvidence).toBe('UNVERIFIED');
      for (const row of result.rows)
        expect(Object.keys(row).sort()).toEqual(
          [
            'nativeRequestId',
            'nativeCallId',
            'model',
            'status',
            'errorCategory',
            'startedAt',
            'endedAt',
            'durationMs',
            'inputTokens',
            'outputTokens',
            'totalTokens',
            'rawAmount',
            'currencyEvidence',
            'ttftState',
            'deploymentId'
          ].sort()
        );
      return result;
    };
    const view = await read({ departmentId, modelId, status: 'success' });
    expect(view.total).toBe(written.length);
    expect(view.rows).toHaveLength(written.length);
    const amountUnits = (value: string) => {
      const [whole, fraction = ''] = value.split('.');
      return BigInt(whole + fraction.padEnd(18, '0'));
    };
    for (const row of view.rows) {
      const raw = written.find(item => item.request_id === row.nativeRequestId)!;
      expect(raw).toBeDefined();
      expect(row).toMatchObject({
        deploymentId: raw.model_id,
        model: raw.model_group,
        status: 'success',
        inputTokens: raw.prompt_tokens,
        outputTokens: raw.completion_tokens,
        totalTokens: raw.total_tokens,
        currencyEvidence: 'UNVERIFIED'
      });
      expect(amountUnits(row.rawAmount!)).toBe(amountUnits(raw.spend));
      expect(Date.parse(row.startedAt)).toBe(instant(raw.started_at).getTime());
    }
    expect(view.deployments?.state).toBe('OBSERVED');
    expect(view.deployments?.groups).toHaveLength(1);
    expect(view.deployments?.groups[0]?.totals.logRows).toBe(String(written.length));
    const selected = await read({ requestId: written[0]!.request_id });
    expect(selected.total).toBe(1);
    expect(selected.rows[0]?.nativeRequestId).toBe(written[0]!.request_id);
    proof.publicView = view;
    proof.requestIdFilter = true;
    proof.csv = await verifyNativeWriterCsv({ deployment, admin, page, organization: owner.organization, written, testInfo });
    proof.checks.push('actual-native-daily-writer-private-csv-java-and-browser-byte-identical');
    proof.checks.push('actual-writer-to-private-TLS-Java-contract-and-deployment-group');

    await page.goto(`/system/user/${employeeId}?tab=usage`);
    const panel = page.getByRole('region', { name: '人员历史日志', exact: true });
    await expect(panel.getByLabel('日志员工编号', { exact: true })).toHaveValue(employeeId);
    await expect(panel.getByLabel('日志员工编号', { exact: true })).toBeDisabled();
    await panel.getByLabel('人员日志起始日期', { exact: true }).fill(range.startDate);
    await panel.getByLabel('人员日志结束日期', { exact: true }).fill(range.endDate);
    await panel.getByLabel('日志部门编号', { exact: true }).fill(departmentId);
    await panel.getByLabel('日志模型编号', { exact: true }).fill(modelId);
    await panel.getByRole('button', { name: /查询原生日志/ }).click();
    await expect(panel).toContainText(written[0]!.request_id);
    await expect(panel).toContainText('金额币种与记录完整性尚未核验');
    await page.screenshot({ path: testInfo.outputPath('actual-writer-person-logs.png'), fullPage: true });
    proof.checks.push('actual-writer-person-detail-browser');

    // The manager's own department grants nothing. Only the explicit current management scope opens history.
    const rootId = await deployment.sql('select root_dept_id from enterprise_instance where id=1');
    let managerPerson = await admin.person('writer.history.manager', rootId);
    await admin.activate(managerPerson);
    managerPerson = await admin.get(`/enterprise/people/${managerPerson.id}`);
    await admin.api('PUT', `/enterprise/people/${managerPerson.id}/role`, command({
      expectedVersion: managerPerson.version, role: 'DEPARTMENT_ADMIN',
      managementScopes: [{ departmentId, includeChildren: false }]
    }));
    const manager = await admin.login('writer.history.manager');
    const deniedExport = await fetch(deployment.baseURL + '/api/enterprise/ai/usage/exports', {
      method: 'POST', headers: { Authorization: 'Bearer ' + manager.token, clientid: 'enterprise-web',
        'Content-Type': 'application/json', 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_USAGE_V2' },
      body: JSON.stringify({ contractVersion: 'LITELLM_NATIVE_USAGE_V2', ...proof.csv.range, grouping: 'daily' }),
      signal: AbortSignal.timeout(30_000)
    });
    expect(deniedExport.status, 'A scoped history grant does not authorize enterprise-wide CSV').toBe(403);
    proof.csv.departmentManagerExportDenied = true;
    const scoped = await read({}, manager);
    expect(scoped.total).toBe(written.length);
    expect(scoped.rows.map(row => row.nativeRequestId)).toEqual(view.rows.map(row => row.nativeRequestId));
    await loginPage(page, 'writer.history.manager');
    await page.goto(`/system/user/${employeeId}?tab=usage`);
    const managerPanel = page.getByRole('region', { name: '人员历史日志', exact: true });
    await expect(managerPanel).toContainText('仅显示发生时直属部门在当前管理授权内的日志');
    await managerPanel.getByLabel('人员日志起始日期', { exact: true }).fill(range.startDate);
    await managerPanel.getByLabel('人员日志结束日期', { exact: true }).fill(range.endDate);
    await managerPanel.getByRole('button', { name: /查询原生日志/ }).click();
    await expect(managerPanel).toContainText(written[0]!.request_id);
    await page.screenshot({ path: testInfo.outputPath('actual-writer-manager-history.png'), fullPage: true });
    proof.scopedManager = { actualWriterRows: scoped.total, explicitGrantOnly: true, directTeamMatched: true };
    proof.checks.push('actual-writer-direct-team-current-management-grant-to-Java-and-person-browser');

    // An ordinary business transfer must preserve the original row and session/key identities.
    const desktopIdentity = () => deployment.sql(`select json_agg(x order by x.ref) from
      (select ref,auth_version,issued_at,expires_at,revoked_at from enterprise_ai_desktop_session where actor_id=${employeeId}) x`);
    const nativeIdentity = () => deployment.nativeSql(`select json_agg(x order by x.key_alias) from
      (select md5(token) as secret_fingerprint,key_alias,expires::text,user_id,organization_id from "LiteLLM_VerificationToken" where user_id='${owner.employee}') x`);
    const beforeDesktop = await desktopIdentity(), beforeNative = await nativeIdentity();
    expect(JSON.parse(beforeDesktop)).toHaveLength(1);
    expect(JSON.parse(beforeNative)).toHaveLength(1);
    const beforeAuthVersion = await deployment.sql(`select auth_version from sys_user where user_id=${employeeId}`);
    const currentEmployee = await admin.get(`/enterprise/people/${employeeId}`);
    await admin.api('PUT', `/enterprise/people/${employeeId}`, command({
      expectedVersion: currentEmployee.version, name: currentEmployee.name, departmentId: rootId
    }));
    expect((await admin.get(`/enterprise/people/${employeeId}`)).departmentId).toBe(rootId);
    expect(await deployment.sql(`select auth_version from sys_user where user_id=${employeeId}`)).toBe(beforeAuthVersion);
    expect(await desktopIdentity()).toBe(beforeDesktop);
    expect(await nativeIdentity() === beforeNative, 'Native key identity, secret and original expiry unchanged').toBe(true);
    const historical = await read({}, manager);
    expect(historical.rows.map(row => row.nativeRequestId)).toEqual(scoped.rows.map(row => row.nativeRequestId));
    await page.goto(`/system/user/${employeeId}?tab=usage`);
    await expect(page.getByText('人员不存在或不在当前管理范围', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '查询此人员的受权历史日志', exact: true }).click();
    const history = page.getByRole('main', { name: '受权历史日志', exact: true });
    await history.getByLabel('历史日志起始日期', { exact: true }).fill(range.startDate);
    await history.getByLabel('历史日志结束日期', { exact: true }).fill(range.endDate);
    await history.getByRole('button', { name: '查询原生日志', exact: true }).click();
    await expect(history).toContainText(written[0]!.request_id);
    await page.screenshot({ path: testInfo.outputPath('actual-writer-moved-person-history.png'), fullPage: true });
    proof.movedOutHistory = { actualWriterRows: historical.total, businessTransfers: 1, personDetailDenied: true,
      originalDepartmentRetained: true, standaloneHistoryPage: true, authVersionUnchanged: true,
      desktopSessionIdentityAndExpiryUnchanged: true, nativeKeyIdentitySecretAndExpiryUnchanged: true };
    proof.checks.push('actual-writer-business-transfer-original-history-to-current-grant-and-standalone-browser');
    await loginPage(page, 'test.admin');

    const sources: Record<string, string> = JSON.parse(
      await deployment.compose([
        'exec',
        '-T',
        'native-management',
        'python',
        '-c',
        `
import hashlib,json
from importlib.metadata import distribution
root=distribution('litellm').locate_file('litellm')
paths=['proxy/db/db_spend_update_writer.py','proxy/spend_tracking/spend_management_endpoints.py']
print(json.dumps({path:hashlib.sha256((root/path).read_bytes()).hexdigest() for path in paths}))
`
      ])
    );
    for (const [path, digest] of Object.entries(sources))
      expect(digest).toBe(
        createHash('sha256')
          .update(await readFile(new URL('../../../../reference-projects/litellm/litellm/' + path, import.meta.url)))
          .digest('hex')
      );
    proof.fixedNativeSourceHashes = sources;
    proof.accepted = true;
    return proof;
  } finally {
    await writeFile(testInfo.outputPath('actual-native-log-writer-proof.json'), JSON.stringify(proof, null, 2) + '\n');
  }
}
