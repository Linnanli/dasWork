import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:https';
import { createRequire } from 'node:module';
import net from 'node:net';
import childProcess from 'node:child_process';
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
const output = join(out, 'main-driver-budget-round' + round + '.json');
await assert.rejects(readFile(output), { code: 'ENOENT' });
const requireDesktop = createRequire(join(root, 'desktop-app/package.json'));
const scratch = await mkdtemp(join(tmpdir(), 'daswork-native-initialize-'));
const owned = join(scratch, 'daswork-native-session-desktop-main-creation');
await mkdir(owned, { mode: 0o700 });
const report = {
  generatedAt: new Date().toISOString(), scope: 'current-production-native-driver-budget-terminal-and-closure-only',
  electronUiUsed: false, javaOrLiteLlmUsed: false, paidProviderCalls: 0, strictTls: true,
  historicalTimeoutCauseProven: false, failedPositionAcceptanceTested: false,
  events: [], exchanges: [], channelConnections: [], activityReads: []
};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const controller = new AbortController();
let creation, host, lease, channel, server, phase = 'SETUP', socketSequence = 0;
const channels = new Set();
// Observe only loopback socket lifecycle and byte counts; never decode channel contents.
const originalExecFile = childProcess.execFile;
childProcess.execFile = function (...args) {
  if (Array.isArray(args[1]) && args[1].includes('--probe') && typeof args.at(-1) === 'function') {
    const callback = args.at(-1), started = performance.now(), options = args[2];
    args[args.length - 1] = (error, stdout, stderr) => {
      (report.helperProbes ??= []).push({ elapsedMs: Math.round(performance.now() - started),
        code: error?.code ?? null, signal: error?.signal ?? null, killed: error?.killed ?? false,
        stdoutBytes: Buffer.byteLength(stdout ?? ''), stderrBytes: Buffer.byteLength(stderr ?? ''),
        exactReady: stdout === 'READY\n', electronNodeMode: options?.env?.ELECTRON_RUN_AS_NODE === '1',
        channelEnvironmentNames: Object.keys(options?.env ?? {}).filter(name => /CREDENTIAL|CHANNEL/.test(name)),
        stderrClassifications: ['ENOENT','EACCES','EPERM','MODULE_NOT_FOUND','command_timeout','credential_channel_unavailable']
          .filter(code => String(stderr).includes(code)) });
      callback(error, stdout, stderr);
    };
  }
  return originalExecFile.apply(this, args);
};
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
  await writeFile(entry, ['taskExecution/NativeCreation.ts', 'taskExecution/NativeCredentialChannel.ts', 'codexRun/HostCodexConnection.ts', 'codexRun/NativeCodexRunDriver.ts', 'taskExecution/WorkbenchActivity.ts']
    .map(path => 'export * from ' + JSON.stringify(join(root, 'desktop-app/src/main', path))).join('\n'));
  await requireDesktop('esbuild').build({ entryPoints: [entry],
    outfile: bundle, platform: 'node', format: 'cjs', bundle: true, external: ['electron'], logLevel: 'silent' });
  const { NativeCreation, nativeCreationLaunch, NativeCredentialChannel, HostCodexConnection, NativeCodexRunDriver, verifyClosedWorkbenchPosition } = requireDesktop(bundle);
  report.runnerSha256 = sha(await readFile(fileURLToPath(import.meta.url)));
  const native = binaryPath(), electron = process.argv.includes('--node-helper') ? process.execPath : requireDesktop('electron');
  report.helperRuntime = process.argv.includes('--node-helper') ? 'NODE_DIAGNOSTIC_ONLY' : 'ELECTRON_PRODUCTION_EXECUTABLE';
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
    creation = index === 0
      ? await bounded(NativeCreation.start(owned, paths, inherited, startInput(layout)), 'CREATION_START_TIMEOUT', 45000)
      : await bounded(NativeCreation.resume(owned, paths, inherited, { ...startInput(source()), layout,
          nativeThreadId: id, closedPosition: position }), 'CREATION_RESUME_TIMEOUT', 45000);
    const connection = creation.connection('dw-model-1-r1-p1');
    const originalRequest = connection.client.request.bind(connection.client);
    connection.client.request = async (...args) => {
      const result = await originalRequest(...args);
      if (args[0] === 'thread/read' || args[0] === 'thread/turns/list') report.activityReads.push({ phase,
        method: args[0], threadStatus: result.thread?.status?.type ?? null,
        turnStatuses: Array.isArray(result.data) ? result.data.map(turn => turn.status) : null });
      return result;
    };
    let terminal, evidence, done;
    const finished = new Promise(resolve => { done = resolve; });
    const context = { ...connection, purpose: 'persistent-chat', authoritySignal: controller.signal,
      onSessionCreated() {}, requireCurrent() {}, async requireModelCurrent() {},
      async onThreadBound(threadId) {
        if (id) assert.equal(threadId, id); else id = threadId;
        connection.bindThread(threadId);
        creation.consumeSession(threadId, session, controller.signal);
      },
      async beforeExecution() {}, async recordTurn() {},
      async onTerminal(turn, accepted) { terminal = turn; evidence = accepted; },
      async onStop() {}, async finish(error) { done(error); },
      loadTask(threadId) { return connection.client.request('thread/read', { threadId, includeTurns: true }); }
    };
    const messageId = randomUUID();
    const run = new NativeCodexRunDriver({ command: native, args: [] }).start({
      context, ...connection.settings, modelId: 'dw-model-1-r1-p1',
      messages: [{ id: messageId, role: 'user', parts: [{ type: 'text', text: 'Return the controlled local text.' }] }],
      clientUserMessageId: messageId, signal: controller.signal
    });
    const sessionResult = run.session.catch(error => error);
    await bounded((async () => { for await (const event of run.events) {
      if (['finish','error'].includes(event.type)) report.events.push({ phase, kind: 'RUN_EVENT', type: event.type });
    } })(), 'DRIVER_RUN_TIMEOUT', 45000);
    await sessionResult;
    const failure = await bounded(finished, 'DRIVER_FINISH_TIMEOUT', 5000);
    assert.equal(failure, undefined);
    report.events.push({ phase, kind: 'TURN_TERMINAL', status: terminal?.status, activityEvidencePresent: Boolean(evidence) });
    assert.equal(terminal?.status, nextPhase === 'REJECT' ? 'failed' : 'completed');
    if (nextPhase === 'REJECT') {
      report.failedPositionAcceptanceTested = true;
      const metadata = await connection.client.request('thread/read', { threadId: id, includeTurns: false });
      const tail = await connection.client.request('thread/turns/list', { threadId: id, cursor: null, limit: 1,
        sortDirection: 'desc', itemsView: 'notLoaded' });
      report.failedTail = { threadStatus: metadata.thread.status.type, turnStatus: tail.data[0].status,
        originalTurnMatched: tail.data[0].id === terminal.id, closureEvidencePresent: Boolean(evidence) };
      assert.equal(report.failedTail.originalTurnMatched, true);
      assert.equal(report.failedTail.turnStatus, 'failed');
      // Observe the production check on actual failed facts; never invent or persist CLOSED.
      try {
        await verifyClosedWorkbenchPosition((method, params) => connection.client.request(method, params), id,
          { nativeThreadId: id, nativeTurnId: terminal.id, nativeResult: 'FAILED' }, () => {}, connection.closure.scope);
        report.failedTail.productionClosureAccepted = true;
      } catch { report.failedTail.productionClosureAccepted = false; }
      report.recoveryAttempted = false;
      report.recoveryBoundary = evidence ? 'CLOSURE_AVAILABLE' : 'NO_ACCEPTED_CLOSURE_DO_NOT_START_REPLACEMENT';
      await creation.close(); creation = undefined;
      continue;
    }
    assert(evidence);
    position = { nativeThreadId: evidence.nativeThreadId, nativeTurnId: evidence.nativeTurnId,
      nativeResult: evidence.nativeResult };
    await creation.retireForResume(id, position); creation = undefined;
  }
  phase = 'POST_422_INITIALIZE';
  channel = await NativeCredentialChannel.createSession({
    session: { enterpriseId: identity.enterpriseId, subjectId: identity.subjectId, sessionRef: identity.sessionRef },
    authorityExpiresAt: expiresAt, signal: controller.signal, requireCurrent() {}, async onInvalidated() {}
  });
  const launch = await nativeCreationLaunch(owned, layout, paths, inherited, false);
  launch.env = { ...launch.env, ...channel.launchEnvironment() };
  await promisify(execFile)(electron, [helper, '--probe'], { env: launch.env, timeout: 3000, maxBuffer: 1024 });
  report.events.push({ phase, kind: 'PRODUCTION_HELPER_PROBE_READY' });
  host = new HostCodexConnection(launch);
  lease = await bounded(host.acquireLease(), 'POST_422_HOST_INITIALIZE_TIMEOUT', 45000);
  report.events.push({ phase, kind: 'PRODUCTION_HOST_INITIALIZED' });
  const emptyStart = performance.now();
  await assert.rejects(promisify(execFile)(electron, [helper, '--get'], { env: launch.env, timeout: 3000, maxBuffer: 1024 }),
    error => error.code === 1 && !error.killed);
  report.events.push({ phase, kind: 'EMPTY_CREDENTIAL_HELPER_EXITED', commandExitCode: 1,
    elapsedMs: Math.round(performance.now() - emptyStart) });
  assert.deepEqual(report.exchanges.filter(x => x.method === 'POST' && x.endpoint === '/v1/responses')
    .map(x => [x.phase, x.status, x.originalCredentialMatched]), [['WARM', 200, true], ['REJECT', 422, true]]);
  report.status = 'OBSERVATION_COMPLETED';
} catch (error) {
  report.status = 'FAILED';
  report.failure = { phase, name: error.name, code: error.code ?? null,
    message: String(error.message).replace(/sk-[A-Za-z0-9_-]+/g, '<redacted>') };
} finally {
  await creation?.close().catch(() => undefined);
  await lease?.release().catch(() => undefined);
  await host?.shutdown().catch(() => undefined);
  await channel?.close().catch(() => undefined);
  controller.abort();
  net.createServer = originalCreateServer;
  childProcess.execFile = originalExecFile;
  if (server) await close(server);
  const pids = (await readFile(join(owned, 'native-pids'), 'utf8').catch(() => '')).trim().split('\n').map(Number).filter(pid => pid > 1);
  const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  for (let attempt = 0; attempt < 100 && pids.some(alive); attempt++) await pause(100);
  report.nativeProcesses = pids.length;
  report.nativeProcessesRemaining = pids.filter(alive).length;
  for (const name of ['native-auth-correlation.jsonl', 'native-auth-observations.jsonl']) {
    const raw = await readFile(join(owned, name), 'utf8').catch(() => '');
    if (raw) await writeFile(join(out, 'main-driver-budget-round' + round + '-' + name), raw, { mode: 0o600 });
  }
  report.openChannelServers = [...channels].filter(channel => channel.listening).length;
  report.completedAt = new Date().toISOString();
  if (report.nativeProcessesRemaining || report.openChannelServers) report.status = 'FAILED';
  await writeFile(output, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
  if (!report.nativeProcessesRemaining && !report.openChannelServers) await rm(scratch, { recursive: true, force: true });
}
console.log(JSON.stringify({ status: report.status, failure: report.failure ?? null,
  exchanges: report.exchanges.map(x => [x.phase, x.status]), nativeProcessesRemaining: report.nativeProcessesRemaining }));
if (report.status !== 'OBSERVATION_COMPLETED') process.exitCode = 1;
