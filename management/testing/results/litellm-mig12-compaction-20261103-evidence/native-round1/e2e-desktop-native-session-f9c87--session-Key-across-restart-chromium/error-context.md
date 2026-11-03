# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual native auto-compaction and history retain original session Key across restart
- Location: tests/e2e/desktop-native-session.spec.ts:75:1

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  locator('[data-slot="context-compaction-entry-unit"]')
Expected: 1
Received: 0
Timeout:  15000ms

Call log:
  - Expect "toHaveCount" locator('[data-slot="context-compaction-entry-unit"]') with timeout 15000ms
  - waiting for locator('[data-slot="context-compaction-entry-unit"]')
    34 × locator resolved to 0 elements
       - unexpected value "0"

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
            - generic [ref=f1e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-02T22:12:26.837051433Z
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
                  - cell "2117378866519937024" [ref=f1e226]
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
                  - cell "2026-11-02T22:10:35.881193Z" [ref=f1e244]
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
                      - cell "2026-11-02T22:10:35.426181Z" [ref=f1e293]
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
                  - generic [ref=f1e318]: 截至 2026-11-02T22:12:26.971845912Z
```

# Test source

```ts
  1   | import { expect, type Page } from '@playwright/test';
  2   | import type { NativeSessionDeployment } from './native-session.js';
  3   | 
  4   | type CompactionDiagnostic = {
  5   |   compactionEvents: { method: string; threadId: string | null; itemId: string | null }[];
  6   | };
  7   | 
  8   | /** Exercise native auto-compaction with owned synthetic usage, never a fabricated native item. */
  9   | export async function verifyNativeCompaction({
  10  |   page: initialPage, deployment, restart, checkpoint, diagnostics, proof
  11  | }: {
  12  |   page: Page;
  13  |   deployment: NativeSessionDeployment;
  14  |   restart(): Promise<Page>;
  15  |   checkpoint(name: string): void;
  16  |   diagnostics(): CompactionDiagnostic[];
  17  |   proof: Record<string, any>;
  18  | }) {
  19  |   let page = initialPage;
  20  |   const calls = async () => ((await deployment.compose(['logs', '--no-color', 'native-management']))
  21  |     .match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  22  |   const keys = async () => ({
  23  |     business: await deployment.sql(`select coalesce(json_agg(x order by x.ref),'[]'::json) from (
  24  |       select s.ref,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at
  25  |       from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`),
  26  |     native: await deployment.nativeSql(`select coalesce(json_agg(x order by x.token),'[]'::json) from (
  27  |       select token,expires,user_id,team_id,models from "LiteLLM_VerificationToken") x`)
  28  |   });
  29  |   const conversations = async (): Promise<{ threadId?: string }[]> => page.evaluate(async () =>
  30  |     (await (window as any).desktopApp.conversations.getConversationList()).conversations);
  31  |   await expect.poll(conversations, { timeout: 20_000 }).toHaveLength(1);
  32  |   const threadId = (await conversations())[0].threadId!;
  33  |   expect(threadId).toMatch(/^[a-f0-9-]{36}$/);
  34  |   const originalKeys = await keys();
  35  |   const baselineCalls = await calls();
  36  |   const events = () => diagnostics().flatMap(value => value.compactionEvents);
  37  |   const entries = () => page.locator('[data-slot="context-compaction-entry-unit"]');
  38  |   const send = async (text: string) => {
  39  |     await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill(text);
  40  |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  41  |   };
  42  |   const unchanged = async () => {
  43  |     expect(await keys()).toEqual(originalKeys);
  44  |     expect((await conversations()).map(value => value.threadId)).toEqual([threadId]);
  45  |     await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  46  |   };
  47  |   expect(events()).toHaveLength(0);
  48  |   await expect(entries()).toHaveCount(0);
  49  |   const id = await deployment.armNativeCompaction();
  50  |   await send('NATIVE_COMPACTION_SEED_' + id.replaceAll('-', ''));
  51  |   await expect(page.getByText('compaction-seed-ok', { exact: true })).toHaveCount(1, { timeout: 90_000 });
  52  |   proof.seedObservation = await deployment.nativeCompactionObservation(id);
  53  |   expect(proof.seedObservation).toMatchObject({ id, phase: 'SEEDED', seededReportedInputTokens: 100010 });
  54  |   expect(await calls()).toBe(baselineCalls + 1);
  55  |   await expect(entries()).toHaveCount(0);
  56  |   await unchanged();
  57  |   checkpoint('actual-native-turn-observes-owned-synthetic-usage-above-test-only-compaction-threshold');
  58  |   await send('Explicit continuation after the native usage threshold: reply with session-chain-ok.');
  59  |   await expect.poll(async () => (await deployment.nativeCompactionObservation(id))?.phase,
  60  |     { timeout: 90_000 }).toBe('CONTINUED');
  61  |   proof.compactionObservation = await deployment.nativeCompactionObservation(id);
  62  |   expect(proof.compactionObservation).toEqual({ id, phase: 'CONTINUED', seededReportedInputTokens: 100010,
  63  |     nativeCompactPromptRecognized: true, nativeSummaryReachedNextRequest: true });
  64  |   await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(2, { timeout: 30_000 });
> 65  |   await expect(entries()).toHaveCount(1);
      |                           ^ Error: expect(locator).toHaveCount(expected) failed
  66  |   await expect(entries()).toHaveText('上下文已自动压缩');
  67  |   const started = events().filter(event => event.method === 'item/started');
  68  |   const completed = events().filter(event => event.method === 'item/completed');
  69  |   expect(started).toHaveLength(1);
  70  |   expect(completed).toHaveLength(1);
  71  |   expect(started[0].threadId).toBe(threadId);
  72  |   expect(completed[0]).toMatchObject({ threadId, itemId: started[0].itemId });
  73  |   expect(started[0].itemId).not.toBeNull();
  74  |   expect(await calls()).toBe(baselineCalls + 3);
  75  |   await unchanged();
  76  |   checkpoint('actual-app-server-compaction-summary-traverses-litellm-and-original-thread-continues');
  77  |   const inspect = async (stage: string) => {
  78  |     await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(2, { timeout: 30_000 });
  79  |     await expect(page.getByText('compaction-seed-ok', { exact: true })).toHaveCount(1);
  80  |     await expect(entries()).toHaveCount(1);
  81  |     expect(await calls()).toBe(baselineCalls + 3);
  82  |     expect(events().filter(event => event.method === 'item/started')).toHaveLength(1);
  83  |     expect(events().filter(event => event.method === 'item/completed')).toHaveLength(1);
  84  |     await unchanged();
  85  |     (proof.historyReadStages ??= []).push(stage);
  86  |     checkpoint('native-compaction-history-read-without-model-or-compaction-replay-' + stage);
  87  |   };
  88  |   await page.reload();
  89  |   await inspect('renderer-reload');
  90  |   page = await restart();
  91  |   await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  92  |   await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  93  |   await inspect('cold-main-restart');
  94  |   await page.locator('[data-slot="model-selector-trigger"]').last().click();
  95  |   await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  96  |   await send('Explicit ordinary continuation after compaction and restart: reply with session-chain-ok.');
  97  |   await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(3, { timeout: 90_000 });
  98  |   await expect(entries()).toHaveCount(1);
  99  |   expect(await calls()).toBe(baselineCalls + 4);
  100 |   expect(events().filter(event => event.method === 'item/started')).toHaveLength(1);
  101 |   await unchanged();
  102 |   for (const table of ['enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
  103 |     'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'])
  104 |     expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  105 |   proof.accepted = true;
  106 |   proof.actualSyntheticModelCallIncrement = 4;
  107 |   proof.nativeCompactionCount = 1;
  108 |   proof.testOnlyAutoCompactTokenLimit = 100000;
  109 |   proof.originalSessionKeyAndBothDeadlinesPreserved = true;
  110 |   proof.originalNativeThreadPreserved = true;
  111 |   proof.legacyExecutionWrites = 0;
  112 |   proof.formalAcceptance = false;
  113 |   checkpoint('ordinary-chat-after-compaction-and-restart-keeps-original-key-and-zero-legacy-writes');
  114 | }
  115 | 
```