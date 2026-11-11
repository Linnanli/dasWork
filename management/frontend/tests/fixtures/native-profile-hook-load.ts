import { readFile } from 'node:fs/promises';
import { Agent, request } from 'node:https';
import { join } from 'node:path';
import { expect, password, type Enterprise } from './enterprise.js';
import type { NativeProfileDeployment } from './native-profile-deployment.js';
import { desktopKeyRequest, type Session } from './native-profile-key-delivery.js';

const concurrency = 4;
const warmupCount = 8;
const measuredCount = 24;
const route = '/enterprise/internal/ai/session-admission';

function timings(samples: number[]) {
  const ordered = [...samples].sort((a, b) => a - b);
  const round = (value: number) => Number(value.toFixed(3));
  const percentile = (quantile: number) => round(ordered[Math.ceil(ordered.length * quantile) - 1]);
  return ordered.length ? { count: ordered.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95) } : { count: 0 };
}

export async function verifyNativeHookLoad({ deployment, admin, employeeId, modelId, checkpoint, proof }: {
  deployment: NativeProfileDeployment;
  admin: Enterprise;
  employeeId: string;
  modelId: string;
  checkpoint(name: string): void;
  proof: Record<string, unknown>;
}) {
  expect(deployment.profileEvidence.productionImagesUsed).toBe(true);
  const env = deployment.env as NodeJS.ProcessEnv;
  const tlsRoot = env.TEST_NATIVE_TLS_ROOT!;
  const ca = await readFile(join(tlsRoot, 'ca.crt'));
  await expect.poll(async () => {
    const response = await fetch(deployment.baseURL + '/api/enterprise/ai/grants/USER/' + employeeId + '/session-sync', {
      headers: { Authorization: 'Bearer ' + admin.token, 'X-Daswork-AI-Contract': 'LITELLM_SESSION_V1' },
      signal: AbortSignal.timeout(5_000)
    });
    if (response.status === 409) return null;
    expect(response.status, 'Current employee permission projection').toBe(200);
    const state = (await response.json()).data;
    return [state.sessions, state.keyIdentityUnknown, state.nativeReadbackMatched];
  }, { timeout: 15_000 }).toEqual([0, 0, 0]);
  const session = await desktopKeyRequest<Session>(deployment, 'auth/login', { login: 'native.employee', password });
  expect(session.modelCredential.state, session.modelCredential.reasonCode).toBe('READY');
  const key = session.modelCredential.key!;
  expect(/^sk-[a-zA-Z0-9_-]{16,256}$/.test(key)).toBe(true);

  const runtimeLogs = () => deployment.compose(['logs', '--no-color', 'litellm']);
  const javaSamples = async () => (await deployment.compose(['exec', '-T', 'backend', 'cat', '/tmp/daswork-hook-load.log']))
    .split('\n').flatMap(line => line.startsWith('POST ' + route + ' ') ? [line.split(' ').slice(-2).map(Number)] : []);
  const pgSamples = async () => (await deployment.sql(`select coalesce(sum(calls),0),coalesce(sum(total_exec_time),0)
    from pg_stat_statements where query like 'select s.ref::text,s.actor_id,s.auth_version from enterprise_ai_session_key k%'
    or (query like 'with origin as materialized%' and query like '%as origin_checked_at%' and query not like '%for update of s%')`))
    .split('|').map(Number);
  const redisSamples = async () => {
    const output = await deployment.compose(['exec', '-T', 'redis', 'sh', '-c',
      'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli INFO commandstats']);
    return Object.fromEntries([...output.matchAll(/^cmdstat_(get|exists|mget|hget|hmget|hgetall):calls=(\d+),usec=(\d+)/gm)]
      .map(([, command, calls, usec]) => [command, [Number(calls), Number(usec)]]));
  };
  const snapshot = () => Promise.all([runtimeLogs(), javaSamples(), pgSamples(), redisSamples()]);
  const waitNative = async (source: string) => {
    await expect.poll(async () => {
      const latest = (await runtimeLogs()).split('\n').filter(line => line.includes('DASWORK_TEST_HOOK_SOURCE ')).at(-1);
      if (!latest?.includes(source)) return false;
      return await deployment.compose(['exec', '-T', 'litellm', 'python', '-c',
        'import ssl,urllib.request; print(urllib.request.urlopen("https://localhost:4000/health/liveliness",context=ssl.create_default_context(cafile="/test-native/ca.crt"),timeout=2).status)'])
        .then(result => result === '200', () => false);
    }, { timeout: 120_000 }).toBe(true);
  };
  const call = (url: URL, agent: Agent) => new Promise<number>((resolve, reject) => {
    const start = performance.now();
    const body = JSON.stringify({
      model: 'dw-model-' + modelId, input: 'Reply with session-chain-ok.', max_output_tokens: 128, stream: true
    });
    const req = request(url, { ca, agent, method: 'POST', signal: AbortSignal.timeout(15_000),
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), Authorization: 'Bearer ' + key } }, response => {
      let text = '';
      let firstToken: number | undefined;
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => {
        text += chunk;
        if (firstToken === undefined && text.includes('response.output_text.delta')) firstToken = performance.now() - start;
      });
      response.on('error', reject);
      response.on('end', () => {
        if (response.statusCode === 200 && firstToken !== undefined && text.includes('response.completed')) {
          resolve(firstToken);
          return;
        }
        const categories = [
          ['session', /NATIVE_SESSION_|api key/i],
          ['model', /invalid model|model.*not (found|available|allowed)|no healthy deployment/i],
          ['budget', /budget|reservation/i],
          ['upstream', /openai(exception|error)|upstream/i],
          ['payload', /invalid request|validation error|content.length|malformed/i]
        ] as const;
        const category = categories.find(([, pattern]) => pattern.test(text))?.[0] ?? 'unknown';
        reject(new Error(`Hook load response incomplete (HTTP ${response.statusCode}, ${category}, token ${firstToken !== undefined})`));
      });
    });
    req.on('error', reject);
    req.end(body);
  });
  const workload = async (url: URL, count: number, agent: Agent) => {
    const firstTokens: number[] = [];
    for (let offset = 0; offset < count; offset += concurrency)
      firstTokens.push(...await Promise.all(Array.from({ length: concurrency }, () => call(url, agent))));
    return firstTokens;
  };

  await deployment.sql('create extension if not exists pg_stat_statements');
  const readHookSamples = (logs: string) => [...logs.matchAll(/DASWORK_TEST_HOOK_LOAD (\{[^\r\n]+\})/g)]
    .map(match => JSON.parse(match[1]) as { phase: string | null; totalMs: number });
  const countUpstream = (logs: string) => (logs.match(/DASWORK_SESSION_SYNTHETIC_CALL /g) ?? []).length;
  await waitNative('/opt/daswork-policy/daswork_native_policy/control.py');
  const authority = await deployment.compose(['port', 'litellm', '4000']);
  expect(authority).toMatch(/^127\.0\.0\.1:[0-9]+$/);
  const url = new URL('https://' + authority + '/v1/responses');
  const agent = new Agent({ keepAlive: true, maxSockets: concurrency });
  try {
    for (let i = 0; i < warmupCount; i++) await call(url, agent);
    const [logsBefore, javaBefore, pgBefore, redisBefore] = await snapshot();
    const firstTokens = await workload(url, measuredCount, agent);
    const [logsAfter, javaAfter, pgAfter, redisAfter] = await snapshot();
    const hooks = readHookSamples(logsAfter).slice(readHookSamples(logsBefore).length);
    const java = javaAfter.slice(javaBefore.length);
    const hookPhases: Record<string, number> = {};
    for (const { phase } of hooks) hookPhases[phase ?? 'unknown'] = (hookPhases[phase ?? 'unknown'] ?? 0) + 1;
    const upstreamCalls = countUpstream(logsAfter) - countUpstream(logsBefore);
    const javaSucceeded = java.filter(([status, usec]) => status === 200 && usec >= 0).length;
    const pgCalls = pgAfter[0] - pgBefore[0];
    const redis = Object.entries(redisAfter).flatMap(([command, [calls, usec]]) => {
      const [previousCalls, previousUsec] = redisBefore[command] ?? [0, 0];
      return calls > previousCalls ? [{ command, calls: calls - previousCalls, serverUsec: usec - previousUsec }] : [];
    });
    const evidence = { upstreamCalls, hookPhases, javaSucceeded, firstToken: timings(firstTokens), hook: timings(hooks.map(s => s.totalMs)),
      java: timings(java.map(([, usec]) => usec / 1000)), postgres: { calls: pgCalls, execMs: pgAfter[1] - pgBefore[1] }, redis };
    console.log('NATIVE_HOOK_LOAD_ROUND ' + JSON.stringify(evidence));
    expect(upstreamCalls).toBe(measuredCount);
    expect(hooks.length).toBe(measuredCount);
    expect(javaSucceeded).toBe(hooks.length);
    expect(pgCalls).toBe(3 * hooks.length);
    expect(redis.reduce((sum, metric) => sum + metric.calls, 0)).toBeGreaterThanOrEqual(hooks.length);
    checkpoint('fixed-load-https-hook');
    Object.assign(proof, { concurrency, warmupCount, measuredCount,
      nativeImage: env.MANAGEMENT_NATIVE_EXPECTED_IMAGE_ID,
      productionImages: deployment.profileEvidence.actualProductionImageIds, evidence, accepted: true });
  } finally {
    agent.destroy();
  }
  await desktopKeyRequest(deployment, 'auth/logout', {}, session.token);
}
