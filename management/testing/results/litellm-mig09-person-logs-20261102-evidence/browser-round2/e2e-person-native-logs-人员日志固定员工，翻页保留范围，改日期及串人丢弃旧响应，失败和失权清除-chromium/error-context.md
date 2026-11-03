# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/person-native-logs.spec.ts >> 人员日志固定员工，翻页保留范围，改日期及串人丢弃旧响应，失败和失权清除
- Location: tests/e2e/person-native-logs.spec.ts:4:1

# Error details

```
Test timeout of 90000ms exceeded.
```

```
Error: page.waitForResponse: Test timeout of 90000ms exceeded.
```

# Page snapshot

```yaml
- generic [ref=f2e4]:
  - complementary [ref=f2e6]:
    - generic [ref=f2e7]:
      - menu [ref=f2e9]:
        - menuitem [ref=f2e10] [cursor=pointer]:
          - button "首页" [ref=f2e12]
        - menuitem [ref=f2e17] [cursor=pointer]:
          - button "appstore 当前预算" [ref=f2e19]:
            - generic [ref=f2e20]:
              - img "appstore" [ref=f2e22]
              - generic [ref=f2e25]: 当前预算
        - menuitem [ref=f2e26] [cursor=pointer]:
          - button "appstore 模型与 Provider" [ref=f2e28]:
            - generic [ref=f2e29]:
              - img "appstore" [ref=f2e31]
              - generic [ref=f2e34]: 模型与 Provider
        - menuitem [ref=f2e35] [cursor=pointer]:
          - button "原生主体初始化" [ref=f2e37]
        - menuitem [ref=f2e42] [cursor=pointer]:
          - button "任务追踪与凭据" [ref=f2e44]
        - menuitem "系统管理" [expanded] [ref=f2e49] [cursor=pointer]
        - menu [ref=f2e55]:
          - menuitem [ref=f2e56] [cursor=pointer]:
            - button "用户管理" [ref=f2e58]
          - menuitem [ref=f2e63] [cursor=pointer]:
            - button "角色管理" [ref=f2e65]
          - menuitem [ref=f2e70] [cursor=pointer]:
            - button "菜单管理" [ref=f2e72]
          - menuitem [ref=f2e77] [cursor=pointer]:
            - button "部门管理" [ref=f2e79]
          - menuitem [ref=f2e84] [cursor=pointer]:
            - button "岗位管理" [ref=f2e86]
          - menuitem [ref=f2e91] [cursor=pointer]:
            - button "字典管理" [ref=f2e93]
          - menuitem [ref=f2e98] [cursor=pointer]:
            - button "参数设置" [ref=f2e100]
          - menuitem [ref=f2e105] [cursor=pointer]:
            - button "通知公告" [ref=f2e107]
          - menuitem "日志管理" [ref=f2e112] [cursor=pointer]
          - menuitem [ref=f2e118] [cursor=pointer]:
            - button "文件管理" [ref=f2e120]
          - menuitem [ref=f2e125] [cursor=pointer]:
            - button "客户端管理" [ref=f2e127]
        - menuitem "系统监控" [ref=f2e132] [cursor=pointer]
        - menuitem "系统工具" [ref=f2e138] [cursor=pointer]
        - menuitem "测试菜单" [ref=f2e144] [cursor=pointer]
        - menuitem [ref=f2e150] [cursor=pointer]:
          - button "AI会话" [ref=f2e152]
        - menuitem [ref=f2e157] [cursor=pointer]:
          - button "PLUS官网" [ref=f2e159]
      - generic [ref=f2e164] [cursor=pointer]
  - generic [ref=f2e167]:
    - banner [ref=f2e168]
    - banner [ref=f2e169]:
      - generic [ref=f2e170]:
        - generic [ref=f2e172]:
          - img "logo" [ref=f2e173]
          - generic [ref=f2e174]: DasWork
        - generic [ref=f2e178]:
          - button "搜索菜单" [ref=f2e180] [cursor=pointer]:
            - img "search" [ref=f2e182]
          - button [ref=f2e187] [cursor=pointer]:
            - img "bell" [ref=f2e189]
          - button "查询操作" [ref=f2e193] [cursor=pointer]
          - button "Gitee" [ref=f2e196] [cursor=pointer]:
            - img "github" [ref=f2e198]
          - button "文档" [ref=f2e202] [cursor=pointer]:
            - img "question-circle" [ref=f2e204]
          - button "全屏" [ref=f2e209] [cursor=pointer]:
            - img "fullscreen" [ref=f2e211]
          - button "语言" [ref=f2e215] [cursor=pointer]:
            - img "global" [ref=f2e217]
          - button "布局大小" [ref=f2e221] [cursor=pointer]:
            - img "column-height" [ref=f2e223]
          - button "布局设置" [ref=f2e227] [cursor=pointer]:
            - img "setting" [ref=f2e229]
          - generic [ref=f2e232] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f2e237]:
      - generic [ref=f2e238]:
        - generic [ref=f2e239]:
          - button "首页" [ref=f2e240] [cursor=pointer]
          - button "用户详情 close" [ref=f2e244] [cursor=pointer]:
            - generic [ref=f2e247]: 用户详情
            - img "close" [ref=f2e248]
        - button [ref=f2e251] [cursor=pointer]:
          - img "down" [ref=f2e253]
        - button "reload 刷新" [ref=f2e256] [cursor=pointer]:
          - img "reload" [ref=f2e258]
          - generic [ref=f2e261]: 刷新
      - generic [ref=f2e263]:
        - generic [ref=f2e264]:
          - navigation [ref=f2e265]:
            - list [ref=f2e266]:
              - listitem [ref=f2e267]: 系统管理
              - listitem [aria-hidden] [ref=f2e268]: /
              - listitem [ref=f2e269]: 用户管理
          - generic [ref=f2e270]:
            - generic [ref=f2e271]:
              - generic "person.logs.second · person.logs.second" [ref=f2e272]
              - generic [ref=f2e273]: 待设置密码
            - generic [ref=f2e278]:
              - generic [ref=f2e279]: 版本 2
              - button "arrow-left 返回列表" [ref=f2e282] [cursor=pointer]:
                - img "arrow-left" [ref=f2e284]
                - generic [ref=f2e287]: 返回列表
              - button "reload 刷新" [ref=f2e289] [cursor=pointer]:
                - img "reload" [ref=f2e291]
                - generic [ref=f2e294]: 刷新
        - generic [ref=f2e300]:
          - tablist [ref=f2e301]:
            - generic [ref=f2e303]:
              - tab "基础资料" [ref=f2e305] [cursor=pointer]
              - tab "角色与管理范围" [ref=f2e307] [cursor=pointer]
              - tab "有效模型与预算" [ref=f2e309] [cursor=pointer]
              - tab "模型使用统计" [selected] [ref=f2e311] [cursor=pointer]
              - tab "管理操作历史" [ref=f2e313] [cursor=pointer]
          - tabpanel "模型使用统计" [ref=f2e316]:
            - region "人员历史日志" [ref=f2e317]:
              - generic [ref=f2e318]: 查询此员工的原生日志参考，可按历史部门、模型及状态筛选。日志条数不是完整调用次数，不与当前预算或企业日聚合相加。
              - generic [ref=f2e319]:
                - generic [ref=f2e321]:
                  - generic "人员日志起始日期" [ref=f2e323]: "人员日志起始日期 :"
                  - textbox "人员日志起始日期" [ref=f2e327]: 2026-10-27
                - generic [ref=f2e329]:
                  - generic "人员日志结束日期" [ref=f2e331]: "人员日志结束日期 :"
                  - textbox "人员日志结束日期" [ref=f2e335]: 2026-11-02
              - region "独立原生日志" [ref=f2e336]:
                - generic [ref=f2e337]: 按上方日期范围查询，日期采用上海时间。记录为空不能证明未执行或零费用；原生成功不代表业务完成，金额币种与记录完整性尚未核验。
                - generic [ref=f2e338]: 当前员工编号：2117071836849287168。历史部门按日志发生时归属筛选，不随当前主部门搬移。
                - generic [ref=f2e339]:
                  - generic [ref=f2e341]:
                    - generic "员工编号" [ref=f2e343]: "员工编号 :"
                    - textbox "日志员工编号" [disabled] [ref=f2e347]: "2117071836849287168"
                  - generic [ref=f2e349]:
                    - generic "部门编号" [ref=f2e351]: "部门编号 :"
                    - textbox "日志部门编号" [ref=f2e355]
                  - generic [ref=f2e357]:
                    - generic "模型编号" [ref=f2e359]: "模型编号 :"
                    - textbox "日志模型编号" [ref=f2e363]
                  - generic [ref=f2e365]:
                    - generic "请求或调用号" [ref=f2e367]: "请求或调用号 :"
                    - textbox "日志请求或调用号" [ref=f2e371]
                  - generic [ref=f2e373]:
                    - generic "原生状态" [ref=f2e375]: "原生状态 :"
                    - generic [ref=f2e379] [cursor=pointer]:
                      - combobox "日志原生状态" [ref=f2e381]
                      - img "down" [ref=f2e383]
                  - button "查询原生日志" [ref=f2e386] [cursor=pointer]
```

