import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { chmod, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const evidence = dirname(fileURLToPath(import.meta.url))
const repository = resolve(evidence, '../../../..')
const desktop = join(repository, 'desktop-app')
const require = createRequire(join(desktop, 'package.json'))
const { build } = require('esbuild')
const { AppServerClient, StdioTransport } = require('@daswork/codex-app-server-client')
const manifest = JSON.parse(await readFile(join(desktop, 'vendors/codex-app-server-client/protocol-manifest.json'), 'utf8'))
const original = join(desktop, 'src/main/taskExecution/NativeCreation.ts')
const sourceBefore = await readFile(join(evidence, 'before/desktop-app/src/main/taskExecution/NativeCreation.ts'), 'utf8')
const outputs = []
for (const [name, contents] of [['before', sourceBefore], ['current', await readFile(original, 'utf8')]]) {
  const built = await build({
    stdin: { contents, resolveDir: dirname(original), sourcefile: `NativeCreation.${name}.ts`, loader: 'ts' },
    bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent'
  })
  const target = join(evidence, `NativeCreation.${name}.cjs`)
  await writeFile(target, built.outputFiles[0].contents, { mode: 0o600 })
  outputs.push(require(target))
}
const [before, current] = outputs
const root = await mkdtemp(join(tmpdir(), 'daswork-native-capabilities-'))
await chmod(root, 0o700)
const paths = { helperPath: join(desktop, 'resources/enterprise-native/credential-helper.mjs'), nodeExecutable: process.execPath }
const intent = {
  schemaVersion: 1, profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V1',
  creationOperationId: randomUUID(), clientTaskId: randomUUID(), enterpriseId: randomUUID(),
  subjectId: '42', sessionRef: randomUUID(), executionInstanceId: randomUUID(), proofKeyFingerprint: 'a'.repeat(64)
}
const source = {
  intent,
  receipt: {
    ...intent, profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V1', authVersion: '1',
    serviceId: 'capability-probe', gatewayId: 'probe', inferenceBaseUrl: 'https://127.0.0.1:9/v1',
    providerId: 'daswork_enterprise', wireApi: 'responses', requiresOpenaiAuth: false,
    supportsWebsockets: false, requestMaxRetries: 0, streamMaxRetries: 0,
    requiresExplicitModelAtTurnStart: true, issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 59000).toISOString(), runtimeQualified: false, executionAuthorized: false
  }
}
const sha = value => createHash('sha256').update(value).digest('hex')
let client
let result
try {
  // Create a genuine pre-change immutable layout, then open it using current production code.
  const legacy = await before.nativeCreationLaunch(root, source, paths, process.env, true)
  const configPath = join(legacy.env.CODEX_HOME, 'config.toml')
  const legacyConfig = await readFile(configPath)
  assert.match(legacyConfig.toString(), /apps = false/)
  assert.match(legacyConfig.toString(), /multi_agent = false/)
  assert.match(legacyConfig.toString(), /web_search = "disabled"/)
  const launch = await current.nativeCreationLaunch(root, source, paths, process.env, false)
  assert.deepEqual(await readFile(configPath), legacyConfig)
  launch.command = await realpath(join(desktop, 'node_modules/.bin/codex'))
  client = new AppServerClient(new StdioTransport(launch), { requestTimeoutMs: 15000 })
  await client.connect()
  await client.request('initialize', { clientInfo: manifest.initialize.clientInfo, capabilities: manifest.initialize.capabilities })
  await client.notification('initialized')
  const response = await client.request('config/read', { includeLayers: true })
  assert.equal(response.config.features.apps, true)
  assert.equal(response.config.features.multi_agent, true)
  assert.equal(response.config.web_search, 'cached')
  assert.equal(response.config.model_provider, 'daswork_enterprise')
  const started = await client.request('thread/start', {
    model: 'enterprise-unqualified', modelProvider: 'daswork_enterprise',
    cwd: launch.cwd, approvalPolicy: 'never', sandbox: 'read-only',
    ephemeral: true, allowProviderModelFallback: false,
    environments: [], selectedCapabilityRoots: []
  })
  const features = await client.request('experimentalFeature/list', { threadId: started.thread.id, limit: 100 })
  const threadFeatures = Object.fromEntries(features.data.filter(feature => ['apps', 'multi_agent'].includes(feature.name)).map(feature => [feature.name, feature.enabled]))
  assert.equal(threadFeatures.apps, true)
  assert.equal(threadFeatures.multi_agent, true)
  const account = await client.request('account/read', { refreshToken: false })
  assert.equal(account.account, null)
  assert.deepEqual(await readFile(configPath), legacyConfig)
  result = {
    ok: true, date: '2026-11-05', runtime: 'pinned desktop-app/node_modules/.bin/codex',
    supportedVersions: manifest.supportedAppServerVersions,
    effective: { apps: response.config.features.apps, multi_agent: response.config.features.multi_agent, web_search: response.config.web_search },
    actualThreadFeatures: threadFeatures,
    immutableLegacyConfigUnchanged: true, configSha256: sha(legacyConfig),
    isolatedAccount: account.account, modelRequests: 0,
    boundary: 'Actual initialize/config-read and ephemeral thread/start/experimentalFeature-list against the pinned app-server; no turn or external capability call.'
  }
} catch (error) {
  result = { ok: false, date: '2026-11-05', name: error.name, message: error.message }
  process.exitCode = 1
} finally {
  if (client) await client.disconnect().catch(() => undefined)
  await rm(root, { recursive: true, force: true })
  await writeFile(join(evidence, 'native-config-probe-result.json'), JSON.stringify(result, null, 2) + '\n')
}
console.log(JSON.stringify(result))
