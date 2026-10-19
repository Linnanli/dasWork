import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AppServerClient, StdioTransport } from '@daswork/codex-app-server-client'
import protocolManifest from '../vendors/codex-app-server-client/protocol-manifest.json' with { type: 'json' }
import {
  binaryPath,
  bounded,
  close,
  filesBelow,
  listen,
  reply,
  watch
} from './verify-native-provider-key-refresh.mjs'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Executable native protocol verifier. */

const here = fileURLToPath(import.meta.url)
const helper = join(dirname(here), 'verify-native-provider-key-refresh.mjs')
const sha = (value) => createHash('sha256').update(value).digest('hex')
const pause = (ms) => new Promise((done) => setTimeout(done, ms))

// Probe only: compare parsed JSON values, preserving array order and every field.
const canonical = (value) =>
  JSON.stringify(value, (_, current) =>
    current && !Array.isArray(current) && typeof current === 'object'
      ? Object.fromEntries(Object.entries(current).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : current
  )

/** Real locked app-server, synthetic local credentials/Responses only. Never issues enterprise authority. */
export async function verifyNativeProviderAuthCache() {
  const scratch = mkdtempSync(join(tmpdir(), 'daswork-native-auth-cache-'))
  const home = join(scratch, 'home')
  const workspace = join(scratch, 'workspace')
  const codexHome = join(scratch, 'codex-home')
  for (const path of [home, workspace, codexHome]) mkdirSync(path, { mode: 0o700 })
  // The fixture is loopback-only; never route synthetic bearer material via a host proxy.
  writeFileSync(
    join(codexHome, 'config.toml'),
    '[features]\nrespect_system_proxy = false\n[analytics]\nenabled = false\n[feedback]\nenabled = false\n',
    { mode: 0o600 }
  )
  const minted = []
  const mint = () => {
    const token = `sk-${randomUUID()}`
    minted.push(token)
    return token
  }
  const contexts = [
    { name: 'default-cache' },
    { name: 'zero-disables-proactive-refresh', interval: 0 },
    { name: 'short-proactive-refresh', interval: 1000 },
    { name: '401-refresh-and-resend', interval: 0 },
    { name: 'persistent-401-stops', interval: 0 },
    { name: 'unavailable-command-stops', interval: 0 },
    { name: 'missing-initial-key-still-sends-unauthenticated-request', interval: 0 }
  ].map((spec) => ({ ...spec, owner: randomUUID(), current: null, turns: [] }))
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    scope: 'locked-native-command-auth-startup-cache-and-401-local-fixture',
    verifierSha256: sha(readFileSync(here)),
    helperSha256: sha(readFileSync(helper)),
    contexts: contexts.map(({ name, owner, interval }) => ({
      name,
      owner,
      configuredRefreshIntervalMs: interval ?? 'omitted-native-default'
    })),
    authCommandReads: [],
    modelPosts: [],
    checks: [],
    fixtureFailures: [],
    turnOutcomes: [],
    paidProviderCalls: 0,
    paidProviderCost: '0.00',
    currency: 'CNY',
    userCredentialRead: false,
    enterpriseRuntimeQualified: false,
    limitations: [
      'In-memory synthetic token endpoint has no production peer authentication; it is not the enterprise credential broker.',
      'No actual Electron/Main bootstrap, enterprise Key, LiteLLM, gateway dispatch or enterprise budget acceptance.',
      'Cache observations cover the measured interval; default 300-second expiration is source-derived, not timed by this probe.',
      'Repeated local model HTTP POSTs are counted; they do not establish actual gateway same-attempt upstream enforcement.'
    ]
  }
  let stage = 'setup'
  let client
  let processClosed = false
  let resolveClose
  const nativeClosed = new Promise((done) => {
    resolveClose = done
  })
  const broker = createServer((request, response) => {
    const context = contexts.find((value) => request.url === `/credential/${value.owner}`)
    if (request.method !== 'GET' || !context) {
      report.fixtureFailures.push('UNEXPECTED_CREDENTIAL_ENDPOINT')
      response.writeHead(404).end()
      return
    }
    report.authCommandReads.push({
      owner: context.owner,
      at: new Date().toISOString(),
      available: context.current !== null,
      fingerprint: context.current === null ? null : sha(context.current)
    })
    if (context.current === null) response.writeHead(410).end()
    else
      response
        .writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
        .end(context.current)
  })
  const model = createServer(async (request, response) => {
    try {
      let body = ''
      for await (const chunk of request) {
        body += chunk
        assert(body.length <= 4 * 1024 * 1024)
      }
      assert.equal(request.method, 'POST')
      const context = contexts.find((value) => request.url === `/v1/${value.owner}/responses`)
      assert(context)
      const parsed = JSON.parse(body)
      const metadata = JSON.parse(parsed.client_metadata?.['x-codex-turn-metadata'] ?? '{}')
      const authorization = request.headers.authorization
      const accepted = context.acceptCached
        ? authorization === `Bearer ${context.initial}`
        : context.current !== null && authorization === `Bearer ${context.current}`
      const status = accepted && !context.rejectAlways ? 200 : 401
      report.modelPosts.push({
        owner: context.owner,
        at: new Date().toISOString(),
        threadId: metadata.thread_id,
        turnId: metadata.turn_id,
        bindingId: metadata.enterprise_binding_id,
        bodySha256: sha(body),
        parsedBodySha256: sha(canonical(parsed)),
        authorizationSha256: sha(authorization ?? ''),
        authorizationPresent: typeof authorization === 'string',
        status
      })
      if (status === 401) {
        response
          .writeHead(401, { 'content-type': 'application/json' })
          .end('{"error":{"message":"synthetic credential rejected","type":"invalid_api_key"}}')
      } else {
        reply(response, `fixture-${randomUUID()}`, {
          type: 'message',
          role: 'assistant',
          id: `message-${randomUUID()}`,
          content: [{ type: 'output_text', text: 'Synthetic local fixture completed.' }]
        })
      }
    } catch {
      report.fixtureFailures.push('INVALID_LOCAL_MODEL_REQUEST')
      response.writeHead(500).end()
    }
  })
  const reads = (context) =>
    report.authCommandReads.filter((value) => value.owner === context.owner)
  const posts = (context, turnId) =>
    report.modelPosts.filter(
      (value) => value.owner === context.owner && (turnId === undefined || value.turnId === turnId)
    )
  try {
    const native = binaryPath()
    const env = {
      PATH: process.env.PATH,
      HOME: home,
      USERPROFILE: home,
      TMPDIR: scratch,
      SystemRoot: process.env.SystemRoot,
      WINDIR: process.env.WINDIR,
      CODEX_HOME: codexHome,
      CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1',
      RUST_LOG: 'error',
      NO_PROXY: '127.0.0.1,localhost,::1',
      no_proxy: '127.0.0.1,localhost,::1'
    }
    report.runtimeVersion = execFileSync(native, ['--version'], {
      env,
      encoding: 'utf8',
      timeout: 10_000
    }).trim()
    report.binarySha256 = sha(readFileSync(native))
    assert.equal(report.runtimeVersion, `codex-cli ${protocolManifest.schemaGenerator.version}`)
    const brokerPort = await listen(broker)
    const modelPort = await listen(model)
    const transport = new StdioTransport({
      command: native,
      args: ['app-server', '--listen', 'stdio://'],
      cwd: workspace,
      env
    })
    transport.on('close', (code, signal) => {
      processClosed = true
      report.nativeProcessClose = { code, signal, at: new Date().toISOString() }
      resolveClose()
    })
    client = new AppServerClient(transport, { requestTimeoutMs: 15_000 })
    await client.connect()
    await client.request('initialize', {
      clientInfo: protocolManifest.initialize.clientInfo,
      capabilities: protocolManifest.initialize.capabilities
    })
    await client.notification('initialized')
    stage = 'thread-creation-with-unavailable-auth-command'
    for (const context of contexts) {
      const provider = `fixture_${context.owner.replaceAll('-', '')}`
      const auth = {
        command: process.execPath,
        args: [helper, '--fixture-auth', String(brokerPort), context.owner],
        cwd: workspace,
        timeout_ms: 3000
      }
      if (context.interval !== undefined) auth.refresh_interval_ms = context.interval
      const started = await client.request('thread/start', {
        model: 'fixture-model',
        modelProvider: provider,
        cwd: workspace,
        ephemeral: true,
        approvalPolicy: 'never',
        sandbox: 'read-only',
        baseInstructions: 'Return only the synthetic fixture response.',
        config: {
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
              auth
            }
          }
        }
      })
      assert.equal(typeof started.thread.id, 'string')
      context.threadId = started.thread.id
      report.contexts[contexts.indexOf(context)].threadId = context.threadId
    }
    const startupDeadline = Date.now() + 10_000
    while (contexts.some((context) => reads(context).length === 0)) {
      assert(Date.now() < startupDeadline, 'NATIVE_STARTUP_AUTH_TIMEOUT')
      await pause(25)
    }
    await pause(250)
    for (const context of contexts) {
      context.startupReads = reads(context).length
      assert(reads(context).every((value) => !value.available))
    }
    assert.equal(report.modelPosts.length, 0)
    report.checks.push({
      name: stage,
      passed: true,
      threads: contexts.length,
      authCommandInvocations: report.authCommandReads.length,
      modelPosts: 0,
      invocationBeforeFirstTurn: true
    })

    const turn = async (context, expectedStatus) => {
      const binding = randomUUID()
      const terminal = watch(
        client,
        'turn/completed',
        (params) => params.threadId === context.threadId
      )
      try {
        const started = await client.request('turn/start', {
          threadId: context.threadId,
          input: [{ type: 'text', text: 'Complete the local fixture.', text_elements: [] }],
          responsesapiClientMetadata: { enterprise_binding_id: binding }
        })
        const completed = await bounded(terminal.promise, 'LOCAL_NATIVE_TURN_TIMEOUT')
        report.turnOutcomes.push({
          owner: context.owner,
          threadId: context.threadId,
          turnId: completed.turn.id,
          status: completed.turn.status,
          errorInfo: completed.turn.error?.codexErrorInfo,
          errorMessage:
            typeof completed.turn.error?.message === 'string'
              ? minted
                  .reduce(
                    (message, token) => message.replaceAll(token, '[SYNTHETIC_TOKEN]'),
                    completed.turn.error.message
                  )
                  .slice(0, 800)
              : undefined
        })
        assert.equal(completed.turn.id, started.turn.id)
        assert.equal(completed.turn.status, expectedStatus)
        const requests = posts(context, started.turn.id)
        assert(requests.length > 0)
        for (const request of requests) {
          assert.equal(request.threadId, context.threadId)
          assert.equal(request.bindingId, binding)
        }
        context.turns.push({
          turnId: started.turn.id,
          status: completed.turn.status,
          posts: requests.length
        })
        return requests
      } finally {
        terminal.remove()
      }
    }
    stage = 'missing-initial-key-does-not-enforce-a-native-send-gate'
    const unauthenticated = await turn(contexts[6], 'failed')
    assert.deepEqual(
      unauthenticated.map((value) => value.status),
      [401]
    )
    assert.equal(unauthenticated[0].authorizationPresent, false)
    assert(reads(contexts[6]).every((value) => !value.available))
    report.checks.push({
      name: stage,
      passed: true,
      unauthenticatedModelPosts: 1,
      turnStatus: 'failed'
    })
    stage = 'first-turn-adopts-isolated-key-after-startup-auth-denial'
    const active = contexts.slice(0, 6)
    for (const context of active) context.initial = context.current = mint()
    const firstResults = await Promise.allSettled(
      active.map((context) => turn(context, 'completed'))
    )
    assert(firstResults.every((value) => value.status === 'fulfilled'))
    for (const context of active) {
      context.firstSuccessfulReads = reads(context).filter((value) => value.available).length
      if (context.interval === 1000) assert(context.firstSuccessfulReads >= 1)
      else assert.equal(context.firstSuccessfulReads, 1)
      assert.equal(posts(context).length, 1)
      assert.equal(posts(context)[0].authorizationSha256, sha(`Bearer ${context.initial}`))
      context.preRotationFailedReads = reads(context).filter((value) => !value.available).length
    }
    report.checks.push({ name: stage, passed: true, concurrentContexts: active.length })
    await pause(1200)
    for (const context of active) context.current = mint()
    contexts[0].acceptCached = contexts[1].acceptCached = true
    contexts[4].rejectAlways = true
    contexts[5].current = null
    stage = 'cache-rotation-and-401-recovery'
    const secondResults = await Promise.allSettled(
      active.map((context, index) => turn(context, index >= 4 ? 'failed' : 'completed'))
    )
    assert(secondResults.every((value) => value.status === 'fulfilled'))
    const second = secondResults.map((value) => value.value)
    for (const index of [0, 1]) {
      assert.equal(reads(contexts[index]).filter((value) => value.available).length, 1)
      assert.equal(second[index].length, 1)
      assert.equal(second[index][0].authorizationSha256, sha(`Bearer ${contexts[index].initial}`))
      report.checks.push({
        name: contexts[index].name,
        passed: true,
        successfulCommandInvocations: 1,
        observedCachedAcrossTurns: true
      })
    }
    const shortSuccessfulReads = reads(contexts[2]).filter((value) => value.available).length
    assert(shortSuccessfulReads > contexts[2].firstSuccessfulReads)
    assert.equal(second[2].length, 1)
    assert.equal(second[2][0].authorizationSha256, sha(`Bearer ${contexts[2].current}`))
    report.checks.push({
      name: contexts[2].name,
      passed: true,
      successfulCommandInvocations: shortSuccessfulReads,
      secondTurnModelPosts: 1
    })
    for (const index of [3, 4]) {
      assert.equal(reads(contexts[index]).filter((value) => value.available).length, 2)
      assert.deepEqual(
        second[index].map((value) => value.status),
        index === 3 ? [401, 200] : [401, 401]
      )
      assert.equal(second[index][0].authorizationSha256, sha(`Bearer ${contexts[index].initial}`))
      assert.equal(second[index][1].authorizationSha256, sha(`Bearer ${contexts[index].current}`))
      assert.equal(second[index][0].parsedBodySha256, second[index][1].parsedBodySha256)
      report.checks.push({
        name: contexts[index].name,
        passed: true,
        ordinaryRetriesConfigured: 0,
        sameTurnModelPosts: 2,
        statuses: second[index].map((value) => value.status),
        sameParsedBodyAcrossAuthenticationRefresh: true,
        wireBodyHashesEqual: second[index][0].bodySha256 === second[index][1].bodySha256
      })
    }
    assert.equal(reads(contexts[5]).filter((value) => value.available).length, 1)
    assert.equal(
      reads(contexts[5]).filter((value) => !value.available).length,
      contexts[5].preRotationFailedReads + 1
    )
    assert.equal(reads(contexts[5]).at(-1).available, false)
    assert.deepEqual(
      second[5].map((value) => value.status),
      [401]
    )
    assert.equal(second[5][0].authorizationSha256, sha(`Bearer ${contexts[5].initial}`))
    report.checks.push({
      name: contexts[5].name,
      passed: true,
      sameTurnModelPosts: 1,
      turnStatus: 'failed'
    })
    assert.equal(report.fixtureFailures.length, 0)
    report.contexts = report.contexts.map((value, index) => ({
      ...value,
      threadId: contexts[index].threadId,
      turns: contexts[index].turns
    }))
    report.status = 'PINNED_NATIVE_AUTH_CACHE_AND_401_LOCAL_PROBE_PASSED'
  } catch (error) {
    report.status = 'PINNED_NATIVE_AUTH_CACHE_AND_401_LOCAL_PROBE_FAILED'
    report.failure = {
      stage,
      name: error?.name ?? 'Error',
      code: 'NATIVE_AUTH_CONTRACT_ASSERTION_OR_TIMEOUT'
    }
  } finally {
    if (client) {
      try {
        await client.disconnect()
        await bounded(nativeClosed, 'NATIVE_CLOSE_TIMEOUT', 10_000)
      } catch {
        report.status = 'PINNED_NATIVE_AUTH_CACHE_AND_401_LOCAL_PROBE_FAILED'
        report.cleanupFailure = 'NATIVE_PROCESS_CLOSE_UNCONFIRMED'
      }
    }
    await close(model)
    await close(broker)
    report.localFixtureConnectionsClosed = true
    report.nativeProcessExitVerified = processClosed
    if (processClosed) {
      try {
        const persisted = filesBelow(codexHome)
        for (const path of persisted) {
          const bytes = readFileSync(path)
          assert(!minted.some((token) => bytes.includes(Buffer.from(token))))
        }
        report.persistenceScan = { fileCount: persisted.length, anyFixtureKeyFound: false }
        report.checks.push({
          name: 'isolated-native-home-has-no-plaintext-fixture-key',
          passed: true
        })
      } catch {
        report.status = 'PINNED_NATIVE_AUTH_CACHE_AND_401_LOCAL_PROBE_FAILED'
        report.cleanupFailure = 'PERSISTED_FIXTURE_KEY_OR_SCAN_FAILURE'
      }
    }
    if (!client || processClosed) rmSync(scratch, { recursive: true, force: true })
    report.isolatedRuntimeAndFilesClosed = !existsSync(scratch)
  }
  return report
}

if (resolve(process.argv[1] ?? '') === here) {
  const report = await verifyNativeProviderAuthCache()
  if (process.argv[2])
    writeFileSync(resolve(process.argv[2]), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
  console.log(
    JSON.stringify({
      status: report.status,
      checks: report.checks.length,
      modelPosts: report.modelPosts.length,
      authReads: report.authCommandReads.length,
      failure: report.failure,
      paidProviderCalls: 0
    })
  )
  if (!report.status.endsWith('_PASSED')) process.exitCode = 1
}
