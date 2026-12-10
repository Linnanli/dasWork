import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { request } from 'node:http';
import { createServer } from 'node:https';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, password } from './enterprise.js';
import { NativeBudgetDebugger } from './native-budget-jdwp.js';
import { desktopKeyRequest, type Session } from './native-profile-key-delivery.js';
import type { NativeProfileDeployment } from './native-profile-deployment.js';

export async function startKeyCutoverDesktopIngress(backendUrl: string, tlsRoot: string) {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(backendUrl))
    throw new Error('Packaged cutover requires the owned loopback Java backend');
  const server = createServer({
    cert: await readFile(join(tlsRoot, 'server.crt')),
    key: await readFile(join(tlsRoot, 'server.key'))
  }, (incoming, outgoing) => {
    if (!incoming.url?.startsWith('/desktop/')) {
      outgoing.writeHead(404).end();
      return;
    }
    const upstream = request(backendUrl + incoming.url, {
      method: incoming.method,
      headers: { ...incoming.headers, host: new URL(backendUrl).host, connection: 'close' },
      agent: false
    }, (response) => {
      outgoing.writeHead(response.statusCode!, response.headers);
      response.on('error', () => outgoing.destroy());
      response.pipe(outgoing);
    });
    upstream.on('error', () => outgoing.destroy());
    outgoing.on('close', () => upstream.destroy());
    incoming.pipe(upstream);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Owned HTTPS ingress is unavailable');
  return {
    url: 'https://127.0.0.1:' + address.port,
    close: () => new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    })
  };
}

