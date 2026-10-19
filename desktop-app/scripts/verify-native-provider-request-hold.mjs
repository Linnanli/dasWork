import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { createServer, request as httpRequest } from 'node:http'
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
import { NativeRequestHoldFixture, sha256 } from './fixtures/native-request-hold-fixture.mjs'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Real native protocol conformance verifier. */

const here = fileURLToPath(import.meta.url)
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const safeError = (response, status, code) => {
  if (!response.destroyed && !response.writableEnded)
    response
      .writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      .end(JSON.stringify({ error: { message: code, type: 'fixture_gate_rejected' } }))
}

async function readBody(request) {
  let body = ''
  for await (const part of request) {
    body += part
    assert(Buffer.byteLength(body) <= 4 * 1024 * 1024, 'FIXTURE_BODY_LIMIT')
  }
  return body
}

// Single loopback HTTP send; no redirect, retry, Provider credential or external network.
function forward(port, path, body) {
  return new Promise((done, fail) => {
    const request = httpRequest(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        timeout: 5000
      },
      (response) => {
        let bytes = ''
        response.setEncoding('utf8')
        response.on('data', (part) => {
          bytes += part
          if (bytes.length > 1024 * 1024) response.destroy()
        })
        response.on('end', () =>
          done({ status: response.statusCode, type: response.headers['content-type'], bytes })
        )
        response.on('error', fail)
      }
    )
    request.on('timeout', () => request.destroy(new Error('LOCAL_UPSTREAM_TIMEOUT')))
    request.on('error', fail)
    request.end(body)
  })
}

