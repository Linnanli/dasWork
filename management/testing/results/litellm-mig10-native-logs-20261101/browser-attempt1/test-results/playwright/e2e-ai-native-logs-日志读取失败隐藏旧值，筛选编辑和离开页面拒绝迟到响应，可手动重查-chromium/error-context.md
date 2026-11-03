# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/ai-native-logs.spec.ts >> 日志读取失败隐藏旧值，筛选编辑和离开页面拒绝迟到响应，可手动重查
- Location: tests/e2e/ai-native-logs.spec.ts:71:1

# Error details

```
Test timeout of 90000ms exceeded.
```

```
Error: locator.click: Test timeout of 90000ms exceeded.
Call log:
  - waiting for locator('section[aria-label="独立原生日志"]').getByRole('button', { name: '查询原生日志', exact: true })

```

# Page snapshot

```yaml
- generic [ref=f1e4]:
  - complementary [ref=f1e6]:
    - generic [ref=f1e7]:
      - menu [ref=f1e9]:
        - menuitem [ref=f1e10] [cursor=pointer]:
          - button "首页" [ref=f1e12]
        - menuitem [ref=f1e17] [cursor=pointer]:
          - button "appstore 当前预算" [ref=f1e19]:
            - generic [ref=f1e20]:
              - img "appstore" [ref=f1e22]
              - generic [ref=f1e25]: 当前预算
        - menuitem [ref=f1e26] [cursor=pointer]:
          - button "appstore 模型与 Provider" [ref=f1e28]:
            - generic [ref=f1e29]:
              - img "appstore" [ref=f1e31]
              - generic [ref=f1e34]: 模型与 Provider
        - menuitem [ref=f1e35] [cursor=pointer]:
          - button "原生主体初始化" [ref=f1e37]
        - menuitem [ref=f1e42] [cursor=pointer]:
          - button "任务追踪与凭据" [ref=f1e44]
        - menuitem "系统管理" [ref=f1e49] [cursor=pointer]
        - menuitem "系统监控" [ref=f1e55] [cursor=pointer]
        - menuitem "系统工具" [ref=f1e61] [cursor=pointer]
        - menuitem "测试菜单" [ref=f1e67] [cursor=pointer]
        - menuitem [ref=f1e73] [cursor=pointer]:
          - button "AI会话" [ref=f1e75]
        - menuitem [ref=f1e80] [cursor=pointer]:
          - button "PLUS官网" [ref=f1e82]
      - generic [ref=f1e87] [cursor=pointer]
  - generic [ref=f1e90]:
    - banner [ref=f1e91]
    - banner [ref=f1e92]:
      - generic [ref=f1e93]:
        - generic [ref=f1e95]:
          - img "logo" [ref=f1e96]
          - generic [ref=f1e97]: DasWork
        - generic [ref=f1e101]:
          - button "搜索菜单" [ref=f1e103] [cursor=pointer]:
            - img "search" [ref=f1e105]
          - button [ref=f1e110] [cursor=pointer]:
            - img "bell" [ref=f1e112]
          - button "查询操作" [ref=f1e116] [cursor=pointer]
          - button "Gitee" [ref=f1e119] [cursor=pointer]:
            - img "github" [ref=f1e121]
          - button "文档" [ref=f1e125] [cursor=pointer]:
            - img "question-circle" [ref=f1e127]
          - button "全屏" [ref=f1e132] [cursor=pointer]:
            - img "fullscreen" [ref=f1e134]
          - button "语言" [ref=f1e138] [cursor=pointer]:
            - img "global" [ref=f1e140]
          - button "布局大小" [ref=f1e144] [cursor=pointer]:
            - img "column-height" [ref=f1e146]
          - button "布局设置" [ref=f1e150] [cursor=pointer]:
            - img "setting" [ref=f1e152]
          - generic [ref=f1e155] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f1e160]:
      - generic [ref=f1e161]:
        - button "首页" [ref=f1e163] [cursor=pointer]
        - button [ref=f1e167] [cursor=pointer]:
          - img "down" [ref=f1e169]
        - button "reload 刷新" [ref=f1e172] [cursor=pointer]:
          - img "reload" [ref=f1e174]
          - generic [ref=f1e177]: 刷新
      - main "AI 用量概览" [ref=f1e179]:
        - heading "AI 用量概览" [level=2] [ref=f1e180]
        - alert [ref=f1e181]:
          - generic [ref=f1e182]:
            - generic [ref=f1e183]: 统计口径尚未全部核验
            - generic [ref=f1e184]: 业务完成情况、人民币费用和上海日界趋势暂不可用。下方原生记录仅供参考，原生成功次数不代表任务完成；记录为空或为零，也不能证明没有调用或费用。
        - generic [ref=f1e185]:
          - generic [ref=f1e186]: 查询范围
          - generic [ref=f1e189]:
            - generic [ref=f1e190]:
              - generic [ref=f1e192]:
                - generic "原生记录起始日期" [ref=f1e194]: "原生记录起始日期 :"
                - textbox "原生记录起始日期" [ref=f1e198]: 2026-10-26
              - generic [ref=f1e200]:
                - generic "原生记录结束日期" [ref=f1e202]: "原生记录结束日期 :"
                - textbox "原生记录结束日期" [ref=f1e206]: 2026-11-01
              - button "查询日期" [ref=f1e207] [cursor=pointer]
            - generic [ref=f1e209]:
              - button "刷新统计来源" [ref=f1e211] [cursor=pointer]
              - generic [ref=f1e213]: 企业范围；每 60 秒刷新，页面隐藏时暂停。预算仍按当前周期查询。
        - generic [ref=f1e214]:
          - generic [ref=f1e215]: 关键指标状态
          - table [ref=f1e221]:
            - rowgroup [ref=f1e222]:
              - row [ref=f1e223]:
                - 'cell "业务请求与完成率 : 未接入" [ref=f1e224]':
                  - generic [ref=f1e225]:
                    - generic [ref=f1e226]: "业务请求与完成率 :"
                    - generic [ref=f1e227]: 未接入
                - 'cell "人民币费用（CNY） : 未知" [ref=f1e228]':
                  - generic [ref=f1e229]:
                    - generic [ref=f1e230]: "人民币费用（CNY） :"
                    - generic [ref=f1e231]: 未知
                - 'cell "上海日界趋势 : 暂不可用" [ref=f1e232]':
                  - generic [ref=f1e233]:
                    - generic [ref=f1e234]: "上海日界趋势 :"
                    - generic [ref=f1e235]: 暂不可用
              - row [ref=f1e236]:
                - 'cell "采集完整性 : 无法确认" [ref=f1e237]':
                  - generic [ref=f1e238]:
                    - generic [ref=f1e239]: "采集完整性 :"
                    - generic [ref=f1e240]: 无法确认
        - generic [ref=f1e241]:
          - generic [ref=f1e242]: 原生记录参考
          - generic [ref=f1e245]:
            - generic [ref=f1e246]: 日期采用原生记录的日期标签，日界未核验。此处包含该企业原生统计记录的各类调用；未核验 token 是否完整上报，金额未确认币种，不计入人民币费用。
            - alert [ref=f1e247]:
              - generic [ref=f1e248]:
                - generic [ref=f1e249]: 原生来源未知
                - generic [ref=f1e250]: BUSINESS_USAGE_NOT_INTEGRATED · NATIVE_DAILY_BOUNDARY_UNVERIFIED · CURRENCY_UNVERIFIED · DEFAULT_ZERO_IS_NOT_PRESENCE_PROOF · COMPLETENESS_UNCONFIRMED · NON_MODEL_KIND_NOT_EXCLUDED · DIAGNOSTIC_ISOLATION_UNVERIFIED
            - table [ref=f1e253]:
              - rowgroup [ref=f1e254]:
                - row [ref=f1e255]:
                  - 'cell "当前日期筛选 : 2026-10-26 ~ 2026-11-01" [ref=f1e256]':
                    - generic [ref=f1e257]:
                      - generic [ref=f1e258]: "当前日期筛选 :"
                      - generic [ref=f1e259]: 2026-10-26 ~ 2026-11-01
                  - 'cell "本次读取时间 : 2026-10-31T22:49:01.580Z" [ref=f1e260]':
                    - generic [ref=f1e261]:
                      - generic [ref=f1e262]: "本次读取时间 :"
                      - generic [ref=f1e263]: 2026-10-31T22:49:01.580Z
                  - 'cell "原生来源读取时间 : 未取得" [ref=f1e264]':
                    - generic [ref=f1e265]:
                      - generic [ref=f1e266]: "原生来源读取时间 :"
                      - generic [ref=f1e267]: 未取得
                - row [ref=f1e268]:
                  - 'cell "本次查询编号 : ed6d109d-b5df-40d9-b891-39baf61ae2f3" [ref=f1e269]':
                    - generic [ref=f1e270]:
                      - generic [ref=f1e271]: "本次查询编号 :"
                      - generic [ref=f1e272]: ed6d109d-b5df-40d9-b891-39baf61ae2f3
        - generic [ref=f1e273]:
          - generic [ref=f1e274]: 原生统计 CSV
          - region "统计 CSV 导出" [ref=f1e278]:
            - generic [ref=f1e279]:
              - generic [ref=f1e281] [cursor=pointer]:
                - generic "按日" [ref=f1e282]:
                  - text: 按日
                  - combobox "原生 CSV 分组" [ref=f1e283]
                - img "down" [ref=f1e285]
              - button "导出原生 CSV" [ref=f1e289] [cursor=pointer]
              - generic [ref=f1e291]: 当前企业及日期范围；最多 10000 数据行、4 MiB。失败后可重新导出。
            - generic [ref=f1e292]: 文件保留原生字段和值，可能与之前读取的统计不同。金额币种、日期日界及记录完整性尚未核验。
        - generic [ref=f1e293]:
          - generic [ref=f1e294]: 原生请求日志
          - region "独立原生日志" [ref=f1e298]:
            - generic [ref=f1e299]: 按上方日期范围查询，日期采用上海时间。记录为空不能证明未执行或零费用；原生成功不代表业务完成，金额币种与记录完整性尚未核验。
            - generic [ref=f1e300]:
              - generic [ref=f1e302]:
                - generic "员工编号" [ref=f1e304]: "员工编号 :"
                - textbox "日志员工编号" [ref=f1e308]
              - generic [ref=f1e310]:
                - generic "部门编号" [ref=f1e312]: "部门编号 :"
                - textbox "日志部门编号" [ref=f1e316]
              - generic [ref=f1e318]:
                - generic "模型编号" [ref=f1e320]: "模型编号 :"
                - textbox "日志模型编号" [ref=f1e324]
              - generic [ref=f1e326]:
                - generic "请求或调用号" [ref=f1e328]: "请求或调用号 :"
                - textbox "日志请求或调用号" [ref=f1e332]
              - generic [ref=f1e334]:
                - generic "原生状态" [ref=f1e336]: "原生状态 :"
                - generic [ref=f1e340] [cursor=pointer]:
                  - combobox "日志原生状态" [ref=f1e342]
                  - img "down" [ref=f1e344]
              - button "loading 查询原生日志" [active] [ref=f1e347] [cursor=pointer]:
                - generic:
                  - img "loading"
                - generic [ref=f1e348]: 查询原生日志
            - generic [ref=f1e349]: 匹配的已核验日志 1 条；核对时间 2026-11-01T00:00:00Z。分页查询期间数据仍可能变化。
            - table [ref=f1e356]:
              - rowgroup [ref=f1e357]:
                - row [ref=f1e358]:
                  - columnheader "请求号" [ref=f1e359]
                  - columnheader "调用号" [ref=f1e360]
                  - columnheader "模型" [ref=f1e361]
                  - columnheader "原生状态" [ref=f1e362]
                  - columnheader "错误分类" [ref=f1e363]
                  - columnheader "开始时间" [ref=f1e364]
                  - columnheader "结束时间" [ref=f1e365]
                  - columnheader "网关耗时(ms)" [ref=f1e366]
                  - columnheader "输入 token" [ref=f1e367]
                  - columnheader "输出 token" [ref=f1e368]
                  - columnheader "总 token" [ref=f1e369]
                  - columnheader "原始金额（币种未核验）" [ref=f1e370]
              - rowgroup [ref=f1e371]:
                - row [ref=f1e372]:
                  - cell "fixture-request" [ref=f1e373]
                  - cell "未知" [ref=f1e374]
                  - cell "fixture-model" [ref=f1e375]
                  - cell "success" [ref=f1e376]
                  - cell "未知" [ref=f1e377]
                  - cell "2026-10-26T01:00:00Z" [ref=f1e378]
                  - cell "2026-10-26T01:00:01Z" [ref=f1e379]
                  - cell "1000" [ref=f1e380]
                  - cell "3" [ref=f1e381]
                  - cell "2" [ref=f1e382]
                  - cell "5" [ref=f1e383]
                  - cell "0.1" [ref=f1e384]
            - generic [ref=f1e385]:
              - button "上一页日志" [disabled] [ref=f1e387]
              - generic [ref=f1e388]: 第 1 页 / 1 页
              - button "下一页日志" [disabled] [ref=f1e390]
            - generic [ref=f1e391]: 首 token 耗时未知：尚未核验流式来源。部门筛选使用记录时的部门及祖先归属。
```

