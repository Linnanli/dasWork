import type { Page } from '@playwright/test';
import { expect } from './enterprise.js';
import type { NativeProfileDeployment } from './native-profile-deployment.js';
import { verifyNativeProfileLogoutRecovery } from './native-profile-logout-recovery.js';

type Diagnostics = {
  protocolEvents: { direction: string; method: string; threadId: string | null; turnId: string | null }[];
  terminalEvents: { status: string; threadId?: string | null; turnId?: string | null }[];
}[];

/** Release an actual received app-server request after logout while its original native Key still exists. */
export async function verifyNativeProfileLogoutRejection({ page, deployment, diagnostics, onGate, checkpoint, proof }: {
  page: Page; deployment: NativeProfileDeployment; diagnostics(): Diagnostics;
  onGate(id: string | undefined): void; checkpoint(value: string): void; proof: Record<string, any>;
}) {
  expect(deployment.profileEvidence.productionImagesUsed).toBe(true);
  const detail = proof.logoutRejection = { accepted: false, formalAcceptance: false, paidSupplierCalls: 0,
    requestSource: 'Actual Desktop renderer through locked app-server', clientTerminalRequiredForNativeRejection: false,
    originalKeyExtracted: false, newModelClientCreated: false } as Record<string, any>;
  const protocol = () => diagnostics().flatMap(value => value.protocolEvents);
  const terminals = () => diagnostics().flatMap(value => value.terminalEvents);
  const logs = () => deployment.compose(['logs', '--no-color', 'native-management']);
  const calls = async () => ((await logs()).match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  const observations = async () => [...(await logs()).matchAll(/DASWORK_SESSION_INFERENCE_AUTH (\{[^\n]*\})/g)]
    .map(match => JSON.parse(match[1]) as { authorizationPresent: boolean; bearerPresent: boolean;
      status: number; failureClasses: string[] });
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
  expect(await calls()).toBe(before.calls);
  checkpoint('production-original-thread-request-received-before-logout-and-native-session-check');
  await verifyNativeProfileLogoutRecovery({ page, deployment, checkpoint, proof, afterPending: async () => {
    const recovery = proof.logoutRecovery;
    expect(recovery.desktopSignedOut.status).toBe('signed-out');
    expect(recovery.phases[0].java.revoked_at).not.toBeNull();
    expect(recovery.phases[0].native).toEqual(recovery.original.native);
    expect(await deployment.gateResult(gate)).toBeNull();
    detail.releasedAfterRevocationAt = Date.now();
    await deployment.releaseInferenceGate(gate);
    await expect.poll(() => deployment.gateResult(gate), { timeout: 20_000 }).not.toBeNull();
    detail.nativeGateResult = (await deployment.gateResult(gate))!;
    detail.rejectionObservedAt = Date.now();
    expect(detail.nativeGateResult).toMatchObject({ status: 400, sessionCheckRejected: true,
      nativeAuthenticationRejected: false, nativeModelAuthorizationRejected: false });
    await expect.poll(async () => (await observations()).length, { timeout: 15_000 }).toBe(before.observations + 1);
    detail.nativeObservation = (await observations()).at(-1);
    expect(detail.nativeObservation).toEqual({ authorizationPresent: true, bearerPresent: true,
      status: 400, failureClasses: ['NATIVE_SESSION_CHECK_UNAVAILABLE'] });
    detail.upstreamDelta = (await calls()) - before.calls;
    expect(detail.upstreamDelta).toBe(0);
    const original = recovery.original.java;
    detail.originalNativeKeyAfterRejection = await deployment.nativeKeyFacts(original.ref);
    expect(detail.originalNativeKeyAfterRejection.count).toBe(1);
    expect(detail.originalNativeKeyAfterRejection.remaining).toBeGreaterThan(0);
    expect(original.native_fingerprint).toMatch(/^[a-f0-9]{64}$/);
    detail.originalNativeExpiryAfterRejection = await deployment.nativeSql(
      `select expires::text from "LiteLLM_VerificationToken" where token='${original.native_fingerprint}'`);
    expect(detail.originalNativeExpiryAfterRejection).toBe(recovery.original.native[0].expires);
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
