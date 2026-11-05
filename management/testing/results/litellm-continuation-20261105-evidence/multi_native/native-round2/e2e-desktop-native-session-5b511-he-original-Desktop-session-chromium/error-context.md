# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual dual Native shared Redis caches enforce and recover budget on the original Desktop session
- Location: tests/e2e/desktop-native-session.spec.ts:103:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: true
Received: false

Call Log:
- Timeout 90000ms exceeded while waiting on the predicate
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
          - button "历史日志" [ref=f1e28]
        - menuitem [ref=f1e33] [cursor=pointer]:
          - button "appstore 模型与 Provider" [ref=f1e35]:
            - generic [ref=f1e36]:
              - img "appstore" [ref=f1e38]
              - generic [ref=f1e41]: 模型与 Provider
        - menuitem [ref=f1e42] [cursor=pointer]:
          - button "原生主体初始化" [ref=f1e44]
        - menuitem [ref=f1e49] [cursor=pointer]:
          - button "任务追踪与凭据" [ref=f1e51]
        - menuitem "系统管理" [ref=f1e56] [cursor=pointer]
        - menuitem "系统监控" [ref=f1e62] [cursor=pointer]
        - menuitem "系统工具" [ref=f1e68] [cursor=pointer]
        - menuitem "测试菜单" [ref=f1e74] [cursor=pointer]
        - menuitem [ref=f1e80] [cursor=pointer]:
          - button "AI会话" [ref=f1e82]
        - menuitem [ref=f1e87] [cursor=pointer]:
          - button "PLUS官网" [ref=f1e89]
      - generic [ref=f1e94] [cursor=pointer]
  - generic [ref=f1e97]:
    - banner [ref=f1e98]
    - banner [ref=f1e99]:
      - generic [ref=f1e100]:
        - generic [ref=f1e102]:
          - img "logo" [ref=f1e103]
          - generic [ref=f1e104]: DasWork
        - generic [ref=f1e108]:
          - button "搜索菜单" [ref=f1e110] [cursor=pointer]:
            - img "search" [ref=f1e112]
          - button [ref=f1e117] [cursor=pointer]:
            - img "bell" [ref=f1e119]
          - button "查询操作" [ref=f1e123] [cursor=pointer]
          - button "Gitee" [ref=f1e126] [cursor=pointer]:
            - img "github" [ref=f1e128]
          - button "文档" [ref=f1e132] [cursor=pointer]:
            - img "question-circle" [ref=f1e134]
          - button "全屏" [ref=f1e139] [cursor=pointer]:
            - img "fullscreen" [ref=f1e141]
          - button "语言" [ref=f1e145] [cursor=pointer]:
            - img "global" [ref=f1e147]
          - button "布局大小" [ref=f1e151] [cursor=pointer]:
            - img "column-height" [ref=f1e153]
          - button "布局设置" [ref=f1e157] [cursor=pointer]:
            - img "setting" [ref=f1e159]
          - generic [ref=f1e162] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f1e167]:
      - generic [ref=f1e168]:
        - generic [ref=f1e169]:
          - button "首页" [ref=f1e170] [cursor=pointer]
          - button "appstore 模型与 Provider close" [ref=f1e174] [cursor=pointer]:
            - img "appstore" [ref=f1e176]
            - generic [ref=f1e179]: 模型与 Provider
            - img "close" [ref=f1e180]
        - button [ref=f1e183] [cursor=pointer]:
          - img "down" [ref=f1e185]
        - button "reload 刷新" [ref=f1e188] [cursor=pointer]:
          - img "reload" [ref=f1e190]
          - generic [ref=f1e193]: 刷新
      - main [ref=f1e195]:
        - generic [ref=f1e196]:
          - generic [ref=f1e198]:
            - generic [ref=f1e199]: 模型与 Provider
            - button "重新读取" [ref=f1e201] [cursor=pointer]
          - generic [ref=f1e203]:
            - generic [ref=f1e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-05T06:57:33.287123797Z
            - alert [ref=f1e205]:
              - generic [ref=f1e206]:
                - generic [ref=f1e207]: 当前可管理配置草稿和持久凭据
                - generic [ref=f1e208]: 在线资格尚未接入
            - generic [ref=f1e209]: 企业默认：无 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
        - generic [ref=f1e210]:
          - generic [ref=f1e212]:
            - generic [ref=f1e213]: Provider 详情
            - button "返回列表" [ref=f1e215] [cursor=pointer]
          - generic [ref=f1e217]:
            - table [ref=f1e220]:
              - rowgroup [ref=f1e221]:
                - row [ref=f1e222]:
                  - rowheader "名称" [ref=f1e223]
                  - cell "会话整链本地来源" [ref=f1e224]
                  - rowheader "ID" [ref=f1e225]
                  - cell "2118235135088959488" [ref=f1e226]
                - row [ref=f1e227]:
                  - rowheader "状态" [ref=f1e228]
                  - cell "已启用" [ref=f1e229]
                  - rowheader "当前版本" [ref=f1e230]
                  - cell "2" [ref=f1e231]
                - row [ref=f1e232]:
                  - rowheader "协议" [ref=f1e233]
                  - cell "OpenAI Chat Completions 草稿" [ref=f1e234]
                  - rowheader "当前配置版本" [ref=f1e235]
                  - cell "1" [ref=f1e236]
                - row [ref=f1e237]:
                  - rowheader "服务地址" [ref=f1e238]
                  - cell "https://api.provider.test/v1" [ref=f1e239]
                  - rowheader "凭据状态" [ref=f1e240]
                  - cell "曾收到原生保存回执；当前值及模型可用性待检查" [ref=f1e241]
                - row [ref=f1e242]:
                  - rowheader "凭据更新时间" [ref=f1e243]
                  - cell "2026-11-05T06:53:06.607566Z" [ref=f1e244]
                  - rowheader "已配置字段" [ref=f1e245]
                  - cell "apiKey" [ref=f1e246]
            - generic [ref=f1e247]: 更换当前配置或凭据不会改变已有模型映射；下面展示原生凭据版本和模型绑定。
            - generic [ref=f1e248]:
              - button "编辑配置" [ref=f1e250] [cursor=pointer]
              - button "启用 Provider" [disabled] [ref=f1e253]
              - button "停用 Provider" [ref=f1e255] [cursor=pointer]
              - button "删除 Provider（保留历史）" [ref=f1e258] [cursor=pointer]
            - generic [ref=f1e260]:
              - tablist [ref=f1e261]:
                - generic [ref=f1e263]:
                  - tab "配置版本" [selected] [ref=f1e265] [cursor=pointer]
                  - tab "LiteLLM 凭据" [ref=f1e267] [cursor=pointer]
                  - tab "关联模型及固定绑定" [ref=f1e269] [cursor=pointer]
                  - tab "操作记录" [ref=f1e271] [cursor=pointer]
              - tabpanel "配置版本" [ref=f1e274]:
                - table [ref=f1e281]:
                  - rowgroup [ref=f1e282]:
                    - row [ref=f1e283]:
                      - columnheader "配置版本" [ref=f1e284]
                      - columnheader "协议" [ref=f1e285]
                      - columnheader "服务地址" [ref=f1e286]
                      - columnheader "创建时间" [ref=f1e287]
                  - rowgroup [ref=f1e288]:
                    - row [ref=f1e289]:
                      - cell "1" [ref=f1e290]
                      - cell "OPENAI_CHAT_COMPLETIONS_V1" [ref=f1e291]
                      - cell "https://api.provider.test/v1" [ref=f1e292]
                      - cell "2026-11-05T06:53:05.757611Z" [ref=f1e293]
                - generic [ref=f1e294]:
                  - list [ref=f1e296]:
                    - listitem [ref=f1e297]: 共 1 条
                    - listitem "上一页" [ref=f1e298]:
                      - button [disabled] [ref=f1e299]:
                        - img "left" [ref=f1e300]
                    - listitem "1" [ref=f1e303] [cursor=pointer]
                    - listitem "下一页" [ref=f1e305]:
                      - button [disabled] [ref=f1e306]:
                        - img "right" [ref=f1e307]
                    - listitem [ref=f1e310]:
                      - generic [ref=f1e311]:
                        - generic "20 条/页" [ref=f1e312]:
                          - text: 20 条/页
                          - combobox "页码" [ref=f1e313]
                        - img "down" [ref=f1e315]
                  - generic [ref=f1e318]: 截至 2026-11-05T06:57:33.497137591Z
```

# Test source

```ts
  1   | import type { Page } from '@playwright/test';
  2   | import { randomUUID } from 'node:crypto';
  3   | import type { NativeSessionDeployment } from './native-session.js';
  4   | import { expect } from './enterprise.js';
  5   | import { NativeMultiDeployment } from './native-multi-deployment.js';
  6   | 
  7   | type NativeApi = (method: string, path: string, body?: object, expected?: number) => Promise<any>;
  8   | 
  9   | /** Real Renderer/Main/app-server calls through both nodes. No direct model HTTP client or synthetic counters. */
  10  | export async function verifyNativeMultiCache({
  11  |   page,
  12  |   deployment: base,
  13  |   native,
  14  |   departmentId,
  15  |   checkpoint,
  16  |   proof
  17  | }: {
  18  |   page: Page;
  19  |   deployment: NativeSessionDeployment;
  20  |   native: NativeApi;
  21  |   departmentId: string;
  22  |   checkpoint(name: string): void;
  23  |   proof: Record<string, any>;
  24  | }) {
  25  |   if (!(base instanceof NativeMultiDeployment)) throw new Error('Owned multi-Native deployment required');
  26  |   const deployment = base;
  27  |   expect(departmentId).toMatch(/^[1-9][0-9]*$/);
  28  |   proof.scope =
  29  |     'Two real Native processes/shared native PG and coordination Redis; same Main/thread/original session Key';
  30  |   proof.formalAcceptance = false;
  31  |   proof.paidSupplierCalls = 0;
  32  |   proof.instantFleetPropagationClaimed = false;
  33  |   try {
  34  |     const calls = async () =>
  35  |       (
  36  |         (await deployment.compose(['logs', '--no-color', 'native-management', 'native-peer'])).match(
  37  |           /DASWORK_SESSION_SYNTHETIC_CALL /g
  38  |         ) ?? []
  39  |       ).length;
  40  |     const keys = () =>
  41  |       deployment.sql(`select json_agg(x order by x.ref)::text from
  42  |     (select s.ref,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at
  43  |     from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`);
  44  |     const nativeKeys = () =>
  45  |       deployment.nativeSql(`select json_agg(x order by x.token)::text from
  46  |     (select token,expires,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken") x`);
  47  |     const conversations = async () =>
  48  |       page.evaluate(async () =>
  49  |         (await (window as any).desktopApp.conversations.getConversationList()).conversations.map((row: any) => ({
  50  |           threadId: row.threadId
  51  |         }))
  52  |       );
  53  |     proof.originalJavaKeys = await keys();
  54  |     proof.originalNativeKeys = await nativeKeys();
  55  |     proof.originalConversations = await conversations();
  56  |     expect(proof.originalConversations).toHaveLength(1);
  57  |     proof.topologyBefore = await deployment.topology();
  58  |     expect(proof.topologyBefore['native-management'].id).not.toBe(proof.topologyBefore['native-peer'].id);
  59  |     expect(proof.topologyBefore['native-management'].image).toBe(proof.topologyBefore['native-peer'].image);
  60  |     for (const node of ['primary', 'peer'] as const) {
  61  |       await expect
  62  |         .poll(async () => (await deployment.cacheState(node)).modelCount, { timeout: 90_000 })
  63  |         .toBeGreaterThan(0);
  64  |       const state = await deployment.cacheState(node);
  65  |       expect(state).toMatchObject({
  66  |         coordinationRedisAttached: true,
  67  |         authRedisAttached: true,
  68  |         spendRedisAttached: true
  69  |       });
  70  |     }
  71  |     proof.cacheBefore = { primary: await deployment.cacheState('primary'), peer: await deployment.cacheState('peer') };
  72  |     checkpoint('two-native-processes-attach-shared-coordination-and-auth-redis');
  73  | 
  74  |     const send = async (node: 'primary' | 'peer', success: boolean, phase: string) => {
  75  |       const before = await calls(),
  76  |         answerCount = await page.getByText('session-chain-ok', { exact: true }).count();
  77  |       const id = await deployment.route(node);
  78  |       await page
  79  |         .locator('.aui-lexical-input[contenteditable="true"]')
  80  |         .last()
  81  |         .fill(phase + '，只返回本地固定文本');
  82  |       await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  83  |       await page.getByRole('button', { name: '发送消息', exact: true }).click();
  84  |       let events: Record<string, any>[] = [];
  85  |       await expect
  86  |         .poll(
  87  |           async () => {
  88  |             events = (await deployment.events('gateway')).filter(event => event.id === id);
  89  |             return events.length === 1 && events[0].completed === true;
  90  |           },
  91  |           { timeout: 90_000 }
  92  |         )
> 93  |         .toBe(true);
      |          ^ Error: expect(received).toBe(expected) // Object.is equality
  94  |       expect(events).toHaveLength(1);
  95  |       expect(events[0].node).toBe(node);
  96  |       if (success) {
  97  |         expect(events[0].status).toBe(200);
  98  |         await expect
  99  |           .poll(() => page.getByText('session-chain-ok', { exact: true }).count(), { timeout: 30_000 })
  100 |           .toBe(answerCount + 1);
  101 |         expect(await calls()).toBe(before + 1);
  102 |       } else {
  103 |         expect(events[0].status).toBeGreaterThanOrEqual(400);
  104 |         expect(events[0].budgetMarker).toBe(true);
  105 |         expect(await calls()).toBe(before);
  106 |       }
  107 |       await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 30_000 });
  108 |       await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  109 |       (proof.requests ??= []).push({ phase, ...events[0], upstreamDelta: (await calls()) - before });
  110 |       expect(await keys()).toBe(proof.originalJavaKeys);
  111 |       expect(await nativeKeys()).toBe(proof.originalNativeKeys);
  112 |       expect(await conversations()).toEqual(proof.originalConversations);
  113 |     };
  114 |     await send('peer', true, '预热第二个真实原生节点');
  115 |     await send('primary', true, '复用第一个真实节点原缓存');
  116 |     for (const node of ['primary', 'peer'] as const) {
  117 |       const events = await deployment.events(node);
  118 |       expect(events.some(event => event.status === 200 && event.requestKeyPresentInLocalCache === true)).toBe(true);
  119 |     }
  120 |     proof.redisAfterWarm = await deployment.redisFacts();
  121 |     expect(proof.redisAfterWarm.connectedClients).toBeGreaterThanOrEqual(2);
  122 |     expect(proof.redisAfterWarm.databaseSize).toBeGreaterThan(0);
  123 |     checkpoint('same-original-thread-and-key-warm-both-real-native-local-auth-caches');
  124 | 
  125 |     const controlPath = '/budgets/DEPARTMENT/' + departmentId;
  126 |     const control = () => native('GET', controlPath + '/control');
  127 |     const nativeId = await deployment.sql(
  128 |       "select native_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" +
  129 |         departmentId
  130 |     );
  131 |     expect(nativeId).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
  132 |     const budget = async () =>
  133 |       JSON.parse(
  134 |         await deployment.nativeSql(`select json_build_object(
  135 |     'budgetId',b.budget_id,'duration',b.budget_duration,'resetAt',b.budget_reset_at::text,'maximum',b.max_budget::text)
  136 |     from "LiteLLM_TagTable" t join "LiteLLM_BudgetTable" b using(budget_id) where t.tag_name='${nativeId}'`)
  137 |       );
  138 |     const originalBudget = await budget();
  139 |     const adjust = async (amount: string) => {
  140 |       const current = await control();
  141 |       expect(current).toMatchObject({
  142 |         contractVersion: 'LITELLM_NATIVE_V1',
  143 |         executionBackend: 'LITELLM_DB_API',
  144 |         subjectType: 'DEPARTMENT',
  145 |         subjectId: departmentId
  146 |       });
  147 |       const preview = await native('POST', controlPath + ':preview', {
  148 |         contractVersion: 'LITELLM_NATIVE_V1',
  149 |         executionBackend: 'LITELLM_DB_API',
  150 |         expectedVersion: current.version,
  151 |         action: 'LIMIT',
  152 |         maxBudget: amount
  153 |       });
  154 |       expect(preview.blockedReasons).toEqual([]);
  155 |       const result = await native(
  156 |         'POST',
  157 |         controlPath + ':adjust',
  158 |         {
  159 |           contractVersion: 'LITELLM_NATIVE_V1',
  160 |           executionBackend: 'LITELLM_DB_API',
  161 |           commandId: randomUUID(),
  162 |           expectedVersion: current.version,
  163 |           action: 'LIMIT',
  164 |           maxBudget: amount,
  165 |           previewId: preview.previewId,
  166 |           reason: '双 Native 原生缓存实际联验'
  167 |         },
  168 |         202
  169 |       );
  170 |       let operation: any;
  171 |       await expect
  172 |         .poll(
  173 |           async () => {
  174 |             operation = await native('GET', '/operations/' + result.operationId);
  175 |             return operation.state;
  176 |           },
  177 |           { timeout: 60_000 }
  178 |         )
  179 |         .toBe('SUCCEEDED');
  180 |       const observed = await budget();
  181 |       for (const field of ['budgetId', 'duration', 'resetAt']) expect(observed[field]).toBe(originalBudget[field]);
  182 |       expect(Number(observed.maximum)).toBe(Number(amount));
  183 |       (proof.adjustments ??= []).push({ amount, operation, nativeBudget: observed });
  184 |     };
  185 |     await adjust('0');
  186 |     checkpoint('confirmed-native-budget-write-preserves-original-budget-and-period');
  187 |     // The actual latency is recorded. This selected round does not assert instantaneous fleet propagation.
  188 |     await send('primary', false, '调为零后第一个节点实际预算拒绝');
  189 |     await send('peer', false, '调为零后第二个节点实际预算拒绝');
  190 |     checkpoint('both-warm-native-workers-reject-zero-budget-with-no-upstream-send');
  191 |     await adjust(originalBudget.maximum);
  192 |     await send('primary', true, '恢复原额度后第一个节点实际继续');
  193 |     await send('peer', true, '恢复原额度后第二个节点实际继续');
```