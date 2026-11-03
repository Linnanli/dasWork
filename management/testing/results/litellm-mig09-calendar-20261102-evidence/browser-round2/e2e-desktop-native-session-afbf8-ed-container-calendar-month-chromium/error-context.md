# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop writer and Java budget form cross the same isolated container calendar month
- Location: tests/e2e/desktop-native-session.spec.ts:34:1

# Error details

```
Error: Actual writer and each shared budget counter reach the expected phase

Actual writer and each shared budget counter reach the expected phase

expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false

Call Log:
- Timeout 45000ms exceeded while waiting on the predicate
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
        - generic [ref=f1e162]:
          - button "首页" [ref=f1e163] [cursor=pointer]
          - button "appstore 模型与 Provider close" [ref=f1e167] [cursor=pointer]:
            - img "appstore" [ref=f1e169]
            - generic [ref=f1e172]: 模型与 Provider
            - img "close" [ref=f1e173]
        - button [ref=f1e176] [cursor=pointer]:
          - img "down" [ref=f1e178]
        - button "reload 刷新" [ref=f1e181] [cursor=pointer]:
          - img "reload" [ref=f1e183]
          - generic [ref=f1e186]: 刷新
      - main [ref=f1e188]:
        - generic [ref=f1e189]:
          - generic [ref=f1e191]:
            - generic [ref=f1e192]: 模型与 Provider
            - button "重新读取" [ref=f1e194] [cursor=pointer]
          - generic [ref=f1e196]:
            - generic [ref=f1e197]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-30T15:59:59Z
            - alert [ref=f1e198]:
              - generic [ref=f1e199]:
                - generic [ref=f1e200]: 当前可管理配置草稿和持久凭据
                - generic [ref=f1e201]: 在线资格尚未接入
            - generic [ref=f1e202]: 企业默认：无 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
        - generic [ref=f1e203]:
          - generic [ref=f1e205]:
            - generic [ref=f1e206]: Provider 详情
            - button "返回列表" [ref=f1e208] [cursor=pointer]
          - generic [ref=f1e210]:
            - table [ref=f1e213]:
              - rowgroup [ref=f1e214]:
                - row [ref=f1e215]:
                  - rowheader "名称" [ref=f1e216]
                  - cell "会话整链本地来源" [ref=f1e217]
                  - rowheader "ID" [ref=f1e218]
                  - cell "2127432460400820241" [ref=f1e219]
                - row [ref=f1e220]:
                  - rowheader "状态" [ref=f1e221]
                  - cell "已启用" [ref=f1e222]
                  - rowheader "当前版本" [ref=f1e223]
                  - cell "2" [ref=f1e224]
                - row [ref=f1e225]:
                  - rowheader "协议" [ref=f1e226]
                  - cell "OpenAI Chat Completions 草稿" [ref=f1e227]
                  - rowheader "当前配置版本" [ref=f1e228]
                  - cell "1" [ref=f1e229]
                - row [ref=f1e230]:
                  - rowheader "服务地址" [ref=f1e231]
                  - cell "https://api.provider.test/v1" [ref=f1e232]
                  - rowheader "凭据状态" [ref=f1e233]
                  - cell "曾收到原生保存回执；当前值及模型可用性待检查" [ref=f1e234]
                - row [ref=f1e235]:
                  - rowheader "凭据更新时间" [ref=f1e236]
                  - cell "2026-11-30T15:59:59Z" [ref=f1e237]
                  - rowheader "已配置字段" [ref=f1e238]
                  - cell "apiKey" [ref=f1e239]
            - generic [ref=f1e240]: 更换当前配置或凭据不会改变已有模型映射；下面展示原生凭据版本和模型绑定。
            - generic [ref=f1e241]:
              - button "编辑配置" [ref=f1e243] [cursor=pointer]
              - button "启用 Provider" [disabled] [ref=f1e246]
              - button "停用 Provider" [ref=f1e248] [cursor=pointer]
              - button "删除 Provider（保留历史）" [ref=f1e251] [cursor=pointer]
            - generic [ref=f1e253]:
              - tablist [ref=f1e254]:
                - generic [ref=f1e256]:
                  - tab "配置版本" [selected] [ref=f1e258] [cursor=pointer]
                  - tab "LiteLLM 凭据" [ref=f1e260] [cursor=pointer]
                  - tab "关联模型及固定绑定" [ref=f1e262] [cursor=pointer]
                  - tab "操作记录" [ref=f1e264] [cursor=pointer]
              - tabpanel "配置版本" [ref=f1e267]:
                - table [ref=f1e274]:
                  - rowgroup [ref=f1e275]:
                    - row [ref=f1e276]:
                      - columnheader "配置版本" [ref=f1e277]
                      - columnheader "协议" [ref=f1e278]
                      - columnheader "服务地址" [ref=f1e279]
                      - columnheader "创建时间" [ref=f1e280]
                  - rowgroup [ref=f1e281]:
                    - row [ref=f1e282]:
                      - cell "1" [ref=f1e283]
                      - cell "OPENAI_CHAT_COMPLETIONS_V1" [ref=f1e284]
                      - cell "https://api.provider.test/v1" [ref=f1e285]
                      - cell "2026-11-30T15:59:59Z" [ref=f1e286]
                - generic [ref=f1e287]:
                  - list [ref=f1e289]:
                    - listitem [ref=f1e290]: 共 1 条
                    - listitem "上一页" [ref=f1e291]:
                      - button [disabled] [ref=f1e292]:
                        - img "left" [ref=f1e293]
                    - listitem "1" [ref=f1e296] [cursor=pointer]
                    - listitem "下一页" [ref=f1e298]:
                      - button [disabled] [ref=f1e299]:
                        - img "right" [ref=f1e300]
                    - listitem [ref=f1e303]:
                      - generic [ref=f1e304]:
                        - generic "20 条/页" [ref=f1e305]:
                          - text: 20 条/页
                          - combobox "页码" [ref=f1e306]
                        - img "down" [ref=f1e308]
                  - generic [ref=f1e311]: 截至 2026-11-30T15:59:59Z
```

