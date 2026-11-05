# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e/desktop-native-session.spec.ts >> actual Desktop Goal continuation and running-turn steer preserve the original native session Key
- Location: tests/e2e/desktop-native-session.spec.ts:96:1

# Error details

```
Error: expect(locator).toHaveAttribute(expected) failed

Locator: locator('[data-slot="reasoning-group-trigger"][aria-expanded="false"]').first()
Expected: "true"
Timeout: 15000ms
Error: element(s) not found

Call log:
  - Expect "toHaveAttribute" locator('[data-slot="reasoning-group-trigger"][aria-expanded="false"]').first() with timeout 15000ms
  - waiting for locator('[data-slot="reasoning-group-trigger"][aria-expanded="false"]').first()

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
      - button "Reply with session-chain-ok.": Reply with session-chain-ok. 2026/11/3 23:33:37
    - region "Quick chats":
      - text: Quick chats
      - button "New quick chat"
      - text: No quick chats
  - button "打开底部工作区"
  - button "打开工作区"
  - text: Reply with session-chain-ok.
  - button "切换置顶摘要"
  - text: Reply with session-chain-ok.
  - paragraph: session-chain-ok
  - text: Start this explicit synthetic turn and wait for my running-turn guidance.
  - paragraph: session-chain-ok
  - text: Use this explicitly selected queued guidance in the same active turn.
  - paragraph: session-chain-ok
  - button "已处理" [expanded]
  - separator
  - paragraph: session-chain-ok
  - paragraph: session-chain-ok
  - paragraph: session-chain-ok
  - button "复制"
  - button "滚动到底部"
  - textbox:
    - paragraph
  - text: 输入消息（@ 提及工具，/ 输入命令）
  - button "添加文件和更多"
  - button "审批类型：请求批准": 请求批准
  - combobox: 本地会话整链模型
  - button "发送消息"
  - region "Notifications alt+T"
  - status
- button "账户"
```

# Test source

