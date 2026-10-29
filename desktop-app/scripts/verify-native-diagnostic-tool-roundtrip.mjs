import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:https'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import {
  binaryPath,
  bounded,
  close,
  filesBelow,
  listen,
  reply
} from './verify-native-provider-key-refresh.mjs'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Executable isolated real-native verifier. */
const here = fileURLToPath(import.meta.url),
  desktop = resolve(dirname(here), '..')
const sha = (value) => createHash('sha256').update(value).digest('hex')
const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'"
const defer = () => {
  let done
  const promise = new Promise((resolve) => {
    done = resolve
  })
  return { promise, done }
}

/** Real production Main classes/helper/native binary. HTTPS model responses and gateway/identity are fixtures. */
export async function verifyNativeDiagnosticToolRoundTrip({ fullSuite = false } = {}) {
  assert.notEqual(process.platform, 'win32', 'POSIX executable ownership fixture required')
  const scratch = mkdtempSync(join(tmpdir(), 'daswork-diagnostic-tools-'))
  const root = join(scratch, 'user-data'),
    pidFile = join(scratch, 'pids')
  mkdirSync(root, { mode: 0o700 })
  writeFileSync(pidFile, '', { mode: 0o600 })
  const material = Buffer.from(`sk-diagnostic-${randomUUID()}`),
    encryptionKey = randomBytes(32)
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    stage: fullSuite ? 'REAL_NATIVE_DIAGNOSTIC_SUITE' : 'REAL_NATIVE_DIAGNOSTIC_TOOL_ROUND_TRIP',
    status: 'FAILED',
    checks: [],
    failures: [],
    exchanges: [],
    modelListQueries: 0,
    modelListQueriesBeforeKeyAdoption: 0,
    unexpectedRoutes: [],
    realAppServerUsed: true,
    productionMainRuntimeUsed: true,
    sharedRegistryUsed: true,
    productionCaseExecutorAndJournalUsed: true,
    gatewayAndIdentity: 'EXPLICIT_TEST_DOUBLES',
    fullSuiteExecuted: false,
    productionSuiteRunnerUsed: fullSuite,
    runtimeQualified: false,
    productionQualified: false,
    paidProviderCalls: 0,
    paidProviderCostCny: '0.00',
    userCredentialRead: false,
    limitations: [
      'Actual native model requests use a counted local HTTPS Responses fixture, not a supplier model.',
      'Gateway observation, one-send claim and Java identity/signature API are test doubles; no real Java/PG/LiteLLM authorization or budget qualification.',
      'The owned executable wrapper trusts an ephemeral fixture CA. Production CA configuration and independent OS/device/process attestation are not qualified.',
      fullSuite
        ? 'The fixed suite runs against local response fixtures; supplier behavior, fees, report and model activation are not qualified.'
        : 'Only the tool pair is exercised; no complete seven-call suite, fees, report or model activation qualification.'
    ]
  }
  const owned = () => readFileSync(pidFile, 'utf8').trim().split('\n').filter(Boolean).map(Number)
  const alive = (pid) => {
    try {
      process.kill(pid, 0)
      return true
    } catch (error) {
      if (error.code === 'ESRCH') return false
      throw error
    }
  }
  let runtime,
    server,
    tool,
    abort,
    suiteRun,
    stage = 'BUILD'
  const attempts = []
  try {
    const bundle = join(scratch, 'production.mjs')
    const exports = {
      NativeDiagnosticRuntime: 'taskExecution/NativeDiagnosticRuntime',
      NativeDiagnosticCaseExecutor: 'taskExecution/NativeDiagnosticCaseExecutor',
      NativeDiagnosticCaseJournal: 'taskExecution/NativeDiagnosticCaseJournal',
      NativeDiagnosticConfirmation: 'taskExecution/NativeDiagnosticConfirmation',
      NativeDiagnosticSuiteRunner: 'taskExecution/NativeDiagnosticSuiteRunner',
      DesktopHostCapabilityRuntime: 'appTools/DesktopHostCapabilityRuntime'
    }
    await build({
      stdin: {
        contents: Object.entries(exports)
          .map(
            ([name, path]) =>
              `export {${name}} from ${JSON.stringify(join(desktop, 'src/main', path + '.ts'))};`
          )
          .join('\n'),
        resolveDir: desktop
      },
      outfile: bundle,
      platform: 'node',
      format: 'esm',
      bundle: true,
      logLevel: 'silent',
      banner: {
        js: "import {createRequire as fixtureCreateRequire} from 'node:module'; const require=fixtureCreateRequire(import.meta.url);"
      }
    })
    const production = await import(pathToFileURL(bundle).href)
    stage = 'FIXTURE_TLS'
    const key = join(scratch, 'tls.key'),
      cert = join(scratch, 'tls.pem'),
      ca = join(scratch, 'ca.pem'),
      caKey = join(scratch, 'ca.key'),
      csr = join(scratch, 'server.csr'),
      ext = join(scratch, 'server.ext')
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
      '/CN=Daswork diagnostic tool fixture CA',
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
      key,
      '-out',
      csr,
      '-subj',
      '/CN=localhost'
    ])
    writeFileSync(
      ext,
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
      ext,
      '-out',
      cert
    ])
    openssl(['verify', '-CAfile', ca, '-verify_ip', '127.0.0.1', cert])
    const native = binaryPath(),
      wrapper = join(scratch, 'native-app-server')
    report.nativeBinarySha256 = sha(readFileSync(native))
    writeFileSync(
      wrapper,
      `#!/bin/sh\nprintf '%s\\n' "$$" >> ${quote(pidFile)}\nif [ "$1" = '--version' ]; then exec ${quote(native)} --version; fi\nSSL_CERT_FILE=${quote(ca)} exec ${quote(native)} app-server "$@"\n`,
      { mode: 0o700 }
    )
    const now = Date.now(),
      operationId = randomUUID(),
      checkId = randomUUID(),
      fingerprint = sha(material)
    abort = new AbortController()
    const nativeExpiresAt = new Date(now + 120_000).toISOString()
    const capabilities = new production.DesktopHostCapabilityRuntime({})
    if (!fullSuite)
      tool = capabilities.nativeDiagnostics.open({
        operationId,
        expiresAt: nativeExpiresAt,
        signal: abort.signal,
        requireCurrent: () => undefined
      })
    let memory
    server = createServer(
      { key: readFileSync(key), cert: readFileSync(cert) },
      async (request, response) => {
        let requestStage = 'REQUEST_SCOPE'
        try {
          if (request.method === 'GET' && request.url?.split('?')[0] === '/v1/models') {
            requestStage = 'MODEL_LIST_AUTHENTICATION'
            report.modelListQueries++
            if (!request.headers.authorization) {
              report.modelListQueriesBeforeKeyAdoption++
              response.writeHead(401, { 'content-type': 'application/json' })
              response.end(JSON.stringify({ error: { message: 'Authentication required' } }))
              return
            }
            assert.equal(request.headers.authorization, `Bearer ${material.toString()}`)
            response.writeHead(200, { 'content-type': 'application/json' })
            response.end(JSON.stringify({ object: 'list', data: [] }))
            return
          }
          if (request.method !== 'POST' || request.url !== '/v1/responses')
            report.unexpectedRoutes.push({
              method: request.method,
              path: new URL(request.url, 'https://127.0.0.1').pathname.slice(0, 128)
            })
          assert.equal(request.method, 'POST')
          assert.equal(request.url, '/v1/responses')
          requestStage = 'AUTHENTICATION'
          assert.equal(request.headers.authorization, `Bearer ${material.toString()}`)
          let body = ''
          for await (const chunk of request) {
            body += chunk
            assert(body.length < 4 * 1024 * 1024)
          }
          const parsed = JSON.parse(body),
            metadata = JSON.parse(parsed.client_metadata?.['x-codex-turn-metadata'] ?? '{}')
          requestStage = 'REQUEST_IDS_AND_MODEL'
          assert.equal(parsed.model, 'dw-model-100-r1-p1')
          assert(metadata.thread_id && metadata.turn_id, 'ACTUAL_NATIVE_REQUEST_IDS_MISSING')
          const observed = {
            schemaVersion: 1,
            profile: 'NATIVE_DIAGNOSTIC_REQUEST_OBSERVATION_V1',
            id: randomUUID(),
            operationId,
            serviceId: 'fixture',
            gatewayId: 'fixture-gateway',
            logicalRequestId: randomUUID(),
            authenticatedKeyFingerprint: fingerprint,
            nativeThreadId: metadata.thread_id,
            nativeTurnId: metadata.turn_id,
            requestDigest: sha(body),
            observedAt: new Date().toISOString(),
            expiresAt: new Date(Date.now() + 10_000).toISOString()
          }
          const attempt = { observed, wake: defer(), claimed: false, receipt: null }
          attempts.push(attempt)
          assert(attempts.length <= (fullSuite ? 7 : 2), 'UNEXPECTED_NATIVE_RETRY_OR_EXTRA_REQUEST')
          await bounded(attempt.wake.promise, 'ORIGINAL_MAIN_CONFIRMATION_MISSING', 8000)
          assert(attempt.receipt && !attempt.claimed)
          attempt.claimed = true
          report.exchanges.push({
            ordinal: attempts.length,
            nativeThreadId: metadata.thread_id,
            nativeTurnId: metadata.turn_id,
            logicalRequestId: observed.logicalRequestId,
            caseId: attempt.receipt.caseId,
            bearerFingerprint: fingerprint
          })
          const caseId = attempt.receipt.caseId
          const userText = parsed.input
            .filter((item) => item.role === 'user')
            .flatMap((item) => item.content?.map((value) => value.text ?? '') ?? [])
            .join('\n')
          const message = (text) => ({
            type: 'message',
            id: `message-${randomUUID()}`,
            role: 'assistant',
            content: [{ type: 'output_text', text }]
          })
          const extracted = (pattern) => {
            const found = userText.match(pattern)?.[1]
            assert(found, 'ORIGINAL_SUITE_PROMPT_MISSING')
            return found
          }
          if (caseId === 'tools_request') {
            requestStage = 'TOOL_PROJECTION'
            assert.equal(attempt.receipt.caseId, 'tools_request')
            const namespace = parsed.tools.find(
              (value) => value.type === 'namespace' && value.name === 'daswork_app'
            )
            report.observedToolNames = parsed.tools.map((value) => ({
              type: value.type,
              name: value.name,
              tools: value.tools?.map((tool) => tool.name)
            }))
            assert(
              namespace?.tools.some((value) => value.name === 'native_diagnostic_echo'),
              'SHARED_TOOL_PROJECTION_MISSING'
            )
            reply(response, `response-${randomUUID()}`, {
              type: 'function_call',
              call_id: `call-${randomUUID()}`,
              namespace: 'daswork_app',
              name: 'native_diagnostic_echo',
              arguments: JSON.stringify({
                challenge: fullSuite ? extracted(/challenge ([a-f0-9-]{36})/) : tool.challenge
              })
            })
          } else if (caseId === 'tools_result') {
            requestStage = 'TOOL_OUTPUT'
            assert.equal(attempt.receipt.caseId, 'tools_result')
            const outputs = parsed.input.filter((value) => value.type === 'function_call_output')
            assert.equal(outputs.length, 1)
            const output = fullSuite ? JSON.stringify(outputs[0].output) : tool.expectedResult
            assert(
              typeof output === 'string' && /[a-f0-9-]{36}/.test(output),
              'ACTUAL_TOOL_OUTPUT_MISSING'
            )
            const result = fullSuite ? output.match(/[a-f0-9-]{36}/)[0] : output
            if (!fullSuite)
              assert(JSON.stringify(outputs).includes(result), 'ACTUAL_TOOL_OUTPUT_MISSING')
            reply(response, `response-${randomUUID()}`, message(result))
          } else if (fullSuite) {
            requestStage = 'SUITE_RESPONSE'
            let text
            if (caseId === 'connection') text = extracted(/(DASWORK_CONNECTION_[a-f0-9-]{36})/)
            else if (caseId === 'chinese') text = extracted(/(中文诊断通过_[a-f0-9-]{36})/)
            else if (caseId === 'multi_turn_first') {
              memory = extracted(/Remember the diagnostic secret ([a-f0-9-]{36})/)
              text = 'MEMORY_SAVED'
            } else if (caseId === 'multi_turn_second') {
              assert(memory && userText.includes(memory), 'ACTUAL_MULTI_TURN_CONTEXT_MISSING')
              text = memory
            } else if (caseId === 'streaming') text = extracted(/(DASWORK_STREAM_[a-f0-9-]{36})/)
            else assert.fail('UNEXPECTED_SUITE_CASE')
            if (caseId === 'streaming') {
              const item = message(text),
                id = `response-${randomUUID()}`
              const event = (type, value) =>
                `event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`
              response.writeHead(200, {
                'content-type': 'text/event-stream',
                'cache-control': 'no-store'
              })
              response.write(event('response.created', { response: { id } }))
              response.write(
                event('response.output_item.added', {
                  output_index: 0,
                  item: { ...item, content: [] }
                })
              )
              for (const delta of [text.slice(0, 10), text.slice(10)]) {
                response.write(
                  event('response.output_text.delta', {
                    item_id: item.id,
                    output_index: 0,
                    content_index: 0,
                    delta
                  })
                )
                await new Promise((done) => setTimeout(done, 20))
              }
              response.end(
                event('response.output_item.done', { output_index: 0, item }) +
                  event('response.completed', {
                    response: {
                      id,
                      usage: { input_tokens: 20, output_tokens: 5, total_tokens: 25 }
                    }
                  })
              )
            } else reply(response, `response-${randomUUID()}`, message(text))
          } else {
            assert.fail('UNEXPECTED_SUITE_CASE')
          }
        } catch (error) {
          report.failures.push(
            error instanceof assert.AssertionError && /^[A-Z_]+$/.test(error.message)
              ? error.message
              : `LOCAL_HTTPS_FIXTURE_${requestStage}_FAILED`
          )
          if (!response.writableEnded) {
            response.writeHead(500)
            response.end('Fixture unavailable')
          }
        }
      }
    )
    const port = await listen(server)
    const config = {
      schemaVersion: 1,
      profile: 'NATIVE_DIAGNOSTIC_BOOTSTRAP_CONFIG_V1',
      operationId,
      checkId,
      route: 'dw-model-100-r1-p1',
      suiteId: 'main-client-appserver',
      suiteVersion: '1',
      maxCalls: 7,
      enterpriseId: randomUUID(),
      subjectId: '42',
      sessionRef: randomUUID(),
      executionInstanceId: randomUUID(),
      proofKeyFingerprint: 'a'.repeat(64),
      authenticatedKeyFingerprint: fingerprint,
      serviceId: 'fixture',
      gatewayId: 'fixture-gateway',
      inferenceBaseUrl: `https://127.0.0.1:${port}/v1`,
      providerId: 'daswork_enterprise',
      wireApi: 'responses',
      issuedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 59_000).toISOString(),
      runtimeQualified: false,
      executionAuthorized: false
    }
    const delivery = {
      schemaVersion: 1,
      profile: 'NATIVE_DIAGNOSTIC_KEY_DELIVERY_V1',
      operationId,
      checkId,
      fingerprint,
      state: 'AVAILABLE',
      expiresAt: new Date(now + 24_000).toISOString(),
      nativeExpiresAt
    }
    const helper = join(desktop, 'resources/enterprise-native/credential-helper.mjs')
    report.helperSha256 = sha(readFileSync(helper))
    stage = 'ACTUAL_THREAD_AND_MEMORY_KEY'
    if (!fullSuite) {
      runtime = await bounded(
        production.NativeDiagnosticRuntime.start(
          root,
          { helperPath: helper, nodeExecutable: process.execPath },
          { PATH: process.env.PATH, TMPDIR: scratch, CODEX_APP_SERVER_BIN: wrapper },
          { config, delivery, signal: abort.signal, tool, requireCurrent: () => undefined }
        ),
        stage,
        25_000
      )
      await runtime.consume(
        {
          schemaVersion: 1,
          operationId,
          fingerprint,
          expiresAt: nativeExpiresAt,
          executionAuthorized: false
        },
        material,
        abort.signal
      )
    }
    const secrets = {
      isEncryptionAvailable: () => true,
      encryptString: (text) => {
        const nonce = randomBytes(12),
          cipher = createCipheriv('aes-256-gcm', encryptionKey, nonce)
        return Buffer.concat([
          nonce,
          cipher.update(text, 'utf8'),
          cipher.final(),
          cipher.getAuthTag()
        ])
      },
      decryptString: (bytes) => {
        const cipher = createDecipheriv('aes-256-gcm', encryptionKey, bytes.subarray(0, 12))
        cipher.setAuthTag(bytes.subarray(-16))
        return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString()
      }
    }
    const journal = new production.NativeDiagnosticCaseJournal(root, secrets)
    const identity = {
      async readNativeDiagnosticBootstrap() {
        return config
      },
      async readNativeDiagnosticKeyDelivery() {
        return delivery
      },
      async claimNativeDiagnosticKey(_config, persistence, consume) {
        await persistence.beforePost({
          delivery,
          executionInstanceId: config.executionInstanceId,
          sessionRef: config.sessionRef,
          claimNonce: randomUUID()
        })
        await consume(
          {
            schemaVersion: 1,
            operationId,
            fingerprint,
            expiresAt: nativeExpiresAt,
            executionAuthorized: false
          },
          material,
          abort.signal
        )
        return { delivery: 'CONSUMED', receipt: { ...delivery, state: 'CLAIMED' } }
      },
      async findNativeDiagnosticHold(input) {
        const found = attempts.filter(
          (attempt) =>
            !attempt.claimed &&
            attempt.observed.operationId === input.operationId &&
            attempt.observed.nativeThreadId === input.nativeThreadId &&
            attempt.observed.nativeTurnId === input.nativeTurnId
        )
        assert(found.length <= 1)
        return found[0]?.observed
      },
      async confirmNativeDiagnosticCase(hold, caseId, persistence) {
        const attempt = attempts.find((value) => value.observed.id === hold.id)
        assert(attempt && !attempt.receipt && !attempt.claimed)
        persistence.requireCurrent()
        await persistence.beforeSign(hold, caseId)
        const signatureHash = sha(caseId + hold.id)
        await persistence.beforePost(signatureHash)
        persistence.requireCurrent()
        const receipt = {
          schemaVersion: 1,
          profile: 'NATIVE_DIAGNOSTIC_CASE_CONFIRMATION_V1',
          id: randomUUID(),
          operationId,
          caseId,
          holdId: hold.id,
          executionInstanceId: config.executionInstanceId,
          signatureHash,
          confirmedAt: new Date().toISOString()
        }
        attempt.receipt = receipt
        attempt.wake.done()
        return receipt
      }
    }
    if (fullSuite) {
      stage = 'REAL_FULL_SUITE'
      const runner = new production.NativeDiagnosticSuiteRunner({
        root,
        journal,
        identity,
        tools: capabilities.nativeDiagnostics,
        paths: { helperPath: helper, nodeExecutable: process.execPath },
        inherited: { PATH: process.env.PATH, TMPDIR: scratch, CODEX_APP_SERVER_BIN: wrapper }
      })
      suiteRun = runner.run(operationId, { signal: abort.signal, requireCurrent: () => undefined })
      const result = await bounded(suiteRun, stage, 45_000)
      report.suiteResult = result
      assert.equal(result.state, 'PASSED', 'REAL_SUITE_NOT_PASSED')
      assert(
        result.cases.every((item) => item.state === 'PASSED'),
        'REAL_SUITE_CASES_NOT_PASSED'
      )
      assert.equal(attempts.length, 7)
      assert.equal(new Set(report.exchanges.map((item) => item.nativeTurnId)).size, 6)
      assert.equal(new Set(report.exchanges.map((item) => item.logicalRequestId)).size, 7)
      assert(result.runtimeClosed)
      report.fullSuiteExecuted = true
      report.checks.push(
        'ALL_EIGHT_FIXED_CASES_PASSED',
        'SIX_ACTUAL_NATIVE_TURNS_SEVEN_DISTINCT_REQUESTS',
        'ACTUAL_MULTI_TURN_CONTEXT',
        'ACTUAL_STREAM_TEXT_DELTAS',
        'INPUT_LIMIT_REJECTED_WITH_ZERO_EXTRA_REQUESTS',
        'ORIGINAL_RAM_KEY_DELIVERY_COORDINATED',
        'NO_PRODUCTION_QUALIFICATION_ASSUMED'
      )
    } else {
      const executor = new production.NativeDiagnosticCaseExecutor(
        journal,
        new production.NativeDiagnosticConfirmation(journal, identity)
      )
      stage = 'REAL_TOOL_ROUND_TRIP'
      const result = await bounded(
        executor.runToolRoundTrip(
          {
            operationId,
            nativeThreadId: runtime.id,
            serviceId: config.serviceId,
            gatewayId: config.gatewayId,
            authenticatedKeyFingerprint: fingerprint,
            executionInstanceId: config.executionInstanceId,
            sessionRef: config.sessionRef,
            expiresAt: nativeExpiresAt
          },
          abort.signal,
          () => undefined,
          (callbacks) =>
            runtime.turn(
              `Call daswork_app.native_diagnostic_echo once with challenge ${tool.challenge}, then return its exact result.`,
              callbacks
            )
        ),
        stage,
        25_000
      )
      assert.equal(attempts.length, 2)
      assert.equal(tool.completed, true)
      assert.equal(result.request.nativeTurnId, result.result.nativeTurnId)
      assert.notEqual(result.request.hold.id, result.result.hold.id)
      assert.notEqual(result.request.hold.logicalRequestId, result.result.hold.logicalRequestId)
      assert(result.turn.text.includes(tool.expectedResult), 'ACTUAL_TOOL_RESULT_NOT_RETURNED')
      assert.equal(result.turn.status, 'completed')
      assert(attempts.every((attempt) => attempt.claimed))
      report.checks.push(
        'ACTUAL_SHARED_REGISTRY_TOOL_REQUEST_AND_RESULT',
        'TWO_DISTINCT_CASE_CONFIRMATIONS_AND_REQUESTS_IN_ONE_NATIVE_TURN',
        'ACTUAL_NATIVE_TOOL_RESULT_CONTINUATION',
        'NO_EXTRA_NATIVE_REQUEST_OR_RETRY'
      )
    }
    for (const file of filesBelow(root))
      assert(!readFileSync(file).includes(material), 'KEY_PERSISTED')
    report.checks.push('NATIVE_ADOPTED_ORIGINAL_RAM_KEY_WITHOUT_PERSISTING_IT')
    stage = 'CLOSE'
    if (runtime) await bounded(runtime.close(), stage, 10_000)
    for (let attempt = 0; attempt < 40 && owned().some(alive); attempt++)
      await new Promise((done) => setTimeout(done, 50))
    assert(
      owned().length >= 2 && owned().every((pid) => !alive(pid)),
      'OWNED_NATIVE_PROCESS_REMAINED'
    )
    report.checks.push('OWNED_PROCESS_CLOSED')
    if (report.failures.length === 0) report.status = 'PASSED'
  } catch (error) {
    report.failures.push(
      error instanceof assert.AssertionError && /^[A-Z_]+$/.test(error.message)
        ? error.message
        : stage
    )
  } finally {
    abort?.abort()
    for (const attempt of attempts) attempt.wake.done()
    await runtime?.close().catch(() => undefined)
    await suiteRun?.catch(() => undefined)
    tool?.close()
    if (server) await close(server).catch(() => undefined)
    for (const pid of owned())
      if (alive(pid)) {
        try {
          process.kill(pid, 'SIGKILL')
        } catch {
          /* already closed */
        }
      }
    material.fill(0)
    encryptionKey.fill(0)
    rmSync(scratch, { recursive: true, force: true })
  }
  return report
}

if (resolve(process.argv[1] ?? '') === here) {
  const report = await verifyNativeDiagnosticToolRoundTrip()
  if (process.argv[2])
    writeFileSync(resolve(process.argv[2]), `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
  console.log(
    JSON.stringify({
      status: report.status,
      checks: report.checks,
      failures: report.failures,
      nativeModelExchanges: report.exchanges.length,
      paidProviderCalls: 0
    })
  )
  if (report.status !== 'PASSED') process.exitCode = 1
}
