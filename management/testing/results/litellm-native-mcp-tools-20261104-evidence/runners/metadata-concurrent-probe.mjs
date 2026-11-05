import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';

const out = dirname(dirname(fileURLToPath(import.meta.url)));
const repository = fileURLToPath(new URL('../../../../..', import.meta.url));
const desktop = join(repository, 'desktop-app');
const require = createRequire(join(desktop, 'node_modules/@openai/codex/bin/codex.js'));
const targets = { 'darwin-arm64': ['darwin-arm64', 'aarch64-apple-darwin'], 'darwin-x64': ['darwin-x64', 'x86_64-apple-darwin'] };
const target = targets[process.platform + '-' + process.arch];
if (!target) throw new Error('Owned macOS probe only');
const binary = join(dirname(require.resolve('@openai/codex-' + target[0] + '/package.json')), 'vendor', target[1], 'bin/codex');
const { build } = createRequire(join(desktop, 'package.json'))('esbuild');
const bundle = join(out, 'runners/metadata-concurrent-probe.bundle.mjs');
await build({ stdin: { contents: `export { PluginCenterService } from './src/main/pluginCenter/PluginCenterService';
export { pluginCenterUpsertMcpServerRequestSchema } from './src/shared/pluginCenterApi';
export { HostCodexConnection } from './src/main/codexRun/HostCodexConnection';
export { workbenchMetadataLaunch } from './src/main/auth/workbenchProfile';
export { CodexAppServerConnection, StdioTransport } from './vendors/codex-app-server-client/src/index';`,
  resolveDir: desktop }, platform: 'node', format: 'esm', bundle: true, outfile: bundle });
const { PluginCenterService, pluginCenterUpsertMcpServerRequestSchema, HostCodexConnection, workbenchMetadataLaunch, CodexAppServerConnection, StdioTransport } = await import(bundle);
const root = await mkdtemp(join(tmpdir(), 'daswork-native-session-desktop-'));
await Promise.all(['codex', 'workspace'].map(name => mkdir(join(root, name))));
await writeFile(join(root, 'mcp-owned-mode'), '1\n', { mode: 0o600 });
const { createCodexContextCatalogClient } = await import(join(desktop, 'vendors/codex-app-server-client/dist/index.js'));
const launcher = join(root, 'app-server');
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
await writeFile(launcher, '#!/bin/sh\nif [ "$1" = "--version" ]; then exec ' + quote(binary) + ' --version; fi\nexec ' + quote(binary) + ' app-server "$@"\n', { mode: 0o700 });
const launch = await workbenchMetadataLaunch(root, { ...process.env, CODEX_APP_SERVER_BIN: launcher });
const shared = new CodexAppServerConnection({
  transportFactory: () => new StdioTransport({ command: launch.command, args: launch.args, cwd: launch.cwd, env: launch.env }),
  idleTimeoutMs: 300_000 });
const host = new HostCodexConnection(launch, shared);
const client = createCodexContextCatalogClient({ experimentalApi: true,
  connectionLifecycle: 'per-operation', acquireClient: context => host.acquireLease(context) });
const trace = [];
const provider = new Proxy(client, { get: (target, name) => {
  const value = target[name];
  if (typeof value !== 'function') return value;
  return async (...args) => {
    trace.push({ method: String(name), stage: 'START' });
    try { const result = await value.apply(target, args); trace.push({ method: String(name), stage: 'DONE' }); return result; }
    catch (error) { trace.push({ method: String(name), stage: 'FAILED', errorName: error.name }); throw error; }
  };
} });
const service = new PluginCenterService({ provider, defaultCwd: () => undefined, codexHome: join(root, 'codex') });
const proof = { scope: 'actual Main pre-created shared connection, metadata launch, PluginCenterService and catalog with fixed app-server; no Electron or enterprise acceptance',
  paidSupplierCalls: 0, inferenceRequests: 0,
  appServerBinarySha256: createHash('sha256').update(await readFile(binary)).digest('hex'),
  sourceSha256: Object.fromEntries(await Promise.all(['src/main/pluginCenter/PluginCenterService.ts', 'src/shared/pluginCenterApi.ts', 'src/main/codexRun/HostCodexConnection.ts']
    .map(async name => [name, createHash('sha256').update(await readFile(join(desktop, name))).digest('hex')]))), trace };
try {
  const reads = await Promise.allSettled(Array.from({ length: 8 }, () => client.readConfigForManagement({ cwd: join(root, 'workspace') })));
  proof.concurrentConfigReads = reads.map(value => value.status === 'fulfilled' ? { status: value.status } :
    { status: value.status, errorName: value.reason.name, message: String(value.reason.message).replaceAll(root, '<owned-root>') });
  const input = pluginCenterUpsertMcpServerRequestSchema.parse({ version: 1, cwd: join(root, 'workspace'), displayName: 'owned_mcp',
    server: { transport: 'stdio', command: process.execPath, args: [join(repository, 'management/frontend/tests/fixtures/native-mcp-stdio.mjs'), root] } });
  const result = await service.upsertMcpServer(input);
  proof.result = { status: result.status, changedItemId: result.changedItemId };
} catch (error) {
  proof.failure = { name: error.name, code: error.code,
    message: String(error.message).replaceAll(root, '<owned-root>'),
    sourceFrames: String(error.stack).split('\n').filter(line => line.startsWith('    at ')).slice(0, 8).map(line => line.replaceAll(root, '<owned-root>')),
    ...(error.issues ? { issues: error.issues.map(issue => ({ code: issue.code, path: issue.path })) } : {}) };
} finally {
  await client.shutdown();
  await host.shutdown();
  proof.cleanup = 'existing client shutdown awaited; owned probe directory removed';
  await rm(root, { recursive: true });
  await writeFile(join(out, 'metadata-concurrent-probe.json'), JSON.stringify(proof, null, 2) + '\n');
  process.stdout.write(JSON.stringify(proof) + '\n');
}