```ts
  1   | import { expect, type Page } from '@playwright/test';
  2   | import type { NativeSessionDeployment } from './native-session.js';
  3   | 
  4   | type ProtocolEvent = { direction: string; method: string; threadId: string | null; turnId: string | null };
  5   | type Diagnostics = { agentDeltaCount: number; protocolEvents: ProtocolEvent[] }[];
  6   | 
  7   | /** Existing UI and whitelist APIs, with actual native Goal turns and turn/steer. */
  8   | export async function verifyNativeGoalSteer({
  9   |   page: initialPage,
  10  |   deployment,
  11  |   restart,
  12  |   checkpoint,
  13  |   diagnostics,
  14  |   proof
  15  | }: {
  16  |   page: Page;
  17  |   deployment: NativeSessionDeployment;
  18  |   restart(): Promise<Page>;
  19  |   checkpoint(name: string): void;
  20  |   diagnostics(): Diagnostics;
  21  |   proof: Record<string, any>;
  22  | }) {
  23  |   let page = initialPage;
  24  |   const calls = async () =>
  25  |     (
  26  |       (await deployment.compose(['logs', '--no-color', 'native-management'])).match(
  27  |         /DASWORK_SESSION_SYNTHETIC_CALL /g
  28  |       ) ?? []
  29  |     ).length;
  30  |   const keys = async () => ({
  31  |     business: await deployment.sql(`select coalesce(json_agg(x order by x.ref),'[]'::json) from (
  32  |       select s.ref,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at
  33  |       from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`),
  34  |     native: await deployment.nativeSql(`select coalesce(json_agg(x order by x.token),'[]'::json) from (
  35  |       select token,expires,user_id,team_id,models from "LiteLLM_VerificationToken") x`)
  36  |   });
  37  |   const conversations = async (): Promise<{ threadId?: string }[]> =>
  38  |     page.evaluate(async () => (await (window as any).desktopApp.conversations.getConversationList()).conversations);
  39  |   await expect.poll(conversations).toHaveLength(1);
  40  |   const threadId = (await conversations())[0].threadId!;
  41  |   expect(threadId).toMatch(/^[a-f0-9-]{36}$/);
  42  |   const originalKeys = await keys();
  43  |   const baselineCalls = await calls();
  44  |   const input = () => page.locator('.aui-lexical-input[contenteditable="true"]').last();
  45  |   const rows = () => page.locator('[data-slot="queued-follow-up-row"]');
  46  |   const answer = () => page.getByText('session-chain-ok', { exact: true });
  47  |   const showGoalOutputs = async () => {
  48  |     // Earlier Goal outputs share the normal completed-process accordion.
  49  |     // Inspect its contents through the same visible control used by a person.
  50  |     for (const trigger of await page.locator('[data-slot="reasoning-group-trigger"][aria-expanded="false"]').all()) {
  51  |       await expect(trigger).toBeEnabled();
  52  |       await trigger.click();
> 53  |       await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      |                             ^ Error: expect(locator).toHaveAttribute(expected) failed
  54  |     }
  55  |   };
  56  |   const events = () => diagnostics().flatMap(value => value.protocolEvents);
  57  |   const count = (method: string, direction = 'outbound') =>
  58  |     events().filter(event => event.direction === direction && event.method === method).length;
  59  |   const activeTurn = () =>
  60  |     events()
  61  |       .filter(event => event.direction === 'inbound' && event.method === 'turn/started')
  62  |       .at(-1);
  63  |   const deltas = () => diagnostics().reduce((sum, value) => sum + value.agentDeltaCount, 0);
  64  |   const goal = () =>
  65  |     page.evaluate(async id => {
  66  |       const result = await (window as any).desktopApp.conversations.getConversationGoal({ conversationId: id });
  67  |       if (result.status !== 'loaded') throw new Error('Original native Goal read unavailable: ' + result.status);
  68  |       return result.goal;
  69  |     }, threadId);
  70  |   const unchanged = async () => {
  71  |     expect(await keys()).toEqual(originalKeys);
  72  |     expect((await conversations()).map(value => value.threadId)).toEqual([threadId]);
  73  |   };
  74  |   const gates: string[] = [];
  75  |   const arm = async () => {
  76  |     const id = await deployment.armGoalStreamGate();
  77  |     gates.push(id);
  78  |     (proof.streamGates ??= []).push(id);
  79  |     return id;
  80  |   };
  81  |   const arrived = (id: string, beforeDeltas: number) =>
  82  |     Promise.all([
  83  |       expect.poll(() => deployment.goalStreamArrived(id), { timeout: 60_000 }).toBe(true),
  84  |       expect.poll(deltas, { timeout: 60_000 }).toBeGreaterThan(beforeDeltas)
  85  |     ]);
  86  |   let ownGoal = false;
  87  |   try {
  88  |     const steerGate = await arm();
  89  |     const beforeDeltas = deltas();
  90  |     const beforeStarted = count('turn/started', 'inbound');
  91  |     const beforeStart = count('turn/start');
  92  |     const beforeSteer = count('turn/steer');
  93  |     await input().fill('Start this explicit synthetic turn and wait for my running-turn guidance.');
  94  |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  95  |     await arrived(steerGate, beforeDeltas);
  96  |     await expect.poll(() => count('turn/started', 'inbound')).toBe(beforeStarted + 1);
  97  |     const originalTurn = activeTurn()!;
  98  |     expect(originalTurn.threadId).toBe(threadId);
  99  |     expect(originalTurn.turnId).toMatch(/^[a-f0-9-]{36}$/);
  100 |     const guidance = 'Use this explicitly selected queued guidance in the same active turn.';
  101 |     await input().fill(guidance);
  102 |     await page.getByRole('button', { name: '将追问加入队列', exact: true }).click();
  103 |     await expect(rows()).toHaveCount(1);
  104 |     await rows().getByRole('button', { name: '引导第 1 条排队消息', exact: true }).click();
  105 |     // Renderer insertion is optimistic; wait for the actual Main/native method before asserting it.
  106 |     await expect.poll(() => count('turn/steer'), { timeout: 20_000 }).toBe(beforeSteer + 1);
  107 |     await expect(rows()).toHaveCount(0);
  108 |     await expect(page.locator('[data-role="user"]').filter({ hasText: guidance })).toHaveCount(1);
  109 |     expect(count('turn/start')).toBe(beforeStart + 1);
  110 |     expect(count('turn/started', 'inbound')).toBe(beforeStarted + 1);
  111 |     expect(count('turn/steer')).toBe(beforeSteer + 1);
  112 |     expect(
  113 |       events()
  114 |         .filter(event => event.direction === 'outbound' && event.method === 'turn/steer')
  115 |         .at(-1)
  116 |     ).toMatchObject({ threadId, turnId: originalTurn.turnId });
  117 |     expect(await calls()).toBe(baselineCalls + 1);
  118 |     await unchanged();
  119 |     proof.steerOriginalTurnId = originalTurn.turnId;
  120 |     checkpoint('actual-ui-queued-guidance-steers-original-active-turn-without-extra-turn-or-model-call');
  121 |     await deployment.releaseGoalStreamGate(steerGate);
  122 |     await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 90_000 });
  123 |     await expect(answer()).toHaveCount(3, { timeout: 30_000 });
  124 |     expect(await calls()).toBe(baselineCalls + 2);
  125 |     expect(count('turn/started', 'inbound')).toBe(beforeStarted + 1);
  126 |     await unchanged();
  127 |     checkpoint('actual-steered-turn-completes-with-one-native-turn-and-two-provider-requests');
  128 | 
  129 |     const firstGoalGate = await arm();
  130 |     const goalDeltas = deltas();
  131 |     const goalStarts = count('turn/start');
  132 |     const goalTurns = count('turn/started', 'inbound');
  133 |     const goalSets = count('thread/goal/set');
  134 |     const users = await page.locator('[data-role="user"]').count();
  135 |     const objective = 'Keep advancing this isolated synthetic Goal until I explicitly clear it.';
  136 |     await input().fill('/goal');
  137 |     await expect(page.getByRole('listbox', { name: '命令' }).getByRole('option', { name: /目标/ })).toBeVisible();
  138 |     await page.keyboard.press('Enter');
  139 |     await input().fill(objective);
  140 |     ownGoal = true;
  141 |     await page.getByRole('button', { name: '发送消息', exact: true }).click();
  142 |     await arrived(firstGoalGate, goalDeltas);
  143 |     await expect(page.getByRole('button', { name: '清除目标', exact: true })).toBeVisible();
  144 |     await expect.poll(goal).toMatchObject({ threadId, objective, status: 'active' });
  145 |     await expect.poll(() => count('thread/goal/set'), { timeout: 20_000 }).toBe(goalSets + 1);
  146 |     expect(count('turn/start')).toBe(goalStarts);
  147 |     await expect.poll(() => count('turn/started', 'inbound')).toBe(goalTurns + 1);
  148 |     await expect(page.locator('[data-role="user"]')).toHaveCount(users);
  149 |     expect(await calls()).toBe(baselineCalls + 3);
  150 |     await unchanged();
  151 |     const firstGoalTurn = activeTurn()!.turnId;
  152 |     checkpoint('existing-thread-goal-starts-actual-native-turn-without-user-turn-or-key-replacement');
  153 |     const editedObjective = 'Continue this edited isolated synthetic Goal until I explicitly clear it.';
```