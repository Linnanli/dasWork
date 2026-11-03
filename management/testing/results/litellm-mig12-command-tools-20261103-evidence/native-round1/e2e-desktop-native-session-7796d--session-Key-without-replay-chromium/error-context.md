# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual native command approval, refusal and history retain the original session Key without replay
- Location: tests/e2e/desktop-native-session.spec.ts:67:1

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  getByText('session-chain-ok', { exact: true })
Expected: 2
Received: 1
Timeout:  90000ms

Call log:
  - Expect "toHaveCount" getByText('session-chain-ok', { exact: true }) with timeout 90000ms
  - waiting for getByText('session-chain-ok', { exact: true })
    182 × locator resolved to 1 element
        - unexpected value "1"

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
            - generic [ref=f1e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-02T21:32:50.232401514Z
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
                  - cell "2117368635164577792" [ref=f1e226]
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
                  - cell "2026-11-02T21:29:56.476787Z" [ref=f1e244]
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
                      - cell "2026-11-02T21:29:56.083262Z" [ref=f1e293]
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
                  - generic [ref=f1e318]: 截至 2026-11-02T21:32:50.368142285Z
```

# Test source

```ts
  53  |   const approvals = () => commands().filter(event => event.method === 'item/commandExecution/requestApproval').length;
  54  |   const turns = () => diagnostics().flatMap(value => value.protocolEvents).filter(event =>
  55  |     event.direction === 'inbound' && event.method === 'turn/started').length;
  56  |   const beforeApprovals = approvals();
  57  |   const beforeTurns = turns();
  58  |   const panel = () => page.locator('[data-slot="server-request-panel"]');
  59  |   const input = () => page.locator('.aui-lexical-input[contenteditable="true"]').last();
  60  |   const send = async (text: string) => {
  61  |     await input().fill(text);
  62  |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  63  |   };
  64  |   const unchanged = async () => {
  65  |     expect(await keys()).toEqual(originalKeys);
  66  |     expect((await conversations()).map(value => value.threadId)).toEqual([threadId]);
  67  |   };
  68  |   const noEffects = async () => {
  69  |     expect(await file(approved)).toBeNull();
  70  |     expect(await file(denied)).toBeNull();
  71  |     await unchanged();
  72  |   };
  73  |   const allowId = await deployment.armNativeCommandTool('allow', workspace);
  74  |   await send('Request one native command in this isolated workspace and wait for my explicit approval.');
  75  |   await expect(panel()).toContainText('是否允许执行以下命令？', { timeout: 60_000 });
  76  |   await expect.poll(() => deployment.nativeCommandObservation(allowId, 'selected')).not.toBeNull();
  77  |   const selected = await deployment.nativeCommandObservation(allowId, 'selected');
  78  |   expect(selected).toMatchObject({ id: allowId, mode: 'allow', phase: 'ISSUED' });
  79  |   expect(selected.toolName).toMatch(/(?:^|__)(?:shell_command|exec_command)$/);
  80  |   await expect.poll(approvals).toBe(beforeApprovals + 1);
  81  |   expect(turns()).toBe(beforeTurns + 1);
  82  |   expect(await calls()).toBe(baselineCalls + 1);
  83  |   await noEffects();
  84  |   proof.approvedCall = selected;
  85  |   checkpoint('actual-native-command-awaits-user-approval-without-file-effect-or-key-change');
  86  |   await page.reload();
  87  |   await expect(panel()).toContainText('是否允许执行以下命令？', { timeout: 30_000 });
  88  |   expect(approvals()).toBe(beforeApprovals + 1);
  89  |   expect(turns()).toBe(beforeTurns + 1);
  90  |   expect(await calls()).toBe(baselineCalls + 1);
  91  |   await noEffects();
  92  |   checkpoint('renderer-reload-restores-one-pending-approval-without-command-or-model-replay');
  93  |   await panel().getByRole('button', { name: '允许一次', exact: true }).click();
  94  |   await expect(page.getByText('native-command-result-ok', { exact: true })).toHaveCount(1, { timeout: 90_000 });
  95  |   await expect(panel()).toBeHidden();
  96  |   await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  97  |   expect(await file(approved)).toBe('NATIVE_TOOL_EXECUTED\n');
  98  |   expect(await file(denied)).toBeNull();
  99  |   const observed = await deployment.nativeCommandObservation(allowId, 'result');
  100 |   expect(observed).toEqual({ id: allowId, toolResultCount: 1, markerPresent: true, cwdMatches: true });
  101 |   await expect.poll(() => commands().some(event => event.method === 'item/completed' &&
  102 |     event.status === 'completed' && event.exitCode === 0)).toBe(true);
  103 |   expect(await calls()).toBe(baselineCalls + 2);
  104 |   expect(turns()).toBe(beforeTurns + 1);
  105 |   await unchanged();
  106 |   proof.approvedResult = observed;
  107 |   checkpoint('actual-approved-native-command-executes-once-and-result-reaches-litellm-continuation');
  108 | 
  109 |   const denyId = await deployment.armNativeCommandTool('deny', workspace);
  110 |   await send('Request the second isolated native command; I will refuse it and stop this turn.');
  111 |   await expect(panel()).toContainText('是否允许执行以下命令？', { timeout: 60_000 });
  112 |   await expect.poll(() => deployment.nativeCommandObservation(denyId, 'selected')).not.toBeNull();
  113 |   proof.deniedCall = await deployment.nativeCommandObservation(denyId, 'selected');
  114 |   await expect.poll(approvals).toBe(beforeApprovals + 2);
  115 |   expect(await calls()).toBe(baselineCalls + 3);
  116 |   expect(await file(denied)).toBeNull();
  117 |   await panel().getByRole('button', { name: '拒绝并停止', exact: true }).click();
  118 |   await expect(panel()).toBeHidden();
  119 |   await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  120 |   await expect.poll(() => diagnostics().flatMap(value => value.terminalEvents).at(-1)?.status,
  121 |     { timeout: 20_000 }).toBe('interrupted');
  122 |   expect(await file(approved)).toBe('NATIVE_TOOL_EXECUTED\n');
  123 |   expect(await file(denied)).toBeNull();
  124 |   expect(await deployment.nativeCommandObservation(denyId, 'result')).toBeNull();
  125 |   expect(await calls()).toBe(baselineCalls + 3);
  126 |   await unchanged();
  127 |   checkpoint('actual-native-command-refusal-stops-turn-without-execution-tool-result-or-extra-model-call');
  128 | 
  129 |   const inspect = async (stage: string) => {
  130 |     await expect(page.getByText('native-command-result-ok', { exact: true })).toHaveCount(1, { timeout: 30_000 });
  131 |     await expect(panel()).toBeHidden();
  132 |     expect(await file(approved)).toBe('NATIVE_TOOL_EXECUTED\n');
  133 |     expect(await file(denied)).toBeNull();
  134 |     expect(await calls()).toBe(baselineCalls + 3);
  135 |     const history = await page.evaluate(async id => {
  136 |       const value = await (window as any).desktopApp.conversations.openConversation({ conversationId: id });
  137 |       return { threadId: value.threadId, cwd: value.cwd };
  138 |     }, threadId);
  139 |     expect(history).toEqual({ threadId, cwd: workspace });
  140 |     await unchanged();
  141 |     (proof.readStages ??= []).push(stage);
  142 |     checkpoint('native-command-history-and-file-effects-preserved-with-zero-replay-' + stage);
  143 |   };
  144 |   await page.reload();
  145 |   await inspect('renderer-reload');
  146 |   page = await restart();
  147 |   await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  148 |   await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  149 |   await inspect('cold-main-restart');
  150 |   await page.locator('[data-slot="model-selector-trigger"]').last().click();
  151 |   await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  152 |   await send('Explicit ordinary continuation after command approval, refusal and cold restart.');
> 153 |   await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(2, { timeout: 90_000 });
      |                                                                     ^ Error: expect(locator).toHaveCount(expected) failed
  154 |   expect(await calls()).toBe(baselineCalls + 4);
  155 |   expect(await file(approved)).toBe('NATIVE_TOOL_EXECUTED\n');
  156 |   expect(await file(denied)).toBeNull();
  157 |   await unchanged();
  158 |   for (const table of ['enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
  159 |     'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'])
  160 |     expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  161 |   proof.accepted = true;
  162 |   proof.actualSyntheticModelCallIncrement = 4;
  163 |   proof.approvedExecutionCount = 1;
  164 |   proof.deniedExecutionCount = 0;
  165 |   proof.originalSessionKeyAndBothDeadlinesPreserved = true;
  166 |   proof.originalNativeThreadAndWorkspacePreserved = true;
  167 |   proof.legacyExecutionWrites = 0;
  168 |   proof.formalAcceptance = false;
  169 |   checkpoint('ordinary-chat-after-native-command-and-restart-keeps-original-key-and-zero-legacy-writes');
  170 | }
  171 | 
```