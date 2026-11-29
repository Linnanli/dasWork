import type { Page } from '@playwright/test';
import { expect } from './enterprise.js';
import { verifyNativeProfileSession, type NativeProfileDeployment } from './native-profile-deployment.js';

/** Existing cleanup worker retries the original Key after a failure at the native deletion endpoint. */
export async function verifyNativeProfileLogoutRecovery({ page, deployment, checkpoint, proof, afterPending }: {
  page: Page; deployment: NativeProfileDeployment; checkpoint(value: string): void; proof: Record<string, any>;
  afterPending?(): Promise<void>;
}) {
  expect(deployment.profileEvidence.productionImagesUsed).toBe(true);
  const detail = proof.logoutRecovery = { accepted: false, formalAcceptance: false, paidSupplierCalls: 0,
    automaticKeyReplacementClaimed: false, postLogoutInferenceDenialTested: false, phases: [] } as Record<string, any>;
  const java = async () => {
    const records = JSON.parse(await deployment.sql(`select json_agg(x order by x.ref) from (
      select s.ref,s.auth_version,s.issued_at,s.expires_at,s.revoked_at,k.native_fingerprint,k.native_expires_at,
        k.cleanup_state,k.cleanup_failure_code,k.cleanup_attempts::text,k.cleanup_retry_at,k.cleanup_checked_at
      from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref) x`));
    expect(records).toHaveLength(1);
    return records[0];
  };
  const native = async () => JSON.parse(await deployment.nativeSql(`select coalesce(json_agg(x order by x.key_alias),'[]'::json) from (
    select md5(token) as secret_fingerprint,key_alias,expires::text,user_id,organization_id,team_id,models,blocked,metadata
    from "LiteLLM_VerificationToken") x`));
  const logs = () => deployment.compose(['logs', '--no-color', 'litellm']);
  const calls = async () => ((await logs()).match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  const cleanRoom = deployment.profileEvidence.communityProvider !== undefined;
  const deleteFailures = async () => {
    const output = cleanRoom ? await deployment.compose(['logs', '--no-color', 'litellm-postgres']) : await logs();
    return (output.match(/(?:^|\s)DASWORK_TEST_SESSION_DELETE_UNAVAILABLE\s*$/gm) ?? []).length;
  };
  const runtime = async () => {
    const result: Record<string, unknown> = {};
    for (const service of ['backend', 'frontend', 'litellm']) {
      const id = await deployment.compose(['ps', '-q', service]);
      const record = JSON.parse(await deployment.docker(['inspect', '--format',
        '{"id":{{json .Id}},"image":{{json .Image}},"pid":{{.State.Pid}},"running":{{.State.Running}},"paused":{{.State.Paused}},"owner":{{json (index .Config.Labels "com.daswork.test-run")}}}', id]));
      expect(record.owner).toBe(process.env.MANAGEMENT_TEST_RUN_ID);
      expect(record.running).toBe(true);
      expect(record.paused).toBe(false);
      expect(record.pid).toBeGreaterThan(0);
      result[service] = record;
    }
    return result;
  };
  const original = { java: await java(), native: await native(), calls: await calls(), runtime: await runtime(), at: Date.now() };
  expect(original.java.revoked_at).toBeNull();
  expect(original.java.cleanup_state).toBe('NOT_REQUESTED');
  expect(original.native).toHaveLength(1);
  detail.original = original;
  const immutableJava = (record: Record<string, any>) => Object.fromEntries(
    ['ref', 'auth_version', 'issued_at', 'expires_at', 'native_fingerprint', 'native_expires_at'].map(field => [field, record[field]]));
  const phase = async (name: string) => {
    const value = { name, at: Date.now(), java: await java(), native: await native(), calls: await calls(), runtime: await runtime() };
    detail.phases.push(value);
    expect(immutableJava(value.java)).toEqual(immutableJava(original.java));
    expect(value.calls).toBe(original.calls);
    expect(value.runtime).toEqual(original.runtime);
    return value;
  };
  let blocked = false;
  try {
    await deployment.setDeleteUnavailable(true);
    blocked = true;
    checkpoint('production-original-key-session-expiries-and-processes-recorded-before-delete-outage');
    await verifyNativeProfileSession({ page, deployment, checkpoint, proof, afterLogout: async () => {
      const state = (await page.evaluate(() => (window as any).desktopApp.enterprise.getState())).state;
      expect(state.status).toBe('signed-out');
      expect(state.user).toBeNull();
      expect(state.expiresAt).toBeNull();
      detail.desktopSignedOut = { status: state.status, user: state.user, expiresAt: state.expiresAt };
      await expect.poll(async () => (await java()).cleanup_failure_code, { timeout: 20_000 }).toMatch(/^[A-Z][A-Z0-9_]{0,95}$/);
      const pending = await phase('DELETE_UNAVAILABLE_PENDING');
      expect(pending.java.cleanup_state).toBe('PENDING');
      expect(pending.java.revoked_at).not.toBeNull();
      expect(BigInt(pending.java.cleanup_attempts)).toBeGreaterThan(0n);
      expect(pending.java.cleanup_retry_at).not.toBeNull();
      expect(pending.native).toEqual(original.native);
      const facts = await deployment.nativeKeyFacts(original.java.ref);
      expect(facts.count).toBe(1);
      expect(facts.remaining).toBeGreaterThan(0);
      detail.nativeKeyRemainingDuringOutage = facts;
      detail.actualDeleteFailures = await deleteFailures();
      expect(detail.actualDeleteFailures).toBeGreaterThan(0);
      checkpoint(cleanRoom ? 'production-logout-java-revoked-original-key-pending-after-native-db-error'
        : 'production-logout-signed-out-java-revoked-original-native-key-pending-after-real-delete-503');
      await afterPending?.();
      await deployment.setDeleteUnavailable(false);
      blocked = false;
      detail.transportRestoredAt = Date.now();
    } });
    const confirmed = await phase('ORIGINAL_KEY_CLEANUP_CONFIRMED');
    expect(confirmed.java.cleanup_state).toBe('CONFIRMED');
    expect(confirmed.java.cleanup_failure_code).toBeNull();
    expect(confirmed.java.revoked_at).toBe(detail.phases[0].java.revoked_at);
    expect(BigInt(confirmed.java.cleanup_attempts)).toBeGreaterThan(BigInt(detail.phases[0].java.cleanup_attempts));
    expect(confirmed.native).toEqual([]);
    detail.recoveryElapsedMs = Date.now() - detail.transportRestoredAt;
    detail.accepted = true;
    checkpoint('production-existing-worker-confirms-original-key-cleanup-after-delete-transport-recovery-without-new-inference');
  } finally {
    if (blocked) await deployment.setDeleteUnavailable(false);
  }
}
