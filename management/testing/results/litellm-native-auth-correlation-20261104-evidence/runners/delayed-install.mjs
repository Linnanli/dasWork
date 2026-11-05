import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:https';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { AppServerClient, StdioTransport } from '../../../../../desktop-app/vendors/codex-app-server-client/dist/index.js';
import { binaryPath, bounded, listen, close, reply } from '../../../../../desktop-app/scripts/verify-native-provider-key-refresh.mjs';
import { createPrimaryRuntimeLocalTls } from '../../../../../desktop-app/scripts/lib/primary-runtime-local-tls.mjs';
import manifest from '../../../../../desktop-app/vendors/codex-app-server-client/protocol-manifest.json' with { type: 'json' };

const root = fileURLToPath(new URL('../../../../../', import.meta.url));
const out = fileURLToPath(new URL('../', import.meta.url));
const round = process.argv[2];
assert.match(round ?? '', /^[2-9][0-9]*$/);
const output = join(out, 'delayed-install-round' + round + '.json');
await assert.rejects(readFile(output), { code: 'ENOENT' });
const requireDesktop = createRequire(join(root, 'desktop-app/package.json'));
const { build } = requireDesktop('esbuild');
const electron = requireDesktop('electron');
const scratch = await mkdtemp(join(tmpdir(), 'daswork-native-auth-correlation-'));
const owned = join(scratch, 'daswork-native-session-desktop-delayed-install');
await mkdir(join(owned, 'home'), { recursive: true });
const report = { generatedAt: new Date().toISOString(), scope: 'controlled-delayed-session-install-real-native-production-channel-helper',
  originalIncidentRootCauseProven: false, desktopMainHostUsed: false, javaOrLiteLlmUsed: false,
  paidProviderCalls: 0, strictTls: true, events: [], exchanges: [] };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const source = new AbortController();
