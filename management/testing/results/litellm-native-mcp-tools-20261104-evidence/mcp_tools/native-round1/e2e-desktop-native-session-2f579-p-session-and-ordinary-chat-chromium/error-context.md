# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual manual MCP tools and optional outage keep the original Desktop session and ordinary chat
- Location: tests/e2e/desktop-native-session.spec.ts:99:1

# Error details

```
Error: page.evaluate: Error: Error invoking remote method 'codex:plugin-center:upsert-mcp-server': Error: 插件中心操作失败，请刷新后重试。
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
            - generic [ref=f1e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-03T23:45:50.388889651Z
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
                  - cell "2117764984844652544" [ref=f1e226]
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
                  - cell "2026-11-03T23:44:53.759578Z" [ref=f1e244]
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
                      - cell "2026-11-03T23:44:53.207279Z" [ref=f1e293]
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
                  - generic [ref=f1e318]: 截至 2026-11-03T23:45:50.476608874Z
```

# Test source

```ts
  1   | import { expect, type Page } from '@playwright/test';
  2   | import { randomUUID } from 'node:crypto';
  3   | import { execFile } from 'node:child_process';
  4   | import { readFile, writeFile } from 'node:fs/promises';
  5   | import { join } from 'node:path';
  6   | import { fileURLToPath } from 'node:url';
  7   | import { promisify } from 'node:util';
  8   | import type { NativeSessionDeployment } from './native-session.js';
  9   | 
  10  | type Diagnostic = { mcpToolEvents: { method: string; server: string | null; tool: string | null; status: string | null }[] };
  11  | type McpEvent = { pid: number; kind: string; tool?: string; marker?: string };
  12  | async function events(root: string): Promise<McpEvent[]> {
  13  |   return readFile(join(root, 'mcp-events.jsonl'), 'utf8').then(raw => raw.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)))
  14  |     .catch(error => { if (error.code === 'ENOENT') return []; throw error; });
  15  | }
  16  | 
  17  | /** Configure only this isolated account through the actual Main/preload MCP management API. */
  18  | export async function prepareNativeMcpTools(page: Page, root: string) {
  19  |   await writeFile(join(root, 'mcp-owned-mode'), '1\n', { mode: 0o600 });
> 20  |   const result = await page.evaluate(async input => (window as any).desktopApp.plugins.upsertMcpServer({
      |                             ^ Error: page.evaluate: Error: Error invoking remote method 'codex:plugin-center:upsert-mcp-server': Error: 插件中心操作失败，请刷新后重试。
  21  |     version: 1, cwd: input.cwd, serverId: 'owned_mcp', displayName: '本机 MCP 联验',
  22  |     server: { transport: 'stdio', command: input.command, args: input.args }
  23  |   }), { cwd: join(root, 'workspace'), command: process.execPath,
  24  |     args: [fileURLToPath(new URL('./native-mcp-stdio.mjs', import.meta.url)), root] });
  25  |   expect(result.status).toBe('applied');
  26  |   return { configuredThroughPreloadAndMain: true, serverId: 'owned_mcp', configMutationStatus: result.status };
  27  | }
  28  | 
  29  | export async function verifyNativeMcpTools({ page: initialPage, root, deployment, restart, checkpoint, diagnostics, proof }: {
  30  |   page: Page; root: string; deployment: NativeSessionDeployment; restart(): Promise<Page>;
  31  |   checkpoint(name: string): void; diagnostics(): Diagnostic[]; proof: Record<string, any>;
  32  | }) {
  33  |   let page = initialPage;
  34  |   const calls = async () => ((await deployment.compose(['logs', '--no-color', 'native-management']))
  35  |     .match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  36  |   const keys = async () => ({
  37  |     business: await deployment.sql(`select coalesce(json_agg(x order by x.ref),'[]'::json) from (
  38  |       select s.ref,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at
  39  |       from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`),
  40  |     native: await deployment.nativeSql(`select coalesce(json_agg(x order by x.token),'[]'::json) from (
  41  |       select token,expires,user_id,team_id,models from "LiteLLM_VerificationToken") x`)
  42  |   });
  43  |   const conversations = async (): Promise<{ threadId?: string }[]> => page.evaluate(async () =>
  44  |     (await (window as any).desktopApp.conversations.getConversationList()).conversations);
  45  |   await expect.poll(conversations).toHaveLength(1);
  46  |   const originalThread = (await conversations())[0].threadId!;
  47  |   const originalKeys = await keys();
  48  |   const baseline = await calls();
  49  |   const executions = async () => (await events(root)).filter(event => event.kind === 'CALLED');
  50  |   await expect.poll(async () => (await events(root)).some(event => event.kind === 'LISTED')).toBe(true);
  51  |   const unchanged = async () => {
  52  |     expect(await keys()).toEqual(originalKeys);
  53  |     expect((await conversations()).map(value => value.threadId)).toEqual([originalThread]);
  54  |   };
  55  |   const send = async (text: string) => {
  56  |     await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill(text);
  57  |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  58  |   };
  59  |   const arm = async (mode: 'echo' | 'error') => {
  60  |     const id = randomUUID(), marker = randomUUID().replaceAll('-', '');
  61  |     const faults = join((deployment.env as NodeJS.ProcessEnv).TEST_NATIVE_TLS_ROOT!, 'session-faults');
  62  |     await writeFile(join(faults, 'native-mcp-arm.json'), JSON.stringify({ id, mode, marker }), { mode: 0o600 });
  63  |     return { id, marker, result: async () => readFile(join(faults, id + '.native-mcp-result.json'), 'utf8')
  64  |       .then(raw => JSON.parse(raw)).catch(error => { if (error.code === 'ENOENT') return null; throw error; }) };
  65  |   };
  66  |   const echo = await arm('echo');
  67  |   await send('Use the registered read-only MCP echo tool once.');
  68  |   await expect(page.getByText('native-mcp-echo-result-ok', { exact: true })).toHaveCount(1, { timeout: 90_000 });
  69  |   expect(await echo.result()).toMatchObject({ id: echo.id, mode: 'echo', toolResultCount: 1, expectedMarkerSeen: true });
  70  |   expect(await executions()).toMatchObject([{ tool: 'echo_marker', marker: echo.marker }]);
  71  |   expect(await calls()).toBe(baseline + 2);
  72  |   await unchanged();
  73  |   checkpoint('actual-manual-mcp-main-config-and-read-only-stdio-tool-complete-on-original-key');
  74  | 
  75  |   await page.reload();
  76  |   await expect(page.getByText('native-mcp-echo-result-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  77  |   expect(await executions()).toHaveLength(1);
  78  |   expect(await calls()).toBe(baseline + 2);
  79  |   await unchanged();
  80  |   checkpoint('renderer-reload-keeps-mcp-result-with-zero-tool-or-inference-replay');
  81  |   page = await restart();
  82  |   await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  83  |   await expect(page.getByText('native-mcp-echo-result-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  84  |   expect(await executions()).toHaveLength(1);
  85  |   expect(await calls()).toBe(baseline + 2);
  86  |   await unchanged();
  87  |   checkpoint('cold-main-mcp-history-read-retains-thread-and-key-with-zero-replay');
  88  | 
  89  |   const failure = await arm('error');
  90  |   await send('Call the read-only MCP controlled-error tool once and report the observed error.');
  91  |   await expect(page.getByText('native-mcp-error-result-ok', { exact: true })).toHaveCount(1, { timeout: 90_000 });
  92  |   expect(await failure.result()).toMatchObject({ id: failure.id, mode: 'error', toolResultCount: 1, expectedMarkerSeen: true });
  93  |   expect(await executions()).toMatchObject([{ tool: 'echo_marker', marker: echo.marker }, { tool: 'fail_marker', marker: failure.marker }]);
  94  |   expect(await calls()).toBe(baseline + 4);
  95  |   const completed = diagnostics().flatMap(value => value.mcpToolEvents).filter(event => event.method === 'item/completed');
  96  |   expect(completed.filter(event => event.server === 'owned_mcp' && event.tool === 'echo_marker')).toHaveLength(1);
  97  |   expect(completed.filter(event => event.server === 'owned_mcp' && event.tool === 'fail_marker')).toHaveLength(1);
  98  |   await unchanged();
  99  |   checkpoint('actual-mcp-controlled-tool-error-is-returned-through-native-continuation-without-key-change');
  100 | 
  101 |   await writeFile(join(root, 'mcp-unavailable'), '1\n', { mode: 0o600 });
  102 |   const pids = [...new Set((await events(root)).map(event => event.pid))];
  103 |   for (const pid of pids) {
  104 |     const command = await promisify(execFile)('ps', ['-p', String(pid), '-o', 'command='])
  105 |       .then(result => result.stdout).catch(error => { if (error.code === 1) return ''; throw error; });
  106 |     if (!command) continue;
  107 |     expect(command).toContain(fileURLToPath(new URL('./native-mcp-stdio.mjs', import.meta.url)));
  108 |     expect(command).toContain(root);
  109 |     try { process.kill(pid, 'SIGTERM'); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error; }
  110 |   }
  111 |   await send('Explicit ordinary continuation while the optional MCP server is unavailable: reply with session-chain-ok.');
  112 |   await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(2, { timeout: 90_000 });
  113 |   expect(await executions()).toHaveLength(2);
  114 |   expect(await calls()).toBe(baseline + 5);
  115 |   await unchanged();
  116 |   checkpoint('unavailable-optional-mcp-keeps-original-thread-ordinary-chat-available');
  117 |   await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
  118 |   await send('New ordinary conversation with the optional MCP server unavailable: reply with session-chain-ok.');
  119 |   await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1, { timeout: 90_000 });
  120 |   await expect.poll(conversations).toHaveLength(2);
```