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

Locator: getByText('stop-isolation-1f0ed2f4131644359e5495c9e260ba83', { exact: true })
Expected: visible
Timeout: 30000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByText('stop-isolation-1f0ed2f4131644359e5495c9e260ba83', { exact: true }) with timeout 30000ms
  - waiting for getByText('stop-isolation-1f0ed2f4131644359e5495c9e260ba83', { exact: true })

```

```yaml
- main:
  - text: C dasWork
  - button "隐藏侧栏"
  - complementary:
    - button "新对话"
    - button "插件"
    - region "Projects":
      - text: Projects
      - button "Open folder"
      - button "Select 原生会话验收": 原生会话验收
      - button "Collapse 原生会话验收" [expanded]
      - button "在 原生会话验收 中新对话"
      - button "Remove 原生会话验收"
      - button "Reply with session-chain-ok.": Reply with session-chain-ok. 2026/11/4 16:30:44
      - button "stop-isolation-selected-2afcf7f81f774385be4adeda18cfda28": stop-isolation-selected-2afcf7f81f774385be4adeda18cfda28 2026/11/4 16:30:23
    - region "Quick chats":
      - text: Quick chats
      - button "New quick chat"
      - text: No quick chats
  - button "账户"
  - button "打开底部工作区"
  - button "打开工作区"
  - text: stop-isolation-selected-2afcf7f81f774385be4adeda18cfda28
  - button "切换置顶摘要"
  - text: "stop-isolation-selected-2afcf7f81f774385be4adeda18cfda28 Explicit continuation after Stop isolation: reply with session-chain-ok."
  - paragraph: session-chain-ok
  - button "复制"
  - textbox:
    - paragraph
  - text: 输入消息（@ 提及工具，/ 输入命令）
  - button "添加文件和更多"
  - button "审批类型：请求批准": 请求批准
  - combobox: 本地会话整链模型
  - button "发送消息"
  - region "Notifications alt+T"
  - status
```

# Test source

```ts
  93  |     await page.locator('[data-slot="model-selector-trigger"]').last().click();
  94  |     await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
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
  149 |     expect(interrupts.length).toBeGreaterThanOrEqual(1);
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
> 193 |       await expect(page.getByText(marker(secondGate), { exact: true })).toBeVisible({ timeout: 30_000 });
      |                                                                         ^ Error: expect(locator).toBeVisible() failed
  194 |       await expect(page.getByText(marker(secondGate) + '-done', { exact: true })).toHaveCount(0);
  195 |       await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0);
  196 |       expect((await conversations()).map(value => value.threadId).sort()).toEqual([first, second].sort());
  197 |       expect(await calls()).toBe(baseline + 4);
  198 |       expect(await keysDigest()).toBe(originalKeys);
  199 |       (proof.readStages ??= []).push(stage);
  200 |       checkpoint('stopped-and-completed-native-history-read-with-zero-replay-' + stage);
  201 |     };
  202 |     await page.reload();
  203 |     await readHistory('renderer-reload');
  204 |     page = await restart();
  205 |     await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  206 |     await readHistory('cold-main-restart');
  207 |     await chooseModel();
  208 |     await continueOrdinary(2, baseline + 5);
  209 |     for (const table of [
  210 |       'enterprise_ai_execution_instance',
  211 |       'enterprise_ai_task',
  212 |       'enterprise_ai_generation',
  213 |       'enterprise_ai_binding',
  214 |       'enterprise_ai_binding_lease',
  215 |       'enterprise_ai_native_credential'
  216 |     ])
  217 |       expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
  218 |     Object.assign(proof, {
  219 |       accepted: true,
  220 |       originalSessionKeyAndBothDeadlinesPreserved: true,
  221 |       actualSyntheticModelCallIncrement: 5,
  222 |       legacyExecutionWrites: 0,
  223 |       formalAcceptance: false
  224 |     });
  225 |     checkpoint('explicit-stopped-thread-resume-after-cold-restart-keeps-original-key-and-zero-legacy-writes');
  226 |   } finally {
  227 |     for (const id of gates) await released(id);
  228 |   }
  229 | }
  230 | 
```