# Test source

```ts
  1  | import { test, expect, loginPage } from '../fixtures/enterprise.js';
  2  | 
  3  | // Public-response fixtures cover UI lifetime and exact employee binding, not the native writer.
  4  | test('人员日志固定员工，翻页保留范围，改日期及串人丢弃旧响应，失败和失权清除', async ({ page, admin }) => {
  5  |   const department = await admin.department('PERSON-LOGS');
  6  |   const first = await admin.person('person.logs.first', department.id);
  7  |   const second = await admin.person('person.logs.second', department.id);
  8  |   let mode: 'OK' | 'ERROR' | 'DELAY' | 'MISMATCH' | 'FORBIDDEN' = 'OK';
  9  |   let release!: () => void, signal!: () => void;
  10 |   const started = new Promise<void>(resolve => { signal = resolve; });
  11 |   const requests: URLSearchParams[] = [];
  12 |   await page.route('**/api/enterprise/ai/native-logs?**', async route => {
  13 |     const params = new URL(route.request().url()).searchParams;requests.push(params);
  14 |     if (mode === 'DELAY') { signal();await new Promise<void>(resolve => { release = resolve; }); }
  15 |     if (mode === 'ERROR' || mode === 'FORBIDDEN') {
  16 |       const status = mode === 'ERROR' ? 503 : 403;
  17 |       await route.fulfill({ status, json: { code: status, errorCode: 'PERSON_LOG_FIXTURE', message: '人员日志读取夹具' } });return;
  18 |     }
  19 |     const employeeId = params.get('employeeId'), pageNumber = Number(params.get('page'));
  20 |     const start = (pageNumber - 1) * 20, count = Math.min(20, 21 - start);
  21 |     await route.fulfill({ json: { code: 200, data: {
  22 |       contractVersion: 'LITELLM_NATIVE_LOGS_V1',
  23 |       query: { startDate: params.get('startDate'), endDate: params.get('endDate'), employeeId: mode === 'MISMATCH' ? first.id : employeeId,
  24 |         departmentId: params.get('departmentId'), modelId: params.get('modelId'), status: params.get('status'), requestId: params.get('requestId'), page: pageNumber, pageSize: 20 },
  25 |       rows: Array.from({ length: count }, (_, index) => ({ nativeRequestId: `fixture-${employeeId}-${start + index}`, nativeCallId: null, model: 'fixture-model',
  26 |         deploymentId: null, status: 'success', errorCategory: null, startedAt: params.get('startDate') + 'T01:00:00Z', endedAt: null,
  27 |         durationMs: null, inputTokens: '3', outputTokens: '2', totalTokens: '5', rawAmount: null, currencyEvidence: 'UNVERIFIED', ttftState: 'STREAMING_MODE_UNVERIFIED' })),
  28 |       total: 21, totalPages: 2, source: 'LITELLM_SPEND_LOGS_V2', timezone: 'Asia/Shanghai', completeness: 'UNCONFIRMED', currencyEvidence: 'UNVERIFIED',
  29 |       observedAt: '2026-11-02T00:00:00Z', reasonCodes: []
  30 |     } } }).catch(failure => { if (!route.request().failure()) throw failure; });
  31 |   });
  32 |   await loginPage(page, 'test.admin');await page.goto(`/system/user/${first.id}?tab=usage`);
  33 |   const panel = page.getByRole('region', { name: '人员历史日志', exact: true });
  34 |   await expect(panel.getByLabel('日志员工编号', { exact: true })).toHaveValue(first.id);
  35 |   await expect(panel.getByLabel('日志员工编号', { exact: true })).toBeDisabled();
  36 |   expect(requests).toHaveLength(0);
  37 |   await panel.getByLabel('人员日志起始日期', { exact: true }).fill('2026-10-22');
  38 |   await panel.getByLabel('人员日志结束日期', { exact: true }).fill('2026-10-22');
  39 |   await panel.getByLabel('日志部门编号', { exact: true }).fill(department.id);
  40 |   await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  41 |   await expect(panel).toContainText(`fixture-${first.id}-0`);
  42 |   await panel.getByRole('button', { name: '下一页日志', exact: true }).click();
  43 |   await expect(panel).toContainText(`fixture-${first.id}-20`);
  44 |   expect(requests.map(query => query.get('employeeId'))).toEqual([first.id, first.id]);
  45 |   expect(requests.map(query => query.get('departmentId'))).toEqual([department.id, department.id]);
  46 |   await panel.getByLabel('人员日志结束日期', { exact: true }).fill('2026-10-23');
  47 |   await expect(panel).not.toContainText(`fixture-${first.id}`);expect(requests).toHaveLength(2);
> 48 |   mode = 'DELAY';const response = page.waitForResponse(r => r.url().includes('/enterprise/ai/native-logs?'));
     |                                        ^ Error: page.waitForResponse: Test timeout of 90000ms exceeded.
  49 |   await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();await started;
  50 |   await page.goto(`/system/user/${second.id}?tab=usage`);release();await (await response).finished();
  51 |   await expect(panel.getByLabel('日志员工编号', { exact: true })).toHaveValue(second.id);
  52 |   await expect(panel).not.toContainText(`fixture-${first.id}`);
  53 |   mode = 'OK';await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  54 |   await expect(panel).toContainText(`fixture-${second.id}-0`);
  55 |   mode = 'ERROR';await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  56 |   await expect(panel).toContainText('日志读取失败，旧结果已隐藏');await expect(panel).not.toContainText(`fixture-${second.id}`);
  57 |   mode = 'OK';await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();await expect(panel).toContainText(`fixture-${second.id}-0`);
  58 |   mode = 'MISMATCH';await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  59 |   await expect(panel).toContainText('日志响应与当前范围不符，已隐藏');await expect(panel).not.toContainText(`fixture-${second.id}`);
  60 |   mode = 'FORBIDDEN';await panel.getByRole('button', { name: '查询原生日志', exact: true }).click();
  61 |   await expect(panel).toHaveCount(0);await expect(page.getByText('没有权限查看此人员', { exact: true })).toBeVisible();
  62 |   expect(requests.every(query => ['20'].includes(query.get('pageSize') ?? ''))).toBe(true);
  63 | });
  64 | 
```