# Test source

```ts
  1   | import { expect, type Page, type TestInfo } from '@playwright/test';
  2   | import { writeFile } from 'node:fs/promises';
  3   | import type { NativeSessionDeployment } from './native-session.js';
  4   | 
  5   | /** Actual registered reset job. The explicit calendar variant controls every server wall clock. */
  6   | export async function verifyNativeBudgetCycle({
  7   |   deployment,
  8   |   page,
  9   |   employeeId,
  10  |   modelName,
  11  |   calendar,
  12  |   testInfo
  13  | }: {
  14  |   deployment: NativeSessionDeployment;
  15  |   page: Page;
  16  |   employeeId: string;
  17  |   modelName: string;
  18  |   calendar?: {
  19  |     departmentId: string;
  20  |     managementPage: Page;
  21  |     api: (method: string, path: string, body?: object, expected?: number) => Promise<any>;
  22  |     setDesktopTime: (at: string) => Promise<void>;
  23  |   };
  24  |   testInfo: TestInfo;
  25  | }) {
  26  |   expect(process.env.MANAGEMENT_NATIVE_BUDGET_CYCLE).toBe('true');
  27  |   expect(employeeId).toMatch(/^[1-9][0-9]*$/);
  28  |   const proof: Record<string, any> = {
  29  |     accepted: false,
  30  |     realCalendarRollover: false,
  31  |     clockScope: calendar ? 'CONTAINER_REALTIME' : 'RESET_JOB_ONLY',
  32  |     mockEnterpriseLicense: true,
  33  |     syntheticUpstream: true,
  34  |     syntheticPrice: true,
  35  |     formalAcceptance: false,
  36  |     spendRowsInsertedByTest: 0,
  37  |     countersWrittenByTest: 0,
  38  |     paidSupplierCalls: 0,
  39  |     checkpoints: []
  40  |   };
  41  |   expect(Boolean(calendar)).toBe(Boolean(deployment.calendar));
  42  |   let gate: string | undefined;
  43  |   const checkpoint = (value: string) => {
  44  |     proof.checkpoints.push(value);
  45  |     console.log('NATIVE_BUDGET_CYCLE ' + value);
  46  |   };
  47  |   try {
  48  |     const nativeUser = await deployment.sql(
  49  |       "select native_id from enterprise_ai_native_subject where subject_type='USER' and subject_id=" + employeeId
  50  |     );
  51  |     expect(nativeUser).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
  52  |     const state = async () =>
  53  |       JSON.parse(
  54  |         await deployment.nativeSql(`select json_build_object(
  55  |       'budgets',(select json_agg(x order by x.budget_id) from (select budget_id,max_budget,budget_duration,budget_reset_at::text from "LiteLLM_BudgetTable") x),
  56  |       'organizations',(select json_agg(x order by x.organization_id) from (select organization_id,budget_id,spend from "LiteLLM_OrganizationTable") x),
  57  |       'tags',(select json_agg(x order by x.tag_name) from (select tag_name,budget_id,spend from "LiteLLM_TagTable") x),
  58  |       'user',(select row_to_json(x) from (select user_id,spend,max_budget,budget_duration,budget_reset_at::text from "LiteLLM_UserTable" where user_id='${nativeUser}') x),
  59  |       'keys',(select json_agg(x order by x.key_alias) from (select md5(token) as token_fingerprint,key_alias,expires::text,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken") x),
  60  |       'logs',(select coalesce(json_agg(x order by x.request_id),'[]'::json) from (select request_id,spend,organization_id,team_id,"user",request_tags,"startTime"::text as start_time,"endTime"::text as end_time from "LiteLLM_SpendLogs" where "user"='${nativeUser}') x))`)
  61  |       );
  62  |     const javaView = async (at: string, end: string) => {
  63  |       if (!calendar) return;
  64  |       const view = await calendar.api('GET', '/budgets/effective?subjectType=USER&subjectId=' + employeeId);
  65  |       expect(new Date(view.asOf).toISOString()).toBe(at);
  66  |       expect(view.layers.length).toBeGreaterThanOrEqual(4);
  67  |       for (const layer of view.layers) {
  68  |         expect(layer.cycle.readiness).toBe('BOUNDARY_MATCHED');
  69  |         expect(new Date(layer.cycle.end).toISOString()).toBe(end);
  70  |         expect(new Date(layer.budgetResetAt).toISOString()).toBe(end);
  71  |       }
  72  |       return view;
  73  |     };
  74  |     const counters = (value: any) =>
  75  |       [...value.organizations, ...value.tags, value.user].map(row => row.spend as number);
  76  |     const accounted = async (count: number, currentSpend?: number) => {
  77  |       let value: any;
  78  |       await expect
  79  |         .poll(
  80  |           async () => {
  81  |             value = await state();
  82  |             proof.lastObserved = value;
  83  |             if (value.logs.length !== count) return false;
  84  |             const spend = currentSpend ?? value.logs.reduce((sum: number, row: any) => sum + row.spend, 0);
  85  |             return counters(value).every(amount => Math.abs(amount - spend) < 1e-12);
  86  |           },
  87  |           { timeout: 45_000, message: 'Actual writer and each shared budget counter reach the expected phase' }
  88  |         )
> 89  |         .toBe(true);
      |          ^ Error: Actual writer and each shared budget counter reach the expected phase
  90  |       return value;
  91  |     };
  92  |     const initial = await accounted(1);
  93  |     expect(initial.logs[0].spend).toBeGreaterThan(0);
  94  |     expect(initial.keys).toHaveLength(1);
  95  |     expect(initial.budgets.length).toBeGreaterThanOrEqual(3);
  96  |     const boundary = new Date(initial.budgets[0].budget_reset_at.replace(' ', 'T') + 'Z').toISOString();
  97  |     for (const budget of initial.budgets) {
  98  |       expect(budget.budget_duration).toBe('1mo');
  99  |       expect(new Date(budget.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(boundary);
  100 |     }
  101 |     expect(new Date(initial.user.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(boundary);
  102 |     proof.initial = initial;
  103 |     if (calendar) {
  104 |       expect(boundary).toBe(deployment.calendar!.boundary);
  105 |       proof.clockDependency = deployment.calendarDependency;
  106 |       proof.javaBefore = await javaView(deployment.calendar!.before, boundary);
  107 |       proof.databaseBefore = {
  108 |         java: await deployment.sql('select extract(epoch from clock_timestamp())::text'),
  109 |         native: await deployment.nativeSql('select extract(epoch from clock_timestamp())::text')
  110 |       };
  111 |       for (const epoch of Object.values(proof.databaseBefore))
  112 |         expect(Number(epoch) * 1000).toBe(Date.parse(deployment.calendar!.before));
  113 |     }
  114 |     proof.beforeTick = await deployment.budgetCycleTick('BEFORE', boundary);
  115 |     const before = await state();
  116 |     expect(before).toEqual(initial);
  117 |     checkpoint('actual-native-before-boundary-tick-preserves-positive-shared-counters');
  118 | 
  119 |     await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 30_000 });
  120 |     await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
  121 |     await page.locator('[data-slot="model-selector-trigger"]').click();
  122 |     await page.getByRole('option', { name: modelName, exact: true }).click();
  123 |     await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  124 |     gate = await deployment.armBudgetResponseGate();
  125 |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  126 |     await expect.poll(() => deployment.budgetUpstreamArrived(gate!), { timeout: 30_000 }).toBe(true);
  127 |     expect((await state()).logs).toEqual(initial.logs);
  128 |     if (calendar) {
  129 |       await deployment.calendar!.set(deployment.calendar!.after);
  130 |       await calendar.setDesktopTime(deployment.calendar!.after);
  131 |     }
  132 |     proof.afterTick = await deployment.budgetCycleTick('AFTER', boundary);
  133 |     const reset = await accounted(1, 0);
  134 |     expect(reset.keys).toEqual(initial.keys);
  135 |     expect(reset.logs).toEqual(initial.logs);
  136 |     expect(reset.budgets.map((row: any) => [row.budget_id, row.max_budget, row.budget_duration])).toEqual(
  137 |       initial.budgets.map((row: any) => [row.budget_id, row.max_budget, row.budget_duration])
  138 |     );
  139 |     for (const budget of reset.budgets)
  140 |       expect(new Date(budget.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(
  141 |         new Date(proof.afterTick.nextReset).toISOString()
  142 |       );
  143 |     expect(new Date(reset.user.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(
  144 |       new Date(proof.afterTick.nextReset).toISOString()
  145 |     );
  146 |     expect(reset.user.max_budget).toBe(initial.user.max_budget);
  147 |     proof.reset = reset;
  148 |     if (calendar) {
  149 |       proof.javaAfterReset = await javaView(
  150 |         deployment.calendar!.after,
  151 |         new Date(proof.afterTick.nextReset).toISOString()
  152 |       );
  153 |       proof.databaseAfter = {
  154 |         java: await deployment.sql('select extract(epoch from clock_timestamp())::text'),
  155 |         native: await deployment.nativeSql('select extract(epoch from clock_timestamp())::text')
  156 |       };
  157 |       for (const epoch of Object.values(proof.databaseAfter))
  158 |         expect(Number(epoch) * 1000).toBe(Date.parse(deployment.calendar!.after));
  159 |     }
  160 |     checkpoint('actual-native-reset-zeroes-linked-counters-and-advances-calendar-month-without-changing-key');
  161 | 
  162 |     await deployment.releaseBudgetResponseGate(gate);
  163 |     gate = undefined;
  164 |     await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  165 |     let late: any;
  166 |     await expect
  167 |       .poll(
  168 |         async () => {
  169 |           late = await state();
  170 |           return late.logs.length;
  171 |         },
  172 |         { timeout: 45_000 }
  173 |       )
  174 |       .toBe(2);
  175 |     const lateRows = late.logs.filter(
  176 |       (row: any) => !initial.logs.some((old: any) => old.request_id === row.request_id)
  177 |     );
  178 |     expect(lateRows).toHaveLength(1);
  179 |     expect(lateRows[0].spend).toBeGreaterThan(0);
  180 |     const settled = await accounted(2, lateRows[0].spend);
  181 |     expect(settled.keys).toEqual(initial.keys);
  182 |     expect(settled.budgets).toEqual(reset.budgets);
  183 |     for (const field of ['organization_id', 'team_id', 'user', 'request_tags'])
  184 |       expect(lateRows[0][field]).toEqual(initial.logs[0][field]);
  185 |     proof.afterLateWriter = settled;
  186 |     if (calendar) {
  187 |       expect(Date.parse(lateRows[0].start_time.replace(' ', 'T') + 'Z')).toBe(Date.parse(deployment.calendar!.before));
  188 |       expect(Date.parse(lateRows[0].end_time.replace(' ', 'T') + 'Z')).toBe(Date.parse(deployment.calendar!.after));
  189 |       proof.javaAfterWriter = await javaView(
```