import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { request } from 'node:https';
import { join } from 'node:path';
import { expect, password } from './enterprise.js';
import type { NativeProfileDeployment } from './native-profile-deployment.js';
import { desktopKeyRequest, type Session } from './native-profile-key-delivery.js';

/** Use two real employee Keys and the existing upstream gate on one fixed Native process. */
export async function verifyNativeProfileBudgetConcurrency({ deployment, native, modelId, logins, departmentIds, checkpoint, proof }: {
  deployment: NativeProfileDeployment;
  native(method: string, path: string, body?: object, expected?: number): Promise<any>;
  modelId: string;
  logins: [string, string];
  departmentIds: [string, string, string];
  checkpoint(name: string): void;
  proof: Record<string, unknown>;
}) {
  expect(deployment.profileEvidence.nativeCoordinationRedisDatabase).toBe(2);
  const env = deployment.env as NodeJS.ProcessEnv;
  const ca = await readFile(join(env.TEST_NATIVE_TLS_ROOT!, 'ca.crt'));
  const route = new URL(env.ENTERPRISE_NATIVE_INFERENCE_BASE_URL! + '/responses');
  expect(route.hostname).toBe('127.0.0.1');
  const container = await deployment.compose(['ps', '-q', 'litellm']);
  expect(container).toMatch(/^[a-f0-9]{64}$/);
  const processIdentity = () => deployment.docker(['inspect', '--format', '{{.Id}} {{.State.Pid}} {{.State.Running}}', container]);
  const originalProcess = await processIdentity();
  const calls = async () => ((await deployment.compose(['logs', '--no-color', 'litellm']))
    .match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  const infer = (key: string, maxOutputTokens = 16) => new Promise<{ status: number; completed: boolean; budgetExceeded: boolean }>((resolve, reject) => {
    const req = request(route, { ca, method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      signal: AbortSignal.timeout(100_000) }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (part: string) => { body += part; });
      response.on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode ?? 0, completed: body.includes('response.completed'),
        budgetExceeded: /budget_exceeded|Budget has been exceeded/.test(body) }));
    });
    req.on('error', reject);
    req.end(JSON.stringify({ model: 'dw-model-' + modelId, input: 'Reply with session-chain-ok.', stream: true,
      max_output_tokens: maxOutputTokens }));
  });
  const tags = [];
  for (const id of departmentIds) {
    expect(id).toMatch(/^[1-9][0-9]*$/);
    const tag = await deployment.sql(`select native_id from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=${id}`);
    expect(tag).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
    tags.push(tag);
  }
  expect(new Set(tags).size).toBe(3);
  const [parent, firstLeaf, secondLeaf] = tags;
  const spend = async (tag: string) => Number(await deployment.nativeSql(`select spend::text from "LiteLLM_TagTable" where tag_name='${tag}'`));
  const counter = async (tag: string) => Number(await deployment.compose(['exec', '-T', 'redis', 'sh', '-c',
    'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli -n 2 --raw GET "$1"', 'redis', 'spend:tag:' + tag]));
  const adjust = async (department: string, maxBudget: string) => {
    const path = '/budgets/DEPARTMENT/' + department;
    const control = await native('GET', path + '/control');
    const change = { contractVersion: 'LITELLM_NATIVE_V1', executionBackend: 'LITELLM_DB_API', expectedVersion: control.version,
      action: 'LIMIT', maxBudget };
    const preview = await native('POST', path + ':preview', change);
    expect(preview.blockedReasons).toEqual([]);
    const result = await native('POST', path + ':adjust', { ...change, previewId: preview.previewId, commandId: randomUUID(),
      reason: '隔离单实例祖先和兄弟部门额度验收' }, 202);
    await expect.poll(async () => (await native('GET', '/operations/' + result.operationId)).state,
      { timeout: 45_000 }).toBe('SUCCEEDED');
  };
  const sessions: Session[] = [];
  const ready = async (session: Session) => {
    const credential = session.modelCredential.state === 'READY' ? session.modelCredential
      : await desktopKeyRequest<Session['modelCredential']>(deployment, 'ai/session-key:deliver', {}, session.token);
    expect(credential.state, credential.reasonCode).toBe('READY');
    expect(/^sk-[A-Za-z0-9_-]{16,256}$/.test(credential.key ?? '')).toBe(true);
    return credential.key!;
  };
  const succeeds = async (key: string) => {
    const before = await calls();
    expect(await infer(key)).toEqual({ status: 200, completed: true, budgetExceeded: false });
    expect(await calls()).toBe(before + 1);
  };
  const rejects = async (key: string) => {
    const before = await calls();
    expect(await infer(key)).toEqual({ status: 422, completed: false, budgetExceeded: true });
    expect(await calls()).toBe(before);
  };

  try {
    for (const login of logins) sessions.push(await desktopKeyRequest<Session>(deployment, 'auth/login', { login, password }));
    const [first, second] = await Promise.all(sessions.map(ready));
    expect(first !== second).toBe(true);
    const originalKeys = await Promise.all(sessions.map(session => deployment.nativeKeyFacts(session.sessionRef)));
    expect(originalKeys.every(key => key.count === 1 && key.remaining > 0)).toBe(true);
    await succeeds(first);
    await succeeds(second);
    await expect.poll(() => spend(firstLeaf), { timeout: 45_000 }).toBeGreaterThan(0);
    await expect.poll(() => spend(secondLeaf), { timeout: 45_000 }).toBeGreaterThan(0);

    const beforeSibling = { first: await spend(firstLeaf), second: await spend(secondLeaf) };
    await adjust(departmentIds[1], '0');
    await rejects(first);
    await succeeds(second);
    await expect.poll(() => spend(secondLeaf), { timeout: 45_000 }).toBeGreaterThan(beforeSibling.second);
    expect(await spend(firstLeaf)).toBe(beforeSibling.first);
    await adjust(departmentIds[1], '1');
    await succeeds(first);
    await expect.poll(() => spend(firstLeaf), { timeout: 45_000 }).toBeGreaterThan(beforeSibling.first);
    proof.siblingIsolation = { firstStatus: 422, secondStatus: 200, firstUnchanged: true };
    checkpoint('leaf-budget-zero-rejects-only-its-own-employee-with-zero-upstream');

    const settled = await spend(parent);
    expect(settled).toBeGreaterThan(0);
    await expect.poll(() => counter(parent)).toBeCloseTo(settled, 9);
    const gate = await deployment.armBudgetResponseGate();
    const held = infer(first, 512);
    void held.catch(() => undefined);
    let reserved: number;
    try {
      await expect.poll(() => deployment.budgetUpstreamArrived(gate), { timeout: 30_000 }).toBe(true);
      expect(await spend(parent)).toBe(settled);
      reserved = await counter(parent);
      expect(reserved).toBeGreaterThan(settled);
      // Tighten the real ancestor budget to the observed held amount, without changing the counter.
      const limit = (Math.floor(reserved * 1e8) / 1e8).toFixed(8);
      expect(Number(limit)).toBeGreaterThan(settled);
      await adjust(departmentIds[0], limit);
      expect(await counter(parent)).toBeCloseTo(reserved, 9);
      await rejects(second);
      expect(await counter(parent)).toBeCloseTo(reserved, 9);
      expect(await spend(parent)).toBe(settled);
      proof.heldAncestorReservation = { settled, reserved, limit, competingStatus: 422, competingUpstreamCalls: 0 };
      checkpoint('positive-shared-ancestor-reservation-rejects-the-other-employee-with-zero-upstream');
    } finally {
      await deployment.releaseBudgetResponseGate(gate);
    }
    expect(await held).toEqual({ status: 200, completed: true, budgetExceeded: false });
    await expect.poll(() => spend(parent), { timeout: 45_000 }).toBeGreaterThan(settled);
    const settledAfter = await spend(parent);
    expect(settledAfter).toBeLessThan(reserved);
    await expect.poll(() => counter(parent)).toBeCloseTo(settledAfter, 9);
    await succeeds(second);
    expect(await processIdentity()).toBe(originalProcess);
    for (const session of sessions) expect((await deployment.nativeKeyFacts(session.sessionRef)).count).toBe(1);
    checkpoint('second-employee-succeeds-under-the-same-ancestor-limit-after-the-first-request-settles');
  } finally {
    for (const session of sessions) await desktopKeyRequest(deployment, 'auth/logout', {}, session.token);
  }
  await expect.poll(async () => Promise.all(sessions.map(async session =>
    (await deployment.nativeKeyFacts(session.sessionRef)).count)), { timeout: 45_000 }).toEqual([0, 0]);
  proof.originalKeysRevoked = true;
  proof.accepted = true;
}
