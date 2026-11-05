# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual credential update and explicit Provider recovery preserve selected model and session boundaries
- Location: tests/e2e/desktop-native-session.spec.ts:79:1

# Error details

```
Error: SESSION_ACCESS_SOURCE_UNAVAILABLE

expect(received).toBe(expected) // Object.is equality

Expected: 200
Received: 409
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
          - button "历史日志" [ref=f2e28]
        - menuitem [ref=f2e33] [cursor=pointer]:
          - button "appstore 模型与 Provider" [ref=f2e35]:
            - generic [ref=f2e36]:
              - img "appstore" [ref=f2e38]
              - generic [ref=f2e41]: 模型与 Provider
        - menuitem [ref=f2e42] [cursor=pointer]:
          - button "原生主体初始化" [ref=f2e44]
        - menuitem [ref=f2e49] [cursor=pointer]:
          - button "任务追踪与凭据" [ref=f2e51]
        - menuitem "系统管理" [ref=f2e56] [cursor=pointer]
        - menuitem "系统监控" [ref=f2e62] [cursor=pointer]
        - menuitem "系统工具" [ref=f2e68] [cursor=pointer]
        - menuitem "测试菜单" [ref=f2e74] [cursor=pointer]
        - menuitem [ref=f2e80] [cursor=pointer]:
          - button "AI会话" [ref=f2e82]
        - menuitem [ref=f2e87] [cursor=pointer]:
          - button "PLUS官网" [ref=f2e89]
      - generic [ref=f2e94] [cursor=pointer]
  - generic [ref=f2e97]:
    - banner [ref=f2e98]
    - banner [ref=f2e99]:
      - generic [ref=f2e100]:
        - generic [ref=f2e102]:
          - img "logo" [ref=f2e103]
          - generic [ref=f2e104]: DasWork
        - generic [ref=f2e108]:
          - button "搜索菜单" [ref=f2e110] [cursor=pointer]:
            - img "search" [ref=f2e112]
          - button [ref=f2e117] [cursor=pointer]:
            - img "bell" [ref=f2e119]
          - button "查询操作" [ref=f2e123] [cursor=pointer]
          - button "Gitee" [ref=f2e126] [cursor=pointer]:
            - img "github" [ref=f2e128]
          - button "文档" [ref=f2e132] [cursor=pointer]:
            - img "question-circle" [ref=f2e134]
          - button "全屏" [ref=f2e139] [cursor=pointer]:
            - img "fullscreen" [ref=f2e141]
          - button "语言" [ref=f2e145] [cursor=pointer]:
            - img "global" [ref=f2e147]
          - button "布局大小" [ref=f2e151] [cursor=pointer]:
            - img "column-height" [ref=f2e153]
          - button "布局设置" [ref=f2e157] [cursor=pointer]:
            - img "setting" [ref=f2e159]
          - generic [ref=f2e162] [cursor=pointer]: 测试管理员 · 企业管理员
    - main [ref=f2e167]:
      - generic [ref=f2e168]:
        - generic [ref=f2e169]:
          - button "首页" [ref=f2e170] [cursor=pointer]
          - button "appstore 模型与 Provider close" [ref=f2e174] [cursor=pointer]:
            - img "appstore" [ref=f2e176]
            - generic [ref=f2e179]: 模型与 Provider
            - img "close" [ref=f2e180]
        - button [ref=f2e183] [cursor=pointer]:
          - img "down" [ref=f2e185]
        - button "reload 刷新" [ref=f2e188] [cursor=pointer]:
          - img "reload" [ref=f2e190]
          - generic [ref=f2e193]: 刷新
      - main [ref=f2e195]:
        - generic [ref=f2e196]:
          - generic [ref=f2e198]:
            - generic [ref=f2e199]: 模型与 Provider
            - button "重新读取" [ref=f2e201] [cursor=pointer]
          - generic [ref=f2e203]:
            - generic [ref=f2e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-03T17:46:23.134885956Z
            - alert [ref=f2e205]:
              - generic [ref=f2e206]:
                - generic [ref=f2e207]: 当前可管理配置草稿和持久凭据
                - generic [ref=f2e208]: 在线资格尚未接入
            - generic [ref=f2e209]: 企业默认：无 · 待核对操作 0 个。读取和轮询不会延长空闲会话。
        - generic [ref=f2e210]:
          - generic [ref=f2e212]:
            - generic [ref=f2e213]: Provider 详情
            - button "返回列表" [ref=f2e215] [cursor=pointer]
          - generic [ref=f2e217]:
            - table [ref=f2e220]:
              - rowgroup [ref=f2e221]:
                - row [ref=f2e222]:
                  - rowheader "名称" [ref=f2e223]
                  - cell "会话整链本地来源" [ref=f2e224]
                  - rowheader "ID" [ref=f2e225]
                  - cell "2117674362112770048" [ref=f2e226]
                - row [ref=f2e227]:
                  - rowheader "状态" [ref=f2e228]
                  - cell "已启用" [ref=f2e229]
                  - rowheader "当前版本" [ref=f2e230]
                  - cell "2" [ref=f2e231]
                - row [ref=f2e232]:
                  - rowheader "协议" [ref=f2e233]
                  - cell "OpenAI Chat Completions 草稿" [ref=f2e234]
                  - rowheader "当前配置版本" [ref=f2e235]
                  - cell "1" [ref=f2e236]
                - row [ref=f2e237]:
                  - rowheader "服务地址" [ref=f2e238]
                  - cell "https://api.provider.test/v1" [ref=f2e239]
                  - rowheader "凭据状态" [ref=f2e240]
                  - cell "曾收到原生保存回执；当前值及模型可用性待检查" [ref=f2e241]
                - row [ref=f2e242]:
                  - rowheader "凭据更新时间" [ref=f2e243]
                  - cell "2026-11-03T17:46:24.689648Z" [ref=f2e244]
                  - rowheader "已配置字段" [ref=f2e245]
                  - cell "apiKey" [ref=f2e246]
            - generic [ref=f2e247]: 更换当前配置或凭据不会改变已有模型映射；下面展示原生凭据版本和模型绑定。
            - generic [ref=f2e248]:
              - button "编辑配置" [ref=f2e250] [cursor=pointer]
              - button "启用 Provider" [disabled] [ref=f2e253]
              - button "停用 Provider" [ref=f2e255] [cursor=pointer]
              - button "删除 Provider（保留历史）" [ref=f2e258] [cursor=pointer]
            - generic [ref=f2e260]:
              - tablist [ref=f2e261]:
                - generic [ref=f2e263]:
                  - tab "配置版本" [ref=f2e265] [cursor=pointer]
                  - tab "LiteLLM 凭据" [selected] [ref=f2e267] [cursor=pointer]
                  - tab "关联模型及固定绑定" [ref=f2e269] [cursor=pointer]
                  - tab "操作记录" [ref=f2e271] [cursor=pointer]
              - tabpanel "LiteLLM 凭据" [ref=f2e274]:
                - generic [ref=f2e275]:
                  - alert [ref=f2e277]:
                    - generic [ref=f2e278]:
                      - generic [ref=f2e279]: 原生凭据直接保存，历史版本记录保留查询
                      - generic [ref=f2e280]: 保存允许覆盖同一凭据。查询仅反映当前服务进程，不能证明本次输入值或模型采用情况。
                  - button "保存凭据" [ref=f2e282] [cursor=pointer]
                  - button "刷新凭据记录" [ref=f2e285] [cursor=pointer]
                  - generic [ref=f2e288]:
                    - generic [ref=f2e289]: 删除供应商凭据
                    - generic [ref=f2e292]:
                      - generic [ref=f2e293]: 当前所有模型绑定（含停用模型）必须解除。仅改映射未确认保存时，旧部署的凭据仍受保护。删除不会注销供应商平台的 API Key。
                      - generic [ref=f2e294]: 当前状态：尚未提交删除
                      - button "核对当前删除状态" [ref=f2e295] [cursor=pointer]
                      - generic [ref=f2e297]:
                        - generic [ref=f2e299]:
                          - generic "删除原因" [ref=f2e301]: "* 删除原因"
                          - textbox "* 删除原因" [ref=f2e305]
                        - generic [ref=f2e311] [cursor=pointer]:
                          - checkbox "我确认删除供应商凭据，保留历史记录" [ref=f2e313]
                          - generic [ref=f2e314]: 我确认删除供应商凭据，保留历史记录
                        - button "确认删除供应商凭据" [disabled] [ref=f2e315]
                      - alert [ref=f2e316]:
                        - generic [ref=f2e317]:
                          - generic [ref=f2e318]: 尚未提交删除
                          - generic [ref=f2e319]:
                            - generic [ref=f2e320]: 原生确认：尚未取得 · 最近查询：尚无观察
                            - generic [ref=f2e321]: 查询仅反映所达服务进程；未取得原发送确认时，查无对象仍不能认定删除成功。
                      - generic [ref=f2e322]:
                        - generic [ref=f2e324]:
                          - generic "原删除命令编号" [ref=f2e326]: "* 原删除命令编号"
                          - textbox "* 原删除命令编号" [ref=f2e330]
                        - generic [ref=f2e331]:
                          - button "查询原删除结果" [ref=f2e333] [cursor=pointer]
                          - generic [ref=f2e335]: 刷新页面后可用原编号查回，查询不会重发删除。
                  - generic [ref=f2e336]:
                    - table [ref=f2e343]:
                      - rowgroup [ref=f2e344]:
                        - row [ref=f2e345]:
                          - columnheader "凭据版本" [ref=f2e346]
                          - columnheader "所属配置版本" [ref=f2e347]
                          - columnheader "字段" [ref=f2e348]
                          - columnheader "状态" [ref=f2e349]
                          - columnheader "写入回执" [ref=f2e350]
                          - columnheader "最近查询" [ref=f2e351]
                          - columnheader "引用核查" [ref=f2e352]
                          - columnheader "原操作" [ref=f2e353]
                          - columnheader "更新时间" [ref=f2e354]
                      - rowgroup [ref=f2e355]:
                        - row [ref=f2e356]:
                          - cell "暂无记录" [ref=f2e357]
                    - generic [ref=f2e359]:
                      - list [ref=f2e361]:
                        - listitem [ref=f2e362]: 共 0 条
                        - listitem "上一页" [ref=f2e363]:
                          - button [disabled] [ref=f2e364]:
                            - img "left" [ref=f2e365]
                        - listitem "1" [ref=f2e368] [cursor=pointer]
                        - listitem "下一页" [ref=f2e370]:
                          - button [disabled] [ref=f2e371]:
                            - img "right" [ref=f2e372]
                        - listitem [ref=f2e375]:
                          - generic [ref=f2e376]:
                            - generic "20 条/页" [ref=f2e377]:
                              - text: 20 条/页
                              - combobox "页码" [ref=f2e378]
                            - img "down" [ref=f2e380]
                      - generic [ref=f2e383]: 截至 2026-11-03T17:46:24.773909Z
```

