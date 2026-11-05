import { expect, type Page } from '@playwright/test';
import type { NativeSessionDeployment } from './native-session.js';

type ProtocolEvent = { direction: string; method: string; threadId: string | null; turnId: string | null };
type Diagnostics = { agentDeltaCount: number; protocolEvents: ProtocolEvent[] }[];

/** Existing UI and whitelist APIs, with actual native Goal turns and turn/steer. */
export async function verifyNativeGoalSteer({
  page: initialPage,
  deployment,
  restart,
  checkpoint,
  diagnostics,
  proof
}: {
  page: Page;
  deployment: NativeSessionDeployment;
  restart(): Promise<Page>;
  checkpoint(name: string): void;
  diagnostics(): Diagnostics;
  proof: Record<string, any>;
}) {
  let page = initialPage;
  const calls = async () =>
    (
      (await deployment.compose(['logs', '--no-color', 'native-management'])).match(
        /DASWORK_SESSION_SYNTHETIC_CALL /g
      ) ?? []
    ).length;
  const keys = async () => ({
    business: await deployment.sql(`select coalesce(json_agg(x order by x.ref),'[]'::json) from (
      select s.ref,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at
      from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`),
    native: await deployment.nativeSql(`select coalesce(json_agg(x order by x.token),'[]'::json) from (
      select token,expires,user_id,team_id,models from "LiteLLM_VerificationToken") x`)
  });
  const conversations = async (): Promise<{ threadId?: string }[]> =>
    page.evaluate(async () => (await (window as any).desktopApp.conversations.getConversationList()).conversations);
  await expect.poll(conversations).toHaveLength(1);
  const threadId = (await conversations())[0].threadId!;
  expect(threadId).toMatch(/^[a-f0-9-]{36}$/);
  const originalKeys = await keys();
  const baselineCalls = await calls();
  const input = () => page.locator('.aui-lexical-input[contenteditable="true"]').last();
  const rows = () => page.locator('[data-slot="queued-follow-up-row"]');
  const answer = () => page.getByText('session-chain-ok', { exact: true });
  const showGoalOutputs = async (expectedAnswers: number) => {
    // Earlier Goal outputs share the normal completed-process accordion.
    // History is asynchronous after reload: wait for the exact contents while
    // opening any completed-process controls that arrive during hydration.
    await expect
      .poll(
        async () => {
          for (const trigger of await page.locator('[data-slot="reasoning-group-trigger"]').all()) {
            await expect(trigger).toBeEnabled();
            if ((await trigger.getAttribute('aria-expanded')) === 'false') await trigger.click();
            await expect(trigger).toHaveAttribute('aria-expanded', 'true');
          }
          return answer().count();
        },
        { timeout: 30_000, message: 'All original Goal outputs remain available through normal history controls' }
      )
      .toBe(expectedAnswers);
  };
  const events = () => diagnostics().flatMap(value => value.protocolEvents);
  const count = (method: string, direction = 'outbound') =>
    events().filter(event => event.direction === direction && event.method === method).length;
  const activeTurn = () =>
    events()
      .filter(event => event.direction === 'inbound' && event.method === 'turn/started')
      .at(-1);
  const deltas = () => diagnostics().reduce((sum, value) => sum + value.agentDeltaCount, 0);
  const goal = () =>
    page.evaluate(async id => {
      const result = await (window as any).desktopApp.conversations.getConversationGoal({ conversationId: id });
      if (result.status !== 'loaded') throw new Error('Original native Goal read unavailable: ' + result.status);
      return result.goal;
    }, threadId);
  const unchanged = async () => {
    expect(await keys()).toEqual(originalKeys);
    expect((await conversations()).map(value => value.threadId)).toEqual([threadId]);
  };
  const gates: string[] = [];
  const arm = async () => {
    const id = await deployment.armGoalStreamGate();
    gates.push(id);
    (proof.streamGates ??= []).push(id);
    return id;
  };
  const arrived = (id: string, beforeDeltas: number) =>
    Promise.all([
      expect.poll(() => deployment.goalStreamArrived(id), { timeout: 60_000 }).toBe(true),
      expect.poll(deltas, { timeout: 60_000 }).toBeGreaterThan(beforeDeltas)
    ]);
  let ownGoal = false;
  try {
    const steerGate = await arm();
    const beforeDeltas = deltas();
    const beforeStarted = count('turn/started', 'inbound');
    const beforeStart = count('turn/start');
    const beforeSteer = count('turn/steer');
    await input().fill('Start this explicit synthetic turn and wait for my running-turn guidance.');
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
    await arrived(steerGate, beforeDeltas);
    await expect.poll(() => count('turn/started', 'inbound')).toBe(beforeStarted + 1);
    const originalTurn = activeTurn()!;
    expect(originalTurn.threadId).toBe(threadId);
    expect(originalTurn.turnId).toMatch(/^[a-f0-9-]{36}$/);
    const guidance = 'Use this explicitly selected queued guidance in the same active turn.';
    await input().fill(guidance);
    await page.getByRole('button', { name: '将追问加入队列', exact: true }).click();
    await expect(rows()).toHaveCount(1);
    await rows().getByRole('button', { name: '引导第 1 条排队消息', exact: true }).click();
    // Renderer insertion is optimistic; wait for the actual Main/native method before asserting it.
    await expect.poll(() => count('turn/steer'), { timeout: 20_000 }).toBe(beforeSteer + 1);
    await expect(rows()).toHaveCount(0);
    await expect(page.locator('[data-role="user"]').filter({ hasText: guidance })).toHaveCount(1);
    expect(count('turn/start')).toBe(beforeStart + 1);
    expect(count('turn/started', 'inbound')).toBe(beforeStarted + 1);
    expect(count('turn/steer')).toBe(beforeSteer + 1);
    expect(
      events()
        .filter(event => event.direction === 'outbound' && event.method === 'turn/steer')
        .at(-1)
    ).toMatchObject({ threadId, turnId: originalTurn.turnId });
    expect(await calls()).toBe(baselineCalls + 1);
    await unchanged();
    proof.steerOriginalTurnId = originalTurn.turnId;
    checkpoint('actual-ui-queued-guidance-steers-original-active-turn-without-extra-turn-or-model-call');
    await deployment.releaseGoalStreamGate(steerGate);
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 90_000 });
    await expect(answer()).toHaveCount(3, { timeout: 30_000 });
    expect(await calls()).toBe(baselineCalls + 2);
    expect(count('turn/started', 'inbound')).toBe(beforeStarted + 1);
    await unchanged();
    checkpoint('actual-steered-turn-completes-with-one-native-turn-and-two-provider-requests');

    const firstGoalGate = await arm();
    const goalDeltas = deltas();
    const goalStarts = count('turn/start');
    const goalTurns = count('turn/started', 'inbound');
    const goalSets = count('thread/goal/set');
    const users = await page.locator('[data-role="user"]').count();
    const objective = 'Keep advancing this isolated synthetic Goal until I explicitly clear it.';
    await input().fill('/goal');
    await expect(page.getByRole('listbox', { name: '命令' }).getByRole('option', { name: /目标/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await input().fill(objective);
    ownGoal = true;
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
    await arrived(firstGoalGate, goalDeltas);
    await expect(page.getByRole('button', { name: '清除目标', exact: true })).toBeVisible();
    await expect.poll(goal).toMatchObject({ threadId, objective, status: 'active' });
    await expect.poll(() => count('thread/goal/set'), { timeout: 20_000 }).toBe(goalSets + 1);
    expect(count('turn/start')).toBe(goalStarts);
    await expect.poll(() => count('turn/started', 'inbound')).toBe(goalTurns + 1);
    await expect(page.locator('[data-role="user"]')).toHaveCount(users);
    expect(await calls()).toBe(baselineCalls + 3);
    await unchanged();
    const firstGoalTurn = activeTurn()!.turnId;
    checkpoint('existing-thread-goal-starts-actual-native-turn-without-user-turn-or-key-replacement');
    const editedObjective = 'Continue this edited isolated synthetic Goal until I explicitly clear it.';
    await page.getByRole('button', { name: '编辑目标', exact: true }).click();
    await page.getByRole('textbox', { name: '目标内容', exact: true }).fill(editedObjective);
    await page.getByRole('button', { name: '保存目标', exact: true }).click();
    await expect(page.getByRole('textbox', { name: '目标内容', exact: true })).toHaveCount(0);
    await expect.poll(goal).toMatchObject({ threadId, objective: editedObjective, status: 'active' });
    await expect.poll(() => count('thread/goal/set'), { timeout: 20_000 }).toBe(goalSets + 2);
    expect(count('turn/start')).toBe(goalStarts);
    await expect(page.locator('[data-role="user"]')).toHaveCount(users);
    expect(await calls()).toBe(baselineCalls + 3);
    checkpoint('actual-goal-edit-stays-on-current-owner-without-new-user-or-model-request');
    // Editing an active Goal injects steering into its current native turn. Drain that
    // extra request before observing the subsequent automatic idle continuation.
    const editedGoalGate = await arm();
    const continuationDeltas = deltas();
    await deployment.releaseGoalStreamGate(firstGoalGate);
    await arrived(editedGoalGate, continuationDeltas);
    expect(count('turn/started', 'inbound')).toBe(goalTurns + 1);
    expect(activeTurn()!.turnId).toBe(firstGoalTurn);
    expect(count('turn/start')).toBe(goalStarts);
    expect(await calls()).toBe(baselineCalls + 4);
    await unchanged();
    checkpoint('goal-edit-steering-finishes-in-current-native-turn-before-idle-continuation');
    const secondGoalGate = await arm();
    const secondGoalDeltas = deltas();
    await deployment.releaseGoalStreamGate(editedGoalGate);
    await arrived(secondGoalGate, secondGoalDeltas);
    await expect.poll(() => count('turn/started', 'inbound')).toBe(goalTurns + 2);
    const secondGoalTurn = activeTurn()!.turnId;
    expect(secondGoalTurn).not.toBe(firstGoalTurn);
    expect(count('turn/start')).toBe(goalStarts);
    expect(await calls()).toBe(baselineCalls + 5);
    await unchanged();
    proof.goalNativeTurnIds = [firstGoalTurn, secondGoalTurn];
    checkpoint('actual-goal-continues-across-two-native-turns-on-original-key-and-thread');
    const clears = count('thread/goal/clear');
    await page.getByRole('button', { name: '清除目标', exact: true }).click();
    await expect.poll(goal).toBeNull();
    await expect.poll(() => count('thread/goal/clear'), { timeout: 20_000 }).toBe(clears + 1);
    await deployment.releaseGoalStreamGate(secondGoalGate);
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 90_000 });
    await showGoalOutputs(6);
    await expect(answer()).toHaveCount(6, { timeout: 30_000 });
    await expect.poll(() => count('turn/completed', 'inbound')).toBeGreaterThanOrEqual(goalTurns + 2);
    await unchanged();
    expect(await calls()).toBe(baselineCalls + 5);
    ownGoal = false;
    checkpoint('actual-goal-clear-drains-current-turn-and-keeps-original-deadlines');
    const settledCalls = await calls();
    const inspect = async (stage: string) => {
      await showGoalOutputs(6);
      await expect(answer()).toHaveCount(6, { timeout: 30_000 });
      await expect(rows()).toHaveCount(0);
      await expect.poll(goal).toBeNull();
      expect(await calls()).toBe(settledCalls);
      await unchanged();
      (proof.readStages ??= []).push(stage);
      checkpoint('cleared-goal-and-steered-history-read-without-model-replay-' + stage);
    };
    await page.reload();
    await inspect('renderer-reload');
    page = await restart();
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
    await inspect('cold-main-restart');
    await page.locator('[data-slot="model-selector-trigger"]').last().click();
    await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
    await input().fill('Explicit ordinary continuation after Goal clear and cold restart.');
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 90_000 });
    await showGoalOutputs(7);
    await expect(answer()).toHaveCount(7, { timeout: 90_000 });
    expect(await calls()).toBe(baselineCalls + 6);
    await unchanged();
    for (const table of [
      'enterprise_ai_execution_instance',
      'enterprise_ai_task',
      'enterprise_ai_generation',
      'enterprise_ai_binding',
      'enterprise_ai_binding_lease',
      'enterprise_ai_native_credential'
    ])
      expect(await deployment.sql('select count(*) from ' + table), table).toBe('0');
    proof.accepted = true;
    proof.actualSyntheticModelCallIncrement = 6;
    proof.originalSessionKeyAndBothDeadlinesPreserved = true;
    proof.originalNativeThreadPreserved = true;
    proof.legacyExecutionWrites = 0;
    proof.formalAcceptance = false;
    checkpoint('ordinary-chat-after-goal-steer-and-restart-keeps-original-key-and-zero-legacy-writes');
  } finally {
    if (ownGoal) {
      const result = await Promise.allSettled([
        page.evaluate(
          async id => (window as any).desktopApp.conversations.clearConversationGoal({ conversationId: id }),
          threadId
        )
      ]);
      proof.failureCleanupGoalClear = result.map(value => value.status);
    }
    const released = await Promise.allSettled(gates.map(id => deployment.releaseGoalStreamGate(id)));
    proof.streamCleanupReleaseFailures = released.filter(value => value.status === 'rejected').length;
  }
}