export async function verifyNativeKeyCutover({ page, deployment, pending, checkpoint, proof }: {
  page: Page;
  deployment: NativeProfileDeployment;
  pending: Session;
  checkpoint(name: string): void;
  proof: Record<string, unknown>;
}) {
  expect(deployment.profileEvidence.productionImagesUsed).toBe(true);
  const services = ['frontend', 'backend', 'litellm', 'postgres', 'litellm-postgres', 'redis', 'delivery-redis'];
  const stores = { postgres: '/var/lib/postgresql/data', 'litellm-postgres': '/var/lib/postgresql/data', redis: '/data' };
  const containerState = async () => Object.fromEntries(await Promise.all(services.map(async service => {
    const id = await deployment.compose(['ps', '-q', service]);
    expect(id).toMatch(/^[a-f0-9]{64}$/);
    const state = JSON.parse(await deployment.docker(['inspect', '--format',
      '{"image":{{json .Image}},"owner":{{json (index .Config.Labels "com.daswork.test-run")}},"mounts":{{json .Mounts}}}', id]));
    expect(state.owner).toBe(process.env.MANAGEMENT_TEST_RUN_ID);
    const volume: string | null = state.mounts.find((mount: { Type: string; Destination: string }) =>
      mount.Type === 'volume' && mount.Destination === stores[service as keyof typeof stores])?.Name ?? null;
    if (service in stores) expect(volume?.startsWith(deployment.project + '_')).toBe(true);
    return [service, { id, image: state.image as string, volume }];
  })));
  const identity = () => Promise.all([
    deployment.sql(`select count(*) || ':' || md5(string_agg(concat_ws('|', s.ref, s.auth_version,
      s.issued_at, s.expires_at, s.revoked_at, k.native_fingerprint, k.native_expires_at, k.delivery_hash),
      ',' order by s.ref)) from enterprise_ai_desktop_session s join enterprise_ai_session_key k on k.session_ref=s.ref`),
    deployment.nativeSql(`select count(*) || ':' || md5(string_agg(concat_ws('|', token, expires, user_id,
      team_id, organization_id, models, blocked, metadata), ',' order by token)) from "LiteLLM_VerificationToken"`),
    deployment.sql("select count(*) || ':' || md5(string_agg(concat_ws('|', version, description, checksum), ',' order by version)) from enterprise_schema_history")
  ]);
  const redis = (service: string, database: number, args: string[]) =>
    deployment.compose(['exec', '-T', service, 'sh', '-c',
      'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli -n "$@"', 'sh', String(database), ...args]);
  const delivery = (ref: string) => redis('delivery-redis', 1, ['EXISTS', 'enterprise:ai-session-key:' + ref]);
  const threads = (): Promise<string[]> => page.evaluate(async () =>
    (await (window as any).desktopApp.conversations.getConversationList()).conversations
      .map((row: { threadId: string }) => row.threadId));
  const traffic = async () => {
    const logs = await deployment.compose(['logs', '--no-color', 'litellm']);
    return { generates: (logs.match(/"POST \/key\/generate HTTP\/1\.1"/g) ?? []).length,
      calls: (logs.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length };
  };
  const desktop = <T>(path: string, body?: object, token = pending.token) =>
    desktopKeyRequest<T>(deployment, path, body, token);
  const originalThreads = await threads();
  expect(originalThreads).toHaveLength(1);
  const originalRef = await deployment.sql('select session_ref::text from enterprise_ai_session_key');
  expect(originalRef).toMatch(/^[a-f0-9-]{36}$/);
  expect(originalRef).not.toBe(pending.sessionRef);
  expect(await delivery(originalRef)).toBe('1');
  expect(await delivery(pending.sessionRef)).toBe('0');
  const originalTraffic = await traffic();
  expect(originalTraffic.generates).toBe(1);

  await deployment.preserveKeyCutoverPorts();
  const before = await containerState();
  proof.before = before;
  const aof = () => redis('redis', 2, ['CONFIG', 'GET', 'appendonly']);
  expect(await aof()).toBe('appendonly\nyes');
  const coordinationKey = 'daswork:test:key-cutover:' + randomUUID();
  expect(await redis('redis', 2, ['SET', coordinationKey, 'retained', 'EX', '900'])).toBe('OK');
  const debugAddress = await deployment.compose(['port', 'backend', '5005']);
  expect(debugAddress).toMatch(/^127\.0\.0\.1:\d+$/);
  const debuggerClient = new NativeBudgetDebugger();
  await debuggerClient.connect(Number(debugAddress.split(':')[1]));
  let originalIdentity: string[];
  let pendingExpiry: number;
  let removed = false;
  try {
    const point = await debuggerClient.breakpoint('NativeSessionKeyRepository', 'commitDelivery', undefined, 'EVENT_THREAD');
    const abort = new AbortController();
    const interrupted = fetch(deployment.backendURL + '/desktop/ai/session-key:deliver', {
      method: 'POST', body: '{}', signal: abort.signal,
      headers: { 'Content-Type': 'application/json', 'X-Daswork-AI-Contract': 'LITELLM_SESSION_V1',
        Authorization: 'Bearer ' + pending.token }
    }).then(() => false, (failure: unknown) => failure instanceof Error && failure.name === 'AbortError');
    try {
      await debuggerClient.waitStopped(point);
      expect(await delivery(pending.sessionRef)).toBe('1');
      originalIdentity = await identity();
      expect(originalIdentity.slice(0, 2).every(value => /^2:[a-f0-9]{32}$/.test(value))).toBe(true);
      pendingExpiry = Date.parse(await deployment.sql(`select native_expires_at::text from enterprise_ai_session_key
        where session_ref='${pending.sessionRef}' and delivery_hash is not null`));
      expect(Number.isFinite(pendingExpiry)).toBe(true);
      expect(await traffic()).toEqual({ ...originalTraffic, generates: 2 });
      checkpoint('pending-key-published-to-delivery-redis-before-http-delivery');
    } finally {
      abort.abort();
    }
    expect(await interrupted).toBe(true);
    await deployment.compose(['down', '--remove-orphans']);
    removed = true;
    expect(await deployment.compose(['ps', '-a', '-q'])).toBe('');
    checkpoint('all-seven-containers-removed-without-removing-volumes');
  } finally {
    if (!removed) await debuggerClient.close();
  }
  await page.reload();
  const recheck = page.getByRole('button', { name: '重新核验', exact: true });
  await expect(page.getByRole('alert')).toHaveText('企业服务暂时无法连接，请重试。', { timeout: 30_000 });
  await expect(page.getByRole('button', { name: '账户', exact: true })).toHaveCount(0);
  await expect(recheck).toBeEnabled({ timeout: 30_000 });
  checkpoint('desktop-closes-workbench-during-outage-and-offers-account-recheck');

  await deployment.compose(['up', '-d', '--wait', '--wait-timeout', '180'], undefined, 210_000);
  await deployment.waitReady();
  const after = await containerState();
  proof.after = after;
  for (const service of services) {
    expect(after[service].id).not.toBe(before[service].id);
    expect(after[service].image).toBe(before[service].image);
    expect(after[service].volume).toBe(before[service].volume);
  }
  expect(await identity()).toEqual(originalIdentity);
  expect(await aof()).toBe('appendonly\nyes');
  expect(await redis('redis', 2, ['GET', coordinationKey])).toBe('retained');
  expect(await delivery(originalRef)).toBe('0');
  expect(await delivery(pending.sessionRef)).toBe('0');
  expect(await traffic()).toEqual({ generates: 0, calls: 0 });
  checkpoint('persistent-state-retained-and-both-delivery-copies-removed');

  const pendingIdentity = await desktop<Pick<Session, 'sessionRef' | 'expiresAt'>>('auth/me');
  expect(pendingIdentity).toMatchObject({ sessionRef: pending.sessionRef, expiresAt: pending.expiresAt });
  for (const [path, body] of [
    ['ai/session-key', undefined], ['ai/session-key:deliver', {}], ['ai/session-key:deliver', {}]
  ] as const) {
    const result = await desktop<Session['modelCredential']>(path, body);
    expect(result.state).toBe('UNAVAILABLE');
    expect(result.reasonCode).toBe('SESSION_KEY_DELIVERY_UNAVAILABLE');
    expect(result.key === undefined).toBe(true);
    expect(Date.parse(result.expiresAt!)).toBe(pendingExpiry);
  }
  expect(await traffic()).toEqual({ generates: 0, calls: 0 });
  expect(await identity()).toEqual(originalIdentity);
  checkpoint('original-pending-login-retained-and-key-redelivery-unavailable-without-resend');

  await recheck.click();
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({ timeout: 30_000 });
  expect(await threads()).toEqual(originalThreads);
  await page.getByRole('button', { name: /^Reply with session-chain-ok\./ }).click();
  const reply = page.getByText('session-chain-ok', { exact: true });
  await expect(reply).toHaveCount(1);
  expect(await traffic()).toEqual({ generates: 0, calls: 0 });
  await page.locator('[data-slot="model-selector-trigger"]').last().click();
  await page.getByRole('option', { name: '本地会话整链模型', exact: true }).click();
  await page.locator('.aui-lexical-input[contenteditable="true"]').last()
    .fill('After the deployment restart, reply with session-chain-ok.');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await expect(reply).toHaveCount(2, { timeout: 90_000 });
  expect(await threads()).toEqual(originalThreads);
  expect(await identity()).toEqual(originalIdentity);
  expect(await traffic()).toEqual({ generates: 0, calls: 1 });
  checkpoint('actual-desktop-original-thread-and-adopted-key-resume-after-service-rebuild');

  await desktop('auth/logout', {});
  await page.getByRole('button', { name: '账户', exact: true }).click();
  await page.getByRole('button', { name: '退出登录', exact: true }).click();
  await expect(page.getByLabel('账号', { exact: true })).toBeVisible();
  await expect.poll(() => deployment.sql(
    "select count(*)=2 and bool_and(cleanup_state='CONFIRMED') from enterprise_ai_session_key"
  ), { timeout: 45_000 }).toBe('t');
  expect(await deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"')).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_desktop_session where revoked_at is not null')).toBe('2');
  expect(await traffic()).toEqual({ generates: 0, calls: 1 });
  checkpoint('original-claimed-and-undelivered-keys-revoked-at-logout');

  const fresh = await desktopKeyRequest<Session>(deployment, 'auth/login', { login: 'native.employee', password });
  expect(fresh.sessionRef).not.toBe(pending.sessionRef);
  expect(fresh.sessionRef).not.toBe(originalRef);
  expect(fresh.modelCredential.state).toBe('READY');
  expect(Boolean(fresh.modelCredential.key)).toBe(true);
  await desktop('auth/logout', {}, fresh.token);
  await expect.poll(() => deployment.nativeSql('select count(*) from "LiteLLM_VerificationToken"'), { timeout: 45_000 }).toBe('0');
  expect(await traffic()).toEqual({ generates: 1, calls: 1 });
  checkpoint('explicit-fresh-login-gets-one-new-key-and-cleans-it-up');
  Object.assign(proof, { accepted: true, originalExpiryPreserved: true, migrationHistoryPreserved: true,
    coordinationRedisDb: 2, aofPersisted: true, newKeyCreatesBeforeFreshLogin: 0, freshLoginKeyCreates: 1,
    desktopAccountRechecked: true, originalThreadResumed: true, originalKeysRevoked: 2, postCutoverSyntheticUpstreamCalls: 1 });
}
