import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createServer, get } from 'node:http'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { AppServerClient, StdioTransport } from '@daswork/codex-app-server-client'
import protocolManifest from '../vendors/codex-app-server-client/protocol-manifest.json' with { type: 'json' }

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Executable native protocol verifier. */

const here = fileURLToPath(import.meta.url)
const desktopRoot = resolve(dirname(here), '..')
const sha = (value) => createHash('sha256').update(value).digest('hex')
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const deferred = () => {
  let done
  const promise = new Promise((resolvePromise) => {
    done = resolvePromise
  })
  return { promise, done }
}

function binaryPath() {
  const require = createRequire(join(desktopRoot, 'node_modules/@openai/codex/bin/codex.js'))
  const triples = {
    'darwin-arm64': ['darwin-arm64', 'aarch64-apple-darwin'],
    'darwin-x64': ['darwin-x64', 'x86_64-apple-darwin'],
    'linux-arm64': ['linux-arm64', 'aarch64-unknown-linux-musl'],
    'linux-x64': ['linux-x64', 'x86_64-unknown-linux-musl'],
    'win32-arm64': ['win32-arm64', 'aarch64-pc-windows-msvc'],
    'win32-x64': ['win32-x64', 'x86_64-pc-windows-msvc']
  }
  const target = triples[`${process.platform}-${process.arch}`]
  assert(target, 'Native platform has no pinned binary')
  const root = dirname(require.resolve(`@openai/codex-${target[0]}/package.json`))
  return realpathSync(
    join(root, 'vendor', target[1], 'bin', process.platform === 'win32' ? 'codex.exe' : 'codex')
  )
}

function event(type, value) {
  return `event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`
}
function reply(response, id, output) {
  response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
  response.end(
    event('response.created', { response: { id } }) +
      event('response.output_item.done', { item: output }) +
      event('response.completed', {
        response: { id, usage: { input_tokens: 20, output_tokens: 5, total_tokens: 25 } }
      })
  )
}
async function listen(server) {
  await new Promise((done, fail) => {
    server.once('error', fail)
    server.listen(0, '127.0.0.1', done)
  })
  return server.address().port
}
async function close(server) {
  server.closeAllConnections()
  await new Promise((done) => server.close(done))
}
async function bounded(promise, label, ms = 30_000) {
  let timer
  try {
    return await Promise.race([
      promise,
      new Promise((_, fail) => {
        timer = setTimeout(() => fail(new Error(label)), ms)
      })
    ])
  } finally {
    clearTimeout(timer)
  }
}
function watch(client, method, filter) {
  const done = deferred()
  const remove = client.onNotification(method, (params) => {
    if (filter(params)) done.done(params)
  })
  return { promise: done.promise, remove }
}
function filesBelow(root) {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name)
    return entry.isDirectory() ? filesBelow(path) : entry.isFile() ? [path] : []
  })
}

/** Test-only command helper: the broker holds synthetic tokens in memory; no Key file or user credentials. */
function obtainSyntheticToken() {
  const [port, owner] = process.argv.slice(3)
  if (!/^\d+$/.test(port ?? '') || !/^[a-f0-9-]{36}$/.test(owner ?? '')) {
    process.exitCode = 1
    return
  }
  const request = get(
    { hostname: '127.0.0.1', port: Number(port), path: `/credential/${owner}`, timeout: 3000 },
    (response) => {
      let body = ''
      response.setEncoding('utf8')
      response.on('data', (part) => {
        body += part
        if (body.length > 512) request.destroy()
      })
      response.on('end', () => {
        if (response.statusCode !== 200 || !/^sk-[a-f0-9-]{36}$/.test(body)) {
          process.exitCode = 1
          return
        }
        process.stdout.write(body)
      })
    }
  )
  request.on('timeout', () => request.destroy())
  request.on('error', () => {
    process.exitCode = 1
  })
}

