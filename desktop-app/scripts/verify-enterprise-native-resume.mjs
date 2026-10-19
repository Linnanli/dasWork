import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:https'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { binaryPath, bounded } from './verify-native-provider-key-refresh.mjs'
import manifest from '../vendors/codex-app-server-client/protocol-manifest.json' with { type: 'json' }

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Opt-in real-native continuation verifier with local inference fixtures. */
const here = fileURLToPath(import.meta.url),
  desktop = resolve(dirname(here), '..')
const scratch = mkdtempSync(join(tmpdir(), 'daswork-native-resume-'))
const sha = (value) => createHash('sha256').update(value).digest('hex')
const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    if (e.code === 'ESRCH') return false
    throw e
  }
}
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const report = {
  schemaVersion: 1,
  scope:
    'production-main-native-host-private-helper-pinned-native-same-thread-resume-with-local-tls-provider',
  checks: [],
  failures: [],
  turns: [],
  diagnostic: { packets: [], httpRequests: [], milestones: [], tlsErrors: [] },
  resourcesClosed: false,
  paidCalls: 0,
  costCny: '0.00',
  originalCnyCap: '1.00',
  capReset: false,
  runtimeQualified: false,
  independentProcessAttestation: false,
  limitations: [
    'Bootstrap, current business authority, accepted closure selection, credentials and HTTPS provider are explicit fixtures. This does not verify Java/PG, LiteLLM business-Key issuance, lifecycle closure or enterprise CNY budgets.',
    'This directly exercises the production Main native host/helper and pinned native process. TaskService follow-up orchestration, employee IPC/UI and real enterprise acceptance remain open.',
    'An owned native wrapper trusts an ephemeral fixture certificate. Packaged distribution, production CA configuration, independent process proof and tools/workspace approvals are not exercised.'
  ]
}
let manager,
  server,
  pids = []
const controller = new AbortController()
const failures = []
const originalDebug = console.debug
const originalPacketFlag = process.env.CODEX_ASP_DEBUG_PACKETS
process.env.CODEX_ASP_DEBUG_PACKETS = '1'
console.debug = (...args) => {
  if (args[0] !== '[codex packet]') return
  const packet = JSON.parse(args[1])
  const message = packet.message ?? packet
  if (report.diagnostic.packets.length < 256)
    report.diagnostic.packets.push({
      direction: packet.direction,
      method: message.method,
      id: message.id,
      errorCode: message.error?.code
    })
}
const mark = (name) => report.diagnostic.milestones.push(name)
const pidFile = join(scratch, 'native-pids')
const readPids = () =>
  existsSync(pidFile)
    ? readFileSync(pidFile, 'utf8').trim().split('\n').filter(Boolean).map(Number)
    : []
