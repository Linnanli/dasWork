import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:https';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { setTimeout as pause } from 'node:timers/promises';
import { binaryPath, bounded, listen, close, reply } from '../../../../../desktop-app/scripts/verify-native-provider-key-refresh.mjs';
import { createPrimaryRuntimeLocalTls } from '../../../../../desktop-app/scripts/lib/primary-runtime-local-tls.mjs';

const root = fileURLToPath(new URL('../../../../../', import.meta.url));
const out = fileURLToPath(new URL('../', import.meta.url));
const round = process.argv[2];
assert.match(round ?? '', /^[1-9][0-9]*$/);
const output = join(out, 'cold-history-round' + round + '.json');
await assert.rejects(readFile(output), { code: 'ENOENT' });
const requireDesktop = createRequire(join(root, 'desktop-app/package.json'));
const scratch = await mkdtemp(join(tmpdir(), 'daswork-native-initialize-'));
const owned = join(scratch, 'daswork-native-session-desktop-main-creation');
await mkdir(owned, { mode: 0o700 });
const report = {
  generatedAt: new Date().toISOString(), scope: 'controlled-production-cold-history-after-http422',
  electronUiUsed: false, javaOrLiteLlmUsed: false, paidProviderCalls: 0, strictTls: true,
  historicalTimeoutCauseProven: false, failedPositionAcceptanceTested: false,
  events: [], exchanges: [], channelConnections: [], activityReads: []
};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const controller = new AbortController();
let creation, host, lease, channel, history, server, phase = 'SETUP', socketSequence = 0;
const channels = new Set();
// Observe only loopback socket lifecycle and byte counts; never decode channel contents.
const originalCreateServer = net.createServer;
net.createServer = function (...args) {
  const result = originalCreateServer.apply(this, args);
  channels.add(result);
  result.on('connection', socket => {
    const record = { sequence: ++socketSequence, phase, openedAt: new Date().toISOString(),
      receivedBytes: 0, writtenBytes: 0, errorCode: null };
    report.channelConnections.push(record);
    socket.on('data', bytes => { record.receivedBytes += bytes.length; });
    socket.on('error', error => { record.errorCode = /^[A-Z_]+$/.test(error.code ?? '') ? error.code : 'OTHER'; });
    socket.on('close', () => { record.closedAt = new Date().toISOString(); record.writtenBytes = socket.bytesWritten; });
  });
  return result;
};
try {
  const bundle = join(scratch, 'creation.cjs');
  const entry = join(scratch, 'entry.ts');
  await writeFile(entry, ['taskExecution/NativeCreation.ts', 'taskExecution/NativeCredentialChannel.ts', 'taskExecution/NativeThreadHost.ts', 'codexRun/HostCodexConnection.ts']
    .map(path => 'export * from ' + JSON.stringify(join(root, 'desktop-app/src/main', path))).join('\n'));
  await requireDesktop('esbuild').build({ entryPoints: [entry],
    outfile: bundle, platform: 'node', format: 'cjs', bundle: true, external: ['electron'], logLevel: 'silent' });
  const childProcesses = requireDesktop('node:child_process');
  const originalExecFile = childProcesses.execFile;
  report.helperProbes = [];
  childProcesses.execFile = function (...args) {
    const callback = args.at(-1), started = performance.now();
    if (typeof callback === 'function' && args[1]?.at(-1) === '--probe') {
      args[args.length - 1] = (error, stdout, stderr) => {
        report.helperProbes.push({ phase, elapsedMs: Math.round(performance.now() - started),
          nodeMode: args[2]?.env?.ELECTRON_RUN_AS_NODE === '1', code: error?.code ?? 0,
          killed: error?.killed ?? false, stdoutBytes: Buffer.byteLength(stdout ?? ''), stderrBytes: Buffer.byteLength(stderr ?? '') });
        callback(error, stdout, stderr);
      };
    }
    return originalExecFile.apply(this, args);
  };
  const { NativeCreation, nativeCreationLaunch, NativeCredentialChannel, HostCodexConnection, NativeThreadHost } = requireDesktop(bundle);
  report.runnerSha256 = sha(await readFile(fileURLToPath(import.meta.url)));
  const native = binaryPath(), electron = requireDesktop('electron');
  const helper = join(root, 'desktop-app/resources/enterprise-native/credential-helper.mjs');
  report.binarySha256 = sha(await readFile(native));
  report.helperSha256 = sha(await readFile(helper));
  report.mainBundleSha256 = sha(await readFile(bundle));
  report.nativeVersion = execFileSync(native, ['--version'], { encoding: 'utf8', timeout: 10000 }).trim();
  assert.equal(report.binarySha256, '2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e');
  assert.equal(report.helperSha256, '2208f32eb23c789ae958b324f25b338f0ae22c9246e403a7d4dc0a4c0ef8955a');
  const tls = await createPrimaryRuntimeLocalTls(scratch);
  const token = 'sk-' + randomUUID(), expiresAt = new Date(Date.now() + 600000).toISOString();
  const identity = { clientTaskId: randomUUID(), enterpriseId: randomUUID(), subjectId: '42', sessionRef: randomUUID() };
  server = createServer({ key: await readFile(tls.keyPath), cert: await readFile(tls.certPath) }, (request, response) => {
    request.resume();
    const originalCredentialMatched = request.headers.authorization === 'Bearer ' + token;
    const endpoint = new URL(request.url, 'https://localhost').pathname;
    const status = !originalCredentialMatched ? 400 : phase === 'REJECT' && endpoint === '/v1/responses' ? 422 : 200;
    report.exchanges.push({ phase, status, method: request.method,
      endpoint: /^\/v1\/(responses(?:\/compact)?|models)$/.test(endpoint) ? endpoint : 'OTHER',
      authorizationPresent: Boolean(request.headers.authorization),
      originalCredentialMatched, observedAt: new Date().toISOString() });
    if (status === 200 && endpoint === '/v1/models') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data: [{ id: 'dw-model-1-r1-p1', object: 'model', created: 0, owned_by: 'controlled' }] }));
    } else if (status === 200) reply(response, 'controlled-' + report.exchanges.length, 'CONTROLLED_MAIN_OK');
    else { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify({ error: {
      message: status === 422 ? 'Budget has been exceeded!' : 'No api key passed in.',
      type: status === 422 ? 'budget_exceeded' : 'auth_error', code: status === 422 ? 'budget_exceeded' : 'no_api_key' } })); }
  });
  const port = await listen(server);
  const quoted = value => "'" + value.replaceAll("'", "'\\''") + "'";
  const launcher = join(owned, 'app-server');
  await writeFile(launcher, '#!/bin/sh\n' +
    'if [ "$1" = "--version" ]; then exec ' + quoted(native) + ' --version; fi\n' +
    'export SSL_CERT_FILE=' + quoted(tls.caPath) + '\n' +
    'export MANAGEMENT_NATIVE_SESSION=true MANAGEMENT_NATIVE_AUTH_CORRELATION=true\n' +
    'exec ' + quoted(process.execPath) + ' ' + quoted(join(root, 'management/frontend/tests/fixtures/native-app-server-observer.mjs')) +
    ' ' + quoted(owned) + ' ' + quoted(native) + ' "$@"\n', { mode: 0o700 });
  const inherited = { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, LANG: 'en_US.UTF-8', CODEX_APP_SERVER_BIN: launcher };
  const paths = { helperPath: helper, nodeExecutable: electron };
  const source = () => {
    const intent = { schemaVersion: 3, profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V3',
      creationOperationId: randomUUID(), ...identity, sessionExpiresAt: expiresAt };
    return { intent, receipt: { ...intent, profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V3', authVersion: '1',
      serviceId: 'controlled', gatewayId: 'controlled', inferenceBaseUrl: `https://127.0.0.1:${port}/v1`,
      providerId: 'daswork_enterprise', wireApi: 'responses', requiresOpenaiAuth: false, supportsWebsockets: false,
      requestMaxRetries: 0, streamMaxRetries: 0, requiresExplicitModelAtTurnStart: true,
      credentialContract: 'LITELLM_SESSION_V1', requestAdmissionProfile: 'LITELLM_SESSION_ADMISSION_V1',
      issuedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 59000).toISOString(),
      runtimeQualified: false, executionAuthorized: false } };
  };
  const session = { baseUrl: 'https://synthetic-enterprise.example', token: 'synthetic-business-token',
    enterpriseId: identity.enterpriseId, sessionRef: identity.sessionRef, purpose: 'NORMAL', expiresAt,
    user: { id: identity.subjectId, login: 'fixture', name: 'Fixture', role: 'EMPLOYEE', state: 'ACTIVE', version: 1 },
    modelCredential: { contract: 'LITELLM_SESSION_V1', state: 'READY', key: token,
      expiresAt: new Date(Date.parse(expiresAt) + 30000).toISOString() } };
  const startInput = bootstrap => ({ bootstrap, authorityExpiresAt: expiresAt,
    signal: controller.signal, requireCurrent() {} });
  const layout = source();
  let id, position;
  for (const [index, nextPhase] of ['WARM', 'REJECT'].entries()) {
    phase = nextPhase;
    const start = performance.now();
    creation = index === 0
      ? await bounded(NativeCreation.start(owned, paths, inherited, startInput(layout)), 'CREATION_START_TIMEOUT', 45000)
      : await bounded(NativeCreation.resume(owned, paths, inherited, { ...startInput(source()), layout,
          nativeThreadId: id, closedPosition: position }), 'CREATION_RESUME_TIMEOUT', 45000);
    if (id) assert.equal(creation.id, id);
    else id = creation.id;
    report.events.push({ phase, kind: 'CREATION_READY', elapsedMs: Math.round(performance.now() - start) });
    creation.consumeSession(id, session, controller.signal);
    const originalRequest = creation.lease.client.request.bind(creation.lease.client);
    creation.lease.client.request = async (...args) => {
      const result = await originalRequest(...args);
      if (args[0] === 'thread/read' || args[0] === 'thread/turns/list') {
        report.activityReads.push({ phase, method: args[0],
          threadStatus: result.thread?.status?.type ?? null,
          environmentCount: result.thread?.environments?.length ?? null,
          turnStatuses: Array.isArray(result.data) ? result.data.map(turn => turn.status) : null });
      }
      return result;
    };
    const result = await bounded(creation.turn(id, {
      model: 'dw-model-1-r1-p1', text: 'Reply with the controlled local response.', signal: controller.signal,
      requireCurrent() {}, requireActivityCurrent() {}, async onKnownTurn() {}, onTerminal() {}
    }), 'CREATION_TURN_TIMEOUT', 45000);
    report.events.push({ phase, kind: 'TURN_TERMINAL', status: result.status, activityEvidencePresent: Boolean(result.activityEvidence) });
    assert.equal(result.status, nextPhase === 'REJECT' ? 'failed' : 'completed');
    if (nextPhase === 'REJECT') {
      // Failed native threads report systemError; do not manufacture an accepted idle position.
      await creation.close();
      creation = undefined;
      report.events.push({ phase, kind: 'FAILED_CREATION_CLOSED' });
      continue;
    }
    assert(result.activityEvidence);
    position = { nativeThreadId: result.activityEvidence.nativeThreadId,
      nativeTurnId: result.activityEvidence.nativeTurnId, nativeResult: result.activityEvidence.nativeResult };
    await creation.retireForResume(id, position);
    creation = undefined;
    report.events.push({ phase, kind: 'CREATION_RETIRED' });
  }
  phase = 'POST_422_COLD_HISTORY';
  history = new NativeThreadHost(owned, inherited, paths);
  const readStart = performance.now();
  await bounded(history.withHistory(id, layout, async client => { await client.readThread(id, { includeTurns: true }); await client.getThreadGoal(id); }), 'COLD_HISTORY_READ_TIMEOUT', 45000);
  report.events.push({ phase, kind: 'COLD_HISTORY_READ_COMPLETED', elapsedMs: Math.round(performance.now() - readStart) });
  const metadataHost = await [...history.metadata.values()][0];
  lease = await metadataHost.acquireLease();
  const discoveryStart = performance.now();
  await bounded(lease.client.request('model/list', { cursor: null, includeHidden: false }), 'COLD_MODEL_DISCOVERY_TIMEOUT', 15000);
  report.events.push({ phase, kind: 'COLD_MODEL_DISCOVERY_COMPLETED', elapsedMs: Math.round(performance.now() - discoveryStart) });
  await lease.release();
  lease = undefined;
  await history.shutdown();
  history = undefined;
  assert.deepEqual(report.exchanges.filter(x => x.method === 'POST' && x.endpoint === '/v1/responses')
    .map(x => [x.phase, x.status, x.originalCredentialMatched]), [['WARM', 200, true], ['REJECT', 422, true]]);
  report.status = 'PASSED';
} catch (error) {
  report.status = 'FAILED';
  report.failure = { phase, name: error.name, code: error.code ?? null,
    message: String(error.message).replace(/sk-[A-Za-z0-9_-]+/g, '<redacted>') };
} finally {
  await creation?.close().catch(() => undefined);
  await history?.shutdown().catch(() => undefined);
  await lease?.release().catch(() => undefined);
  await host?.shutdown().catch(() => undefined);
  await channel?.close().catch(() => undefined);
  controller.abort();
  net.createServer = originalCreateServer;
  if (server) await close(server);
  const pids = (await readFile(join(owned, 'native-pids'), 'utf8').catch(() => '')).trim().split('\n').map(Number).filter(pid => pid > 1);
  const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  for (let attempt = 0; attempt < 100 && pids.some(alive); attempt++) await pause(100);
  report.nativeProcesses = pids.length;
  report.nativeProcessesRemaining = pids.filter(alive).length;
  for (const name of ['native-auth-correlation.jsonl', 'native-auth-observations.jsonl']) {
    const raw = await readFile(join(owned, name), 'utf8').catch(() => '');
    if (raw) await writeFile(join(out, 'cold-history-round' + round + '-' + name), raw, { mode: 0o600 });
  }
  report.openChannelServers = [...channels].filter(channel => channel.listening).length;
  report.completedAt = new Date().toISOString();
  if (report.nativeProcessesRemaining || report.openChannelServers) report.status = 'FAILED';
  await writeFile(output, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
  if (!report.nativeProcessesRemaining && !report.openChannelServers) await rm(scratch, { recursive: true, force: true });
}
console.log(JSON.stringify({ status: report.status, failure: report.failure ?? null,
  exchanges: report.exchanges.map(x => [x.phase, x.status]), nativeProcessesRemaining: report.nativeProcessesRemaining }));
if (report.status !== 'PASSED') process.exitCode = 1;