/** Exercises only the pinned binary's official command-auth configuration, not enterprise identity or runtime qualification. */
export async function verifyNativeProviderKeyRefresh({ holdMs = 1200 } = {}) {
  assert(holdMs === 1200 || holdMs === 301_000, 'Fixture hold duration must be explicit')
  const scratch = mkdtempSync(join(tmpdir(), 'daswork-native-key-refresh-'))
  const isolatedHome = join(scratch, 'codex-home')
  const workspace = join(scratch, 'workspace')
  mkdirSync(isolatedHome)
  mkdirSync(workspace)
  writeFileSync(
    join(isolatedHome, 'config.toml'),
    '[features]\nrespect_system_proxy = false\n[analytics]\nenabled = false\n[feedback]\nenabled = false\n',
    { mode: 0o600 }
  )
  const native = binaryPath()
  const env = {
    PATH: process.env.PATH,
    HOME: scratch,
    USERPROFILE: scratch,
    TMPDIR: scratch,
    SystemRoot: process.env.SystemRoot,
    WINDIR: process.env.WINDIR,
    CODEX_HOME: isolatedHome,
    CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1',
    NO_PROXY: '127.0.0.1,localhost,::1',
    no_proxy: '127.0.0.1,localhost,::1',
    RUST_LOG: 'error'
  }
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    scope: 'pinned-native-command-auth-continuation-compaction-concurrency-resume-probe',
    runtimeVersion: execFileSync(native, ['--version'], {
      env,
      encoding: 'utf8',
      timeout: 10_000
    }).trim(),
    binarySha256: sha(readFileSync(native)),
    verifierSha256: sha(readFileSync(here)),
    holdMs,
    nativeModelExchanges: [],
    authCommandReads: [],
    nativeProcessCloseEvents: [],
    checks: [],
    paidProviderCalls: 0,
    paidProviderCost: '0.00',
    currency: 'CNY',
    userCredentialRead: false,
    g01Qualified: false,
    g02Qualified: false,
    g03Qualified: false,
    limitations: [
      'Synthetic in-memory token broker and counted local Responses fixture; no actual Main, enterprise owner, gateway, LiteLLM Key or Provider bill.',
      'Local protocol probes do not qualify the actual enterprise chain, remote compaction, automatic compaction, auxiliary/subagent/realtime/model-list entrances or OS execution identity.'
    ]
  }
  const minted = []
  const mint = () => {
    const token = `sk-${randomUUID()}`
    minted.push(token)
    return { token, expiresAt: Date.now() + 300_000 }
  }
  const primary = {
    owner: randomUUID(),
    current: mint(),
    initial: null,
    binding: randomUUID(),
    toolStarted: deferred(),
    releaseTool: deferred(),
    terminal: deferred(),
    sequence: 0
  }
  const secondary = {
    owner: randomUUID(),
    current: mint(),
    initial: null,
    binding: randomUUID(),
    toolStarted: deferred(),
    releaseTool: deferred(),
    terminal: deferred(),
    sequence: 0
  }
  primary.initial = primary.current
  secondary.initial = secondary.current
  const contexts = [primary, secondary]
  const nativeConnections = []
  let client
  let checkpoint = 'runtime-preflight'
  const disconnect = async (connection) => {
    await connection.client.disconnect()
    await bounded(connection.closed.promise, 'NATIVE_PROCESS_CLOSE_TIMEOUT', 10_000)
  }
  const broker = createServer((request, response) => {
    const context = contexts.find((value) => request.url === `/credential/${value.owner}`)
    if (request.method !== 'GET' || !context) {
      response.writeHead(404).end()
      return
    }
    if (context.current.expiresAt <= Date.now()) {
      response.writeHead(410).end()
      return
    }
    report.authCommandReads.push({
      at: new Date().toISOString(),
      owner: context.owner,
      fingerprint: sha(context.current.token)
    })
    response.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
    response.end(context.current.token)
  })
  const model = createServer(async (request, response) => {
    try {
      let body = ''
      for await (const part of request) {
        body += part
        assert(body.length <= 4 * 1024 * 1024, 'Fixture request too large')
      }
      assert.equal(request.method, 'POST')
      const context = contexts.find((value) => request.url === `/v1/${value.owner}/responses`)
      assert(context, 'Unexpected native endpoint')
      const parsed = JSON.parse(body),
        authorization = request.headers.authorization
      let metadata = {}
      try {
        metadata = JSON.parse(parsed.client_metadata?.['x-codex-turn-metadata'] ?? '{}')
      } catch {
        /* Assert exact binding below. */
      }
      const valid =
        authorization === `Bearer ${context.current.token}` &&
        context.current.expiresAt > Date.now()
      report.nativeModelExchanges.push({
        owner: context.owner,
        sequence: ++context.sequence,
        fingerprint: sha(authorization ?? ''),
        expectedFingerprint: sha(`Bearer ${context.current.token}`),
        authenticated: valid,
        bodyHash: sha(body),
        threadId: metadata.thread_id,
        turnId: metadata.turn_id,
        bindingId: metadata.enterprise_binding_id,
        functionOutputs: (parsed.input ?? []).filter((v) => v.type === 'function_call_output')
          .length
      })
      if (!valid) {
        response
          .writeHead(401, { 'content-type': 'application/json' })
          .end('{"error":{"message":"synthetic revoked or expired key","type":"invalid_api_key"}}')
        return
      }
      if (context.sequence === 1)
        reply(response, `fixture-tool-${context.owner}`, {
          type: 'function_call',
          call_id: `fixture-call-${context.owner}`,
          name: 'hold_fixture',
          arguments: '{}'
        })
      else
        reply(response, `fixture-final-${context.sequence}`, {
          type: 'message',
          role: 'assistant',
          id: `fixture-message-${context.sequence}`,
          content: [
            {
              type: 'output_text',
              text: context.compacting ? 'Isolated context summary' : 'Fixture completed'
            }
          ]
        })
    } catch {
      response.writeHead(500).end()
    }
  })
  try {
    assert.equal(report.runtimeVersion, `codex-cli ${protocolManifest.schemaGenerator.version}`)
    const brokerPort = await listen(broker),
      modelPort = await listen(model)
    const connect = async () => {
      const transport = new StdioTransport({
        command: native,
        args: ['app-server', '--listen', 'stdio://'],
        cwd: workspace,
        env
      })
      const next = new AppServerClient(transport, { requestTimeoutMs: 30_000 })
      const closed = deferred()
      const ordinal = nativeConnections.length + 1
      transport.on('close', (code, signal) => {
        report.nativeProcessCloseEvents.push({
          ordinal,
          code,
          signal,
          at: new Date().toISOString()
        })
        closed.done()
      })
      nativeConnections.push({ client: next, closed })
      next.onNotification('turn/completed', (params) =>
        contexts.find((value) => value.threadId === params.threadId)?.terminal.done(params)
      )
      next.onToolCallRequest(async (params) => {
        assert.equal(params.tool, 'hold_fixture')
        const context = contexts.find((value) => value.threadId === params.threadId)
        assert(context)
        context.toolStarted.done(params)
        await context.releaseTool.promise
        return {
          contentItems: [{ type: 'inputText', text: 'Isolated fixture tool completed' }],
          success: true
        }
      })
      await next.connect()
      await next.request('initialize', {
        clientInfo: protocolManifest.initialize.clientInfo,
        capabilities: protocolManifest.initialize.capabilities
      })
      await next.notification('initialized')
      return next
    }
    checkpoint = 'concurrent-thread-creation'
    client = await connect()
    for (const context of contexts) {
      const provider = `fixture_${context.owner.replaceAll('-', '')}`
      context.provider = provider
      context.config = {
        model_provider: provider,
        model_providers: {
          [provider]: {
            name: provider,
            base_url: `http://127.0.0.1:${modelPort}/v1/${context.owner}`,
            wire_api: 'responses',
            requires_openai_auth: false,
            supports_websockets: false,
            request_max_retries: 0,
            stream_max_retries: 0,
            auth: {
              command: process.execPath,
              args: [here, '--fixture-auth', String(brokerPort), context.owner],
              cwd: workspace,
              timeout_ms: 3000,
              refresh_interval_ms: 1000
            }
          }
        }
      }
      const thread = await client.request('thread/start', {
        model: 'fixture-model',
        modelProvider: provider,
        cwd: workspace,
        ephemeral: false,
        approvalPolicy: 'never',
        sandbox: 'read-only',
        baseInstructions: 'Use only the declared fixture tool.',
        dynamicTools: [
          {
            type: 'function',
            name: 'hold_fixture',
            description: 'An isolated fixture with no file access.',
            inputSchema: { type: 'object', properties: {}, additionalProperties: false }
          }
        ],
        config: context.config
      })
      context.threadId = thread.thread.id
      const started = await client.request('turn/start', {
        threadId: context.threadId,
        input: [{ type: 'text', text: 'Run the isolated fixture tool.', text_elements: [] }],
        responsesapiClientMetadata: { enterprise_binding_id: context.binding }
      })
      context.turnId = started.turn.id
      const called = await bounded(
        Promise.race([
          context.toolStarted.promise,
          context.terminal.promise.then(() => {
            throw new Error('NATIVE_TURN_ENDED_BEFORE_TOOL')
          })
        ]),
        'NATIVE_TOOL_REQUEST_TIMEOUT'
      )
      assert.equal(called.threadId, context.threadId)
      assert.equal(called.turnId, context.turnId)
    }
    checkpoint = 'active-turn-key-refresh'
    const heldAt = Date.now()
    await pause(holdMs)
    for (const context of contexts) {
      context.current = mint()
      context.releaseTool.done()
    }
    for (const context of contexts) {
      const completed = await bounded(context.terminal.promise, 'NATIVE_TURN_COMPLETION_TIMEOUT')
      assert.equal(completed.turn.status, 'completed')
      assert.equal(completed.turn.id, context.turnId)
      const exchanges = report.nativeModelExchanges.filter((value) => value.owner === context.owner)
      assert.equal(exchanges.length, 2, 'No authentication recovery or repeated model POST')
      assert.equal(exchanges[0].fingerprint, sha(`Bearer ${context.initial.token}`))
      assert.equal(exchanges[1].fingerprint, sha(`Bearer ${context.current.token}`))
      assert.equal(exchanges[1].functionOutputs, 1)
      for (const exchange of exchanges) {
        assert.equal(exchange.bindingId, context.binding)
        assert.equal(exchange.threadId, context.threadId)
        assert.equal(exchange.turnId, context.turnId)
      }
      if (holdMs === 301_000)
        assert(
          context.initial.expiresAt < heldAt + holdMs,
          'Original synthetic Key lifetime was not extended'
        )
    }
    report.checks.push({
      name: 'same-active-turn-key-refresh-with-tool-result',
      passed: true,
      heldMs: Date.now() - heldAt,
      actualFiveMinuteSyntheticExpiry: holdMs === 301_000
    })
    report.checks.push({
      name: 'concurrent-threads-on-one-native-connection-isolate-provider-credentials',
      passed: true
    })
    checkpoint = 'manual-local-compaction'
    await pause(1200)
    primary.current = mint()
    primary.compacting = true
    const compactTerminal = watch(
      client,
      'turn/completed',
      (params) => params.threadId === primary.threadId
    )
    const compactItems = []
    const removeCompact = client.onNotification('item/completed', (params) => {
      if (params.threadId === primary.threadId && params.item?.type === 'contextCompaction')
        compactItems.push(params.item.id)
    })
    try {
      await client.request('thread/compact/start', { threadId: primary.threadId })
      const compacted = await bounded(compactTerminal.promise, 'NATIVE_COMPACTION_TIMEOUT')
      assert.equal(compacted.turn.status, 'completed')
      assert.equal(compactItems.length, 1)
    } finally {
      compactTerminal.remove()
      removeCompact()
      primary.compacting = false
    }
    assert.equal(primary.sequence, 3)
    assert.equal(
      report.nativeModelExchanges.find(
        (value) => value.owner === primary.owner && value.sequence === 3
      ).fingerprint,
      sha(`Bearer ${primary.current.token}`)
    )
    report.checks.push({
      name: 'manual-local-compaction-adopts-current-command-credential',
      passed: true
    })
    checkpoint = 'durable-thread-recovery'
    await disconnect(nativeConnections[0])
    client = null
    primary.current = mint()
    primary.binding = randomUUID()
    client = await connect()
    const resumed = await client.request('thread/resume', {
      threadId: primary.threadId,
      cwd: workspace,
      model: 'fixture-model',
      modelProvider: primary.provider,
      config: primary.config
    })
    assert.equal(resumed.thread.id, primary.threadId)
    const recoveredTerminal = watch(
      client,
      'turn/completed',
      (params) => params.threadId === primary.threadId
    )
    let recovered
    try {
      recovered = await client.request('turn/start', {
        threadId: primary.threadId,
        input: [{ type: 'text', text: 'Continue the recovered fixture.', text_elements: [] }],
        responsesapiClientMetadata: { enterprise_binding_id: primary.binding }
      })
      const completed = await bounded(recoveredTerminal.promise, 'NATIVE_RECOVERY_TIMEOUT')
      assert.equal(completed.turn.status, 'completed')
      assert.equal(completed.turn.id, recovered.turn.id)
    } finally {
      recoveredTerminal.remove()
    }
    const last = report.nativeModelExchanges.find(
      (value) => value.owner === primary.owner && value.sequence === 4
    )
    assert(last)
    assert.equal(last.fingerprint, sha(`Bearer ${primary.current.token}`))
    assert.equal(last.threadId, primary.threadId)
    assert.equal(last.turnId, recovered.turn.id)
    assert.equal(last.bindingId, primary.binding)
    assert.equal(report.nativeModelExchanges.length, 6)
    assert(report.nativeModelExchanges.every((value) => value.authenticated))
    report.checks.push({
      name: 'durable-thread-resume-after-native-process-restart-uses-fresh-key',
      passed: true
    })
    checkpoint = 'native-home-persistence-scan'
    // Scan after shutdown so rotating SQLite/log files cannot disappear during traversal.
    await disconnect(nativeConnections[1])
    client = null
    const persisted = filesBelow(isolatedHome)
    assert(
      persisted.some((path) => path.endsWith('.jsonl')),
      'Durable native rollout must actually exist'
    )
    for (const path of persisted) {
      const bytes = readFileSync(path)
      assert(
        !minted.some((token) => bytes.includes(Buffer.from(token))),
        'Native runtime persisted a fixture Key'
      )
    }
    report.persistenceScan = {
      fileCount: persisted.length,
      totalBytes: persisted.reduce((sum, path) => sum + statSync(path).size, 0),
      anyFixtureKeyFound: false
    }
    report.checks.push({
      name: 'controlled-native-home-files-contain-no-plaintext-fixture-key',
      passed: true
    })
    report.status = 'PINNED_COMMAND_AUTH_ACTIVE_TURN_REFRESH_PROBE_PASSED'
  } catch (error) {
    report.status = 'PINNED_COMMAND_AUTH_ACTIVE_TURN_REFRESH_PROBE_FAILED'
    report.failure = {
      name: error?.name ?? 'Error',
      checkpoint,
      code: /api.?key/i.test(error?.message ?? '')
        ? 'NATIVE_AUTH_CONFIGURATION_REJECTED'
        : ['ENOENT', 'EACCES', 'EPERM'].includes(error?.code)
          ? `NATIVE_FIXTURE_FILESYSTEM_${error.code}`
          : 'NATIVE_PROTOCOL_ASSERTION_OR_TIMEOUT'
    }
  } finally {
    for (const context of contexts) context.releaseTool.done()
    for (const connection of nativeConnections) {
      try {
        await disconnect(connection)
      } catch {
        report.status = 'PINNED_COMMAND_AUTH_ACTIVE_TURN_REFRESH_PROBE_FAILED'
        report.failure = { name: 'Error', code: 'NATIVE_PROCESS_CLEANUP_UNCONFIRMED' }
      }
    }
    await close(model)
    await close(broker)
    report.localFixtureConnectionsClosed = true
    report.nativeProcessExitVerified =
      report.nativeProcessCloseEvents.length === nativeConnections.length
    if (report.nativeProcessExitVerified) rmSync(scratch, { recursive: true, force: true })
    report.isolatedRuntimeAndFilesClosed = report.nativeProcessExitVerified && !existsSync(scratch)
  }
  return report
}

// Shared synthetic-fixture utilities; no enterprise authentication or inference client.
export { binaryPath, bounded, close, filesBelow, listen, reply, watch }

if (process.argv[2] === '--fixture-auth') obtainSyntheticToken()
else if (resolve(process.argv[1] ?? '') === here) {
  const report = await verifyNativeProviderKeyRefresh({
    holdMs: process.argv[3] === '--long' ? 301_000 : 1200
  })
  const output = process.argv[2]
  if (output)
    writeFileSync(resolve(output), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
  console.log(
    JSON.stringify({
      status: report.status,
      modelExchanges: report.nativeModelExchanges.length,
      authReads: report.authCommandReads.length,
      paidProviderCalls: 0
    })
  )
  if (!report.status.endsWith('_PASSED')) process.exitCode = 1
}