# Test source

```ts
  1   | import { expect, type Page } from '@playwright/test';
  2   | import { randomUUID } from 'node:crypto';
  3   | import type { Enterprise } from './enterprise.js';
  4   | import type { NativeSessionDeployment } from './native-session.js';
  5   | 
  6   | type Configuration = { model: Record<string, any>; path: string; saved: { commandId: string } };
  7   | 
  8   | /** Public management HTTP/forms and actual Desktop turns; only the owned supplier and lost ACK are synthetic. */
  9   | export async function verifyNativeProviderRecovery({
  10  |   page,
  11  |   managementPage,
  12  |   deployment,
  13  |   admin,
  14  |   native,
  15  |   providerId,
  16  |   primary,
  17  |   secondary,
  18  |   checkpoint,
  19  |   proof,
  20  |   onGate
  21  | }: {
  22  |   page: Page;
  23  |   managementPage: Page;
  24  |   deployment: NativeSessionDeployment;
  25  |   admin: Enterprise;
  26  |   native: (method: string, path: string, body?: object, expected?: number) => Promise<any>;
  27  |   providerId: string;
  28  |   primary: Configuration;
  29  |   secondary: Configuration;
  30  |   checkpoint: (name: string) => void;
  31  |   proof: Record<string, any>;
  32  |   onGate: (id: string | undefined) => void;
  33  | }) {
  34  |   const contract = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API' };
  35  |   for (const id of [providerId, primary.model.id, secondary.model.id]) expect(id).toMatch(/^[1-9][0-9]*$/);
  36  |   const session = async () =>
  37  |     JSON.parse(
  38  |       await deployment.sql(`select row_to_json(x) from
  39  |     (select s.ref::text,s.expires_at::text as "javaExpires",k.native_expires_at::text as "nativeExpires",
  40  |     k.native_fingerprint as fingerprint from enterprise_ai_desktop_session s
  41  |     join enterprise_ai_session_key k on k.session_ref=s.ref) x`)
  42  |     );
  43  |   const originalSession = await session();
  44  |   expect(originalSession.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  45  |   const employeeId = await deployment.sql('select actor_id::text from enterprise_ai_desktop_session limit 1');
  46  |   expect(employeeId).toMatch(/^[1-9][0-9]*$/);
  47  |   const syncRequest = async (method = 'GET') => {
  48  |     const response = await fetch(
  49  |       deployment.baseURL +
  50  |         '/api/enterprise/ai/grants/USER/' +
  51  |         employeeId +
  52  |         '/session-sync' +
  53  |         (method === 'POST' ? ':reconcile' : ''),
  54  |       {
  55  |         method,
  56  |         headers: {
  57  |           Authorization: 'Bearer ' + admin.token,
  58  |           'X-Daswork-AI-Contract': 'LITELLM_SESSION_V1',
  59  |           'Content-Type': 'application/json'
  60  |         },
  61  |         ...(method === 'POST' ? { body: '{}' } : {}),
  62  |         signal: AbortSignal.timeout(60_000)
  63  |       }
  64  |     );
  65  |     const result = await response.json();
> 66  |     expect(response.status, String(result.errorCode ?? result.code)).toBe(200);
      |                                                                      ^ Error: SESSION_ACCESS_SOURCE_UNAVAILABLE
  67  |     return result.data;
  68  |   };
  69  |   const synchronize = async (phase: string, modelCount: number, blocked: boolean) => {
  70  |     let explicitRetry = false;
  71  |     let latest: any;
  72  |     await expect
  73  |       .poll(
  74  |         async () => {
  75  |           latest = await syncRequest();
  76  |           if (latest.retryRequired > 0 && !explicitRetry) {
  77  |             explicitRetry = true; // Existing administrator action, at most once in this explicit phase.
  78  |             latest = await syncRequest('POST');
  79  |           }
  80  |           const facts = JSON.parse(
  81  |             await deployment.sql(`select row_to_json(x) from
  82  |         (select c.version=b.control_version as current,b.id::text as id from enterprise_ai_control_state c
  83  |         join enterprise_ai_native_permission_head h on h.instance_id=c.instance_id
  84  |         join enterprise_ai_native_permission_batch b on b.id=h.batch_id where c.instance_id=1) x`)
  85  |           );
  86  |           const nativeKey = JSON.parse(
  87  |             await deployment.nativeSql(`select json_build_object('models',models,'blocked',blocked)
  88  |         from "LiteLLM_VerificationToken" where token='${originalSession.fingerprint}'`)
  89  |           );
  90  |           return (
  91  |             facts.current &&
  92  |             latest.batchId === facts.id &&
  93  |             latest.sessions === 1 &&
  94  |             latest.nativeReadbackMatched === 1 &&
  95  |             latest.retryRequired === 0 &&
  96  |             latest.writeUnknown === 0 &&
  97  |             latest.pending === 0 &&
  98  |             nativeKey.models.length === modelCount &&
  99  |             nativeKey.blocked === blocked
  100 |           );
  101 |         },
  102 |         { timeout: 45_000, intervals: [500, 1000, 2000] }
  103 |       )
  104 |       .toBe(true);
  105 |     (proof.synchronization ??= []).push({
  106 |       phase,
  107 |       explicitAdministratorRetry: explicitRetry,
  108 |       batchId: latest.batchId,
  109 |       nativeReadbackMatched: latest.nativeReadbackMatched,
  110 |       modelCount,
  111 |       blocked
  112 |     });
  113 |   };
  114 |   const provider = () => admin.get('/enterprise/ai/providers/' + providerId);
  115 |   const providerFacts = async () =>
  116 |     JSON.parse(
  117 |       await deployment.sql(`select row_to_json(x) from
  118 |     (select state,disable_epoch::text as "disableEpoch",native_credential_generation::text as generation,
  119 |     native_credential_saved_at::text as "savedAt" from enterprise_ai_provider where id=${providerId}) x`)
  120 |     );
  121 |   const model = (configuration: Configuration) => admin.get('/enterprise/ai/models/' + configuration.model.id);
  122 |   const observations = () => deployment.providerRecoveryObservations('upstream-auth');
  123 |   const calls = async () => (await observations()).length;
  124 |   const writes = () => deployment.providerRecoveryObservations('credential-writes');
  125 |   const newConversation = async () => {
  126 |     await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
  127 |     await page.locator('[data-slot="model-selector-trigger"]').click();
  128 |     const refresh = page.getByRole('button', { name: '刷新模型目录', exact: true });
  129 |     await expect(refresh).toBeEnabled({ timeout: 30_000 });
  130 |     // Permission calculation is asynchronous. Retry this explicit read, never a management mutation.
  131 |     await expect
  132 |       .poll(
  133 |         async () => {
  134 |           await refresh.click();
  135 |           await expect(refresh).toBeEnabled({ timeout: 30_000 });
  136 |           return page.getByRole('option', { name: primary.model.displayName, exact: true }).isVisible();
  137 |         },
  138 |         { timeout: 30_000, intervals: [500, 1000, 2000] }
  139 |       )
  140 |       .toBe(true);
  141 |     await page.getByRole('option', { name: primary.model.displayName, exact: true }).click();
  142 |   };
  143 |   const send = async () => {
  144 |     await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill('Reply with session-chain-ok.');
  145 |     await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  146 |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  147 |   };
  148 |   const actualSuccess = async (label: string) => {
  149 |     await synchronize('selected-model-before-actual-request', 1, false);
  150 |     await newConversation();
  151 |     const before = await calls();
  152 |     await send();
  153 |     await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 60_000 });
  154 |     const added = (await observations()).slice(before);
  155 |     expect(added).toEqual([{ credentialLabel: label, accepted: true }]);
  156 |     await expect.poll(session).toEqual(originalSession);
  157 |     expect(await deployment.sql('select count(*) from enterprise_ai_session_key')).toBe('1');
  158 |     return added;
  159 |   };
  160 |   const disable = async (kind: 'MODEL' | 'PROVIDER', id: string, expectedVersion: string) => {
  161 |     const preview = await admin.post('/enterprise/ai/impacts:preview', {
  162 |       action: kind + '_DISABLE',
  163 |       targetId: id,
  164 |       expectedVersion,
  165 |       proposed: {}
  166 |     });
```