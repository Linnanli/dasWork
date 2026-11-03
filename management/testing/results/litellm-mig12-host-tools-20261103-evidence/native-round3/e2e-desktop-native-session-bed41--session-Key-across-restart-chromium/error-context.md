# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual native host tools read owned terminal output and retain original session Key across restart
- Location: tests/e2e/desktop-native-session.spec.ts:71:1

# Error details

```
Error: expect(received).toEqual(expected) // deep equality

- Expected  - 7
+ Received  + 7

  Object {
    "ansiControlAbsent": true,
-   "cwdMatches": true,
-   "detachedHasNoExtraFields": false,
-   "exitCode": 0,
+   "cwdMatches": false,
+   "detachedHasNoExtraFields": true,
+   "exitCode": null,
    "id": "11b7f089-9558-48fe-90d8-b2766a3908db",
-   "markerPresent": true,
+   "markerPresent": false,
    "schemaValid": true,
-   "sessionMatches": true,
-   "terminalAttached": true,
-   "terminalStatus": "exited",
+   "sessionMatches": false,
+   "terminalAttached": false,
+   "terminalStatus": null,
    "toolResultCount": 1,
  }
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
            - generic [ref=f1e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-02T22:01:15.781196592Z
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
                  - cell "2117376304601812992" [ref=f1e226]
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
                  - cell "2026-11-02T22:00:24.959203Z" [ref=f1e244]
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
                      - cell "2026-11-02T22:00:24.618894Z" [ref=f1e293]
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
                  - generic [ref=f1e318]: 截至 2026-11-02T22:01:16.042766693Z
```

# Test source