try {
  assert.notEqual(process.platform, 'win32', 'Verifier requires a POSIX child-process wrapper')
  const native = binaryPath()
  report.runtimeVersion = execFileSync(native, ['--version'], {
    encoding: 'utf8',
    timeout: 10_000
  }).trim()
  assert.equal(report.runtimeVersion, `codex-cli ${manifest.schemaGenerator.version}`)
  report.nativeBinarySha256 = sha(readFileSync(native))
  report.verifierSha256 = sha(readFileSync(here))
  const helper = join(desktop, 'resources/enterprise-native/credential-helper.mjs')
  report.helperSha256 = sha(readFileSync(helper))
  const bundle = join(scratch, 'production.cjs')
  await build({
    entryPoints: [join(desktop, 'src/main/enterprise/EnterpriseNativeThreadHost.ts')],
    outfile: bundle,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    logLevel: 'silent'
  })
  const { EnterpriseNativeThreadHost } = createRequire(import.meta.url)(bundle)
  const keyFile = join(scratch, 'tls-key.pem'),
    cert = join(scratch, 'tls-cert.pem'),
    ca = join(scratch, 'ca.pem'),
    caKey = join(scratch, 'ca-key.pem'),
    csr = join(scratch, 'server.csr'),
    extensions = join(scratch, 'server.ext')
  const openssl = (args) => execFileSync('openssl', args, { stdio: 'ignore', timeout: 15_000 })
  openssl([
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-sha256',
    '-nodes',
    '-keyout',
    caKey,
    '-out',
    ca,
    '-days',
    '1',
    '-subj',
    '/CN=Daswork resume fixture CA',
    '-addext',
    'basicConstraints=critical,CA:TRUE'
  ])
  openssl([
    'req',
    '-newkey',
    'rsa:2048',
    '-sha256',
    '-nodes',
    '-keyout',
    keyFile,
    '-out',
    csr,
    '-subj',
    '/CN=localhost'
  ])
  writeFileSync(
    extensions,
    'basicConstraints=critical,CA:FALSE\nsubjectAltName=IP:127.0.0.1,DNS:localhost\nextendedKeyUsage=serverAuth\n'
  )
  openssl([
    'x509',
    '-req',
    '-in',
    csr,
    '-CA',
    ca,
    '-CAkey',
    caKey,
    '-CAcreateserial',
    '-days',
    '1',
    '-sha256',
    '-extfile',
    extensions,
    '-out',
    cert
  ])
  openssl(['verify', '-CAfile', ca, '-verify_ip', '127.0.0.1', cert])
  writeFileSync(pidFile, '', { mode: 0o600 })
  const wrapper = join(scratch, 'native-app-server')
  writeFileSync(
    wrapper,
    `#!/bin/sh\nif [ "$1" = "--version" ]; then exec ${quote(native)} --version; fi\nprintf '%s\\n' "$$" >> ${quote(pidFile)}\nSSL_CERT_FILE=${quote(ca)} exec ${quote(native)} app-server "$@"\n`,
    { mode: 0o700 }
  )
  const tokens = Array.from({ length: 3 }, () => `sk-${randomUUID()}`),
    requests = [],
    known = []
  let phase = 'idle'
  const event = (type, value) => `event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`
  server = createServer(
    { key: readFileSync(keyFile), cert: readFileSync(cert) },
    async (req, res) => {
      try {
        report.diagnostic.httpRequests.push({
          method: req.method,
          path: req.url
        })
        if (req.method !== 'POST' || req.url !== '/v1/responses') {
          res.writeHead(404).end()
          return
        }
        const parts = []
        for await (const part of req) parts.push(part)
        const body = JSON.parse(Buffer.concat(parts).toString('utf8')),
          index = requests.length
        assert(index < 3, 'Unexpected extra inference request')
        assert.equal(phase, `turn-${index + 1}`, 'Inference started before explicit turn')
        assert(
          req.headers.authorization === `Bearer ${tokens[index]}`,
          'New generation did not use its own fixture Key'
        )
        assert.equal(body.model, 'dw-model-42-r1-p1')
        assert(JSON.stringify(body).includes(`question-generation-${index + 1}`))
        for (let prior = 0; prior < index; prior++)
          assert(
            JSON.stringify(body).includes(`answer-generation-${prior + 1}`),
            'Original assistant history was not resumed'
          )
        const turnId = await bounded(known[index].promise, 'Real native turn ID missing', 10_000)
        requests.push({
          generation: index + 1,
          nativeTurnId: turnId,
          keyFingerprint: sha(tokens[index])
        })
        const id = `response-${index + 1}`,
          output = {
            type: 'message',
            id: `message-${index + 1}`,
            role: 'assistant',
            content: [
              {
                type: 'output_text',
                text: `answer-generation-${index + 1}`,
                annotations: []
              }
            ]
          }
        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-store'
        })
        res.end(
          event('response.created', { response: { id } }) +
            event('response.output_item.done', { item: output }) +
            event('response.completed', {
              response: {
                id,
                usage: { input_tokens: 20, output_tokens: 5, total_tokens: 25 }
              }
            })
        )
      } catch (error) {
        failures.push(error.message)
        res.writeHead(500).end('Fixture rejected request')
      }
    }
  )
  server.on('tlsClientError', (error) =>
    report.diagnostic.tlsErrors.push(error.code ?? 'TLS_ERROR')
  )
  await new Promise((done, fail) => {
    server.once('error', fail)
    server.listen(0, '127.0.0.1', done)
  })
  const intent = {
    schemaVersion: 1,
    profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V1',
    creationOperationId: randomUUID(),
    clientTaskId: randomUUID(),
    enterpriseId: randomUUID(),
    subjectId: '42',
    sessionRef: randomUUID(),
    executionInstanceId: randomUUID(),
    proofKeyFingerprint: 'a'.repeat(64)
  }
  const source = (n) => {
    const current = {
      ...intent,
      creationOperationId: n === 1 ? intent.creationOperationId : randomUUID(),
      sessionRef: randomUUID(),
      executionInstanceId: randomUUID()
    }
    return {
      intent: current,
      receipt: {
        ...current,
        profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V1',
        authVersion: String(n),
        serviceId: 'resume-fixture',
        gatewayId: 'resume-gateway',
        inferenceBaseUrl: `https://127.0.0.1:${server.address().port}/v1`,
        providerId: 'daswork_enterprise',
        wireApi: 'responses',
        requiresOpenaiAuth: false,
        supportsWebsockets: false,
        requestMaxRetries: 0,
        streamMaxRetries: 0,
        requiresExplicitModelAtTurnStart: true,
        issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 59_000).toISOString(),
        runtimeQualified: false,
        executionAuthorized: false
      }
    }
  }
  const root = join(scratch, 'user-data')
  mkdirSync(root, { mode: 0o700 })
  const env = { ...process.env, CODEX_APP_SERVER_BIN: wrapper }
  const paths = { helperPath: helper, nodeExecutable: process.execPath }
  const input = (bootstrap) => ({
    bootstrap,
    authorityExpiresAt: new Date(Date.now() + 180_000).toISOString(),
    signal: controller.signal,
    requireCurrent: () => {
      if (controller.signal.aborted) throw new Error('Fixture business authority withdrawn')
    }
  })
  manager = new EnterpriseNativeThreadHost(root, env, paths)
  const layout = source(1),
    taskId = randomUUID(),
    snapshots = []
  const threadId = await bounded(manager.start(input(layout)), 'Initial thread start timeout')
  mark('initial-thread-created')
  const initialConfig = readFileSync(
    join(root, 'enterprise/native-creations', intent.creationOperationId, 'codex/config.toml')
  )
  let oldRecipient
  for (let index = 0; index < 3; index++) {
    const bootstrap = index === 0 ? layout : source(index + 1)
    if (index === 2) {
      await manager.shutdown()
      manager = new EnterpriseNativeThreadHost(root, env, paths)
      await bounded(manager.read(threadId, layout), 'Cold metadata read timeout')
      assert.equal(requests.length, 2)
    }
    if (index > 0) {
      const previousPids = readPids()
      assert.equal(
        await bounded(
          manager.resume({
            ...input(bootstrap),
            layout,
            nativeThreadId: threadId,
            prior: snapshots
          }),
          'Original thread resume timeout'
        ),
        threadId
      )
      assert.equal(requests.length, index, 'Resume started an inference request')
      for (const pid of previousPids)
        assert(!alive(pid), 'Old native/cache/metadata process survived resume')
      if (oldRecipient)
        await assert.rejects(() =>
          oldRecipient.assertReady({ ...oldRecipient.scope }, controller.signal)
        )
      assert(
        readFileSync(
          join(root, 'enterprise/native-creations', intent.creationOperationId, 'codex/config.toml')
        ).equals(initialConfig),
        'Resume changed immutable original config'
      )
      assert(
        !existsSync(
          join(root, 'enterprise/native-creations', bootstrap.intent.creationOperationId)
        ),
        'Resume created a different native home'
      )
    }
    mark(`generation-${index + 1}-host-ready`)
    const recipient = await manager.recipient(threadId, bootstrap)
    const scope = {
      operationId: randomUUID(),
      enterpriseId: intent.enterpriseId,
      subjectId: intent.subjectId,
      sessionRef: bootstrap.intent.sessionRef,
      executionInstanceId: bootstrap.intent.executionInstanceId,
      taskId,
      nativeThreadId: threadId,
      generation: String(index + 1),
      bindingId: randomUUID(),
      credentialId: randomUUID(),
      deliveryId: randomUUID(),
      leaseId: randomUUID(),
      expiresAt: new Date(Date.now() + 120_000).toISOString()
    }
    await recipient.assertReady(scope, controller.signal)
    await recipient.consume(
      scope,
      {
        schemaVersion: 1,
        operationId: scope.operationId,
        fingerprint: sha(tokens[index]),
        expiresAt: new Date(Date.now() + 59_000).toISOString(),
        executionAuthorized: false
      },
      Buffer.from(tokens[index]),
      controller.signal
    )
    mark(`generation-${index + 1}-credential-delivered`)
    let resolveKnown
    const promise = new Promise((done) => {
      resolveKnown = done
    })
    known.push({ promise })
    const turn = {
      text: `question-generation-${index + 1}`,
      model: 'dw-model-42-r1-p1',
      signal: controller.signal,
      requireCurrent: input(bootstrap).requireCurrent,
      requireActivityCurrent: input(bootstrap).requireCurrent,
      onKnownTurn: async (id) => {
        mark(`generation-${index + 1}-turn-known`)
        resolveKnown(id)
      },
      onTerminal: () => mark(`generation-${index + 1}-terminal-observed`)
    }
    phase = `turn-${index + 1}`
    const result = await bounded(
      manager.turn(threadId, bootstrap, turn),
      'Real continued turn timeout',
      45_000
    )
    phase = 'idle'
    assert.equal(result.status, 'completed')
    assert(result.activitySnapshot, 'Original complete native activity snapshot missing')
    assert.equal(result.activityEvidence.nativeThreadId, threadId)
    assert.equal(result.activityEvidence.nativeTurnId, requests[index].nativeTurnId)
    snapshots.push(result.activitySnapshot)
    report.turns.push({
      generation: index + 1,
      nativeThreadId: threadId,
      nativeTurnId: result.id,
      activityDigest: result.activityEvidence.digest
    })
    await assert.rejects(() => manager.turn(threadId, bootstrap, turn))
    assert.equal(requests.length, index + 1, 'Same cached credential started another inference')
    oldRecipient = {
      assertReady: recipient.assertReady.bind(recipient),
      scope
    }
  }
  assert.equal(new Set(report.turns.map((turn) => turn.nativeTurnId)).size, 3)
  assert.equal(new Set(requests.map((req) => req.keyFingerprint)).size, 3)
  assert.deepEqual(failures, [])
  assert.deepEqual(report.diagnostic.tlsErrors, [])
  const outbound = report.diagnostic.packets.filter((packet) => packet.direction === 'outbound')
  for (const [method, count] of [
    ['initialize', 4],
    ['thread/start', 1],
    ['thread/resume', 2],
    ['turn/start', 3]
  ])
    assert.equal(
      outbound.filter((packet) => packet.method === method).length,
      count,
      `Unexpected ${method} count`
    )
  assert(
    !outbound.some((packet) => packet.method === 'thread/fork' || packet.method === 'turn/steer')
  )
  report.inferenceRequests = requests
  report.checks.push(
    'Three actual turns preserve one original thread and original full assistant history across distinct native caches and fixture Keys.',
    'Warm resume closes its predecessor; cold explicit resume closes metadata-only connections before launch.',
    'Resume does not infer, create another home/thread, rewrite config, republish tools or recover by 401; one turn per credential generation.',
    'Every current terminal snapshot reconciles all prior original metadata history; repeated same-generation turns are rejected.'
  )
} catch (error) {
  report.failures.push(error.stack ?? String(error))
  process.exitCode = 1
} finally {
  console.debug = originalDebug
  if (originalPacketFlag === undefined) delete process.env.CODEX_ASP_DEBUG_PACKETS
  else process.env.CODEX_ASP_DEBUG_PACKETS = originalPacketFlag
  controller.abort()
  await manager?.shutdown().catch((error) => report.failures.push(error.message))
  server?.closeAllConnections()
  if (server) await new Promise((done) => server.close(done))
  pids = readPids()
  for (let attempt = 0; attempt < 30 && pids.some(alive); attempt++) await pause(100)
  report.ownedNativeProcesses = pids.length
  report.resourcesClosed = pids.every((pid) => !alive(pid))
  if (!report.resourcesClosed) {
    report.failures.push('Owned native process did not exit')
    process.exitCode = 1
  }
  if (failures.length) {
    report.failures.push(...failures)
    process.exitCode = 1
  }
  if (process.env.DASWORK_NATIVE_RESUME_REPORT)
    writeFileSync(process.env.DASWORK_NATIVE_RESUME_REPORT, JSON.stringify(report, null, 2) + '\n')
  process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  rmSync(scratch, { recursive: true, force: true })
}
