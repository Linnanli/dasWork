import { expect, type Page, type TestInfo } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import type { Enterprise } from './enterprise.js';
import { loginPage } from './enterprise.js';
import type { NativeSessionDeployment } from './native-session.js';

/** Observe actual writer data through ProcessIngress, Java and browser; never seed daily rows. */
export async function verifyNativeWriterCsv({ deployment, admin, page, organization, written, testInfo, selectedRange }: {
  deployment: NativeSessionDeployment; admin: Enterprise; page: Page; organization: string;
  written: { started_at: string; model: string; prompt_tokens: string; completion_tokens: string; spend: string }[];
  testInfo: TestInfo;
  selectedRange?: { startDate: string; endDate: string };
}) {
  const date = (row: typeof written[number]) => row.started_at.slice(0, 10);
  const dates = written.map(date).sort();
  const range = selectedRange ?? { startDate: dates[0]!, endDate: dates.at(-1)! };
  const matching = written.filter(row => date(row) >= range.startDate && date(row) <= range.endDate);
  const artifactRange = selectedRange ? `-${range.startDate}-${range.endDate}` : '';
  const expected = {
    api_requests: BigInt(matching.length), successful_requests: BigInt(matching.length), failed_requests: 0n,
    prompt_tokens: matching.reduce((sum, row) => sum + BigInt(row.prompt_tokens), 0n),
    completion_tokens: matching.reduce((sum, row) => sum + BigInt(row.completion_tokens), 0n)
  };
  const proof: Record<string, any> = {
    accepted: false, source: 'ACTUAL_NATIVE_DAILY_WRITER', explicitDailyRowsInserted: 0,
    range, dayBoundary: 'UNVERIFIED', currencyEvidence: 'UNVERIFIED', groups: []
  };
  try {
    await loginPage(page, 'test.admin');await page.goto('/admin/home');
    await page.getByLabel('原生记录起始日期', { exact: true }).fill(range.startDate);
    await page.getByLabel('原生记录结束日期', { exact: true }).fill(range.endDate);
    await page.getByRole('button', { name: '查询日期', exact: true }).click();
    const card = page.getByRole('region', { name: '统计 CSV 导出', exact: true });
    await expect(card).toContainText('金额币种、日期日界及记录完整性尚未核验');
    for (const grouping of ['daily', 'daily_with_models']) {
      let native: { status: number; base64: string; rows: Record<string, string>[] };
      const observe = async () => JSON.parse(await deployment.compose(['exec', '-T', 'litellm', 'python', '-c', `
import base64,csv,io,json,os,ssl,sys,urllib.parse,urllib.request
from decimal import Decimal
target=json.load(sys.stdin)
params=dict(organization_ids=target['organization'],start_date=target['startDate'],end_date=target['endDate'],export_type=target['grouping'],format='csv')
request=urllib.request.Request('https://localhost:4000/organization/daily/activity/export?'+urllib.parse.urlencode(params),
    headers={'Authorization':'Bearer '+os.environ['LITELLM_MASTER_KEY']})
with urllib.request.urlopen(request,context=ssl.create_default_context(cafile='/test-native/ca.crt'),timeout=30) as response:
    raw=response.read(4*1024*1024+1)
    assert 0<len(raw)<=4*1024*1024
    rows=list(csv.DictReader(io.StringIO(raw.decode('utf-8'))))
    assert all(row['entity_id']==target['organization'] for row in rows)
    assert all(not row[key] for row in rows for key in ('api_key','key_alias','user_id','user_email'))
    assert all(Decimal(row['spend']).is_finite() and Decimal(row['spend'])>0 for row in rows)
    print(json.dumps(dict(status=response.status,base64=base64.b64encode(raw).decode(),rows=rows)))
`], JSON.stringify({ ...range, organization, grouping })));
      // The writer's daily buffer may drain after its log row. Poll only the readonly native export.
      await expect.poll(async () => {
        native = await observe();
        return native.rows.reduce((sum, row) => sum + BigInt(row.api_requests!), 0n).toString();
      }, { timeout: 45_000, message: 'Actual writer daily counters reach private native CSV' }).toBe(expected.api_requests.toString());
      const source = native!;
      expect(source.status).toBe(200);
      for (const [field, value] of Object.entries(expected))
        expect(source.rows.reduce((sum, row) => sum + BigInt(row[field]!), 0n).toString(), field).toBe(value.toString());
      expect(source.rows).toHaveLength(new Set(matching.map(row => date(row) +
        (grouping === 'daily' ? '' : ':' + row.model))).size);
      for (const row of source.rows) {
        const sameDate = matching.filter(item => date(item) === row.date);
        expect(sameDate.length).toBeGreaterThan(0);
        if (grouping === 'daily') expect(row.model).toBe('');
        else expect(sameDate.map(item => item.model)).toContain(row.model);
        const expectedSpend = sameDate.filter(item => grouping === 'daily' || item.model === row.model)
          .reduce((sum, item) => sum + Number(item.spend), 0);
        expect(Math.abs(Number(row.spend) - expectedSpend), 'CSV spend matches writer logs for the native date and grouping')
          .toBeLessThan(1e-12);
      }
      const bytes = Buffer.from(source.base64, 'base64');
      const response = await fetch(deployment.baseURL + '/api/enterprise/ai/usage/exports', {
        method: 'POST', headers: { Authorization: 'Bearer ' + admin.token, clientid: 'enterprise-web',
          'Content-Type': 'application/json', 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_USAGE_V2' },
        body: JSON.stringify({ contractVersion: 'LITELLM_NATIVE_USAGE_V2', ...range, grouping }),
        signal: AbortSignal.timeout(30_000)
      });
      expect(response.status, 'Actual native writer CSV reaches public Java export').toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('content-type')).toMatch(/^text\/csv/i);
      const javaBytes = Buffer.from(await response.arrayBuffer());expect(javaBytes).toEqual(bytes);
      if (grouping === 'daily_with_models') {
        await card.getByLabel('原生 CSV 分组', { exact: true }).click();
        const option = page.getByText('按日、模型', { exact: true });
        await expect(option).toBeVisible();await option.click({ timeout: 15_000 });
        await expect(card.getByTitle('按日、模型', { exact: true })).toBeVisible();
      }
      const button = card.getByRole('button', { name: /导出原生 CSV/ });
      await expect(button).not.toHaveClass(/ant-btn-loading/);
      const pending = page.waitForEvent('download');await button.click();const download = await pending;
      expect(download.suggestedFilename()).toBe(`organization-usage-${range.startDate}-${range.endDate}-${grouping}.csv`);
      const browserBytes = await readFile((await download.path())!);expect(browserBytes).toEqual(bytes);
      const sha = (value: Buffer) => createHash('sha256').update(value).digest('hex');
      for (const [layer, value] of [['native', bytes], ['java', javaBytes], ['browser', browserBytes]] as const)
        await writeFile(testInfo.outputPath(`actual-writer${artifactRange}-${grouping}-${layer}.csv`), value);
      proof.groups.push({ grouping, rows: source.rows, bytes: bytes.length, nativeSha256: sha(bytes),
        javaSha256: sha(javaBytes), browserSha256: sha(browserBytes), byteIdentical: true });
    }
    expect(await deployment.sql('select count(*) from enterprise_ai_usage_export')).toBe('0');
    expect(await deployment.sql('select count(*) from enterprise_ai_native_request_hold')).toBe('0');
    await card.screenshot({ path: testInfo.outputPath(`actual-writer${artifactRange}-csv.png`) });
    proof.newPersistentExportFiles = 0;proof.newRequestHolds = 0;proof.accepted = true;
    return proof;
  } finally {
    await writeFile(testInfo.outputPath(`actual-native-writer${artifactRange}-csv-proof.json`), JSON.stringify(proof, null, 2) + '\n');
  }
}
