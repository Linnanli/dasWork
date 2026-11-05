import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { NativeSessionDeployment } from './native-session.js';
import { expect } from './enterprise.js';
import { NativeMultiDeployment } from './native-multi-deployment.js';

type NativeApi = (method: string, path: string, body?: object, expected?: number) => Promise<any>;

/** Real Renderer/Main/app-server calls through both nodes. No direct model HTTP client or synthetic counters. */
export async function verifyNativeMultiCache({
  page,
  deployment: base,
  native,
  departmentId,
  checkpoint,
  proof
}: {
  page: Page;
  deployment: NativeSessionDeployment;
  native: NativeApi;
  departmentId: string;
  checkpoint(name: string): void;
  proof: Record<string, any>;
}) {
  if (!(base instanceof NativeMultiDeployment)) throw new Error('Owned multi-Native deployment required');
  const deployment = base;
  expect(departmentId).toMatch(/^[1-9][0-9]*$/);
  proof.scope =
    'Two real Native processes/shared native PG and coordination Redis; same Main/thread/original session Key';
  proof.formalAcceptance = false;
  proof.paidSupplierCalls = 0;
  proof.instantFleetPropagationClaimed = false;
  try {
    const calls = async () =>
      (
        (await deployment.compose(['logs', '--no-color', 'native-management', 'native-peer'])).match(
          /DASWORK_SESSION_SYNTHETIC_CALL /g
        ) ?? []
      ).length;
    const keys = () =>
      deployment.sql(`select json_agg(x order by x.ref)::text from
    (select s.ref,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at
    from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`);
    const nativeKeys = () =>
      deployment.nativeSql(`select json_agg(x order by x.token)::text from
    (select token,expires,user_id,organization_id,team_id,models,blocked,metadata from "LiteLLM_VerificationToken") x`);
    const conversations = async () =>
      page.evaluate(async () =>
        (await (window as any).desktopApp.conversations.getConversationList()).conversations.map((row: any) => ({
          threadId: row.threadId
        }))
      );
    proof.originalJavaKeys = await keys();
    proof.originalNativeKeys = await nativeKeys();
    proof.originalConversations = await conversations();
    expect(proof.originalConversations).toHaveLength(1);
    proof.topologyBefore = await deployment.topology();
    expect(proof.topologyBefore['native-management'].id).not.toBe(proof.topologyBefore['native-peer'].id);
    expect(proof.topologyBefore['native-management'].image).toBe(proof.topologyBefore['native-peer'].image);
    for (const node of ['primary', 'peer'] as const) {
      await expect
        .poll(async () => (await deployment.cacheState(node)).modelCount, { timeout: 90_000 })
        .toBeGreaterThan(0);
      const state = await deployment.cacheState(node);
      expect(state).toMatchObject({
        coordinationRedisAttached: true,
        authRedisAttached: true,
        spendRedisAttached: true
      });
    }
    proof.cacheBefore = { primary: await deployment.cacheState('primary'), peer: await deployment.cacheState('peer') };
    checkpoint('two-native-processes-attach-shared-coordination-and-auth-redis');

    const send = async (node: 'primary' | 'peer', success: boolean, phase: string) => {
      const before = await calls(),
        answerCount = await page.getByText('session-chain-ok', { exact: true }).count();
      const id = await deployment.route(node);
      await page
        .locator('.aui-lexical-input[contenteditable="true"]')
        .last()
        .fill(phase + '，只返回本地固定文本');
      await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
      await page.getByRole('button', { name: '发送消息', exact: true }).click();
      let events: Record<string, any>[] = [];
      await expect
        .poll(
          async () => {
            events = (await deployment.events('gateway')).filter(event => event.id === id);
            return events.length === 1 && events[0].completed === true;
          },
          { timeout: 90_000 }
        )
        .toBe(true);
      expect(events).toHaveLength(1);
      expect(events[0].node).toBe(node);
      if (success) {
        expect(events[0].status).toBe(200);
        await expect
          .poll(() => page.getByText('session-chain-ok', { exact: true }).count(), { timeout: 30_000 })
          .toBe(answerCount + 1);
        expect(await calls()).toBe(before + 1);
      } else {
        expect(events[0].status).toBeGreaterThanOrEqual(400);
        expect(events[0].budgetMarker).toBe(true);
        expect(await calls()).toBe(before);
      }
      await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 30_000 });
      await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
      (proof.requests ??= []).push({ phase, ...events[0], upstreamDelta: (await calls()) - before });
      expect(await keys()).toBe(proof.originalJavaKeys);
      expect(await nativeKeys()).toBe(proof.originalNativeKeys);
      expect(await conversations()).toEqual(proof.originalConversations);
    };
    await send('peer', true, '预热第二个真实原生节点');
    await send('primary', true, '复用第一个真实节点原缓存');
    for (const node of ['primary', 'peer'] as const) {
      const events = await deployment.events(node);
      expect(events.some(event => event.status === 200 && event.requestKeyPresentInLocalCache === true)).toBe(true);
    }
    proof.redisAfterWarm = await deployment.redisFacts();
    expect(proof.redisAfterWarm.connectedClients).toBeGreaterThanOrEqual(2);
    expect(proof.redisAfterWarm.databaseSize).toBeGreaterThan(0);
    checkpoint('same-original-thread-and-key-warm-both-real-native-local-auth-caches');

    const controlPath = '/budgets/DEPARTMENT/' + departmentId;
    const control = () => native('GET', controlPath + '/control');
    const nativeId = await deployment.sql(
      "select native_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=" +
        departmentId
    );
    expect(nativeId).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    const budget = async () =>
      JSON.parse(
        await deployment.nativeSql(`select json_build_object(
    'budgetId',b.budget_id,'duration',b.budget_duration,'resetAt',b.budget_reset_at::text,'maximum',b.max_budget::text)
    from "LiteLLM_TagTable" t join "LiteLLM_BudgetTable" b using(budget_id) where t.tag_name='${nativeId}'`)
      );
    const originalBudget = await budget();
    const adjust = async (amount: string) => {
      const current = await control();
      expect(current).toMatchObject({
        contractVersion: 'LITELLM_NATIVE_V1',
        executionBackend: 'LITELLM_DB_API',
        subjectType: 'DEPARTMENT',
        subjectId: departmentId
      });
      const preview = await native('POST', controlPath + ':preview', {
        contractVersion: 'LITELLM_NATIVE_V1',
        executionBackend: 'LITELLM_DB_API',
        expectedVersion: current.version,
        action: 'LIMIT',
        maxBudget: amount
      });
      expect(preview.blockedReasons).toEqual([]);
      const result = await native(
        'POST',
        controlPath + ':adjust',
        {
          contractVersion: 'LITELLM_NATIVE_V1',
          executionBackend: 'LITELLM_DB_API',
          commandId: randomUUID(),
          expectedVersion: current.version,
          action: 'LIMIT',
          maxBudget: amount,
          previewId: preview.previewId,
          reason: '双 Native 原生缓存实际联验'
        },
        202
      );
      let operation: any;
      await expect
        .poll(
          async () => {
            operation = await native('GET', '/operations/' + result.operationId);
            return operation.state;
          },
          { timeout: 60_000 }
        )
        .toBe('SUCCEEDED');
      const observed = await budget();
      for (const field of ['budgetId', 'duration', 'resetAt']) expect(observed[field]).toBe(originalBudget[field]);
      expect(Number(observed.maximum)).toBe(Number(amount));
      (proof.adjustments ??= []).push({ amount, operation, nativeBudget: observed });
    };
    await adjust('0');
    checkpoint('confirmed-native-budget-write-preserves-original-budget-and-period');
    // The actual latency is recorded. This selected round does not assert instantaneous fleet propagation.
    await send('primary', false, '调为零后第一个节点实际预算拒绝');
    await send('peer', false, '调为零后第二个节点实际预算拒绝');
    checkpoint('both-warm-native-workers-reject-zero-budget-with-no-upstream-send');
    await adjust(originalBudget.maximum);
    await send('primary', true, '恢复原额度后第一个节点实际继续');
    await send('peer', true, '恢复原额度后第二个节点实际继续');
    checkpoint('both-native-workers-recover-after-explicit-budget-restore-with-original-key');
    proof.cacheAfter = { primary: await deployment.events('primary'), peer: await deployment.events('peer') };
    proof.redisAfter = await deployment.redisFacts();
    proof.topologyAfter = await deployment.topology();
    expect(proof.topologyAfter).toEqual(proof.topologyBefore);
    proof.accepted = true;
  } finally {
    proof.gatewayEvents = await deployment.events('gateway').catch(() => null);
    proof.workerCacheEvents = {
      primary: await deployment.events('primary').catch(() => null),
      peer: await deployment.events('peer').catch(() => null)
    };
    proof.finalRedisFacts = await deployment.redisFacts().catch(() => null);
  }
}
