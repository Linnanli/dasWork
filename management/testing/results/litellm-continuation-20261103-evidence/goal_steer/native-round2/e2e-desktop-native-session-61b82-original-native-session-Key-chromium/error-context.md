# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop Goal continuation and running-turn steer preserve the original native session Key
- Location: tests/e2e/desktop-native-session.spec.ts:75:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 4
Received: 3

Call Log:
- Timeout 15000ms exceeded while waiting on the predicate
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
            - generic [ref=f1e204]: 当前企业：测试企业 · 网关状态：配置阶段 · 截至 2026-11-03T15:14:54.789223606Z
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
                  - cell "2117636162184916992" [ref=f1e226]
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
                  - cell "2026-11-03T15:12:59.873206Z" [ref=f1e244]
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
                      - cell "2026-11-03T15:12:59.492637Z" [ref=f1e293]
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
                  - generic [ref=f1e318]: 截至 2026-11-03T15:14:54.916774841Z
```

# Test source

```ts
  42  |   const deltas = () => diagnostics().reduce((sum, value) => sum + value.agentDeltaCount, 0);
  43  |   const goal = () => page.evaluate(async id => {
  44  |     const result = await (window as any).desktopApp.conversations.getConversationGoal({ conversationId: id });
  45  |     if (result.status !== 'loaded') throw new Error('Original native Goal read unavailable: ' + result.status);
  46  |     return result.goal;
  47  |   }, threadId);
  48  |   const unchanged = async () => {
  49  |     expect(await keys()).toEqual(originalKeys);
  50  |     expect((await conversations()).map(value => value.threadId)).toEqual([threadId]);
  51  |   };
  52  |   const gates: string[] = [];
  53  |   const arm = async () => {
  54  |     const id = await deployment.armGoalStreamGate();
  55  |     gates.push(id);
  56  |     (proof.streamGates ??= []).push(id);
  57  |     return id;
  58  |   };
  59  |   const arrived = (id: string, beforeDeltas: number) => Promise.all([
  60  |     expect.poll(() => deployment.goalStreamArrived(id), { timeout: 60_000 }).toBe(true),
  61  |     expect.poll(deltas, { timeout: 60_000 }).toBeGreaterThan(beforeDeltas)
  62  |   ]);
  63  |   let ownGoal = false;
  64  |   try {
  65  |     const steerGate = await arm();
  66  |     const beforeDeltas = deltas();
  67  |     const beforeStarted = count('turn/started', 'inbound');
  68  |     const beforeStart = count('turn/start');
  69  |     const beforeSteer = count('turn/steer');
  70  |     await input().fill('Start this explicit synthetic turn and wait for my running-turn guidance.');
  71  |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  72  |     await arrived(steerGate, beforeDeltas);
  73  |     await expect.poll(() => count('turn/started', 'inbound')).toBe(beforeStarted + 1);
  74  |     const originalTurn = activeTurn()!;
  75  |     expect(originalTurn.threadId).toBe(threadId);
  76  |     expect(originalTurn.turnId).toMatch(/^[a-f0-9-]{36}$/);
  77  |     const guidance = 'Use this explicitly selected queued guidance in the same active turn.';
  78  |     await input().fill(guidance);
  79  |     await page.getByRole('button', { name: '将追问加入队列', exact: true }).click();
  80  |     await expect(rows()).toHaveCount(1);
  81  |     await rows().getByRole('button', { name: '引导第 1 条排队消息', exact: true }).click();
  82  |     // Renderer insertion is optimistic; wait for the actual Main/native method before asserting it.
  83  |     await expect.poll(() => count('turn/steer'), { timeout: 20_000 }).toBe(beforeSteer + 1);
  84  |     await expect(rows()).toHaveCount(0);
  85  |     await expect(page.locator('[data-role="user"]').filter({ hasText: guidance })).toHaveCount(1);
  86  |     expect(count('turn/start')).toBe(beforeStart + 1);
  87  |     expect(count('turn/started', 'inbound')).toBe(beforeStarted + 1);
  88  |     expect(count('turn/steer')).toBe(beforeSteer + 1);
  89  |     expect(events().filter(event => event.direction === 'outbound' && event.method === 'turn/steer').at(-1))
  90  |       .toMatchObject({ threadId, turnId: originalTurn.turnId });
  91  |     expect(await calls()).toBe(baselineCalls + 1);
  92  |     await unchanged();
  93  |     proof.steerOriginalTurnId = originalTurn.turnId;
  94  |     checkpoint('actual-ui-queued-guidance-steers-original-active-turn-without-extra-turn-or-model-call');
  95  |     await deployment.releaseGoalStreamGate(steerGate);
  96  |     await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 90_000 });
  97  |     await expect(answer()).toHaveCount(3, { timeout: 30_000 });
  98  |     expect(await calls()).toBe(baselineCalls + 2);
  99  |     expect(count('turn/started', 'inbound')).toBe(beforeStarted + 1);
  100 |     await unchanged();
  101 |     checkpoint('actual-steered-turn-completes-with-one-native-turn-and-two-provider-requests');
  102 | 
  103 |     const firstGoalGate = await arm();
  104 |     const goalDeltas = deltas();
  105 |     const goalStarts = count('turn/start');
  106 |     const goalTurns = count('turn/started', 'inbound');
  107 |     const goalSets = count('thread/goal/set');
  108 |     const users = await page.locator('[data-role="user"]').count();
  109 |     const objective = 'Keep advancing this isolated synthetic Goal until I explicitly clear it.';
  110 |     await input().fill('/goal');
  111 |     await expect(page.getByRole('listbox', { name: '命令' }).getByRole('option', { name: /目标/ })).toBeVisible();
  112 |     await page.keyboard.press('Enter');
  113 |     await input().fill(objective);
  114 |     ownGoal = true;
  115 |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  116 |     await arrived(firstGoalGate, goalDeltas);
  117 |     await expect(page.getByRole('button', { name: '清除目标', exact: true })).toBeVisible();
  118 |     await expect.poll(goal).toMatchObject({ threadId, objective, status: 'active' });
  119 |     await expect.poll(() => count('thread/goal/set'), { timeout: 20_000 }).toBe(goalSets + 1);
  120 |     expect(count('turn/start')).toBe(goalStarts);
  121 |     await expect.poll(() => count('turn/started', 'inbound')).toBe(goalTurns + 1);
  122 |     await expect(page.locator('[data-role="user"]')).toHaveCount(users);
  123 |     expect(await calls()).toBe(baselineCalls + 3);
  124 |     await unchanged();
  125 |     const firstGoalTurn = activeTurn()!.turnId;
  126 |     checkpoint('existing-thread-goal-starts-actual-native-turn-without-user-turn-or-key-replacement');
  127 |     const editedObjective = 'Continue this edited isolated synthetic Goal until I explicitly clear it.';
  128 |     await page.getByRole('button', { name: '编辑目标', exact: true }).click();
  129 |     await page.getByRole('textbox', { name: '目标内容', exact: true }).fill(editedObjective);
  130 |     await page.getByRole('button', { name: '保存目标', exact: true }).click();
  131 |     await expect(page.getByRole('textbox', { name: '目标内容', exact: true })).toHaveCount(0);
  132 |     await expect.poll(goal).toMatchObject({ threadId, objective: editedObjective, status: 'active' });
  133 |     await expect.poll(() => count('thread/goal/set'), { timeout: 20_000 }).toBe(goalSets + 2);
  134 |     expect(count('turn/start')).toBe(goalStarts);
  135 |     await expect(page.locator('[data-role="user"]')).toHaveCount(users);
  136 |     expect(await calls()).toBe(baselineCalls + 3);
  137 |     checkpoint('actual-goal-edit-stays-on-current-owner-without-new-user-or-model-request');
  138 |     const secondGoalGate = await arm();
  139 |     const continuationDeltas = deltas();
  140 |     await deployment.releaseGoalStreamGate(firstGoalGate);
  141 |     await arrived(secondGoalGate, continuationDeltas);
