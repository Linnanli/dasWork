# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual native Stop interrupts only the selected conversation while a background turn keeps the original session Key
- Location: tests/e2e/desktop-native-session.spec.ts:103:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByText('stop-isolation-selected-79dab5c2a44148c38544d87323ac1ea2', { exact: true })
Expected: visible
Error: strict mode violation: getByText('stop-isolation-selected-79dab5c2a44148c38544d87323ac1ea2', { exact: true }) resolved to 2 elements:
    1) <span class="block w-full min-w-0 truncate">stop-isolation-selected-79dab5c2a44148c38544d8732…</span> aka getByRole('button', { name: 'stop-isolation-selected-' })
    2) <span class="min-w-0 truncate text-sm font-medium text-foreground" title="stop-isolation-selected-79dab5c2a44148c38544d87323ac1ea2">stop-isolation-selected-79dab5c2a44148c38544d8732…</span> aka getByTitle('stop-isolation-selected-')

Call log:
  - Expect "toBeVisible" getByText('stop-isolation-selected-79dab5c2a44148c38544d87323ac1ea2', { exact: true }) with timeout 30000ms
  - waiting for getByText('stop-isolation-selected-79dab5c2a44148c38544d87323ac1ea2', { exact: true })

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
            - generic [ref=f1e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-04T09:01:02.630901352Z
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
                  - cell "2117904109407281152" [ref=f1e226]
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
                  - cell "2026-11-04T08:57:43.625321Z" [ref=f1e244]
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
                      - cell "2026-11-04T08:57:43.085830Z" [ref=f1e293]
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
                  - generic [ref=f1e318]: 截至 2026-11-04T09:01:02.757148073Z
```

# Test source

```ts
  95  |   };
  96  |   await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  97  |   await expect.poll(conversations).toHaveLength(1);
  98  |   const first = (await conversations())[0].threadId!;
  99  |   expect(first).toMatch(/^[a-f0-9-]{36}$/);
  100 |   const originalKeys = await keysDigest();
  101 |   const baseline = await calls();
  102 |   const secondPrompt = 'stop-isolation-selected-' + randomUUID().replaceAll('-', '');
  103 |   const firstTitle = /^Reply with session-chain-ok\./;
  104 |   const secondTitle = new RegExp('^' + secondPrompt);
  105 |   const firstRunning = () =>
  106 |     page.locator('[data-slot="codex-sidebar"]').getByRole('button', {
  107 |       name: /^Reply with session-chain-ok\., running/
  108 |     });
  109 |   const secondRunning = () =>
  110 |     page.locator('[data-slot="codex-sidebar"]').getByRole('button', {
  111 |       name: new RegExp('^' + secondPrompt + ', running')
  112 |     });
  113 |   try {
  114 |     const firstGate = await arm();
  115 |     await send('Keep the background turn streaming until its owned synthetic gate is released.');
  116 |     await expect.poll(() => observed(firstGate, 'arrived'), { timeout: 60_000 }).toBe(true);
  117 |     await expect(page.getByText(marker(firstGate), { exact: true })).toBeVisible({ timeout: 30_000 });
  118 |     const firstTurn = startedTurn(first)!;
  119 |     expect(firstTurn).toMatch(/^[a-f0-9-]{36}$/);
  120 |     await page.locator('[data-slot="codex-sidebar"]').getByRole('button', { name: '新对话', exact: true }).click();
  121 |     await chooseModel();
  122 |     const secondGate = await arm();
  123 |     await send(secondPrompt);
  124 |     await expect.poll(() => observed(secondGate, 'arrived'), { timeout: 60_000 }).toBe(true);
  125 |     await expect(page.getByText(marker(secondGate), { exact: true })).toBeVisible({ timeout: 30_000 });
  126 |     await expect.poll(conversations).toHaveLength(2);
  127 |     const second = (await conversations()).find(value => value.threadId !== first)!.threadId!;
  128 |     expect(second).toMatch(/^[a-f0-9-]{36}$/);
  129 |     const secondTurn = startedTurn(second)!;
  130 |     expect(secondTurn).toMatch(/^[a-f0-9-]{36}$/);
  131 |     await expect(firstRunning()).toBeVisible();
  132 |     await expect(secondRunning()).toBeVisible();
  133 |     expect(terminals().filter(event => event.turnId === firstTurn || event.turnId === secondTurn)).toHaveLength(0);
  134 |     expect(await calls()).toBe(baseline + 2);
  135 |     expect(await keysDigest()).toBe(originalKeys);
  136 |     Object.assign(proof, {
  137 |       backgroundThread: first,
  138 |       backgroundTurn: firstTurn,
  139 |       selectedThread: second,
  140 |       selectedTurn: secondTurn,
  141 |       simultaneousNativeStreams: 2
  142 |     });
  143 |     checkpoint('two-actual-native-turns-stream-concurrently-on-one-original-session-key');
  144 | 
  145 |     await page.getByRole('button', { name: '停止生成', exact: true }).click();
  146 |     await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  147 |     await expect.poll(() => terminal(second, secondTurn, 'interrupted'), { timeout: 30_000 }).toBe(true);
  148 |     const interrupts = events().filter(event => event.direction === 'outbound' && event.method === 'turn/interrupt');
  149 |     expect(interrupts).toHaveLength(1);
  150 |     expect(interrupts.every(event => event.threadId === second && event.turnId === secondTurn)).toBe(true);
  151 |     // Cold history/list is not the authority for another live connection's activity.
  152 |     await expect(firstRunning()).toBeVisible();
  153 |     await expect(secondRunning()).toHaveCount(0);
  154 |     expect(terminals().filter(event => event.turnId === firstTurn)).toHaveLength(0);
  155 |     expect(await calls()).toBe(baseline + 2);
  156 |     expect(await keysDigest()).toBe(originalKeys);
  157 |     proof.nativeInterrupts = interrupts;
  158 |     checkpoint('normal-ui-stop-interrupts-only-selected-native-turn-and-keeps-background-running');
  159 | 
  160 |     await released(firstGate);
  161 |     await select(firstTitle);
  162 |     await expect(page.getByText(marker(firstGate) + '-done', { exact: true })).toBeVisible({ timeout: 45_000 });
  163 |     await expect.poll(() => terminal(first, firstTurn, 'completed')).toBe(true);
  164 |     await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  165 |     // Release the synthetic server after cancellation; this does not assert upstream work was aborted.
  166 |     await released(secondGate);
  167 |     await expect.poll(() => observed(secondGate, 'released'), { timeout: 20_000 }).toBe(true);
  168 |     await select(secondTitle);
  169 |     await expect(page.getByText(marker(secondGate), { exact: true })).toBeVisible();
  170 |     await expect(page.getByText(marker(secondGate) + '-done', { exact: true })).toHaveCount(0);
  171 |     expect(await calls()).toBe(baseline + 2);
  172 |     expect(await keysDigest()).toBe(originalKeys);
  173 |     checkpoint('background-native-turn-completes-after-other-conversation-stop-without-key-revocation');
  174 | 
  175 |     const continueOrdinary = async (expectedAnswers: number, expectedCalls: number) => {
  176 |       await send('Explicit continuation after Stop isolation: reply with session-chain-ok.');
  177 |       await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(expectedAnswers, {
  178 |         timeout: 90_000
  179 |       });
  180 |       await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  181 |       expect(await calls()).toBe(expectedCalls);
  182 |       expect(await keysDigest()).toBe(originalKeys);
  183 |     };
  184 |     await continueOrdinary(1, baseline + 3);
  185 |     await select(firstTitle);
  186 |     await continueOrdinary(2, baseline + 4);
  187 |     checkpoint('both-original-native-threads-accept-explicit-continuation-after-selected-stop');
  188 | 
  189 |     const readHistory = async (stage: string) => {
  190 |       await select(firstTitle);
  191 |       await expect(page.getByText(marker(firstGate) + '-done', { exact: true })).toBeVisible({ timeout: 30_000 });
  192 |       await select(secondTitle);
  193 |       // The native interrupted turn persists its user input, but an unfinished output
  194 |       // item's streaming delta is not committed to native history (real session probe 9).
> 195 |       await expect(page.getByText(secondPrompt, { exact: true })).toBeVisible({ timeout: 30_000 });
      |                                                                   ^ Error: expect(locator).toBeVisible() failed
  196 |       await expect(page.getByText('session-chain-ok', { exact: true })).toHaveCount(1);
  197 |       await expect(page.getByText(marker(secondGate) + '-done', { exact: true })).toHaveCount(0);
  198 |       await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  199 |       expect((await conversations()).map(value => value.threadId).sort()).toEqual([first, second].sort());
  200 |       expect(await calls()).toBe(baseline + 4);
  201 |       expect(await keysDigest()).toBe(originalKeys);
  202 |       (proof.readStages ??= []).push(stage);
  203 |       checkpoint('stopped-and-completed-native-history-read-with-zero-replay-' + stage);
  204 |     };
  205 |     await page.reload();
  206 |     await readHistory('renderer-reload');
  207 |     page = await restart();
  208 |     await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  209 |     await readHistory('cold-main-restart');
  210 |     await chooseModel();
  211 |     await continueOrdinary(2, baseline + 5);
  212 |     for (const table of [
  213 |       'enterprise_ai_execution_instance',
  214 |       'enterprise_ai_task',
  215 |       'enterprise_ai_generation',
  216 |       'enterprise_ai_binding',
  217 |       'enterprise_ai_binding_lease',
  218 |       'enterprise_ai_native_credential'
  219 |     ])
  220 |       expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  221 |     Object.assign(proof, {
  222 |       accepted: true,
  223 |       originalSessionKeyAndBothDeadlinesPreserved: true,
  224 |       actualSyntheticModelCallIncrement: 5,
  225 |       legacyExecutionWrites: 0,
  226 |       formalAcceptance: false
  227 |     });
  228 |     checkpoint('explicit-stopped-thread-resume-after-cold-restart-keeps-original-key-and-zero-legacy-writes');
  229 |   } finally {
  230 |     for (const id of gates) await released(id);
  231 |   }
  232 | }
  233 | 
```