/** Real locked app-server with test-only in-memory signed gate and counted fake upstream. */
export async function verifyNativeProviderRequestHold() {
  const scratch = mkdtempSync(join(tmpdir(), 'daswork-native-request-hold-'))
  const home = join(scratch, 'home'),
    codexHome = join(scratch, 'codex'),
    workspace = join(scratch, 'workspace')
  for (const path of [home, codexHome, workspace]) mkdirSync(path, { mode: 0o700 })
  writeFileSync(
    join(codexHome, 'config.toml'),
    '[features]\nrespect_system_proxy = false\n[analytics]\nenabled = false\n[feedback]\nenabled = false\n',
    { mode: 0o600 }
  )
  const allTokens = []
  const mint = () => {
    const token = `sk-${randomUUID()}`
    allTokens.push(token)
    return token
  }
  const signing = generateKeyPairSync('ed25519')
  const gate = new NativeRequestHoldFixture(signing.publicKey, { holdMs: 2500 })
  const contexts = [
    'confirmed-first-request',
    'confirmation-timeout',
    'revoked-before-confirmation',
    'wrong-signature-and-scope',
    'upstream-auth-termination',
    'gateway-auth-termination',
    'upstream-result-unknown',
    'tool-continuation',
    'concurrent-a',
    'concurrent-b'
  ].map((name) => ({
    name,
    owner: randomUUID(),
    token: mint(),
    enterpriseId: randomUUID(),
    taskId: randomUUID(),
    generation: '1',
    taskVersion: '1',
    authVersion: '1',
    policyEpoch: '1',
    leaseSequence: '1',
    nativeProcessGeneration: randomUUID(),
    bindingId: randomUUID(),
    leaseId: randomUUID(),
    executionInstanceId: randomUUID(),
    sessionRef: randomUUID(),
    current: true,
    leaseUntil: Date.now() + 120_000,
    upstreamCalls: 0,
    authRequests: 0
  }))
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    scope: 'pinned-native-signed-request-hold-local-conformance-fixture',
    verifierSha256: sha256(readFileSync(here)),
    fixtureSha256: sha256(
      readFileSync(join(dirname(here), 'fixtures/native-request-hold-fixture.mjs'))
    ),
    nativePosts: [],
    upstreamCalls: [],
    checks: [],
    failures: [],
    paidProviderCalls: 0,
    paidProviderCost: '0.00',
    currency: 'CNY',
    userCredentialRead: false,
    productionGatewayConnected: false,
    productionMainConnected: false,
    authenticationFailurePolicy: 'terminate-no-core-extension',
    terminalModelErrorStatus: 400,
    enterpriseRuntimeQualified: false,
    limitations: [
      'Only the app-server and AI-free client are real. Gate, authority, credentials, permission changes and upstream are explicit local fixtures.',
      'No LiteLLM production hook, durable multi-worker claim, public signed confirmation endpoint or Electron Main wiring is exercised.',
      'Fixture signatures prove possession of an in-memory test key, not native process provenance or production runtime qualification.',
      'Canonical parsed JSON is a measured retry correlation candidate, not authorization; identical repeated payloads conservatively retain the original attempt.',
      'No automatic/remote compaction, subagent, auxiliary or realtime entrance acceptance; no enterprise license or CNY price acceptance.'
    ]
  }
  let client,
    stage = 'setup',
    processClosed = false,
    nativeResolve
  const nativeClosed = new Promise((done) => {
    nativeResolve = done
  })
  let upstreamPort
  const upstream = createServer(async (request, response) => {
    try {
      await readBody(request)
      const context = contexts.find((value) => request.url === `/upstream/${value.owner}`)
      assert(request.method === 'POST' && context)
      context.upstreamCalls++
      report.upstreamCalls.push({
        owner: context.owner,
        sequence: context.upstreamCalls,
        at: new Date().toISOString()
      })
      if (context.name === 'upstream-auth-termination') {
        context.token = mint()
        safeError(response, 401, 'SYNTHETIC_UPSTREAM_401')
        return
      }
      if (context.name === 'upstream-result-unknown') {
        response.destroy()
        return
      }
      if (context.name === 'tool-continuation' && context.upstreamCalls === 1) {
        reply(response, `tool-${randomUUID()}`, {
          type: 'function_call',
          call_id: `call-${context.owner}`,
          name: 'hold_fixture',
          arguments: '{}'
        })
        return
      }
      reply(response, `response-${randomUUID()}`, {
        type: 'message',
        role: 'assistant',
        id: `message-${randomUUID()}`,
        content: [{ type: 'output_text', text: 'Local signed hold fixture completed.' }]
      })
    } catch {
      report.failures.push('INVALID_UPSTREAM_FIXTURE_REQUEST')
      safeError(response, 500, 'FIXTURE_ERROR')
    }
  })
  const gateway = createServer(async (request, response) => {
    let attempt
    try {
      const body = await readBody(request)
      const context = contexts.find((value) => request.url === `/v1/${value.owner}/responses`)
      assert(request.method === 'POST' && context)
      const post = {
        owner: context.owner,
        wireDigest: sha256(body),
        credentialFingerprint: sha256(
          (request.headers.authorization ?? '').replace(/^Bearer /, '')
        ),
        at: new Date().toISOString()
      }
      report.nativePosts.push(post)
      if (context.name === 'gateway-auth-termination') {
        assert.notEqual(request.headers.authorization, `Bearer ${context.token}`)
        context.current = false
        safeError(response, 400, 'NATIVE_AUTHENTICATION_TERMINATED')
        return
      }
      attempt = gate.observe(context, request.headers.authorization, body)
      post.attemptId = attempt.id
      post.requestDigest = attempt.challenge.requestDigest
      post.nativeThreadId = attempt.challenge.nativeThreadId
      post.nativeTurnId = attempt.challenge.nativeTurnId
      post.functionOutputs = JSON.parse(body).input.filter(
        (item) => item.type === 'function_call_output'
      ).length
      response.on('close', () => {
        if (!response.writableEnded) gate.stop(attempt.id, 'CANCELLED')
      })
      const confirmed = await attempt.wake.promise
      if (!confirmed || response.destroyed) {
        safeError(response, 409, 'CONFIRMATION_UNAVAILABLE')
        return
      }
      gate.claim(attempt.id)
      try {
        const result = await forward(upstreamPort, `/upstream/${context.owner}`, body)
        if ([401, 403].includes(result.status)) {
          gate.failAuthentication(attempt.id)
          safeError(response, 400, 'NATIVE_AUTHENTICATION_TERMINATED')
          return
        }
        gate.finish(attempt.id, 'DONE')
        if (!response.destroyed)
          response
            .writeHead(result.status, {
              'content-type': result.type ?? 'application/json',
              'cache-control': 'no-store'
            })
            .end(result.bytes)
      } catch {
        gate.finish(attempt.id, 'UNKNOWN')
        safeError(response, 502, 'UPSTREAM_RESULT_UNKNOWN')
      }
    } catch (error) {
      if (error?.code === 'ORIGINAL_ATTEMPT_ONLY') {
        const post = report.nativePosts.at(-1)
        // Find the original by semantic digest; no new confirmation or dispatch slot.
        const context = contexts.find((value) => value.owner === post.owner)
        const original = [...gate.attempts.values()].find((value) => value.context === context)
        post.originalAttemptId = original?.id
      } else if (
        ![
          'UNAUTHENTICATED',
          'AUTHENTICATION_TERMINATED',
          'AUTHORITY_REVOKED',
          'REQUEST_SCOPE_MISMATCH',
          'DISPATCH_NOT_AUTHORIZED'
        ].includes(error?.code)
      )
        report.failures.push('UNEXPECTED_GATE_FIXTURE_ERROR')
      safeError(
        response,
        error?.code === 'UNAUTHENTICATED' ? 401 : 409,
        error?.code ?? 'FIXTURE_ERROR'
      )
    }
  })
  const broker = createServer((request, response) => {
    const context = contexts.find((value) => request.url === `/credential/${value.owner}`)
    if (request.method !== 'GET' || !context) {
      response.writeHead(404).end()
      return
    }
    context.authRequests++
    if (!context.current) response.writeHead(410).end()
    else
      response
        .writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
        .end(context.token)
  })
  const attempts = (context) =>
    [...gate.attempts.values()].filter((value) => value.context === context)
  const held = async (context, count) => {
    const deadline = Date.now() + 15_000
    while (attempts(context).length < count) {
      assert(Date.now() < deadline, 'FIRST_AUTHENTICATED_REQUEST_NOT_OBSERVED')
      await pause(10)
    }
    return attempts(context)[count - 1]
  }
  const confirm = (attempt) =>
    gate.confirm(attempt.challenge, sign(null, gate.payload(attempt.challenge), signing.privateKey))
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
    report.binarySha256 = sha256(readFileSync(native))
    assert.equal(report.runtimeVersion, `codex-cli ${protocolManifest.schemaGenerator.version}`)
    const brokerPort = await listen(broker),
      gatewayPort = await listen(gateway)
    upstreamPort = await listen(upstream)
    const transport = new StdioTransport({
      command: native,
      args: ['app-server', '--listen', 'stdio://'],
      cwd: workspace,
      env
    })
    transport.on('close', (code, signal) => {
      processClosed = true
      report.nativeProcessClose = { code, signal }
      nativeResolve()
    })
    client = new AppServerClient(transport, { requestTimeoutMs: 15_000 })
    client.onToolCallRequest(async (params) => {
      const context = contexts.find((value) => value.threadId === params.threadId)
      assert(context?.name === 'tool-continuation' && params.tool === 'hold_fixture')
      return {
        success: true,
        contentItems: [{ type: 'inputText', text: 'Synthetic tool result.' }]
      }
    })
    await client.connect()
    await client.request('initialize', {
      clientInfo: protocolManifest.initialize.clientInfo,
      capabilities: protocolManifest.initialize.capabilities
    })
    await client.notification('initialized')
    stage = 'nonsecret-provider-before-native-thread'
    for (const context of contexts) {
      const provider = `hold_${context.owner.replaceAll('-', '')}`
      const started = await client.request('thread/start', {
        model: 'fixture-model',
        modelProvider: provider,
        cwd: workspace,
        ephemeral: true,
        approvalPolicy: 'never',
        sandbox: 'read-only',
        baseInstructions: 'Use only the synthetic fixture tool or reply.',
        dynamicTools: [
          {
            name: 'hold_fixture',
            description: 'Synthetic conformance tool.',
            inputSchema: { type: 'object', properties: {} }
          }
        ],
        config: {
          model_provider: provider,
          model_providers: {
            [provider]: {
              name: provider,
              base_url: `http://127.0.0.1:${gatewayPort}/v1/${context.owner}`,
              wire_api: 'responses',
              requires_openai_auth: false,
              supports_websockets: false,
              request_max_retries: context.name.includes('auth-termination') ? 2 : 0,
              stream_max_retries: context.name.includes('auth-termination') ? 2 : 0,
              auth: {
                command: process.execPath,
                args: [
                  join(dirname(here), 'verify-native-provider-key-refresh.mjs'),
                  '--fixture-auth',
                  String(brokerPort),
                  context.owner
                ],
                cwd: workspace,
                timeout_ms: 3000,
                refresh_interval_ms: 0
              }
            }
          }
        }
      })
      context.threadId = started.thread.id
    }
    assert.equal(report.upstreamCalls.length, 0)
    report.checks.push({
      name: stage,
      passed: true,
      realThreads: contexts.length,
      upstreamCalls: 0
    })
    const run = async (context) => {
      const terminal = watch(
        client,
        'turn/completed',
        (params) => params.threadId === context.threadId
      )
      try {
        const authRequestsBefore = context.authRequests
        if (context.name === 'gateway-auth-termination') context.token = mint()
        const started = await client.request('turn/start', {
          threadId: context.threadId,
          input: [{ type: 'text', text: 'Run the synthetic local fixture.', text_elements: [] }],
          responsesapiClientMetadata: { enterprise_binding_id: context.bindingId }
        })
        context.turnId = started.turn.id
        if (context.name === 'gateway-auth-termination') {
          const completed = await bounded(
            terminal.promise,
            'AUTHENTICATION_TERMINAL_TIMEOUT',
            20_000
          )
          assert.equal(completed.turn.id, context.turnId)
          assert.equal(completed.turn.status, 'failed')
          assert.match(completed.turn.error?.message ?? '', /\bNATIVE_AUTHENTICATION_TERMINATED\b/u)
          assert.equal(context.upstreamCalls, 0)
          assert.equal(attempts(context).length, 0)
          assert.equal(
            report.nativePosts.filter((value) => value.owner === context.owner).length,
            1
          )
          assert.equal(context.authRequests, authRequestsBefore)
          report.checks.push({
            name: context.name,
            passed: true,
            nativeThreadId: context.threadId,
            nativeTurnId: context.turnId,
            modelPosts: 1,
            upstreamCalls: 0,
            authRefreshes: 0,
            terminalErrorMarker: 'NATIVE_AUTHENTICATION_TERMINATED',
            nativeErrorMessage: completed.turn.error.message,
            terminalStatus: completed.turn.status
          })
          return
        }
        const attempt = await held(context, 1)
        assert.equal(attempt.challenge.nativeTurnId, started.turn.id)
        assert.equal(attempt.challenge.nativeThreadId, context.threadId)
        assert.equal(context.upstreamCalls, 0)
        assert.equal(attempt.state, 'HELD')
        if (context.name === 'confirmation-timeout') {
          assert.equal(await attempt.wake.promise, false)
          assert.equal(attempt.state, 'EXPIRED')
          assert.throws(() => confirm(attempt), /CONFIRMATION_REPLAYED_OR_TERMINAL/)
        } else if (context.name === 'revoked-before-confirmation') {
          context.current = false
          assert.throws(() => confirm(attempt), /AUTHORITY_REVOKED/)
          assert.equal(attempt.state, 'REJECTED')
        } else {
          if (context.name === 'wrong-signature-and-scope') {
            const other = generateKeyPairSync('ed25519')
            assert.throws(
              () =>
                gate.confirm(
                  attempt.challenge,
                  sign(null, gate.payload(attempt.challenge), other.privateKey)
                ),
              /SIGNATURE_INVALID/
            )
            const altered = { ...attempt.challenge, nativeTurnId: randomUUID() }
            assert.throws(
              () => gate.confirm(altered, sign(null, gate.payload(altered), signing.privateKey)),
              /CONFIRMATION_MISMATCH/
            )
            assert.equal(context.upstreamCalls, 0)
          }
          confirm(attempt)
          assert.throws(() => confirm(attempt), /CONFIRMATION_REPLAYED_OR_TERMINAL/)
          if (context.name === 'tool-continuation') {
            const next = await held(context, 2)
            assert.equal(context.upstreamCalls, 1)
            assert.equal(next.state, 'HELD')
            assert.equal(next.challenge.nativeTurnId, context.turnId)
            assert.notEqual(next.id, attempt.id)
            assert.notEqual(next.challenge.requestDigest, attempt.challenge.requestDigest)
            confirm(next)
          }
        }
        const completed = await bounded(terminal.promise, 'HELD_NATIVE_TURN_TIMEOUT', 20_000)
        assert.equal(completed.turn.id, context.turnId)
        const failed = [
          'confirmation-timeout',
          'revoked-before-confirmation',
          'upstream-auth-termination',
          'upstream-result-unknown'
        ].includes(context.name)
        assert.equal(completed.turn.status, failed ? 'failed' : 'completed')
        const expected = ['confirmation-timeout', 'revoked-before-confirmation'].includes(
          context.name
        )
          ? 0
          : context.name === 'tool-continuation'
            ? 2
            : 1
        assert.equal(context.upstreamCalls, expected)
        for (const value of attempts(context)) assert(value.dispatches <= 1)
        const posts = report.nativePosts.filter((value) => value.owner === context.owner)
        if (context.name === 'upstream-auth-termination') {
          assert.match(completed.turn.error?.message ?? '', /\bNATIVE_AUTHENTICATION_TERMINATED\b/u)
          assert.equal(posts.length, 1)
          assert.equal(context.authRequests, authRequestsBefore)
          assert.equal(posts[0].credentialFingerprint, attempt.challenge.credentialFingerprint)
          assert.equal(attempts(context).length, 1)
          assert.equal(attempt.dispatches, 1)
          assert.equal(attempt.state, 'UNKNOWN')
          assert.throws(
            () => gate.observe(context, `Bearer ${context.token}`, JSON.stringify({ input: [] })),
            /AUTHENTICATION_TERMINATED/
          )
        }
        if (context.name === 'upstream-result-unknown') assert.equal(attempt.state, 'UNKNOWN')
        if (context.name === 'tool-continuation') assert.equal(posts[1].functionOutputs, 1)
        report.checks.push({
          name: context.name,
          passed: true,
          nativeThreadId: context.threadId,
          nativeTurnId: context.turnId,
          modelPosts: posts.length,
          upstreamCalls: expected,
          attemptIds: attempts(context).map((value) => value.id),
          ...(context.name === 'upstream-auth-termination'
            ? {
                terminalErrorMarker: 'NATIVE_AUTHENTICATION_TERMINATED',
                nativeErrorMessage: completed.turn.error.message,
                authRefreshes: 0
              }
            : {}),
          terminalStatus: completed.turn.status
        })
      } finally {
        terminal.remove()
      }
    }
    for (const context of contexts.slice(0, -2)) {
      stage = context.name
      await run(context)
    }
    stage = 'concurrent-isolated-native-turns'
    const results = await Promise.allSettled(contexts.slice(-2).map(run))
    assert(results.every((value) => value.status === 'fulfilled'))
    assert.notEqual(attempts(contexts.at(-2))[0].id, attempts(contexts.at(-1))[0].id)
    assert.equal(report.failures.length, 0)
    report.status = 'PINNED_NATIVE_SIGNED_REQUEST_HOLD_FIXTURE_PASSED'
  } catch (error) {
    report.status = 'PINNED_NATIVE_SIGNED_REQUEST_HOLD_FIXTURE_FAILED'
    report.failure = {
      stage,
      name: error?.name ?? 'Error',
      code: error?.code ?? 'NATIVE_HOLD_CONFORMANCE_ASSERTION_OR_TIMEOUT'
    }
  } finally {
    gate.close()
    if (client) {
      try {
        await client.disconnect()
        await bounded(nativeClosed, 'NATIVE_CLOSE_TIMEOUT', 10_000)
      } catch {
        report.status = 'PINNED_NATIVE_SIGNED_REQUEST_HOLD_FIXTURE_FAILED'
        report.cleanupFailure = 'NATIVE_PROCESS_CLOSE_UNCONFIRMED'
      }
    }
    await close(gateway)
    await close(upstream)
    await close(broker)
    report.localFixtureConnectionsClosed = true
    report.nativeProcessExitVerified = processClosed
    if (processClosed) {
      try {
        const files = filesBelow(codexHome)
        for (const path of files) {
          const bytes = readFileSync(path)
          assert(!allTokens.some((token) => bytes.includes(Buffer.from(token))))
        }
        report.persistenceScan = { fileCount: files.length, anyFixtureKeyFound: false }
        report.checks.push({ name: 'isolated-home-has-no-plaintext-fixture-key', passed: true })
      } catch {
        report.status = 'PINNED_NATIVE_SIGNED_REQUEST_HOLD_FIXTURE_FAILED'
        report.cleanupFailure = 'PERSISTED_FIXTURE_KEY_OR_SCAN_FAILURE'
      }
    }
    if (!client || processClosed) rmSync(scratch, { recursive: true, force: true })
    report.isolatedRuntimeAndFilesClosed = !existsSync(scratch)
    report.attempts = [...gate.attempts.values()].map((value) => ({
      ...value.challenge,
      state: value.state,
      dispatches: value.dispatches,
      wireDigest: value.wireDigest
    }))
    report.gateEvents = gate.events
  }
  return report
}

if (resolve(process.argv[1] ?? '') === here) {
  const report = await verifyNativeProviderRequestHold()
  if (process.argv[2])
    writeFileSync(resolve(process.argv[2]), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
  console.log(
    JSON.stringify({
      status: report.status,
      checks: report.checks.length,
      nativePosts: report.nativePosts.length,
      upstreamCalls: report.upstreamCalls.length,
      failure: report.failure,
      paidProviderCalls: 0
    })
  )
  if (report.status !== 'PINNED_NATIVE_SIGNED_REQUEST_HOLD_FIXTURE_PASSED') process.exitCode = 1
}
