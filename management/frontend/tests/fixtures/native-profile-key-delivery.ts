import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { request } from 'node:https';
import { join } from 'node:path';
import type { Enterprise } from './enterprise.js';
import { expect, password } from './enterprise.js';
import { NativeBudgetDebugger } from './native-budget-jdwp.js';
import type { NativeProfileDeployment } from './native-profile-deployment.js';

type Credential = { state: string; expiresAt?: string; key?: string; reasonCode?: string };
export type Session = { token: string; sessionRef: string; expiresAt: string; modelCredential: Credential };
type Sync = { batchId: string; sessions: number; keyIdentityUnknown: number; nativeReadbackMatched: number };
const contract = 'LITELLM_SESSION_V1';

export async function desktopKeyRequest<T>(deployment: NativeProfileDeployment, path: string, body?: object, token?: string): Promise<T> {
  const response = await fetch(deployment.backendURL + '/desktop/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Daswork-AI-Contract': contract,
      ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000)
  });
  expect(response.status, path).toBe(200);
  const payload = await response.json();
  expect(payload.code, path).toBe(200);
  return payload.data;
}

export async function loginBeforeNativeKeyProvisioning(deployment: NativeProfileDeployment, name: string) {
  const session = await desktopKeyRequest<Session>(deployment, 'auth/login', { login: name, password });
  expect(session.sessionRef).toMatch(/^[a-f0-9-]{36}$/);
  expect(session.modelCredential.state).toBe('UNAVAILABLE');
  expect(session.modelCredential.reasonCode).toBe('NATIVE_SUBJECT_NOT_READY');
  expect(session.modelCredential.key === undefined).toBe(true);
  expect(await deployment.sql(`select count(*) from enterprise_ai_session_key where session_ref='${session.sessionRef}'`)).toBe('0');
  return session;
}

