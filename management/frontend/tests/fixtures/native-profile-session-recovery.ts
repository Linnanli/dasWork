import type { Page } from '@playwright/test';
import { expect } from './enterprise.js';
import type { NativeProfileDeployment } from './native-profile-deployment.js';

type Diagnostics = {
  protocolEvents: { direction: string; method: string; threadId: string | null; turnId: string | null }[];
  terminalEvents: { status: string; threadId?: string | null; turnId?: string | null }[];
}[];

/** Pause the owned production Java service only after the actual app-server request reaches Native. */
export async function verifyNativeProfileSessionRecovery({
  page, deployment, diagnostics, onGate, onBackendPaused, checkpoint, proof
}: {
  page: Page;
  deployment: NativeProfileDeployment;
  diagnostics(): Diagnostics;
  onGate(id: string | undefined): void;
  onBackendPaused(paused: boolean): void;
  checkpoint(name: string): void;
  proof: Record<string, any>;
}) {
  expect(deployment.profileEvidence.productionImagesUsed).toBe(true);
  Object.assign(proof, { accepted: false, formalAcceptance: false, paidSupplierCalls: 0,
    scope: 'Actual production images; received Native request; real Java pause; original Key/thread recovery',
    requests: [], phases: [] });
  const protocol = () => diagnostics().flatMap(value => value.protocolEvents);
  const terminals = () => diagnostics().flatMap(value => value.terminalEvents);
  const logs = () => deployment.compose(['logs', '--no-color', 'native-management']);
  const calls = async () => ((await logs()).match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  const observations = async () => [...(await logs()).matchAll(/DASWORK_SESSION_INFERENCE_AUTH (\{[^\n]*\})/g)]
    .map(match => JSON.parse(match[1]) as { authorizationPresent: boolean; bearerPresent: boolean;
      status: number; failureClasses: string[] });
  const javaKeys = () => deployment.sql(`select json_agg(x order by x.ref)::text from (
    select s.ref,s.auth_version,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at
    from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`);
  const nativeKeys = () => deployment.nativeSql(`select json_agg(x order by x.token)::text from (
    select token,expires,user_id,organization_id,team_id,models,blocked,metadata
    from "LiteLLM_VerificationToken") x`);
  const threads = (): Promise<string[]> => page.evaluate(async () =>
    (await (window as any).desktopApp.conversations.getConversationList()).conversations
      .map((row: { threadId: string }) => row.threadId).sort());
  const runtime = async () => {
    const rows: Record<string, any> = {};
    for (const service of ['backend', 'frontend', 'native-management']) {
      const id = await deployment.compose(['ps', '--all', '-q', service]);
      const value = JSON.parse(await deployment.docker(['inspect', '--format',
        '{"id":{{json .Id}},"image":{{json .Image}},"pid":{{.State.Pid}},"running":{{.State.Running}},"paused":{{.State.Paused}},"ports":{{json .HostConfig.PortBindings}},"owner":{{json (index .Config.Labels "com.daswork.test-run")}}}', id]));
      expect(value.owner).toBe(process.env.MANAGEMENT_TEST_RUN_ID);
      expect(value.running).toBe(true);
      expect(value.pid).toBeGreaterThan(0);
      rows[service] = value;
    }
    return rows;
  };
  const original = { javaKeys: await javaKeys(), nativeKeys: await nativeKeys(),
    threads: await threads(), runtime: await runtime() };
  expect(JSON.parse(original.javaKeys)).toHaveLength(1);
  expect(JSON.parse(original.nativeKeys)).toHaveLength(1);
  expect(original.threads).toHaveLength(1);
  for (const service of Object.values(original.runtime)) expect(service.paused).toBe(false);
  proof.original = original;
  const threadId = original.threads[0];
  expect(threadId).toMatch(/^[a-f0-9-]{36}$/);
  const unchanged = async (phase: string, paused: boolean) => {
    // History listing revalidates the account through Java. Observe the already
    // received native turn during the outage, then recheck history after resume.
    const actual = { javaKeys: await javaKeys(), nativeKeys: await nativeKeys(),
      threads: paused ? null : await threads(), runtime: await runtime(),
      observedTurnThreadIds: [...new Set(protocol().filter(event => event.direction === 'inbound'
        && event.method === 'turn/started').map(event => event.threadId))].sort() };
    proof.phases.push({ phase, observedAt: Date.now(), paused, ...actual });
    expect(actual.javaKeys).toBe(original.javaKeys);
    expect(actual.nativeKeys).toBe(original.nativeKeys);
    if (!paused) expect(actual.threads).toEqual(original.threads);
    expect(actual.observedTurnThreadIds).toEqual(original.threads);
    expect(actual.runtime).toEqual({ ...original.runtime,
      backend: { ...original.runtime.backend, paused } });
  };
  const send = async (success: boolean) => {
    const before = { protocol: protocol().length, observations: (await observations()).length,
      upstream: await calls(), answers: await page.getByText('session-chain-ok', { exact: true }).count(), at: Date.now() };
    await page.locator('.aui-lexical-input[contenteditable="true"]').last()
      .fill(success ? 'Session check service restored. Reply with session-chain-ok.' : 'Session check outage. Reply with session-chain-ok.');
    await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: '发送消息', exact: true }).click();
    let started: ReturnType<typeof protocol>[number] | undefined;
    await expect.poll(() => {
      started = protocol().slice(before.protocol).find(event => event.direction === 'inbound'
        && event.method === 'turn/started' && event.threadId === threadId);
      return started?.turnId;
    }, { timeout: 30_000 }).toMatch(/^[a-f0-9-]{36}$/);
    const request: Record<string, any> = { threadId, turnId: started!.turnId, success, before,
      resumeObserved: protocol().slice(before.protocol).some(event => event.direction === 'outbound'
        && event.method === 'thread/resume' && event.threadId === threadId) };
    proof.requests.push(request);
    expect(request.resumeObserved).toBe(true);
    return request;
  };
  const complete = async (request: Awaited<ReturnType<typeof send>>) => {
    let terminal: ReturnType<typeof terminals>[number] | undefined;
    await expect.poll(() => {
      terminal = terminals().find(event => event.threadId === threadId && event.turnId === request.turnId);
      return terminal?.status;
    }, { timeout: 60_000 }).toBe(request.success ? 'completed' : 'failed');
    request.terminal = terminal;
    await expect.poll(async () => (await observations()).length, { timeout: 15_000 })
      .toBe(request.before.observations + 1);
    request.native = (await observations()).at(-1);
    request.upstreamDelta = (await calls()) - request.before.upstream;
    request.elapsedMs = Date.now() - request.before.at;
    expect(request.native).toMatchObject({ authorizationPresent: true, bearerPresent: true,
      status: request.success ? 200 : 400,
      failureClasses: request.success ? [] : ['NATIVE_SESSION_CHECK_UNAVAILABLE'] });
    expect(request.upstreamDelta).toBe(request.success ? 1 : 0);
    await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled();
    if (request.success) await expect.poll(() => page.getByText('session-chain-ok', { exact: true }).count(),
      { timeout: 15_000 }).toBe(request.before.answers + 1);
    else expect(await page.getByText('session-chain-ok', { exact: true }).count()).toBe(request.before.answers);
  };

  const gate = await deployment.armInferenceGate();
  onGate(gate);
  proof.gateId = gate;
  const request = await send(false);
  await expect.poll(() => deployment.gateArrived(gate), { timeout: 20_000 }).toBe(true);
  proof.receivedBeforePause = true;
  expect(await calls()).toBe(request.before.upstream);
  await unchanged('native-request-received-before-java-pause', false);
  checkpoint('production-images-native-received-original-thread-request-before-java-session-check-outage');
  let paused = false;
  try {
    // The original immutable container ID and its test ownership were verified above.
    onBackendPaused(true);
    await deployment.docker(['pause', original.runtime.backend.id]);
    paused = true;
    await unchanged('java-paused-before-native-auth-and-session-check', true);
    await deployment.releaseInferenceGate(gate);
    await expect.poll(() => deployment.gateResult(gate), { timeout: 20_000 }).not.toBeNull();
    proof.gateResult = await deployment.gateResult(gate);
    onGate(undefined);
    expect(proof.gateResult).toMatchObject({ status: 400, sessionCheckRejected: true,
      nativeAuthenticationRejected: false, nativeModelAuthorizationRejected: false });
    await complete(request);
    await unchanged('failed-native-terminal-zero-upstream-while-java-still-paused', true);
    checkpoint('production-images-real-session-check-outage-native-400-failed-zero-upstream');
  } finally {
    if (paused) {
      await deployment.docker(['unpause', original.runtime.backend.id]);
      onBackendPaused(false);
    }
  }
  await deployment.waitReady();
  await unchanged('same-java-container-and-pid-resumed-before-explicit-desktop-retry', false);
  const recovery = await send(true);
  await complete(recovery);
  expect(recovery.turnId).not.toBe(request.turnId);
  await unchanged('original-key-thread-recovered-without-service-replacement', false);
  proof.accepted = true;
  checkpoint('production-images-same-java-pid-original-key-and-thread-recover-after-explicit-retry');
}
