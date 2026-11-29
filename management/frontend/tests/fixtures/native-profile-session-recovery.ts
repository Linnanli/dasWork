import { setTimeout as delay } from 'node:timers/promises';
import type { Page } from '@playwright/test';
import { expect } from './enterprise.js';
import type { NativeProfileDeployment } from './native-profile-deployment.js';

type Diagnostics = {
  protocolEvents: { direction: string; method: string; threadId: string | null; turnId: string | null }[];
  terminalEvents: { status: string; threadId?: string | null; turnId?: string | null }[];
}[];

export async function verifyNativeProfileAuthenticationRecovery({
  page, deployment, diagnostics, checkpoint, proof
}: {
  page: Page;
  deployment: NativeProfileDeployment;
  diagnostics(): Diagnostics;
  checkpoint(name: string): void;
  proof: Record<string, any>;
}) {
  expect(deployment.profileEvidence.productionImagesUsed).toBe(true);
  const rounds: Record<string, unknown>[] = [];
  Object.assign(proof, { accepted: false, rounds });
  const protocol = () => diagnostics().flatMap(value => value.protocolEvents);
  const terminals = () => diagnostics().flatMap(value => value.terminalEvents);
  const threads = (): Promise<string[]> => page.evaluate(async () =>
    (await (window as any).desktopApp.conversations.getConversationList()).conversations
      .map((row: { threadId: string }) => row.threadId));
  const originalThreads = await threads();
  expect(originalThreads).toHaveLength(1);
  const [threadId] = originalThreads;
  const identity = async () => Promise.all([
    deployment.sql(`select count(*)::text || ':' || md5(string_agg(
      concat_ws('|', s.ref, s.auth_version, s.expires_at, s.revoked_at, k.native_fingerprint, k.native_expires_at),
      ',' order by s.ref)) from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref`),
    deployment.nativeSql(`select count(*)::text || ':' || md5(string_agg(
      concat_ws('|', token, expires, user_id, team_id, blocked), ',' order by token)) from "LiteLLM_VerificationToken"`)
  ]);
  const originalIdentity = await identity();
  expect(originalIdentity.every(value => /^1:[a-f0-9]{32}$/.test(value))).toBe(true);
  const snapshot = async () => {
    const logs = await deployment.compose(['logs', '--no-color', 'litellm']);
    return {
      upstream: (logs.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length,
      requests: [...logs.matchAll(/DASWORK_SESSION_INFERENCE_AUTH (\{[^\n]*\})/g)]
        .map(match => JSON.parse(match[1]) as { status: number; bearerPresent: boolean; failureClasses: string[] })
    };
  };
  const errors = page.locator('[data-slot="aui_assistant-message-error"]');
  const replies = page.getByText('session-chain-ok', { exact: true });
  const send = page.getByRole('button', { name: '发送消息', exact: true });
  const submit = async (label: string, status: 'failed' | 'completed') => {
    const before = await snapshot();
    const protocolBefore = protocol().length;
    const errorCount = await errors.count();
    const replyCount = await replies.count();
    await page.locator('.aui-lexical-input[contenteditable="true"]').last()
      .fill(`Owned ${label}. Reply with session-chain-ok.`);
    await expect(send).toBeEnabled();
    await send.click();
    let turnId: string | null | undefined;
    await expect.poll(() => {
      turnId = protocol().slice(protocolBefore).find(event => event.direction === 'inbound'
        && event.method === 'turn/started' && event.threadId === threadId)?.turnId;
      return turnId;
    }, { timeout: 30_000 }).toMatch(/^[a-f0-9-]{36}$/);
    await expect.poll(() => terminals().find(event => event.threadId === threadId && event.turnId === turnId)?.status,
      { timeout: 65_000 }).toBe(status);
    await expect.poll(async () => (await snapshot()).requests.length, { timeout: 15_000 })
      .toBeGreaterThan(before.requests.length);
    const after = await snapshot();
    const requests = after.requests.slice(before.requests.length);
    const upstream = after.upstream - before.upstream;
    const terminal = terminals().find(event => event.threadId === threadId && event.turnId === turnId);
    rounds.push({ label, turnId, terminal, requests, upstream });
    await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible();
    await expect(send).toBeEnabled();
    expect(await threads()).toEqual(originalThreads);
    expect(await identity()).toEqual(originalIdentity);
    expect(requests.every(request => request.bearerPresent)).toBe(true);
    if (status === 'failed') {
      await expect(errors).toHaveCount(errorCount + 1);
      await expect(errors.last()).toBeVisible();
      await expect(replies).toHaveCount(replyCount);
    } else {
      await expect(replies).toHaveCount(replyCount + 1);
      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({ status: 200, failureClasses: [] });
      expect(upstream).toBe(1);
    }
    return { requests, upstream };
  };

  for (const fault of ['GATEWAY_401', 'UPSTREAM_401', 'STREAM_FAILURE'] as const) {
    await deployment.setAuthenticationFault(fault);
    try {
      const { requests, upstream } = await submit(fault, 'failed');
      const statuses = requests.map(request => request.status);
      if (fault === 'GATEWAY_401') {
        expect(statuses).toEqual([401, 401]);
        expect(upstream).toBe(0);
      } else if (fault === 'UPSTREAM_401') {
        expect(statuses).toEqual([401, 429]);
        expect(requests[1].failureClasses).toContain('NATIVE_DEPLOYMENT_COOLDOWN');
        expect(upstream).toBe(1);
      } else {
        expect(statuses).toEqual([200]);
        expect(requests[0].failureClasses).toContain('SSE_RESPONSE_FAILED');
        expect(upstream).toBe(1);
      }
      checkpoint(`production-images-${fault.toLowerCase()}-keeps-login-and-original-key`);
    } finally {
      await deployment.setAuthenticationFault(null);
    }
    // LiteLLM 1.106.0 has a five-second default deployment cooldown after upstream auth failure.
    if (fault === 'UPSTREAM_401') await delay(5_000);
    await submit(`recovery-after-${fault}`, 'completed');
    checkpoint(`production-images-original-thread-recovers-after-${fault.toLowerCase()}`);
  }
  proof.accepted = true;
}

/** Pause the owned production Java service only after the actual app-server request reaches Native. */