let channel, client, server, closed, closedEvent, turnNumber = 0;
let nativeClosed = false;
try {
  const bundle = join(scratch, 'channel.mjs');
  await build({ entryPoints: [join(root, 'desktop-app/src/main/taskExecution/NativeCredentialChannel.ts')],
    outfile: bundle, platform: 'node', format: 'esm', bundle: true, logLevel: 'silent' });
  const { NativeCredentialChannel, verifyNativeCredentialHelper, nativeCredentialShellEnvironmentPolicy } = await import(pathToFileURL(bundle).href);
  const helper = await verifyNativeCredentialHelper(join(root, 'desktop-app/resources/enterprise-native/credential-helper.mjs'));
  const native = binaryPath();
  report.helperSha256 = sha(await readFile(helper));
  report.channelSourceSha256 = sha(await readFile(join(root, 'desktop-app/src/main/taskExecution/NativeCredentialChannel.ts')));
  report.channelBundleSha256 = sha(await readFile(bundle));
  report.binarySha256 = sha(await readFile(native));
  report.nativeVersion = execFileSync(native, ['--version'], { encoding: 'utf8', timeout: 10000 }).trim();
  assert.equal(report.nativeVersion, 'codex-cli ' + manifest.schemaGenerator.version);
  assert.equal(report.binarySha256, '2499f139b9ef437f3733d41cd1bf35ceee40eb26e9b7d38e04fd27ab9364720e');
  const token = 'sk-' + randomUUID();
  const owner = { enterpriseId: randomUUID(), subjectId: '42', sessionRef: randomUUID() };
  const expiresAt = new Date(Date.now() + 600000).toISOString();
  channel = await NativeCredentialChannel.createSession({ session: owner, authorityExpiresAt: expiresAt,
    signal: source.signal, requireCurrent() {}, async onInvalidated() {} });
  const tls = await createPrimaryRuntimeLocalTls(scratch);
  server = createServer({ key: await readFile(tls.keyPath), cert: await readFile(tls.certPath) }, (request, response) => {
    request.resume();
    const present = Boolean(request.headers.authorization), matched = request.headers.authorization === 'Bearer ' + token;
    report.exchanges.push({ turnNumber, observedAt: new Date().toISOString(), authorizationPresent: present, originalCredentialMatched: matched,
      status: matched ? 200 : present ? 401 : 400 });
    if (!matched) response.writeHead(present ? 401 : 400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: 'No api key passed in.' } }));
    else reply(response, 'controlled-auth-correlation', { type: 'message', role: 'assistant', id: 'controlled-message',
      content: [{ type: 'output_text', text: 'controlled local success' }] });
  });
  const port = await listen(server);
  const env = { PATH: process.env.PATH, HOME: owned, USERPROFILE: owned, CODEX_HOME: join(owned, 'home'), TMPDIR: owned,
    MANAGEMENT_NATIVE_SESSION: 'true', MANAGEMENT_NATIVE_AUTH_CORRELATION: 'true', CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1',
    SSL_CERT_FILE: tls.caPath, NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost', RUST_LOG: 'error', ...channel.launchEnvironment() };
  const probe = await promisify(execFile)(electron, [helper, '--probe'], { env, timeout: 10000 });
  assert.equal(probe.stdout, 'READY\n');
  await writeFile(join(owned, 'home/config.toml'), '[features]\nrespect_system_proxy=false\n[analytics]\nenabled=false\n[feedback]\nenabled=false\n');
  const transport = new StdioTransport({ command: process.execPath,
    args: [join(root, 'management/frontend/tests/fixtures/native-app-server-observer.mjs'), owned, native, '--listen', 'stdio://'], cwd: owned, env });
  closedEvent = new Promise(resolve => { closed = resolve; });
  transport.on('close', () => { nativeClosed = true; closed(); });
  report.closedEventCreated = true;
  client = new AppServerClient(transport, { requestTimeoutMs: 30000 });
  await client.connect();
  await client.request('initialize', { clientInfo: manifest.initialize.clientInfo, capabilities: manifest.initialize.capabilities });
  await client.notification('initialized');
  const { thread } = await client.request('thread/start', { model: 'local-control', modelProvider: 'local_control', cwd: owned,
    ephemeral: true, approvalPolicy: 'never', sandbox: 'read-only', config: { model_provider: 'local_control',
      shell_environment_policy: nativeCredentialShellEnvironmentPolicy,
      model_providers: { local_control: { name: 'local_control', base_url: `https://127.0.0.1:${port}/v1`, wire_api: 'responses',
        requires_openai_auth: false, supports_websockets: false, request_max_retries: 0, stream_max_retries: 0,
        auth: { command: electron, args: [helper, '--get'], cwd: owned, timeout_ms: 3000, refresh_interval_ms: 1000 } } } } });
  channel.attachThread(thread.id);
  report.events.push({ kind: 'THREAD_CREATED_WITHOUT_KEY', observedAt: new Date().toISOString() });
  let resolveTurn;
  client.onNotification('turn/completed', result => resolveTurn?.(result));
  const turn = async () => {
    turnNumber++;
    const completion = new Promise(resolve => { resolveTurn = resolve; });
    await client.request('turn/start', { threadId: thread.id, input: [{ type: 'text', text: 'Controlled local correlation only.', text_elements: [] }] });
    const completed = await bounded(completion, 'CORRELATION_TURN_TIMEOUT', 30000);
    report.events.push({ kind: 'TURN_TERMINAL', turnNumber, status: completed.turn.status,
      errorInfo: completed.turn.error?.codexErrorInfo ?? null, observedAt: new Date().toISOString() });
    return completed.turn.status;
  };
  assert.equal(await turn(), 'failed');
  assert.deepEqual(report.exchanges.map(x => [x.turnNumber, x.status, x.authorizationPresent]), [[1, 400, false]]);
  channel.consumeSession({ baseUrl: 'https://synthetic-enterprise.example', token: 'synthetic-business-token',
    enterpriseId: owner.enterpriseId, sessionRef: owner.sessionRef,
    purpose: 'NORMAL', expiresAt, user: { id: owner.subjectId, login: 'fixture', name: 'Fixture', role: 'EMPLOYEE', state: 'ACTIVE', version: 1 },
    modelCredential: { contract: 'LITELLM_SESSION_V1', state: 'READY', key: token, expiresAt: new Date(Date.parse(expiresAt) + 30000).toISOString() } }, source.signal);
  report.events.push({ kind: 'ORIGINAL_SESSION_KEY_INSTALLED', observedAt: new Date().toISOString() });
  assert.equal(await turn(), 'completed');
  assert.deepEqual(report.exchanges.map(x => [x.turnNumber, x.status, x.originalCredentialMatched]), [[1, 400, false], [2, 200, true]]);
  await client.disconnect();
  await bounded(closedEvent, 'CORRELATION_NATIVE_CLOSE_TIMEOUT', 10000);
  report.correlation = (await readFile(join(owned, 'native-auth-correlation.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
  report.observations = (await readFile(join(owned, 'native-auth-observations.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
  const failedEnd = report.correlation.find(x => x.kind === 'TURN_COMPLETED' && x.status === 'failed');
  const secondStart = report.correlation.find(x => x.kind === 'RPC_REQUEST' && x.method === 'turn/start' && x.sequence > failedEnd.sequence);
  const failures = report.correlation.filter(x => x.kind === 'AUTH_FAILURE');
  assert(failures.length > 0);
  assert(failures.every(x => x.phase === 'TURN_ACTIVE' && x.classification === 'COMMAND_EXITED' &&
    x.commandExitCode === 1 && x.sequence < failedEnd.sequence));
  assert(!report.correlation.some(x => x.kind === 'AUTH_FAILURE' && x.sequence > secondStart.sequence));
  assert.equal(report.correlation.at(-1).kind, 'CORRELATION_CLOSED');
  assert.equal(report.correlation.at(-1).discardedLines, 0);
  assert.equal(report.correlation.at(-1).droppedEvents, 0);
  report.status = 'PASSED';
} catch (error) {
  report.status = 'FAILED';
  report.failure = { name: error.name, code: error.code ?? null, message: String(error.message).replace(/sk-[A-Za-z0-9_-]+/g, '<redacted>') };
  process.exitCode = 1;
} finally {
  try {
    if (client && !nativeClosed) {
      await client.disconnect();
      await bounded(closedEvent, 'CORRELATION_NATIVE_CLEANUP_TIMEOUT', 10000);
    }
    source.abort();
    await channel?.close();
    if (server) await close(server);
    report.nativeClosed = nativeClosed;
    if (nativeClosed) {
      const pids = (await readFile(join(owned, 'native-pids'), 'utf8')).trim().split(/\s+/).map(Number);
      report.nativeChildrenExited = pids.every(pid => { try { process.kill(pid, 0); return false; } catch (error) { if (error.code === 'ESRCH') return true; throw error; } });
    }
    if (report.nativeChildrenExited) { await rm(scratch, { recursive: true, force: true }); report.scratchRemoved = true; }
    else report.scratchRemoved = false;
  } finally {
    await writeFile(output, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
  }
}
console.log(JSON.stringify({ status: report.status, exchanges: report.exchanges, nativeChildrenExited: report.nativeChildrenExited, scratchRemoved: report.scratchRemoved }));
