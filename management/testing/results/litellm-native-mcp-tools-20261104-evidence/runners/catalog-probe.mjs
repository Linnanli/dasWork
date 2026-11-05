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
const root = await mkdtemp(join(tmpdir(), 'daswork-native-session-desktop-'));
await Promise.all(['codex', 'workspace'].map(name => mkdir(join(root, name))));
await writeFile(join(root, 'mcp-owned-mode'), '1\n', { mode: 0o600 });
const { createCodexContextCatalogClient } = await import(join(desktop, 'vendors/codex-app-server-client/dist/index.js'));
const packets = [];
const client = createCodexContextCatalogClient({ experimentalApi: true,
  transport: { stdio: { command: binary, args: ['app-server', '--listen', 'stdio://'], cwd: join(root, 'workspace'),
    env: { ...process.env, CODEX_HOME: join(root, 'codex') } } },
  debug: { logPackets: true, logger: packet => {
    const message = packet.message;
    if (message.method) packets.push({ direction: packet.direction, method: message.method });
    if (message.error) packets.push({ direction: packet.direction, code: message.error.code,
      message: String(message.error.message).replaceAll(root, '<owned-root>') });
  } }
});
const proof = { scope: 'isolated real existing AI-free catalog config APIs only; no Desktop or enterprise acceptance',
  paidSupplierCalls: 0, inferenceRequests: 0,
  appServerBinarySha256: createHash('sha256').update(await readFile(binary)).digest('hex'), stages: [], packets };
try {
  const before = await client.readMcpManagementSnapshot({ cwd: join(root, 'workspace') });
  proof.stages.push({ name: 'readMcpManagementSnapshot', configPresent: !!before.config, serverCount: before.servers.length });
  const result = await client.upsertMcpServer({ cwd: join(root, 'workspace'), serverName: 'owned_mcp',
    value: { enabled: true, command: process.execPath, args: [join(repository, 'management/frontend/tests/fixtures/native-mcp-stdio.mjs'), root], env: {} } });
  proof.stages.push({ name: 'upsertMcpServer', writeStatus: result.response.status, reloadStatus: result.reloadStatus });
  const after = await client.readMcpManagementSnapshot({ cwd: join(root, 'workspace') });
  proof.stages.push({ name: 'readback', serverCount: after.servers.length,
    configContainsOwnedServer: !!after.config.config.mcp_servers?.owned_mcp });
} catch (error) {
  proof.failure = { name: error.name, code: error.code,
    message: String(error.message).replaceAll(root, '<owned-root>') };
} finally {
  await client.shutdown();
  proof.cleanup = 'existing client shutdown awaited; owned probe directory removed';
  await rm(root, { recursive: true });
  await writeFile(join(out, 'catalog-probe.json'), JSON.stringify(proof, null, 2) + '\n');
  process.stdout.write(JSON.stringify(proof) + '\n');
}