```ts
  8   |   hostApprovalRequests: number;
  9   |   hostToolEvents: { method: string; threadId: string | null; namespace: string | null; tool: string | null; success: boolean | null }[];
  10  |   hostThreadEvents: { method: string; hasDynamicTools: boolean; nativeHostToolNames: string[] }[];
  11  | };
  12  | 
  13  | /** Invoke the existing Main registry through an actual app-server dynamic tool request. */
  14  | export async function verifyNativeHostTools({
  15  |   page: initialPage, workspace: sourceWorkspace, deployment, restart, checkpoint, diagnostics, proof
  16  | }: {
  17  |   page: Page;
  18  |   workspace: string;
  19  |   deployment: NativeSessionDeployment;
  20  |   restart(): Promise<Page>;
  21  |   checkpoint(name: string): void;
  22  |   diagnostics(): Diagnostic[];
  23  |   proof: Record<string, any>;
  24  | }) {
  25  |   let page = initialPage;
  26  |   await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 30_000 });
  27  |   const workspace = await realpath(sourceWorkspace);
  28  |   expect(workspace).toMatch(/^\/[A-Za-z0-9/_.-]+\/workspace$/);
  29  |   const actionFile = join(workspace, 'host-terminal-action.txt');
  30  |   const marker = 'HOST_TOOL_VISIBLE_' + randomUUID().replaceAll('-', '');
  31  |   const calls = async () => ((await deployment.compose(['logs', '--no-color', 'native-management']))
  32  |     .match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  33  |   const keys = async () => ({
  34  |     business: await deployment.sql(`select coalesce(json_agg(x order by x.ref),'[]'::json) from (
  35  |       select s.ref,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at
  36  |       from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`),
  37  |     native: await deployment.nativeSql(`select coalesce(json_agg(x order by x.token),'[]'::json) from (
  38  |       select token,expires,user_id,team_id,models from "LiteLLM_VerificationToken") x`)
  39  |   });
  40  |   const conversations = async (): Promise<{ threadId?: string }[]> => page.evaluate(async () =>
  41  |     (await (window as any).desktopApp.conversations.getConversationList()).conversations);
  42  |   await expect.poll(conversations, { timeout: 20_000 }).toHaveLength(1);
  43  |   const threadId = (await conversations())[0].threadId!;
  44  |   expect(threadId).toMatch(/^[a-f0-9-]{36}$/);
  45  |   const originalKeys = await keys();
  46  |   const baselineCalls = await calls();
  47  |   const events = () => diagnostics().flatMap(value => value.hostToolEvents);
  48  |   const requests = () => events().filter(event => event.method === 'item/tool/call');
  49  |   const threadEvents = () => diagnostics().flatMap(value => value.hostThreadEvents);
  50  |   const approvals = () => diagnostics().reduce((sum, value) => sum + value.hostApprovalRequests, 0);
  51  |   const originalApprovals = approvals();
  52  |   expect(requests()).toHaveLength(0);
  53  |   expect(threadEvents().filter(event => event.method === 'thread/start')).toHaveLength(1);
  54  |   expect(threadEvents().find(event => event.method === 'thread/start')?.nativeHostToolNames)
  55  |     .toContain('read_thread_terminal');
  56  |   const unchanged = async () => {
  57  |     expect(await keys()).toEqual(originalKeys);
  58  |     expect((await conversations()).map(value => value.threadId)).toEqual([threadId]);
  59  |     expect(await readFile(actionFile, 'utf8')).toBe('HOST_TERMINAL_ACTION\n');
  60  |     expect(approvals()).toBe(originalApprovals);
  61  |     await expect(page.locator('[data-slot="server-request-panel"]')).toBeHidden();
  62  |   };
  63  |   const send = async (text: string) => {
  64  |     await page.locator('.aui-lexical-input[contenteditable="true"]').last().fill(text);
  65  |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  66  |   };
  67  |   // Use the same target chosen by the normal workspace UI, rather than supplying
  68  |   // a conversation identity from the sidebar list in test setup.
  69  |   const openTerminalButton = page.getByRole('button', { name: '打开底部工作区', exact: true });
  70  |   await openTerminalButton.focus();
  71  |   await openTerminalButton.press('Enter');
  72  |   const terminals = () => page.evaluate(async () =>
  73  |     (await (window as any).desktopApp.workspace.terminal.list({ version: 2 })).sessions);
  74  |   await expect.poll(async () => (await terminals()).length, { timeout: 20_000 }).toBe(1);
  75  |   const terminal = (await terminals())[0];
  76  |   const sessionId = terminal.sessionId;
  77  |   expect(sessionId).toMatch(/^[a-f0-9-]{36}$/);
  78  |   expect(terminal).toMatchObject({ sessionId, threadId, cwd: workspace, hostId: 'local', backendKind: 'local-pty' });
  79  |   proof.normalTerminalUi = { openedByWorkspaceButton: true, activation: 'keyboard',
  80  |     nativeThreadMatches: terminal.threadId === threadId,
  81  |     conversationIdentityMatchesNativeThread: terminal.conversationId === threadId,
  82  |     localBackend: terminal.backendKind === 'local-pty', cwdMatches: terminal.cwd === workspace };
  83  |   const terminalSnapshot = () => page.evaluate(async id =>
  84  |     (window as any).desktopApp.workspace.terminal.snapshot({ version: 2, sessionId: id }), sessionId);
  85  |   try {
  86  |     const command = `printf '\\033[31m${marker}\\033[0m\\n'\nprintf 'HOST_TERMINAL_ACTION\\n' >> '${actionFile}'`;
  87  |     await page.evaluate(async ({ id, command }) =>
  88  |       (window as any).desktopApp.workspace.terminal.runAction({ version: 2, sessionId: id, command }),
  89  |     { id: sessionId, command });
  90  |     await expect.poll(async () => (await terminalSnapshot()).session.status, { timeout: 20_000 }).toBe('exited');
  91  |     const snapshot = await terminalSnapshot();
  92  |     expect(snapshot.session.exitCode).toBe(0);
  93  |     expect(snapshot.output).toContain(marker);
  94  |     expect(snapshot.output).toContain('\u001b[31m');
  95  |     await unchanged();
  96  |     checkpoint('actual-owned-terminal-action-completes-once-before-model-host-tool-request');
  97  |     const id = await deployment.armNativeHostTool('attached', { workspace, sessionId, marker });
  98  |     await send('Use the existing read_thread_terminal host tool to read this task terminal.');
  99  |     await expect(page.getByText('native-host-result-ok', { exact: true })).toHaveCount(1, { timeout: 90_000 });
  100 |     await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  101 |     const selected = await deployment.nativeHostObservation(id, 'selected');
  102 |     expect(selected).toMatchObject({ id, mode: 'attached', toolName: 'daswork_app__read_thread_terminal', phase: 'ISSUED' });
  103 |     const result = await deployment.nativeHostObservation(id, 'result');
  104 |     proof.attachedCall = selected;
  105 |     proof.attachedResult = result;
  106 |     proof.originalKeysPreservedAfterAttachedRead = (JSON.stringify(await keys()) === JSON.stringify(originalKeys));
  107 |     proof.actionExecutedOnceAfterAttachedRead = (await readFile(actionFile, 'utf8')) === 'HOST_TERMINAL_ACTION\n';
> 108 |     expect(result).toEqual({ id, toolResultCount: 1, schemaValid: true, terminalAttached: true,
      |                    ^ Error: expect(received).toEqual(expected) // deep equality
  109 |       sessionMatches: true, cwdMatches: true, markerPresent: true, ansiControlAbsent: true,
  110 |       terminalStatus: 'exited', exitCode: 0, detachedHasNoExtraFields: false });
  111 |     await expect.poll(() => requests().length).toBe(1);
  112 |     expect(requests()[0]).toMatchObject({ threadId, namespace: 'daswork_app', tool: 'read_thread_terminal' });
  113 |     expect(events().some(event => event.method === 'item/completed' && event.success === true)).toBe(true);
  114 |     expect(await calls()).toBe(baselineCalls + 2);
  115 |     await unchanged();
  116 |     checkpoint('actual-native-dynamic-tool-reads-current-terminal-with-sanitized-result-and-no-approval');
  117 |     await page.reload();
  118 |     await expect(page.getByText('native-host-result-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  119 |     expect(requests()).toHaveLength(1);
  120 |     expect(await calls()).toBe(baselineCalls + 2);
  121 |     await unchanged();
  122 |     checkpoint('renderer-reload-reads-completed-host-tool-without-replay-or-terminal-action');
  123 |   } finally {
  124 |     await page.evaluate(async id =>
  125 |       (window as any).desktopApp.workspace.terminal.close({ version: 2, sessionId: id }), sessionId);
  126 |   }
  127 |   page = await restart();
  128 |   await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  129 |   await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  130 |   await expect(page.getByText('native-host-result-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  131 |   expect(requests()).toHaveLength(1);
  132 |   expect(await calls()).toBe(baselineCalls + 2);
  133 |   const terminalList = await page.evaluate(async id =>
  134 |     (window as any).desktopApp.workspace.terminal.list({ version: 2, target: { conversationId: id, threadId: id } }), threadId);
  135 |   expect(terminalList.sessions).toHaveLength(0);
  136 |   await unchanged();
  137 |   checkpoint('cold-main-restart-preserves-host-tool-history-without-replay-and-no-live-old-terminal');
  138 |   await page.locator('[data-slot="model-selector-trigger"]').last().click();
  139 |   await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  140 |   const detachedId = await deployment.armNativeHostTool('detached', { workspace, sessionId, marker });
  141 |   await send('Read the current task terminal again after restart; do not create a new terminal.');
  142 |   await expect(page.getByText('native-host-result-ok', { exact: true })).toHaveCount(2, { timeout: 90_000 });
  143 |   await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  144 |   const detached = await deployment.nativeHostObservation(detachedId, 'result');
  145 |   expect(detached).toEqual({ id: detachedId, toolResultCount: 1, schemaValid: true, terminalAttached: false,
  146 |     sessionMatches: false, cwdMatches: false, markerPresent: false, ansiControlAbsent: true,
  147 |     terminalStatus: null, exitCode: null, detachedHasNoExtraFields: true });
  148 |   expect(requests()).toHaveLength(2);
  149 |   expect(requests().every(event => event.threadId === threadId && event.namespace === 'daswork_app' && event.tool === 'read_thread_terminal')).toBe(true);
  150 |   expect(threadEvents().filter(event => event.method === 'thread/start')).toHaveLength(1);
  151 |   const resumes = threadEvents().filter(event => event.method === 'thread/resume');
  152 |   expect(resumes.length).toBeGreaterThan(0);
  153 |   expect(resumes.every(event => !event.hasDynamicTools)).toBe(true);
  154 |   expect(await calls()).toBe(baselineCalls + 4);
  155 |   await unchanged();
  156 |   proof.detachedResult = detached;
  157 |   checkpoint('resumed-thread-host-tool-reports-no-terminal-without-republishing-snapshot-or-borrowing-old-output');
  158 |   await send('Explicit ordinary continuation after native host tools: reply with session-chain-ok.');
  159 |   await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(2, { timeout: 90_000 });
  160 |   expect(await calls()).toBe(baselineCalls + 5);
  161 |   expect(requests()).toHaveLength(2);
  162 |   await unchanged();
  163 |   for (const table of ['enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
  164 |     'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'])
  165 |     expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  166 |   proof.accepted = true;
  167 |   proof.actualSyntheticModelCallIncrement = 5;
  168 |   proof.nativeHostToolRequests = 2;
  169 |   proof.terminalActionExecutionCount = 1;
  170 |   proof.noDynamicToolApproval = true;
  171 |   proof.originalSnapshotNotRepublishedOnResume = true;
  172 |   proof.originalSessionKeyAndBothDeadlinesPreserved = true;
  173 |   proof.originalNativeThreadAndWorkspacePreserved = true;
  174 |   proof.legacyExecutionWrites = 0;
  175 |   proof.formalAcceptance = false;
  176 |   checkpoint('ordinary-chat-after-host-tool-and-restart-keeps-original-key-and-zero-legacy-writes');
  177 | }
  178 | 
```