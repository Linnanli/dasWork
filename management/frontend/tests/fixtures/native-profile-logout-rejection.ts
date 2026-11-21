import type { Page } from '@playwright/test';
import { expect } from './enterprise.js';
import type { NativeProfileDeployment } from './native-profile-deployment.js';
import { verifyNativeProfileLogoutRecovery } from './native-profile-logout-recovery.js';

type Diagnostics = {
  protocolEvents: { direction: string; method: string; threadId: string | null; turnId: string | null }[];
  terminalEvents: { status: string; threadId?: string | null; turnId?: string | null }[];
}[];

/** Release an actual app-server request after logout while its original native Key still exists. */
export async function verifyNativeProfileLogoutRejection({ page, deployment, modelId, diagnostics, onGate, checkpoint, proof }: {
  page: Page; deployment: NativeProfileDeployment; modelId: string; diagnostics(): Diagnostics;
  onGate(id: string | undefined): void; checkpoint(value: string): void; proof: Record<string, any>;
}) {
  expect(deployment.profileEvidence.productionImagesUsed).toBe(true);
  const detail = proof.logoutRejection = { accepted: false, formalAcceptance: false, paidSupplierCalls: 0,
    requestSource: 'Actual Desktop renderer through locked app-server', clientTerminalRequiredForNativeRejection: false,
    originalKeyExtracted: false, newModelClientCreated: false } as Record<string, any>;
  const protocol = () => diagnostics().flatMap(value => value.protocolEvents);
  const terminals = () => diagnostics().flatMap(value => value.terminalEvents);
  const logs = () => deployment.compose(['logs', '--no-color', 'litellm']);
  const calls = async () => ((await logs()).match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  const cleanRoom = deployment.profileEvidence.cleanRoom !== undefined;
  const cacheRequests = deployment.cacheRevocationEnabled
    ? [
        { path: '/responses', stream: false, input: 'Owned Java revocation JSON cache probe' },
        { path: '/v1/responses', stream: true, input: 'Owned Java revocation SSE cache probe' }
      ] as const
    : [];
  const cacheResults = detail.cacheRevocation = cacheRequests.map(request => ({ ...request } as Record<string, unknown>));
  const model = 'dw-model-' + modelId;
  const cacheDeploymentId = cacheRequests.length ? await deployment.useNativeResponsesForCacheProbe(model) : null;
  if (cacheDeploymentId) detail.cacheProvider = { path: '/v1/responses', deploymentId: cacheDeploymentId };
  const cacheTtl = async (key: string) => Number(await deployment.compose(['exec', '-T', 'redis', 'sh', '-c',
    'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli -n 4 PTTL "$1"', 'redis', key]));
  const cacheKeys = async () => (await deployment.compose(['exec', '-T', 'redis', 'sh', '-c',
    'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli -n 4 --scan'])).split(/\r?\n/).filter(Boolean);
  for (const [index, test] of cacheRequests.entries()) {
    const callsBefore = await calls();
    const keysBefore = new Set(await cacheKeys());
    const send = () => deployment.probeOriginalDesktopCache(test.path, model, test.input, test.stream);
    const first = await send();
    cacheResults[index] = { ...test, first };
    expect(await calls() - callsBefore).toBe(1);
    expect(first.callId).toMatch(/^[a-f0-9-]{36}$/);
    expect(first).toMatchObject({ status: 200, containsFixtureOutput: true,
      terminal: test.stream ? 'response.completed' : 'completed' });
    let newKeys: string[] = [];
    await expect.poll(async () => {
      newKeys = (await cacheKeys()).filter(key => !keysBefore.has(key));
      return newKeys.length;
    }, { timeout: 20_000 }).toBe(1);
    const warm = await send();
    const [key] = newKeys;
    cacheResults[index] = { ...test, first, warm, key };
    expect(await calls() - callsBefore).toBe(1);
    expect(first.cacheKey).toBeNull();
    expect(warm.cacheKey).toBe(key);
    for (const result of [first, warm]) {
      expect(result).toMatchObject({ status: 200, containsFixtureOutput: true,
        terminal: test.stream ? 'response.completed' : 'completed' });
      expect(result.contentType).toContain(test.stream ? 'text/event-stream' : 'application/json');
    }
  }
  if (cacheRequests.length) checkpoint('original-desktop-key-cache-warm-in-json-and-sse');
  const observations = async () => {
    if (cleanRoom) return deployment.budgetInferenceObservations()!;
    return [...(await logs()).matchAll(/DASWORK_SESSION_INFERENCE_AUTH (\{[^\n]*\})/g)]
      .map(match => JSON.parse(match[1]) as { authorizationPresent: boolean; bearerPresent: boolean;
        status: number; failureClasses: string[]; callId?: string | null });
  };
  detail.gatewayRequestCheckpoint = cleanRoom ? 'pre-call callback after gateway reservation' : 'native ingress';
  const threads: string[] = await page.evaluate(async () =>
    (await (window as any).desktopApp.conversations.getConversationList()).conversations
      .map((row: { threadId: string }) => row.threadId));
  expect(threads).toHaveLength(1);
  const threadId = threads[0];
  expect(threadId).toMatch(/^[a-f0-9-]{36}$/);
  const before = { calls: await calls(), observations: (await observations()).length, protocol: protocol().length, at: Date.now() };
  const gate = await deployment.armInferenceGate();
  onGate(gate);
  detail.gateId = gate;
  detail.before = before;
  await page.locator('.aui-lexical-input[contenteditable="true"]').last()
    .fill('This received request must not reach the upstream after logout. Reply with session-chain-ok.');
  await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  let started: ReturnType<typeof protocol>[number] | undefined;
  await expect.poll(() => {
    started = protocol().slice(before.protocol).find(event => event.direction === 'inbound'
      && event.method === 'turn/started' && event.threadId === threadId);
    return started?.turnId;
  }, { timeout: 30_000 }).toMatch(/^[a-f0-9-]{36}$/);
  detail.request = { threadId, turnId: started!.turnId,
    resumeObserved: protocol().slice(before.protocol).some(event => event.direction === 'outbound'
      && event.method === 'thread/resume' && event.threadId === threadId) };
  await expect.poll(() => deployment.gateArrived(gate), { timeout: 20_000 }).toBe(true);
  detail.arrivedBeforeLogoutAt = Date.now();
  expect(await deployment.gateResult(gate)).toBeNull();
  expect(await observations()).toHaveLength(before.observations);
  expect(await calls()).toBe(before.calls);
  checkpoint('production-original-thread-request-received-before-logout-and-native-session-check');
  await verifyNativeProfileLogoutRecovery({ page, deployment, checkpoint, proof, afterPending: async () => {
    const recovery = proof.logoutRecovery;
    expect(recovery.desktopSignedOut.status).toBe('signed-out');
    expect(recovery.phases[0].java.revoked_at).not.toBeNull();
    expect(recovery.phases[0].native).toEqual(recovery.original.native);
    expect(await observations()).toHaveLength(before.observations);
    detail.releasedAfterRevocationAt = Date.now();
    await deployment.releaseInferenceGate(gate);
    if (!cleanRoom) {
      await expect.poll(() => deployment.gateResult(gate), { timeout: 20_000 }).not.toBeNull();
      detail.nativeGateResult = (await deployment.gateResult(gate))!;
      expect(detail.nativeGateResult).toMatchObject({ status: 400, sessionCheckRejected: true,
        nativeAuthenticationRejected: false, nativeModelAuthorizationRejected: false });
    }
    await expect.poll(async () => (await observations()).length, { timeout: 15_000 }).toBe(before.observations + 1);
    const observation = cleanRoom ? deployment.retainedInferenceObservation(gate)! : (await observations()).at(-1)!;
    detail.nativeObservation = observation;
    detail.rejectionObservedAt = Date.now();
    expect(observation).toMatchObject({ authorizationPresent: true, bearerPresent: true,
      status: 400, failureClasses: ['NATIVE_SESSION_CHECK_UNAVAILABLE'] });
    detail.upstreamDelta = (await calls()) - before.calls;
    expect(detail.upstreamDelta).toBe(0);
    const original = recovery.original.java;
    detail.originalNativeKeyAfterRejection = await deployment.nativeKeyFacts(original.ref);
    expect(detail.originalNativeKeyAfterRejection.count).toBe(1);
    expect(detail.originalNativeKeyAfterRejection.remaining).toBeGreaterThan(0);
    expect(original.native_fingerprint).toMatch(/^[a-f0-9]{64}$/);
    if (cleanRoom)
      detail.rejectedRequestSpend = await deployment.verifyRejectedSessionSpend(observation.callId ?? null, original.native_fingerprint);
    detail.originalNativeExpiryAfterRejection = await deployment.nativeSql(
      `select expires::text from "LiteLLM_VerificationToken" where token='${original.native_fingerprint}'`);
    expect(detail.originalNativeExpiryAfterRejection).toBe(recovery.original.native[0].expires);
    if (cacheRequests.length) {
      const fingerprint = original.native_fingerprint;
      const binding = recovery.original.native[0];
      const attribution = { organization_id: binding.organization_id, team_id: binding.team_id,
        user: binding.user_id, request_tags: binding.metadata.tags, model_id: cacheDeploymentId };
      const rows = () => deployment.nativeSql(`select coalesce(json_agg(x order by x.call_id),'[]'::json) from (
        select litellm_call_id as call_id,status,spend,total_tokens,organization_id,team_id,"user",request_tags,model_id,cache_hit,cache_key
        from "LiteLLM_SpendLogs" where api_key='${fingerprint}') x`).then(output => JSON.parse(output) as { call_id: string }[]);
      const daily = () => deployment.nativeSql(`select json_object_agg(kind, totals) from (
        ${[
          ['organization', 'Organization', 'organization_id'], ['team', 'Team', 'team_id'],
          ['user', 'User', 'user_id'], ['tag', 'Tag', 'tag']
        ].map(([kind, table, subject]) => `select '${kind}' as kind, coalesce(json_agg(x order by x.subject),'[]'::json) as totals
          from (select ${subject} as subject, sum(api_requests) as requests, sum(successful_requests) as successful,
            sum(failed_requests) as failed, sum(spend) as spend, sum(prompt_tokens) as input,
            sum(completion_tokens) as output from "LiteLLM_Daily${table}Spend" where api_key='${fingerprint}'
            group by ${subject}) x`).join(' union all ')}
        ) reports`).then(output => JSON.parse(output) as Record<string, {
          subject: string; requests: number; successful: number; failed: number; spend: number; input: number; output: number;
        }[]>);
      const warmIds = cacheResults.flatMap(item => [item.first, item.warm]).map(item => (item as { callId: string }).callId);
      await expect.poll(async () => (await rows()).filter(row => warmIds.includes(row.call_id)).length,
        { timeout: 20_000 }).toBe(warmIds.length);
      const rowsBefore = await rows();
      for (const item of cacheResults) {
        const first = item.first as { callId: string };
        const warm = item.warm as { callId: string };
        const firstFee = rowsBefore.find(row => row.call_id === first.callId);
        const warmFee = rowsBefore.find(row => row.call_id === warm.callId);
        Object.assign(item, { firstFee, warmFee });
        expect(firstFee).toMatchObject({ ...attribution, status: 'success', total_tokens: 15,
          cache_key: item.key, cache_hit: 'None' });
        expect((firstFee as { spend?: number } | undefined)?.spend).toBeGreaterThan(0);
        expect(warmFee).toMatchObject({ ...attribution, status: 'success', spend: 0, cache_key: item.key, cache_hit: 'True' });
      }
      detail.cacheDailyBefore = await daily();
      const sendsBefore = await calls();
      const replays = [];
      for (const [index, test] of cacheRequests.entries()) {
        const ttlMs = await cacheTtl(cacheResults[index]!.key as string);
        expect(ttlMs).toBeGreaterThan(0);
        const result = await deployment.probeOriginalDesktopCache(test.path, model, test.input, test.stream);
        const resultId = result.callId;
        expect(resultId).toMatch(/^[a-f0-9-]{36}$/);
        await expect.poll(async () => (await rows()).filter(row => row.call_id === resultId).length, { timeout: 20_000 }).toBe(1);
        const fee = (await rows()).find(row => row.call_id === resultId)!;
        Object.assign(cacheResults[index]!, { ttlMs, replay: result, fee });
        replays.push(result);
      }
      detail.cacheReplayUpstreamDelta = (await calls()) - sendsBefore;
      detail.cacheDailyAfter = await daily();
      detail.cacheAdditionalRows = (await rows()).filter(row => !rowsBefore.some(before => before.call_id === row.call_id));
      const remainingKey = await deployment.nativeKeyFacts(original.ref);
      expect(remainingKey.count).toBe(1);
      expect(remainingKey.remaining).toBeGreaterThan(0);
      expect(detail.cacheReplayUpstreamDelta).toBe(0);
      expect(detail.cacheAdditionalRows).toHaveLength(2);
      for (const result of replays) {
        expect(result).toMatchObject({ status: 400, errorType: 'daswork_policy_rejected',
          errorMessage: 'NATIVE_SESSION_CHECK_UNAVAILABLE', cacheKey: null, terminal: null, containsFixtureOutput: false });
        expect(result.contentType).toContain('application/json');
        await deployment.verifyRejectedSessionSpend(result.callId, fingerprint);
      }
      for (const item of cacheResults) expect(item.fee).toMatchObject({ ...attribution,
        status: 'failure', spend: 0, total_tokens: 0, cache_key: '' });
      const after = detail.cacheDailyAfter as Awaited<ReturnType<typeof daily>>;
      const before = detail.cacheDailyBefore as Awaited<ReturnType<typeof daily>>;
      for (const [kind, subjects] of Object.entries(before)) {
        expect(subjects).toHaveLength(kind === 'tag' ? attribution.request_tags.length : 1);
        expect(after[kind]).toEqual(subjects.map(row => ({ ...row, requests: row.requests + 2, failed: row.failed + 2 })));
      }
      const admissionLog = await logs();
      for (const result of replays)
        expect(admissionLog).toContain(`checkpoint=session_admission call=${result.callId} category=`);
      checkpoint('revoked-java-session-cannot-replay-warm-json-or-sse');
    }
    detail.clientTerminalEvents = terminals().filter(event => event.threadId === threadId && event.turnId === detail.request.turnId);
    detail.interruptObserved = protocol().slice(before.protocol).some(event => event.direction === 'outbound'
      && event.method === 'turn/interrupt' && event.threadId === threadId);
    recovery.postLogoutInferenceDenialTested = true;
    onGate(undefined);
    checkpoint('production-revoked-java-session-rejects-received-app-server-request-before-upstream-while-original-key-remains');
  } });
  expect(proof.logoutRecovery.accepted).toBe(true);
  expect(proof.logoutRecovery.postLogoutInferenceDenialTested).toBe(true);
  detail.accepted = true;
  checkpoint('production-received-request-logout-rejection-and-original-key-cleanup-complete-in-one-round');
}
