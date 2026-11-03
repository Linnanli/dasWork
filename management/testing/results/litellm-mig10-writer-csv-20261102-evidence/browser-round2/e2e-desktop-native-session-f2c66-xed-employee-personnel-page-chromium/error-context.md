# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop native log writer reaches private Java read and fixed-employee personnel page
- Location: tests/e2e/desktop-native-session.spec.ts:40:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByRole('region', { name: '统计 CSV 导出', exact: true }).getByText('按日、模型', { exact: true })
Expected: visible
Error: strict mode violation: getByRole('region', { name: '统计 CSV 导出', exact: true }).getByText('按日、模型', { exact: true }) resolved to 2 elements:
    1) <span aria-live="polite">按日、模型</span> aka locator('span').filter({ hasText: '按日、模型' })
    2) <div title="按日、模型" class="ant-select-content ant-select-content-has-value">…</div> aka getByTestId('pro-layout-content').getByTitle('按日、模型')

Call log:
  - Expect "toBeVisible" getByRole('region', { name: '统计 CSV 导出', exact: true }).getByText('按日、模型', { exact: true }) with timeout 15000ms
  - waiting for getByRole('region', { name: '统计 CSV 导出', exact: true }).getByText('按日、模型', { exact: true })

```

# Page snapshot

```yaml
- generic [ref=f3e4]:
  - complementary [ref=f3e6]:
    - generic [ref=f3e7]:
      - menu [ref=f3e9]:
        - menuitem [ref=f3e10] [cursor=pointer]:
          - button "首页" [ref=f3e12]
        - menuitem [ref=f3e17] [cursor=pointer]:
          - button "appstore 当前预算" [ref=f3e19]:
            - generic [ref=f3e20]:
              - img "appstore" [ref=f3e22]
              - generic [ref=f3e25]: 当前预算
        - menuitem [ref=f3e26] [cursor=pointer]:
          - button "历史日志" [ref=f3e28]
        - menuitem [ref=f3e33] [cursor=pointer]:
          - button "appstore 模型与 Provider" [ref=f3e35]:
            - generic [ref=f3e36]:
              - img "appstore" [ref=f3e38]
              - generic [ref=f3e41]: 模型与 Provider
        - menuitem [ref=f3e42] [cursor=pointer]:
          - button "原生主体初始化" [ref=f3e44]
        - menuitem [ref=f3e49] [cursor=pointer]:
          - button "任务追踪与凭据" [ref=f3e51]
        - menuitem "系统管理" [ref=f3e56] [cursor=pointer]
        - menuitem "系统监控" [ref=f3e62] [cursor=pointer]
        - menuitem "系统工具" [ref=f3e68] [cursor=pointer]
        - menuitem "测试菜单" [ref=f3e74] [cursor=pointer]
        - menuitem [ref=f3e80] [cursor=pointer]:
          - button "AI会话" [ref=f3e82]
        - menuitem [ref=f3e87] [cursor=pointer]:
          - button "PLUS官网" [ref=f3e89]
      - generic [ref=f3e94] [cursor=pointer]
  - generic [ref=f3e97]:
    - banner [ref=f3e98]
    - banner [ref=f3e99]:
      - generic [ref=f3e100]:
        - generic [ref=f3e102]:
          - img "logo" [ref=f3e103]
          - generic [ref=f3e104]: DasWork
        - generic [ref=f3e108]:
          - button "搜索菜单" [ref=f3e110] [cursor=pointer]:
            - img "search" [ref=f3e112]
          - button [ref=f3e117] [cursor=pointer]:
            - img "bell" [ref=f3e119]
          - button "查询操作" [ref=f3e123] [cursor=pointer]
          - button "Gitee" [ref=f3e126] [cursor=pointer]:
            - img "github" [ref=f3e128]
          - button "文档" [ref=f3e132] [cursor=pointer]:
            - img "question-circle" [ref=f3e134]
          - button "全屏" [ref=f3e139] [cursor=pointer]:
            - img "fullscreen" [ref=f3e141]
          - button "语言" [ref=f3e145] [cursor=pointer]:
            - img "global" [ref=f3e147]
          - button "布局大小" [ref=f3e151] [cursor=pointer]:
            - img "column-height" [ref=f3e153]
          - button "布局设置" [ref=f3e157] [cursor=pointer]:
            - img "setting" [ref=f3e159]
          - generic [ref=f3e162] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f3e167]:
      - generic [ref=f3e168]:
        - button "首页" [ref=f3e170] [cursor=pointer]
        - button [ref=f3e174] [cursor=pointer]:
          - img "down" [ref=f3e176]
        - button "reload 刷新" [ref=f3e179] [cursor=pointer]:
          - img "reload" [ref=f3e181]
          - generic [ref=f3e184]: 刷新
      - main "AI 用量概览" [ref=f3e186]:
        - heading "AI 用量概览" [level=2] [ref=f3e187]
        - alert [ref=f3e188]:
          - generic [ref=f3e189]:
            - generic [ref=f3e190]: 统计口径尚未全部核验
            - generic [ref=f3e191]: 业务完成情况、人民币费用和上海日界趋势暂不可用。下方原生记录仅供参考，原生成功次数不代表任务完成；记录为空或为零，也不能证明没有调用或费用。
        - generic [ref=f3e192]:
          - generic [ref=f3e193]: 查询范围
          - generic [ref=f3e196]:
            - generic [ref=f3e197]:
              - generic [ref=f3e199]:
                - generic "原生记录起始日期" [ref=f3e201]: "原生记录起始日期 :"
                - textbox "原生记录起始日期" [ref=f3e205]: 2026-11-02
              - generic [ref=f3e207]:
                - generic "原生记录结束日期" [ref=f3e209]: "原生记录结束日期 :"
                - textbox "原生记录结束日期" [ref=f3e213]: 2026-11-02
              - button "查询日期" [ref=f3e214] [cursor=pointer]
            - generic [ref=f3e216]:
              - button "刷新统计来源" [ref=f3e218] [cursor=pointer]
              - generic [ref=f3e220]: 企业范围；每 60 秒刷新，页面隐藏时暂停。预算仍按当前周期查询。
        - generic [ref=f3e221]:
          - generic [ref=f3e222]: 关键指标状态
          - table [ref=f3e228]:
            - rowgroup [ref=f3e229]:
              - row [ref=f3e230]:
                - 'cell "业务请求与完成率 : 未接入" [ref=f3e231]':
                  - generic [ref=f3e232]:
                    - generic [ref=f3e233]: "业务请求与完成率 :"
                    - generic [ref=f3e234]: 未接入
                - 'cell "人民币费用（CNY） : 未知" [ref=f3e235]':
                  - generic [ref=f3e236]:
                    - generic [ref=f3e237]: "人民币费用（CNY） :"
                    - generic [ref=f3e238]: 未知
                - 'cell "上海日界趋势 : 暂不可用" [ref=f3e239]':
                  - generic [ref=f3e240]:
                    - generic [ref=f3e241]: "上海日界趋势 :"
                    - generic [ref=f3e242]: 暂不可用
              - row [ref=f3e243]:
                - 'cell "采集完整性 : 无法确认" [ref=f3e244]':
                  - generic [ref=f3e245]:
                    - generic [ref=f3e246]: "采集完整性 :"
                    - generic [ref=f3e247]: 无法确认
        - generic [ref=f3e248]:
          - generic [ref=f3e249]: 原生记录参考
          - generic [ref=f3e252]:
            - generic [ref=f3e253]: 日期采用原生记录的日期标签，日界未核验。此处包含该企业原生统计记录的各类调用；未核验 token 是否完整上报，金额未确认币种，不计入人民币费用。
            - alert [ref=f3e254]:
              - generic [ref=f3e255]:
                - generic [ref=f3e256]: 原生来源未知
                - generic [ref=f3e257]: BUSINESS_USAGE_NOT_INTEGRATED · NATIVE_DAILY_BOUNDARY_UNVERIFIED · CURRENCY_UNVERIFIED · DEFAULT_ZERO_IS_NOT_PRESENCE_PROOF · COMPLETENESS_UNCONFIRMED · NON_MODEL_KIND_NOT_EXCLUDED · DIAGNOSTIC_ISOLATION_UNVERIFIED
            - table [ref=f3e260]:
              - rowgroup [ref=f3e261]:
                - row [ref=f3e262]:
                  - 'cell "当前日期筛选 : 2026-11-02 ~ 2026-11-02" [ref=f3e263]':
                    - generic [ref=f3e264]:
                      - generic [ref=f3e265]: "当前日期筛选 :"
                      - generic [ref=f3e266]: 2026-11-02 ~ 2026-11-02
                  - 'cell "本次读取时间 : 2026-11-02T10:03:16.250Z" [ref=f3e267]':
                    - generic [ref=f3e268]:
                      - generic [ref=f3e269]: "本次读取时间 :"
                      - generic [ref=f3e270]: 2026-11-02T10:03:16.250Z
                  - 'cell "原生来源读取时间 : 未取得" [ref=f3e271]':
                    - generic [ref=f3e272]:
                      - generic [ref=f3e273]: "原生来源读取时间 :"
                      - generic [ref=f3e274]: 未取得
                - row [ref=f3e275]:
                  - 'cell "本次查询编号 : 8053fb78-f065-4538-b1e6-5619f03e197c" [ref=f3e276]':
                    - generic [ref=f3e277]:
                      - generic [ref=f3e278]: "本次查询编号 :"
                      - generic [ref=f3e279]: 8053fb78-f065-4538-b1e6-5619f03e197c
        - generic [ref=f3e280]:
          - generic [ref=f3e281]: 原生统计 CSV
          - region "统计 CSV 导出" [ref=f3e285]:
            - generic [ref=f3e286]:
              - generic [ref=f3e287]:
                - generic: 按日、模型
                - generic [ref=f3e288] [cursor=pointer]:
                  - generic "按日、模型" [ref=f3e289]:
                    - text: 按日、模型
                    - combobox "原生 CSV 分组" [active] [ref=f3e290]
                  - img "down" [ref=f3e292]
              - button "导出原生 CSV" [ref=f3e296] [cursor=pointer]
              - generic [ref=f3e298]: 当前企业及日期范围；最多 10000 数据行、4 MiB。失败后可重新导出。
            - generic [ref=f3e299]: 文件保留原生字段和值，可能与之前读取的统计不同。金额币种、日期日界及记录完整性尚未核验。
        - generic [ref=f3e300]:
          - generic [ref=f3e301]: 原生请求日志
          - region "独立原生日志" [ref=f3e305]:
            - generic [ref=f3e306]: 按上方日期范围查询，日期采用上海时间。记录为空不能证明未执行或零费用；原生成功不代表业务完成，金额币种与记录完整性尚未核验。
            - generic [ref=f3e307]:
              - generic [ref=f3e309]:
                - generic "员工编号" [ref=f3e311]: "员工编号 :"
                - textbox "日志员工编号" [ref=f3e315]
              - generic [ref=f3e317]:
                - generic "部门编号" [ref=f3e319]: "部门编号 :"
                - textbox "日志部门编号" [ref=f3e323]
              - generic [ref=f3e325]:
                - generic "模型编号" [ref=f3e327]: "模型编号 :"
                - textbox "日志模型编号" [ref=f3e331]
              - generic [ref=f3e333]:
                - generic "请求或调用号" [ref=f3e335]: "请求或调用号 :"
                - textbox "日志请求或调用号" [ref=f3e339]
              - generic [ref=f3e341]:
                - generic "原生状态" [ref=f3e343]: "原生状态 :"
                - generic [ref=f3e347] [cursor=pointer]:
                  - combobox "日志原生状态" [ref=f3e349]
                  - img "down" [ref=f3e351]
              - button "查询原生日志" [ref=f3e354] [cursor=pointer]