# Test source

```ts
  1  | import { randomUUID } from 'node:crypto';
  2  | import { writeFile } from 'node:fs/promises';
  3  | import { loginPage } from '../fixtures/enterprise.js';
  4  | import { test, expect } from '../fixtures/native-management.js';
  5  | 
  6  | test.skip(process.env.MANAGEMENT_NATIVE_BROWSER !== 'true', 'Requires explicitly pinned installed native runtime');
  7  | 
  8  | test('独立原生日志实际分页、历史归属、筛选及安全输出，无任务和 Key 前置', async ({ page, admin, deployment }, testInfo) => {
  9  |   test.setTimeout(240_000);
  10 |   const rootId = await deployment.sql('select root_dept_id from enterprise_instance where id=1');
  11 |   const userId = await deployment.sql('select first_admin_id from enterprise_instance where id=1');
  12 |   expect(rootId).toMatch(/^[1-9][0-9]*$/);expect(userId).toMatch(/^[1-9][0-9]*$/);
  13 |   const reset = "(date_trunc('month',clock_timestamp() at time zone 'Asia/Shanghai')+interval '1 month') at time zone 'Asia/Shanghai'";
  14 |   await deployment.sql(`begin;
  15 |     insert into enterprise_ai_native_subject(id,subject_type,subject_id,native_id,organization_id,budget_id,team_id,initial_limit,initial_reset_at)
  16 |     values('${randomUUID()}','ORGANIZATION',1,'dw-log-org','dw-log-org','dw-log-org-budget',null,100,${reset}),
  17 |     ('${randomUUID()}','DEPARTMENT',${rootId},'dw-log-root','dw-log-org','dw-log-root-budget','dw-log-current-team',100,${reset}),
  18 |     ('${randomUUID()}','USER',${userId},'dw-log-user','dw-log-org',null,null,null,${reset});
  19 |     insert into enterprise_ai_native_write(id,subject_ref,action)
  20 |     select gen_random_uuid(),s.id,a.action from enterprise_ai_native_subject s cross join(values('CREATE_BUDGET'),('CREATE_ENTITY'),('CREATE_TEAM')) a(action)
  21 |     where a.action='CREATE_ENTITY' or a.action='CREATE_BUDGET' and subject_type<>'USER' or a.action='CREATE_TEAM' and subject_type='DEPARTMENT';
  22 |     update enterprise_ai_native_write set state='SEND_CLAIMED',version=version+1,claimed_at=clock_timestamp();
  23 |     update enterprise_ai_native_write set state='OBSERVED',version=version+1,observed_at=clock_timestamp();
  24 |     update enterprise_ai_native_subject set state='VERIFIED',version=version+1,verified_at=clock_timestamp();
  25 |     insert into enterprise_ai_model(id,alias,display_name,native_model_id,native_model_route)
  26 |     values(51,'log-model','日志模型','${randomUUID()}','dw-model-51');commit;`);
  27 |   const nativeSql = (sql: string) => deployment.compose(['exec', '-T', 'native-postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'native_keys', '-d', 'native_keys', '-At'], sql);
  28 |   await nativeSql(`insert into "LiteLLM_SpendLogs"(request_id,litellm_call_id,call_type,api_key,spend,prompt_tokens,completion_tokens,total_tokens,"startTime","endTime",request_duration_ms,model,model_group,"user",organization_id,team_id,request_tags,status,metadata,messages,response)
  29 |     select 'log-'||i,'call-'||i,'acompletion','synthetic-private-key',0.000000001,10,2,12,'2026-10-22 00:00:00'::timestamp+i*interval '1 second','2026-10-22 00:00:01'::timestamp+i*interval '1 second',1000,'private-provider-model','dw-model-51','dw-log-user','dw-log-org','dw-log-old-team',
  30 |     '["dw-log-root","dw-log-child"]'::jsonb,case when i=1 then 'failure' else 'success' end,
  31 |     '{"error_information":{"error_code":"429","error_message":"private-canary"}}','{"prompt":"private-canary"}','{"answer":"private-canary"}' from generate_series(1,22) i;
  32 |     update "LiteLLM_SpendLogs" set request_tags='["dw-log-root","dw-log-child"]'::jsonb;
  33 |     insert into "LiteLLM_SpendLogs"(request_id,call_type,api_key,"startTime","endTime",organization_id,request_tags,status)
  34 |     values('foreign-request','acompletion','synthetic-private-foreign','2026-10-22 00:05:00','2026-10-22 00:05:01','foreign-org','[]','success'),
  35 |     ('before-start','acompletion','','2026-10-21 15:59:59.999','2026-10-21 16:00:00','dw-log-org','[]','success'),
  36 |     ('next-midnight','acompletion','','2026-10-22 16:00:00','2026-10-22 16:00:01','dw-log-org','[]','success');`);
  37 |   const headers = { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_LOGS_V1' };
  38 |   const url = deployment.baseURL + '/api/enterprise/ai/native-logs?startDate=2026-10-22&endDate=2026-10-22';
  39 |   const read = async (suffix: string) => {
  40 |     const response = await fetch(url + suffix, { headers });const text = await response.text();expect(response.status, text).toBe(200);
  41 |     expect(response.headers.get('cache-control')).toBe('no-store');expect(text).not.toContain('private-canary');expect(text).not.toContain('synthetic-private');
  42 |     expect(text).not.toContain('api_key');expect(text).not.toContain('foreign-org');expect(text).not.toContain('foreign-request');
  43 |     return JSON.parse(text).data;
  44 |   };
  45 |   const first = await read('&page=1&pageSize=20');expect(first.total).toBe(22);expect(first.rows).toHaveLength(20);
  46 |   const last = await read('&page=2&pageSize=20');expect(last.total).toBe(22);expect(last.rows).toHaveLength(2);
  47 |   const filtered = await read(`&employeeId=${userId}&departmentId=${rootId}&modelId=51&status=failure&requestId=call-1`);
  48 |   expect(filtered.total).toBe(1);expect(filtered.rows[0]).toMatchObject({ nativeRequestId: 'log-1', nativeCallId: 'call-1', model: 'dw-model-51', status: 'failure', errorCategory: 'RATE_LIMIT', durationMs: '1000', inputTokens: '10', outputTokens: '2', totalTokens: '12', currencyEvidence: 'UNVERIFIED' });
  49 |   expect(Number(filtered.rows[0].rawAmount)).toBe(1e-9);expect(filtered.completeness).toBe('UNCONFIRMED');
  50 |   const forbidden = await fetch(url + '&api_key=foreign', { headers });expect(forbidden.status).toBe(400);
  51 |   expect(await deployment.sql('select count(*) from enterprise_ai_native_request_hold')).toBe('0');
  52 |   expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('0');
  53 |   await loginPage(page, 'test.admin');await page.goto('/admin/home');
  54 |   await page.getByLabel('原生记录起始日期', { exact: true }).fill('2026-10-22');await page.getByLabel('原生记录结束日期', { exact: true }).fill('2026-10-22');
  55 |   await page.getByRole('button', { name: '查询日期', exact: true }).click();
  56 |   const panel = page.locator('section[aria-label="独立原生日志"]');
  57 |   await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();await expect(panel).toContainText('匹配的已核验日志 22 条');
  58 |   await panel.getByRole('button', { name: '下一页日志', exact: true }).click();await expect(panel).toContainText('第 2 页 / 2 页');
  59 |   await panel.getByLabel('日志请求或调用号', { exact: true }).fill('call-1');await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  60 |   await expect(panel).toContainText('匹配的已核验日志 1 条');await expect(panel).toContainText('RATE_LIMIT');await expect(panel).not.toContainText('private-canary');
  61 |   await page.screenshot({ path: testInfo.outputPath('native-logs.png'), fullPage: true });
  62 |   const proof = { explicitBusinessMappingFixtures: true, explicitSyntheticSpendLogs: true, paidInferenceCalls: 0, licenseMock: false, formalAcceptance: false,
  63 |     firstPageRows: first.rows.length, lastPageRows: last.rows.length, organizationTotal: first.total, historicalTagsMatched: filtered.total === 1,
  64 |     shanghaiRangeExcludesAdjacentRecords: first.total === 22, errorCategory: filtered.rows[0].errorCategory, currencyEvidence: filtered.currencyEvidence,
  65 |     noTaskOrSessionKeyPrerequisite: true, rawPrivateFieldsDisclosed: false };
  66 |   await writeFile(testInfo.outputPath('native-logs-proof.json'), JSON.stringify(proof, null, 2));
  67 |   await testInfo.attach('native-logs-proof', { path: testInfo.outputPath('native-logs-proof.json'), contentType: 'application/json' });
  68 | });
  69 | 
  70 | // Explicit public-response fixtures verify view lifetime only; they are not evidence of the native source.
  71 | test('日志读取失败隐藏旧值，筛选编辑和离开页面拒绝迟到响应，可手动重查', async ({ page, admin }) => {
  72 |   void admin;test.setTimeout(90_000);
  73 |   let mode: 'OK' | 'ERROR' | 'DELAY' = 'OK', release!: () => void, signal!: () => void;
  74 |   let started = new Promise<void>(resolve => { signal = resolve; });
  75 |   await page.route('**/api/enterprise/ai/native-logs?**', async route => {
  76 |     const params = new URL(route.request().url()).searchParams;
  77 |     if (mode === 'DELAY') { signal();await new Promise<void>(resolve => { release = resolve; }); }
  78 |     if (mode === 'ERROR') { await route.fulfill({ status: 503, json: { code: 503, errorCode: 'NATIVE_LOG_SOURCE_UNAVAILABLE', message: '日志暂不可用' } });return; }
  79 |     await route.fulfill({ json: { code: 200, data: { contractVersion: 'LITELLM_NATIVE_LOGS_V1',
  80 |       query: { startDate: params.get('startDate'), endDate: params.get('endDate'), employeeId: params.get('employeeId'), departmentId: params.get('departmentId'), modelId: params.get('modelId'), status: params.get('status'), requestId: params.get('requestId'), page: Number(params.get('page')), pageSize: Number(params.get('pageSize')) },
  81 |       rows: [{ nativeRequestId: 'fixture-request', nativeCallId: null, model: 'fixture-model', status: 'success', errorCategory: null,
  82 |         startedAt: params.get('startDate') + 'T01:00:00Z', endedAt: params.get('startDate') + 'T01:00:01Z', durationMs: '1000', inputTokens: '3', outputTokens: '2', totalTokens: '5', rawAmount: '0.1', currencyEvidence: 'UNVERIFIED', ttftState: 'STREAMING_MODE_UNVERIFIED' }],
  83 |       total: 1, totalPages: 1, source: 'LITELLM_SPEND_LOGS_V2', timezone: 'Asia/Shanghai', completeness: 'UNCONFIRMED', currencyEvidence: 'UNVERIFIED', observedAt: '2026-11-01T00:00:00Z', reasonCodes: [] } } });
  84 |   });
  85 |   await loginPage(page, 'test.admin');await page.goto('/admin/home');const panel = page.locator('section[aria-label="独立原生日志"]');
  86 |   const button = panel.getByRole('button', { name: '查询原生日志', exact: true });
  87 |   await button.click();await expect(panel).toContainText('fixture-request');
> 88 |   mode = 'ERROR';await button.click();await expect(panel).toContainText('日志读取失败，旧结果已隐藏');await expect(panel).not.toContainText('fixture-request');
     |                               ^ Error: locator.click: Test timeout of 90000ms exceeded.
  89 |   mode = 'OK';await button.click();await expect(panel).toContainText('fixture-request');
  90 |   mode = 'DELAY';let response = page.waitForResponse(r => r.url().includes('/enterprise/ai/native-logs?'));
  91 |   await button.click();await started;await panel.getByLabel('日志员工编号', { exact: true }).fill('123');release();await (await response).finished();
  92 |   await expect(panel).not.toContainText('fixture-request');
  93 |   started = new Promise<void>(resolve => { signal = resolve; });response = page.waitForResponse(r => r.url().includes('/enterprise/ai/native-logs?'));
  94 |   await button.click();await started;await page.goto('/admin/ai-catalog');release();await (await response).finished();
  95 |   await expect(page.locator('section[aria-label="独立原生日志"]')).toHaveCount(0);
  96 | });
  97 | 
```