> 142 |     await expect.poll(() => count('turn/started', 'inbound')).toBe(goalTurns + 2);
      |                                                               ^ Error: expect(received).toBe(expected) // Object.is equality
  143 |     const secondGoalTurn = activeTurn()!.turnId;
  144 |     expect(secondGoalTurn).not.toBe(firstGoalTurn);
  145 |     expect(count('turn/start')).toBe(goalStarts);
  146 |     expect(await calls()).toBe(baselineCalls + 4);
  147 |     await unchanged();
  148 |     proof.goalNativeTurnIds = [firstGoalTurn, secondGoalTurn];
  149 |     checkpoint('actual-goal-continues-across-two-native-turns-on-original-key-and-thread');
  150 |     const clears = count('thread/goal/clear');
  151 |     await page.getByRole('button', { name: '清除目标', exact: true }).click();
  152 |     await expect.poll(goal).toBeNull();
  153 |     await expect.poll(() => count('thread/goal/clear'), { timeout: 20_000 }).toBe(clears + 1);
  154 |     await deployment.releaseGoalStreamGate(secondGoalGate);
  155 |     await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 90_000 });
  156 |     await expect(answer()).toHaveCount(5, { timeout: 30_000 });
  157 |     await expect.poll(() => count('turn/completed', 'inbound')).toBeGreaterThanOrEqual(goalTurns + 2);
  158 |     await unchanged();
  159 |     expect(await calls()).toBe(baselineCalls + 4);
  160 |     ownGoal = false;
  161 |     checkpoint('actual-goal-clear-drains-current-turn-and-keeps-original-deadlines');
  162 |     const settledCalls = await calls();
  163 |     const inspect = async (stage: string) => {
  164 |       await expect(answer()).toHaveCount(5, { timeout: 30_000 });
  165 |       await expect(rows()).toHaveCount(0);
  166 |       await expect.poll(goal).toBeNull();
  167 |       expect(await calls()).toBe(settledCalls);
  168 |       await unchanged();
  169 |       (proof.readStages ??= []).push(stage);
  170 |       checkpoint('cleared-goal-and-steered-history-read-without-model-replay-' + stage);
  171 |     };
  172 |     await page.reload();
  173 |     await inspect('renderer-reload');
  174 |     page = await restart();
  175 |     await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  176 |     await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  177 |     await inspect('cold-main-restart');
  178 |     await page.locator('[data-slot="model-selector-trigger"]').last().click();
  179 |     await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  180 |     await input().fill('Explicit ordinary continuation after Goal clear and cold restart.');
  181 |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  182 |     await expect(answer()).toHaveCount(6, { timeout: 90_000 });
  183 |     expect(await calls()).toBe(baselineCalls + 5);
  184 |     await unchanged();
  185 |     for (const table of ['enterprise_ai_execution_instance', 'enterprise_ai_task', 'enterprise_ai_generation',
  186 |       'enterprise_ai_binding', 'enterprise_ai_binding_lease', 'enterprise_ai_native_credential'])
  187 |       expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  188 |     proof.accepted = true;
  189 |     proof.actualSyntheticModelCallIncrement = 5;
  190 |     proof.originalSessionKeyAndBothDeadlinesPreserved = true;
  191 |     proof.originalNativeThreadPreserved = true;
  192 |     proof.legacyExecutionWrites = 0;
  193 |     proof.formalAcceptance = false;
  194 |     checkpoint('ordinary-chat-after-goal-steer-and-restart-keeps-original-key-and-zero-legacy-writes');
  195 |   } finally {
  196 |     if (ownGoal) {
  197 |       const result = await Promise.allSettled([page.evaluate(async id =>
  198 |         (window as any).desktopApp.conversations.clearConversationGoal({ conversationId: id }), threadId)]);
  199 |       proof.failureCleanupGoalClear = result.map(value => value.status);
  200 |     }
  201 |     const released = await Promise.allSettled(gates.map(id => deployment.releaseGoalStreamGate(id)));
  202 |     proof.streamCleanupReleaseFailures = released.filter(value => value.status === 'rejected').length;
  203 |   }
  204 | }
  205 | 
```