```

# Test source

```ts
  1   | import { expect, type Page, type TestInfo } from '@playwright/test';
  2   | import { createHash } from 'node:crypto';
  3   | import { readFile, writeFile } from 'node:fs/promises';
  4   | import type { Enterprise } from './enterprise.js';
  5   | import { loginPage } from './enterprise.js';
  6   | import type { NativeSessionDeployment } from './native-session.js';
  7   | 
  8   | /** Observe actual writer data through ProcessIngress, Java and browser; never seed daily rows. */
  9   | export async function verifyNativeWriterCsv({ deployment, admin, page, organization, written, testInfo }: {
  10  |   deployment: NativeSessionDeployment; admin: Enterprise; page: Page; organization: string;
  11  |   written: { started_at: string; model: string; prompt_tokens: string; completion_tokens: string }[]; testInfo: TestInfo;
  12  | }) {
  13  |   const dates = written.map(row => row.started_at.slice(0, 10)).sort();
  14  |   const range = { startDate: dates[0]!, endDate: dates.at(-1)! };
  15  |   const expected = {
  16  |     api_requests: BigInt(written.length), successful_requests: BigInt(written.length), failed_requests: 0n,
  17  |     prompt_tokens: written.reduce((sum, row) => sum + BigInt(row.prompt_tokens), 0n),
  18  |     completion_tokens: written.reduce((sum, row) => sum + BigInt(row.completion_tokens), 0n)
  19  |   };
  20  |   const proof: Record<string, any> = {
  21  |     accepted: false, source: 'ACTUAL_NATIVE_DAILY_WRITER', explicitDailyRowsInserted: 0,
  22  |     range, dayBoundary: 'UNVERIFIED', currencyEvidence: 'UNVERIFIED', groups: []
  23  |   };
  24  |   try {
  25  |     await loginPage(page, 'test.admin');await page.goto('/admin/home');
  26  |     await page.getByLabel('原生记录起始日期', { exact: true }).fill(range.startDate);
  27  |     await page.getByLabel('原生记录结束日期', { exact: true }).fill(range.endDate);
  28  |     await page.getByRole('button', { name: '查询日期', exact: true }).click();
  29  |     const card = page.getByRole('region', { name: '统计 CSV 导出', exact: true });
  30  |     await expect(card).toContainText('金额币种、日期日界及记录完整性尚未核验');
  31  |     for (const grouping of ['daily', 'daily_with_models']) {
  32  |       let native: { status: number; base64: string; rows: Record<string, string>[] };
  33  |       const observe = async () => JSON.parse(await deployment.compose(['exec', '-T', 'native-management', 'python', '-c', `
  34  | import base64,csv,io,json,os,ssl,sys,urllib.parse,urllib.request
  35  | from decimal import Decimal
  36  | target=json.load(sys.stdin)
  37  | params=dict(organization_ids=target['organization'],start_date=target['startDate'],end_date=target['endDate'],export_type=target['grouping'],format='csv')
  38  | request=urllib.request.Request('https://localhost:4000/organization/daily/activity/export?'+urllib.parse.urlencode(params),
  39  |     headers={'Authorization':'Bearer '+os.environ['LITELLM_MASTER_KEY']})
  40  | with urllib.request.urlopen(request,context=ssl.create_default_context(cafile='/test-native/ca.crt'),timeout=30) as response:
  41  |     raw=response.read(4*1024*1024+1)
  42  |     assert 0<len(raw)<=4*1024*1024
  43  |     rows=list(csv.DictReader(io.StringIO(raw.decode('utf-8'))))
  44  |     assert all(row['entity_id']==target['organization'] for row in rows)
  45  |     assert all(not row[key] for row in rows for key in ('api_key','key_alias','user_id','user_email'))
  46  |     assert all(Decimal(row['spend']).is_finite() and Decimal(row['spend'])>0 for row in rows)
  47  |     print(json.dumps(dict(status=response.status,base64=base64.b64encode(raw).decode(),rows=rows)))
  48  | `], JSON.stringify({ ...range, organization, grouping })));
  49  |       // The writer's daily buffer may drain after its log row. Poll only the readonly native export.
  50  |       await expect.poll(async () => {
  51  |         native = await observe();
  52  |         return native.rows.reduce((sum, row) => sum + BigInt(row.api_requests!), 0n).toString();
  53  |       }, { timeout: 45_000, message: 'Actual writer daily counters reach private native CSV' }).toBe(expected.api_requests.toString());
  54  |       const source = native!;
  55  |       expect(source.status).toBe(200);
  56  |       for (const [field, value] of Object.entries(expected))
  57  |         expect(source.rows.reduce((sum, row) => sum + BigInt(row[field]!), 0n).toString(), field).toBe(value.toString());
  58  |       expect(source.rows).toHaveLength(new Set(written.map(row => row.started_at.slice(0, 10) +
  59  |         (grouping === 'daily' ? '' : ':' + row.model))).size);
  60  |       for (const row of source.rows) {
  61  |         expect(dates).toContain(row.date);
  62  |         if (grouping === 'daily') expect(row.model).toBe('');
  63  |         else expect(written.filter(item => item.started_at.slice(0, 10) === row.date).map(item => item.model)).toContain(row.model);
  64  |       }
  65  |       const bytes = Buffer.from(source.base64, 'base64');
  66  |       const response = await fetch(deployment.baseURL + '/api/enterprise/ai/usage/exports', {
  67  |         method: 'POST', headers: { Authorization: 'Bearer ' + admin.token, clientid: 'enterprise-web',
  68  |           'Content-Type': 'application/json', 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_USAGE_V2' },
  69  |         body: JSON.stringify({ contractVersion: 'LITELLM_NATIVE_USAGE_V2', ...range, grouping }),
  70  |         signal: AbortSignal.timeout(30_000)
  71  |       });
  72  |       expect(response.status, 'Actual native writer CSV reaches public Java export').toBe(200);
  73  |       expect(response.headers.get('cache-control')).toBe('no-store');
  74  |       expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  75  |       expect(response.headers.get('content-type')).toMatch(/^text\/csv/i);
  76  |       const javaBytes = Buffer.from(await response.arrayBuffer());expect(javaBytes).toEqual(bytes);
  77  |       if (grouping === 'daily_with_models') {
  78  |         await card.getByLabel('原生 CSV 分组', { exact: true }).click();
  79  |         const option = page.getByText('按日、模型', { exact: true });
  80  |         await expect(option).toBeVisible();await option.click({ timeout: 15_000 });
> 81  |         await expect(card.getByText('按日、模型', { exact: true })).toBeVisible();
      |                                                                ^ Error: expect(locator).toBeVisible() failed
  82  |       }
  83  |       const button = card.getByRole('button', { name: /导出原生 CSV/ });
  84  |       await expect(button).not.toHaveClass(/ant-btn-loading/);
  85  |       const pending = page.waitForEvent('download');await button.click();const download = await pending;
  86  |       expect(download.suggestedFilename()).toBe(`organization-usage-${range.startDate}-${range.endDate}-${grouping}.csv`);
  87  |       const browserBytes = await readFile((await download.path())!);expect(browserBytes).toEqual(bytes);
  88  |       const sha = (value: Buffer) => createHash('sha256').update(value).digest('hex');
  89  |       for (const [layer, value] of [['native', bytes], ['java', javaBytes], ['browser', browserBytes]] as const)
  90  |         await writeFile(testInfo.outputPath(`actual-writer-${grouping}-${layer}.csv`), value);
  91  |       proof.groups.push({ grouping, rows: source.rows, bytes: bytes.length, nativeSha256: sha(bytes),
  92  |         javaSha256: sha(javaBytes), browserSha256: sha(browserBytes), byteIdentical: true });
  93  |     }
  94  |     expect(await deployment.sql('select count(*) from enterprise_ai_usage_export')).toBe('0');
  95  |     expect(await deployment.sql('select count(*) from enterprise_ai_native_request_hold')).toBe('0');
  96  |     await card.screenshot({ path: testInfo.outputPath('actual-writer-csv.png') });
  97  |     proof.newPersistentExportFiles = 0;proof.newRequestHolds = 0;proof.accepted = true;
  98  |     return proof;
  99  |   } finally {
  100 |     await writeFile(testInfo.outputPath('actual-native-writer-csv-proof.json'), JSON.stringify(proof, null, 2) + '\n');
  101 |   }
  102 | }
  103 | 
```