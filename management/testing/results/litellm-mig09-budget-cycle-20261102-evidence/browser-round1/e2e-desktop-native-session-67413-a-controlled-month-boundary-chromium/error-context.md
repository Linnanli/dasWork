# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop request settles after the registered native budget job crosses a controlled month boundary
- Location: tests/e2e/desktop-native-session.spec.ts:32:1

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
            - generic [ref=f1e197]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-02T03:37:07.435462999Z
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
                  - cell "2117098088121413632" [ref=f1e219]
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
                  - cell "2026-11-02T03:34:53.122430Z" [ref=f1e237]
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
                      - cell "2026-11-02T03:34:52.638885Z" [ref=f1e286]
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
                  - generic [ref=f1e311]: 截至 2026-11-02T03:37:07.635619479Z
```

# Test source

```ts
  1   | import { expect, type Page, type TestInfo } from '@playwright/test';
  2   | import { writeFile } from 'node:fs/promises';
  3   | import type { NativeSessionDeployment } from './native-session.js';
  4   | 
  5   | /** Actual registered native reset job; only its clock is controlled, never serving/auth/writer time. */
  6   | export async function verifyNativeBudgetCycle({
  7   |   deployment,
  8   |   page,
  9   |   employeeId,
  10  |   modelName,
  11  |   testInfo
  12  | }: {
  13  |   deployment: NativeSessionDeployment;
  14  |   page: Page;
  15  |   employeeId: string;
  16  |   modelName: string;
  17  |   testInfo: TestInfo;
  18  | }) {
  19  |   expect(process.env.MANAGEMENT_NATIVE_BUDGET_CYCLE).toBe('true');
  20  |   expect(employeeId).toMatch(/^[1-9][0-9]*$/);
  21  |   const proof: Record<string, any> = {
  22  |     accepted: false,
  23  |     realCalendarRollover: false,
  24  |     clockScope: 'RESET_JOB_ONLY',
  25  |     mockEnterpriseLicense: true,
  26  |     syntheticUpstream: true,
  27  |     syntheticPrice: true,
  28  |     formalAcceptance: false,
  29  |     spendRowsInsertedByTest: 0,
  30  |     countersWrittenByTest: 0,
  31  |     paidSupplierCalls: 0,
  32  |     checkpoints: []
  33  |   };
  34  |   let gate: string | undefined;
  35  |   const checkpoint = (value: string) => {
  36  |     proof.checkpoints.push(value);
  37  |     console.log('NATIVE_BUDGET_CYCLE ' + value);
  38  |   };
  39  |   try {
  40  |     const nativeUser = await deployment.sql(
  41  |       "select native_id from enterprise_ai_native_subject where subject_type='USER' and subject_id=" + employeeId
  42  |     );
  43  |     expect(nativeUser).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
  44  |     const state = async () =>
  45  |       JSON.parse(
  46  |         await deployment.nativeSql(`select json_build_object(
  47  |       'budgets',(select json_agg(x order by x.budget_id) from (select budget_id,max_budget,budget_duration,budget_reset_at::text from "LiteLLM_BudgetTable") x),
  48  |       'organizations',(select json_agg(x order by x.organization_id) from (select organization_id,budget_id,spend from "LiteLLM_OrganizationTable") x),
  49  |       'tags',(select json_agg(x order by x.tag_name) from (select tag_name,budget_id,spend from "LiteLLM_TagTable") x),
  50  |       'user',(select row_to_json(x) from (select user_id,spend,max_budget,budget_duration,budget_reset_at::text from "LiteLLM_UserTable" where user_id='${nativeUser}') x),
  51  |       'keys',(select json_agg(x order by x.key_alias) from (select md5(token) as token_fingerprint,key_alias,expires::text,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken") x),
  52  |       'logs',(select coalesce(json_agg(x order by x.request_id),'[]'::json) from (select request_id,spend,organization_id,team_id,"user",request_tags from "LiteLLM_SpendLogs" where "user"='${nativeUser}') x))`)
  53  |       );
  54  |     const counters = (value: any) =>
  55  |       [...value.organizations, ...value.tags, value.user].map(row => row.spend as number);
  56  |     const accounted = async (count: number, currentSpend?: number) => {
  57  |       let value: any;
  58  |       await expect
  59  |         .poll(
  60  |           async () => {
  61  |             value = await state();
  62  |             proof.lastObserved = value;
  63  |             if (value.logs.length !== count) return false;
  64  |             const spend = currentSpend ?? value.logs.reduce((sum: number, row: any) => sum + row.spend, 0);
  65  |             return counters(value).every(amount => Math.abs(amount - spend) < 1e-12);
  66  |           },
  67  |           { timeout: 45_000, message: 'Actual writer and each shared budget counter reach the expected phase' }
  68  |         )
> 69  |         .toBe(true);
      |          ^ Error: Actual writer and each shared budget counter reach the expected phase
  70  |       return value;
  71  |     };
  72  |     const initial = await accounted(1);
  73  |     expect(initial.logs[0].spend).toBeGreaterThan(0);
  74  |     expect(initial.keys).toHaveLength(1);
  75  |     expect(initial.budgets.length).toBeGreaterThanOrEqual(3);
  76  |     const boundary = new Date(initial.budgets[0].budget_reset_at.replace(' ', 'T') + 'Z').toISOString();
  77  |     for (const budget of initial.budgets) {
  78  |       expect(budget.budget_duration).toBe('1mo');
  79  |       expect(new Date(budget.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(boundary);
  80  |     }
  81  |     expect(new Date(initial.user.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(boundary);
  82  |     proof.initial = initial;
  83  |     proof.beforeTick = await deployment.budgetCycleTick('BEFORE', boundary);
  84  |     const before = await state();
  85  |     expect(before).toEqual(initial);
  86  |     checkpoint('actual-native-before-boundary-tick-preserves-positive-shared-counters');
  87  | 
  88  |     await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 30_000 });
  89  |     await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
  90  |     await page.locator('[data-slot="model-selector-trigger"]').click();
  91  |     await page.getByRole('option', { name: modelName, exact: true }).click();
  92  |     await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  93  |     gate = await deployment.armBudgetResponseGate();
  94  |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  95  |     await expect.poll(() => deployment.budgetUpstreamArrived(gate!), { timeout: 30_000 }).toBe(true);
  96  |     expect((await state()).logs).toEqual(initial.logs);
  97  |     proof.afterTick = await deployment.budgetCycleTick('AFTER', boundary);
  98  |     const reset = await accounted(1, 0);
  99  |     expect(reset.keys).toEqual(initial.keys);
  100 |     expect(reset.logs).toEqual(initial.logs);
  101 |     expect(reset.budgets.map((row: any) => [row.budget_id, row.max_budget, row.budget_duration])).toEqual(
  102 |       initial.budgets.map((row: any) => [row.budget_id, row.max_budget, row.budget_duration])
  103 |     );
  104 |     for (const budget of reset.budgets)
  105 |       expect(new Date(budget.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(
  106 |         new Date(proof.afterTick.nextReset).toISOString()
  107 |       );
  108 |     expect(new Date(reset.user.budget_reset_at.replace(' ', 'T') + 'Z').toISOString()).toBe(
  109 |       new Date(proof.afterTick.nextReset).toISOString()
  110 |     );
  111 |     expect(reset.user.max_budget).toBe(initial.user.max_budget);
  112 |     proof.reset = reset;
  113 |     checkpoint('actual-native-reset-zeroes-linked-counters-and-advances-calendar-month-without-changing-key');
  114 | 
  115 |     await deployment.releaseBudgetResponseGate(gate);
  116 |     gate = undefined;
  117 |     await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  118 |     let late: any;
  119 |     await expect
  120 |       .poll(
  121 |         async () => {
  122 |           late = await state();
  123 |           return late.logs.length;
  124 |         },
  125 |         { timeout: 45_000 }
  126 |       )
  127 |       .toBe(2);
  128 |     const lateRows = late.logs.filter(
  129 |       (row: any) => !initial.logs.some((old: any) => old.request_id === row.request_id)
  130 |     );
  131 |     expect(lateRows).toHaveLength(1);
  132 |     expect(lateRows[0].spend).toBeGreaterThan(0);
  133 |     const settled = await accounted(2, lateRows[0].spend);
  134 |     expect(settled.keys).toEqual(initial.keys);
  135 |     expect(settled.budgets).toEqual(reset.budgets);
  136 |     for (const field of ['organization_id', 'team_id', 'user', 'request_tags'])
  137 |       expect(lateRows[0][field]).toEqual(initial.logs[0][field]);
  138 |     proof.afterLateWriter = settled;
  139 |     checkpoint('actual-original-app-server-response-after-reset-retains-identity-and-increments-current-counters');
  140 |     proof.repeatTick = await deployment.budgetCycleTick('AFTER', boundary);
  141 |     expect(await state()).toEqual(settled);
  142 |     checkpoint('second-same-boundary-tick-does-not-erase-late-positive-spend');
  143 |     proof.accepted = true;
  144 |     return proof;
  145 |   } finally {
  146 |     if (gate) await deployment.releaseBudgetResponseGate(gate);
  147 |     await writeFile(
  148 |       testInfo.outputPath('actual-native-budget-cycle-proof.json'),
  149 |       JSON.stringify(proof, null, 2) + '\n'
  150 |     );
  151 |   }
  152 | }
  153 | 
```