export async function verifyNativeKeyDeliveryRace({ deployment, admin, employeeId, independentLogin, modelId, checkpoint, proof, crashSessions }: {
  deployment: NativeProfileDeployment;
  admin: Enterprise;
  employeeId: string;
  independentLogin: string;
  modelId: string;
  checkpoint(name: string): void;
  proof: Record<string, unknown>;
  crashSessions?: Session[];
}) {
  expect(deployment.profileEvidence.productionImagesUsed).toBe(true);
  expect(employeeId).toMatch(/^\d+$/);
  const env = deployment.env as NodeJS.ProcessEnv;
  const ca = await readFile(join(env.TEST_NATIVE_TLS_ROOT!, 'ca.crt'));
  const inferenceUrl = new URL(env.ENTERPRISE_NATIVE_INFERENCE_BASE_URL! + '/responses');
  const desktop = <T>(path: string, body?: object, token?: string) => desktopKeyRequest<T>(deployment, path, body, token);
  const login = (name: string) => desktop<Session>('auth/login', { login: name, password });
  const deliver = (session: Session) => desktop<Credential>('ai/session-key:deliver', {}, session.token);
  const ready = (credential: Credential) => {
    expect(credential.state, credential.reasonCode ?? 'Key delivery state').toBe('READY');
    expect(/^sk-[a-zA-Z0-9_-]{16,256}$/.test(credential.key ?? '')).toBe(true);
    return credential.key!;
  };
  const changeGrant = async (allowModelIds: string[]) => {
    const path = '/enterprise/ai/grants/USER/' + employeeId;
    const current = await admin.get(path);
    const selection = { expectedVersion: current.version, allowMode: 'EXPLICIT', allowModelIds, denyModelIds: [] };
    const preview = await admin.post('/enterprise/ai/grants:preview', { subjectType: 'USER', subjectId: employeeId, ...selection });
    const response = await fetch(deployment.baseURL + '/api' + path, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Daswork-AI-Contract': 'LITELLM_NATIVE_V1', Authorization: 'Bearer ' + admin.token },
      body: JSON.stringify({ ...selection, commandId: randomUUID(), reason: '隔离 Key 交付并发验证', previewId: preview.previewId }),
      signal: AbortSignal.timeout(10_000)
    });
    expect(response.status, 'Change employee model grant').toBe(200);
  };
  const sync = async (): Promise<Sync | null> => {
    const response = await fetch(deployment.baseURL + '/api/enterprise/ai/grants/USER/' + employeeId + '/session-sync', {
      headers: { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': contract },
      signal: AbortSignal.timeout(10_000)
    });
    if (response.status === 409) return null;
    expect(response.status, 'Read Key synchronization status').toBe(200);
    return (await response.json()).data;
  };
  const waitSync = (sessions: number, unknown: number, confirmed: number, timeout: number, previousBatch?: string) =>
    expect.poll(async () => {
      const state = await sync();
      return state && state.batchId !== previousBatch ? [state.sessions, state.keyIdentityUnknown, state.nativeReadbackMatched] : null;
    }, { timeout }).toEqual([sessions, unknown, confirmed]);
  const keyRow = async (ref: string) => {
    expect(ref).toMatch(/^[a-f0-9-]{36}$/);
    return JSON.parse(await deployment.nativeSql(`select coalesce((select row_to_json(k)::text from (select
      token,expires at time zone 'UTC' as expires,blocked,models from "LiteLLM_VerificationToken" where metadata->>'dw_session_ref'='${ref}') k),'null')`)) as
      { token: string; expires: string; blocked: boolean; models: string[] } | null;
  };
  const upstreamCalls = async () => ((await deployment.compose(['logs', '--no-color', 'litellm']))
    .match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  const infer = (key: string) => new Promise<{ status: number; completed: boolean; blocked: boolean }>((resolve, reject) => {
    const req = request(inferenceUrl, { ca, method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      signal: AbortSignal.timeout(15_000) }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (part: string) => { body += part; });
      response.on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode ?? 0,
        completed: body.includes('response.completed'), blocked: body.includes('Key is blocked.') }));
    });
    req.on('error', reject);
    req.end(JSON.stringify({ model: 'dw-model-' + modelId, input: 'Reply with session-chain-ok.', stream: true }));
  });
  const verifyInference = async (key: string, allowed: boolean) => {
    const before = await upstreamCalls();
    const result = await infer(key);
    const upstream = (await upstreamCalls()) - before;
    if (allowed) {
      expect(result).toEqual({ status: 200, completed: true, blocked: false });
      expect(upstream).toBe(1);
    } else {
      expect([401, 403]).toContain(result.status);
      expect(result).toMatchObject({ completed: false, blocked: true });
      expect(upstream).toBe(0);
    }
    return { ...result, upstream };
  };
  const keyDeliveryDebugger = async () => {
    const address = await deployment.compose(['port', 'backend', '5005']);
    expect(address).toMatch(/^127\.0\.0\.1:\d+$/);
    const client = new NativeBudgetDebugger();
    await client.connect(Number(address.split(':')[1]));
    return client;
  };

  await waitSync(0, 0, 0, 15_000);
  if (crashSessions) {
    expect(crashSessions).toHaveLength(3);
    const backend = async () => {
      const id = await deployment.compose(['ps', '-a', '-q', 'backend']);
      expect(id).toMatch(/^[a-f0-9]{64}$/);
      expect(await deployment.docker(['inspect', '--format', '{{index .Config.Labels "com.daswork.test-run"}}', id]))
        .toBe(process.env.MANAGEMENT_TEST_RUN_ID);
      return id;
    };
    const generated = async () => ((await deployment.compose(['logs', '--no-color', 'litellm']))
      .match(/DASWORK_TEST_SESSION_KEY_GENERATE/g) ?? []).length;
    const checkpoints = [
      { className: 'GatewayCredentialDeliveryStore', method: 'prepareSession', reserved: false, persisted: false },
      { className: 'GatewayCredentialDeliveryStore', method: 'publishSession', reserved: true, persisted: false },
      { className: 'NativeSessionKeyRepository', method: 'commitDelivery', reserved: true, persisted: true }
    ];
    const evidence = [];
    for (const [index, boundary] of checkpoints.entries()) {
      const session = crashSessions[index];
      const ref = session.sessionRef;
      const original = await backend();
      const before = await generated();
      const debuggerClient = await keyDeliveryDebugger();
      let killed = false;
      try {
        const point = await debuggerClient.breakpoint(boundary.className, boundary.method, undefined, 'EVENT_THREAD');
        const interrupted = deliver(session).then(() => false, (error: unknown) =>
          error instanceof TypeError && error.message === 'fetch failed');
        const stopped = await debuggerClient.waitStopped(point);
        const key = await keyRow(ref);
        expect(key?.blocked).toBe(false);
        const pg = () => deployment.sql(`select native_fingerprint, native_expires_at, delivery_hash is not null
          from enterprise_ai_session_key where session_ref='${ref}'`);
        const recorded = await pg();
        expect(recorded.split('|')[0] === key!.token).toBe(true);
        expect(recorded.endsWith(boundary.reserved ? '|t' : '|f')).toBe(true);
        // The enterprise-native profile assigns native Key delivery to database 1.
        const ciphertext = () => deployment.compose(['exec', '-T', 'delivery-redis', 'sh', '-c',
          'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli -n 1 EXISTS "$1"', 'sh', 'enterprise:ai-session-key:' + ref]);
        const envelope = boundary.persisted ? '1' : '0';
        expect(await ciphertext()).toBe(envelope);
        expect(await generated()).toBe(before + 1);
        checkpoint('session-key-java-suspended-before-' + boundary.method);

        const writes = async () => (await deployment.keyUpdateObservations()).filter(row => row.sessionRef === ref);
        if (boundary.persisted) {
          await deployment.setKeyResultUnavailable(ref);
          await changeGrant([]);
          await expect.poll(() => deployment.sql(`select access_state, access_failure from enterprise_ai_session_key where session_ref='${ref}'`),
            { timeout: 20_000 }).toBe('UNKNOWN|BLOCK_EXISTING_KEYS_NATIVE_RESULT_UNKNOWN');
          expect(await writes()).toEqual([{ sessionRef: ref, status: 200, injected: false, deliveredStatus: 503 }]);
          expect((await keyRow(ref))?.blocked).toBe(true);
        }

        await deployment.docker(['kill', '--signal', 'SIGKILL', original]);
        killed = true;
        expect(await deployment.docker(['inspect', '--format', '{{.State.Running}} {{.State.ExitCode}}', original])).toBe('false 137');
        expect(await interrupted).toBe(true);
        await deployment.restartBackend();
        expect(await backend()).not.toBe(original);
        expect(await pg()).toBe(recorded);
        expect(await ciphertext()).toBe(envelope);
        expect(await generated()).toBe(before + 1);
        const identity = await desktop<{ sessionRef: string; expiresAt: string }>('auth/me', undefined, session.token);
        expect(identity.sessionRef).toBe(ref);
        expect(identity.expiresAt).toBe(session.expiresAt);
        const readStatus = () => desktop<Credential>('ai/session-key', undefined, session.token);
        for (const result of [await readStatus(), await deliver(session), await deliver(session)]) {
          expect(result.state).toBe(boundary.persisted ? 'PENDING' : 'UNAVAILABLE');
          expect(result.reasonCode).toBe(boundary.persisted ? 'SESSION_KEY_ACCESS_PENDING'
            : boundary.reserved ? 'SESSION_KEY_DELIVERY_UNAVAILABLE' : 'SESSION_KEY_SECRET_UNAVAILABLE');
          expect(result.key === undefined).toBe(true);
          expect(Date.parse(result.expiresAt!)).toBe(Date.parse(key!.expires));
        }
        if (boundary.persisted) {
          expect(await writes()).toHaveLength(1);
          await deployment.setKeyResultUnavailable(null);
          const reconciled = await fetch(deployment.baseURL + '/api/enterprise/ai/grants/USER/' + employeeId + '/session-sync:reconcile', {
            method: 'POST', body: '{}', signal: AbortSignal.timeout(30_000),
            headers: { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': contract, 'Content-Type': 'application/json' }
          });
          expect(reconciled.status).toBe(200);
          await waitSync(1, 0, 1, 15_000);
          const status = await readStatus();
          expect(status.state).toBe('READY');
          expect(status.key === undefined).toBe(true);
          const recovered = await deliver(session);
          const material = ready(recovered);
          expect(createHash('sha256').update(material).digest('hex') === key!.token).toBe(true);
          expect(Date.parse(recovered.expiresAt!)).toBe(Date.parse(key!.expires));
          proof.recoveredDenied = await verifyInference(material, false);
          const revoked = await sync();
          await changeGrant([modelId]);
          await waitSync(1, 0, 1, 20_000, revoked?.batchId);
          expect(ready(await deliver(session)) === material).toBe(true);
          proof.recoveredAllowed = await verifyInference(material, true);
        }
        expect(await generated()).toBe(before + 1);
        const after = await keyRow(ref);
        expect(after?.token === key!.token && after?.expires === key!.expires).toBe(true);
        await desktop('auth/logout', {}, session.token);
        await expect.poll(() => keyRow(ref), { timeout: 20_000 }).toBeNull();
        evidence.push({ ...boundary, stopped, javaExitCode: 137, unchangedIdentity: true, createRequests: 1, cleanupConfirmed: true });
        proof.crashBoundaries = evidence;
        checkpoint('session-key-java-restarted-after-' + boundary.method);
      } finally {
        if (!killed) await debuggerClient.close();
        if (boundary.persisted) await deployment.setKeyResultUnavailable(null);
      }
    }
    proof.accepted = true;
    return;
  }
  const original = await login('native.employee');
  const originalKey = ready(original.modelCredential);
  const independent = await login(independentLogin);
  const independentKey = ready(independent.modelCredential);
  await verifyInference(originalKey, true); // Warm the actual authentication cache before revocation.
  const originalRow = await keyRow(original.sessionRef);
  expect(originalRow?.models).toEqual(['all-team-models']);
  expect(originalRow?.blocked).toBe(false);

  let lateRef: string;
  let pendingRow: Awaited<ReturnType<typeof keyRow>>;
  const gate = await deployment.armKeyCreation();
  const pendingLogin = login('native.employee');
  void pendingLogin.catch(() => undefined);
  try {
    await expect.poll(() => deployment.keyCreationStatus(gate), { timeout: 20_000, intervals: [100] }).toBe('200');
    lateRef = await deployment.sql(`select k.session_ref from enterprise_ai_session_key k
      join enterprise_ai_desktop_session s on s.ref=k.session_ref where s.actor_id=${employeeId} and k.native_fingerprint is null`);
    pendingRow = await keyRow(lateRef);
    expect(pendingRow?.blocked).toBe(false);
    await changeGrant([]);
    await waitSync(2, 1, 1, 7_000);
    expect(await deployment.keyCreationStatus(gate)).toBe('200');
    proof.pendingBeforeReply = { sessions: 2, unknown: 1, confirmed: 1 };
    checkpoint('permission-revoked-while-native-create-reply-is-held');
  } finally {
    await deployment.releaseInferenceGate(gate);
  }
  const late = await pendingLogin;
  expect(late.sessionRef).toBe(lateRef);
  const lateKey = ready(late.modelCredential);
  const lateRow = await keyRow(lateRef);
  expect(lateRow?.blocked).toBe(true);
  expect(lateRow?.token === pendingRow?.token && lateRow?.expires === pendingRow?.expires).toBe(true);
  await waitSync(2, 0, 2, 15_000);
  const repeat = await deliver(late);
  expect(ready(repeat) === lateKey).toBe(true);
  expect(repeat.expiresAt).toBe(late.modelCredential.expiresAt);
  proof.denied = [await verifyInference(originalKey, false), await verifyInference(lateKey, false)];
  proof.independent = await verifyInference(independentKey, true);
  checkpoint('original-and-late-keys-denied-with-independent-employee-allowed');

  const revoked = await sync();
  await changeGrant([modelId]);
  await waitSync(2, 0, 2, 20_000, revoked?.batchId);
  for (const [session, key, before] of [[original, originalKey, originalRow], [late, lateKey, lateRow]] as const) {
    const current = await keyRow(session.sessionRef);
    expect(current?.blocked).toBe(false);
    expect(current?.token === before?.token && current?.expires === before?.expires).toBe(true);
    const identity = await desktop<{ sessionRef: string; expiresAt: string }>('auth/me', undefined, session.token);
    expect(identity.sessionRef).toBe(session.sessionRef);
    expect(identity.expiresAt).toBe(session.expiresAt);
    const delivery = await deliver(session);
    expect(ready(delivery) === key).toBe(true);
    expect(delivery.expiresAt).toBe(session.modelCredential.expiresAt);
    await verifyInference(key, true);
  }
  checkpoint('original-sessions-and-key-identities-recover-without-reissue');
  expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe('3');

  const employeeSessions = [original, late];
  const refs = employeeSessions.map(session => session.sessionRef).sort();
  const writes = async () => (await deployment.keyUpdateObservations()).filter(row => refs.includes(row.sessionRef));
  const writeBaseline = (await writes()).length;
  const debuggerClient = await keyDeliveryDebugger();
  let obsoleteBatch: string;
  try {
    const beforeCommit = await debuggerClient.breakpoint('NativeSessionAccessRepository', 'finishMember', undefined, 'EVENT_THREAD');
    await changeGrant([]);
    await debuggerClient.waitStopped(beforeCommit);
    const revocation = (await sync())!;
    expect(revocation.batchId).toMatch(/^[a-f0-9-]{36}$/);
    expect([revocation.sessions, revocation.nativeReadbackMatched]).toEqual([2, 0]);
    obsoleteBatch = revocation.batchId;
    const writesBeforeCommit = (await writes()).slice(writeBaseline);
    expect(writesBeforeCommit.map(row => row.sessionRef).sort()).toEqual(refs);
    expect(writesBeforeCommit.every(row => row.status === 200 && row.deliveredStatus === 200)).toBe(true);
    expect((await keyRow(original.sessionRef))?.blocked).toBe(true);
    expect((await keyRow(late.sessionRef))?.blocked).toBe(true);
    await changeGrant([modelId]);
    expect(await deployment.sql(`select enterprise_ai_native_permission_batch_current('${obsoleteBatch}')`)).toBe('f');
    for (const session of employeeSessions) {
      const pending = await deliver(session);
      expect(pending.state).toBe('PENDING');
      expect(pending.key === undefined).toBe(true);
      expect(pending.expiresAt).toBe(session.modelCredential.expiresAt);
    }
    await verifyInference(originalKey, false);
    await verifyInference(independentKey, true);
    expect((await writes()).length).toBe(writeBaseline + 2);
    checkpoint('new-grant-commits-before-older-native-authorization-result');
  } finally {
    await debuggerClient.close();
  }
  await waitSync(2, 0, 2, 20_000, obsoleteBatch);
  const backendLog = await deployment.compose(['logs', '--no-color', 'backend']);
  expect(backendLog.includes(`checkpoint=COMMIT_MEMBER batch=${obsoleteBatch} user=${employeeId} code=SESSION_ACCESS_SOURCE_CHANGED`)).toBe(true);
  const currentWrites = (await writes()).slice(writeBaseline + 2);
  expect(currentWrites.map(row => row.sessionRef).sort()).toEqual(refs);
  expect(currentWrites.every(row => row.status === 200 && row.deliveredStatus === 200)).toBe(true);
  for (const [session, key] of [[original, originalKey], [late, lateKey]] as const) {
    const delivery = await deliver(session);
    expect(ready(delivery) === key).toBe(true);
    expect(delivery.expiresAt).toBe(session.modelCredential.expiresAt);
    await verifyInference(key, true);
  }
  proof.crossedGrant = { obsoleteCommitRejected: true, pendingSecretDelivered: false, writesPerVersion: 2, restoredOriginals: 2 };
  checkpoint('obsolete-authorization-result-discarded-before-original-keys-resume');

  const timeoutGate = await deployment.armKeyCreation();
  const timeoutLogin = login('native.employee');
  void timeoutLogin.catch(() => undefined);
  let timedOut: Session;
  try {
    await expect.poll(() => deployment.keyCreationStatus(timeoutGate), { timeout: 20_000, intervals: [100] }).toBe('200');
    // The native create has committed. Hold its successful response past Java's ten-second deadline.
    timedOut = await timeoutLogin;
  } finally {
    await deployment.releaseInferenceGate(timeoutGate);
  }
  const unknown = timedOut.modelCredential;
  expect(unknown.state).toBe('UNAVAILABLE');
  expect(unknown.reasonCode).toBe('SESSION_KEY_SECRET_UNAVAILABLE');
  expect(unknown.key === undefined).toBe(true);
  const timeoutRow = await keyRow(timedOut.sessionRef);
  expect(timeoutRow !== null).toBe(true);
  const timeoutRepeat = await deliver(timedOut);
  expect(timeoutRepeat.state).toBe(unknown.state);
  expect(timeoutRepeat.reasonCode).toBe(unknown.reasonCode);
  expect(timeoutRepeat.key === undefined).toBe(true);
  expect(timeoutRepeat.expiresAt).toBe(unknown.expiresAt);
  expect((await keyRow(timedOut.sessionRef))?.token === timeoutRow?.token).toBe(true);
  expect((await desktop<{ sessionRef: string }>('auth/me', undefined, timedOut.token)).sessionRef).toBe(timedOut.sessionRef);
  expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe('4');
  proof.timeout = { originalKeyRetained: true, secretDelivered: false, repeatState: timeoutRepeat.state, reasonCode: timeoutRepeat.reasonCode };
  checkpoint('lost-create-reply-preserves-login-and-original-key-without-secret-or-resend');

  for (const session of [original, late, independent, timedOut]) await desktop('auth/logout', {}, session.token);
  await expect.poll(() => deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"'), { timeout: 20_000 }).toBe('0');
  proof.accepted = true;
}
