import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import protocolManifest from '../vendors/codex-app-server-client/protocol-manifest.json' with { type: 'json' }
import {
  binaryPath,
  bounded,
  close,
  filesBelow,
  listen
} from './verify-native-provider-key-refresh.mjs'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Executable production creation/real native verifier. */
const here = fileURLToPath(import.meta.url),
  desktopRoot = resolve(dirname(here), '..')
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const shellQuote = (value) => "'" + value.replaceAll("'", "'\\''") + "'"
const waitFor = async (test) => {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (test()) return
    await new Promise((done) => setTimeout(done, 50))
  }
  assert.fail('NATIVE_PROCESS_CLEANUP_DEADLINE')
}
/** Production Main orchestration and real native processes; authority/session verification and secret storage are fixtures. */
export async function verifyEnterpriseNativeBootstrapHost({ exerciseTurn = false } = {}) {
  assert.notEqual(
    process.platform,
    'win32',
    'This verifier uses a POSIX exec wrapper to record owned native PIDs'
  )
  const scratch = mkdtempSync(join(tmpdir(), 'daswork-bootstrap-host-'))
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    scope: exerciseTurn
      ? 'production-original-native-turn-negative-conformance'
      : 'production-main-bootstrap-task-service-host-real-native-local-conformance',
    checks: [],
    failures: [],
    nativeHistoryObservations: [],
    productionTaskServiceUsed: true,
    productionExecutionIdentityUsed: true,
    productionNativeHostUsed: true,
    productionPrivateRecipientUsed: true,
    independentProcessAttestation: false,
    runtimeQualified: false,
    executionAuthorized: false,
    paidProviderCalls: 0,
    paidProviderCost: '0.00',
    currency: 'CNY',
    userCredentialRead: false,
    limitations: [
      'Production TaskService, ExecutionIdentity, owner store, bootstrap host and helper are bundled directly from source. Electron, installed packaging and OS safeStorage are not exercised.',
      'The local HTTP authority checks actual Main Ed25519 signatures and persisted order, but account verification, session, bootstrap target, task receipts and secret-storage codec are explicit fixtures; this is not real Java/PostgreSQL/LiteLLM or licensed budget acceptance.',
      'The actual pinned native binary creates threads. This verifier starts no model turn, sends no model request and does not demonstrate native bearer adoption, gateway hold confirmation or upstream send permission.',
      'Private recipient readiness and one-use byte consumption are exercised using an explicitly synthetic claim scope/Key, outside the ISSUE/CLAIM service protocol. Actual production end-to-end credential and turn orchestration remain separate gates.',
      'Cold/legacy metadata cannot recreate a private credential recipient. A native thread with no turn may have no persisted history; that is recorded without manufacturing history.',
      'The executable wrapper only records the PIDs of its own exec-replaced children. These fixture observations do not establish independent device/process qualification or signed bundle provenance.'
    ]
  }
  let authority, service, identity, native
  const material = [],
    scopes = [],
    sources = []
  const pidsFile = join(scratch, 'native-pids')
  writeFileSync(pidsFile, '', { mode: 0o600 })
  const ownedPids = () =>
    readFileSync(pidsFile, 'utf8').trim().split('\n').filter(Boolean).map(Number)
  const alive = (pid) => {
    try {
      process.kill(pid, 0)
      return true
    } catch (error) {
      if (error.code === 'ESRCH') return false
      throw error
    }
  }
  try {
    const entry = join(scratch, 'entry.mjs'),
      bundle = join(scratch, 'production.mjs')
    const exports = {
      EnterpriseTaskService: 'EnterpriseTaskService',
      EnterpriseNativeThreadHost: 'EnterpriseNativeThreadHost',
      EnterpriseThreadOwnerStore: 'EnterpriseThreadOwnerStore',
      'EnterpriseExecutionIdentity,executionProofPayload,executionRegistrationBodyHash':
        'EnterpriseExecutionIdentity',
      'desktopTaskBodyHash,desktopTaskPayload': 'EnterpriseDesktopTaskProof'
    }
    writeFileSync(
      entry,
      Object.entries(exports)
        .map(
          ([names, file]) =>
            `export {${names}} from ${JSON.stringify(join(desktopRoot, 'src/main/enterprise', file + '.ts'))};`
        )
        .join('\n')
    )
    await build({
      entryPoints: [entry],
      outfile: bundle,
      platform: 'node',
      format: 'esm',
      bundle: true,
      banner: {
        js: "import {createRequire as fixtureCreateRequire} from 'node:module'; const require=fixtureCreateRequire(import.meta.url);"
      },
      logLevel: 'silent'
    })
    const production = await import(pathToFileURL(bundle).href)
    const nativeBinary = binaryPath(),
      helper = join(desktopRoot, 'resources/enterprise-native/credential-helper.mjs')
    report.nativeBinarySha256 = sha(readFileSync(nativeBinary))
    report.helperSha256 = sha(readFileSync(helper))
    report.verifierSha256 = sha(readFileSync(here))
    const root = join(scratch, 'user-data'),
      wrapper = join(scratch, 'native-app-server')
    mkdirSync(root, { mode: 0o700 })
    writeFileSync(
      wrapper,
      `#!/bin/sh\nif [ "$1" = "--version" ]; then exec ${shellQuote(nativeBinary)} --version; fi\nprintf '%s\\n' "$$" >> ${shellQuote(pidsFile)}\nexec ${shellQuote(nativeBinary)} app-server "$@"\n`,
      { mode: 0o700 }
    )
    const environment = { PATH: process.env.PATH, TMPDIR: scratch, CODEX_APP_SERVER_BIN: wrapper }
    report.runtimeVersion = execFileSync(nativeBinary, ['--version'], {
      env: { ...environment, HOME: scratch },
      encoding: 'utf8',
      timeout: 10_000
    }).trim()
    assert.equal(report.runtimeVersion, `codex-cli ${protocolManifest.schemaGenerator.version}`)
    const codec = {
      isEncryptionAvailable: () => true,
      encryptString: (value) => Buffer.from(value),
      decryptString: (value) => value.toString()
    }
    const store = new production.EnterpriseThreadOwnerStore(root, codec)
    const enterpriseId = randomUUID(),
      sessionRef = randomUUID(),
      expiresAt = new Date(Date.now() + 180_000).toISOString()
    let session, registration, publicKey, proof
    const challenges = new Map(),
      receipts = new Map(),
      counters = { bootstrap: 0, taskPost: 0, recoveryGet: 0 }
    let loseTaskAck = false,
      loseBootstrap = false
    authority = createServer(async (request, response) => {
      try {
        assert.equal(
          request.headers.authorization,
          `Bearer ${session.token}`,
          'FIXTURE_AUTHENTICATION'
        )
        const url = new URL(request.url, 'http://127.0.0.1'),
          path = url.pathname
        let text = ''
        for await (const part of request) {
          text += part
          assert(text.length <= 65536)
        }
        const body = text ? JSON.parse(text) : undefined
        let result
        const stamp = () => ({
          issuedAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 59_000).toISOString()
        })
        if (path === '/desktop/ai/instances/challenges') {
          assert.equal(request.method, 'POST')
          publicKey = createPublicKey({
            key: Buffer.from(body.publicKey, 'base64'),
            format: 'der',
            type: 'spki'
          })
          const challengeId = randomUUID()
          registration = {
            schemaVersion: 1,
            profile: 'EXECUTION_PROOF_V1',
            method: 'POST',
            path: '/desktop/ai/instances/registrations',
            challengeId,
            requestId: body.requestId,
            executionInstanceId: randomUUID(),
            sessionRef,
            enterpriseId,
            keyFingerprint: sha(publicKey.export({ format: 'der', type: 'spki' })),
            nonce: sha(Buffer.from(randomUUID())),
            ...stamp(),
            bodyHash: production.executionRegistrationBodyHash(challengeId)
          }
          result = registration
        } else if (path === '/desktop/ai/instances/registrations') {
          assert.equal(request.method, 'POST')
          assert.equal(body.challengeId, registration.challengeId)
          assert(
            verify(
              null,
              production.executionProofPayload(registration),
              publicKey,
              Buffer.from(body.signature, 'base64')
            ),
            'FIXTURE_MAIN_SIGNATURE'
          )
          proof = {
            schemaVersion: 1,
            executionInstanceId: registration.executionInstanceId,
            sessionRef,
            enterpriseId,
            keyFingerprint: registration.keyFingerprint,
            registeredAt: new Date().toISOString(),
            expiresAt,
            proofStatus: 'VERIFIED',
            runtimeQualified: false
          }
          result = proof
        } else if (path === '/desktop/ai/native-bootstrap-config') {
          counters.bootstrap++
          assert.equal(request.method, 'GET')
          assert.equal(body, undefined)
          assert.equal(url.searchParams.size, 4)
          const owner = (await store.read()).find(
            (value) => value.operationId === url.searchParams.get('creationOperationId')
          )
          assert(
            owner && owner.bootstrap?.receipt === null && owner.nativeThreadId === null,
            'CONFIG_INTENT_NOT_PERSISTED_FIRST'
          )
          assert.equal(url.searchParams.get('clientTaskId'), owner.clientTaskId)
          assert.equal(url.searchParams.get('executionInstanceId'), proof.executionInstanceId)
          assert.equal(
            ownedPids().length,
            counters.taskPost,
            'NATIVE_STARTED_BEFORE_BOOTSTRAP_READ'
          )
          if (loseBootstrap) {
            response.destroy()
            return
          }
          result = {
            ...owner.bootstrap.intent,
            profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V1',
            authVersion: '1',
            serviceId: 'local-fixture',
            gatewayId: 'local-gateway-fixture',
            inferenceBaseUrl: 'https://inference.fixture.invalid/v1',
            providerId: 'daswork_enterprise',
            wireApi: 'responses',
            requiresOpenaiAuth: false,
            supportsWebsockets: false,
            requestMaxRetries: 0,
            streamMaxRetries: 0,
            requiresExplicitModelAtTurnStart: true,
            ...stamp(),
            runtimeQualified: false,
            executionAuthorized: false
          }
        } else if (path === '/desktop/ai/tasks/challenges') {
          assert.equal(request.method, 'POST')
          const owner = (await store.read()).find((value) => value.operationId === body.operationId)
          assert(
            owner?.bootstrap?.receipt && owner.nativeThreadId === body.nativeThreadId,
            'ACTUAL_THREAD_NOT_PERSISTED_FIRST'
          )
          const config = join(
            root,
            'enterprise/native-creations',
            owner.operationId,
            'codex/config.toml'
          )
          assert(
            existsSync(config) &&
              readFileSync(config, 'utf8').includes('https://inference.fixture.invalid/v1'),
            'IMMUTABLE_NATIVE_CONFIG_MISSING'
          )
          assert.equal(body.executionInstanceId, proof.executionInstanceId)
          result = {
            schemaVersion: 1,
            profile: 'DESKTOP_TASK_CREATE_V1',
            method: 'POST',
            path: '/desktop/ai/tasks',
            challengeId: randomUUID(),
            operationId: body.operationId,
            taskId: randomUUID(),
            executionInstanceId: proof.executionInstanceId,
            enterpriseId,
            sessionRef,
            keyFingerprint: proof.keyFingerprint,
            bodyHash: production.desktopTaskBodyHash(body),
            nonce: sha(Buffer.from(randomUUID())),
            ...stamp()
          }
          challenges.set(result.challengeId, result)
        } else if (path === '/desktop/ai/tasks') {
          counters.taskPost++
          assert.equal(request.method, 'POST')
          const challenge = challenges.get(body.challengeId)
          assert(challenge && challenge.bodyHash === production.desktopTaskBodyHash(body))
          assert(
            verify(
              null,
              production.desktopTaskPayload(challenge),
              publicKey,
              Buffer.from(body.signature, 'base64')
            ),
            'FIXTURE_TASK_SIGNATURE'
          )
          result = {
            schemaVersion: 1,
            taskId: challenge.taskId,
            operationId: body.operationId,
            clientTaskId: body.clientTaskId,
            nativeThreadId: body.nativeThreadId,
            enterpriseId,
            createdSessionRef: sessionRef,
            createdInstanceId: proof.executionInstanceId,
            version: '1',
            state: 'READY',
            runtimeQualified: false
          }
          receipts.set(body.operationId, result)
          if (loseTaskAck) {
            response.destroy()
            return
          }
        } else if (path.startsWith('/desktop/ai/operations/')) {
          counters.recoveryGet++
          assert.equal(request.method, 'GET')
          result = receipts.get(path.slice('/desktop/ai/operations/'.length))
          assert(result)
        } else assert.fail('UNEXPECTED_AUTHORITY_ROUTE')
        response
          .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
          .end(JSON.stringify({ code: 200, msg: 'fixture', data: result }))
      } catch (error) {
        report.failures.push(
          error instanceof assert.AssertionError
            ? error.message.split('\n')[0]
            : 'LOCAL_AUTHORITY_FIXTURE_ERROR'
        )
        response.writeHead(400).end('FIXTURE_REJECTED')
      }
    })
    const port = await listen(authority)
    session = {
      baseUrl: `http://127.0.0.1:${port}`,
      token: 'synthetic-bootstrap-session',
      sessionRef,
      enterpriseId,
      user: {
        id: '42',
        login: 'fixture',
        name: 'Fixture',
        role: 'EMPLOYEE',
        state: 'ACTIVE',
        version: 1
      },
      purpose: 'NORMAL',
      expiresAt
    }
    identity = new production.EnterpriseExecutionIdentity({ allowLoopback: true })
    native = new production.EnterpriseNativeThreadHost(root, environment, { helperPath: helper })
    service = new production.EnterpriseTaskService(store, native, identity, async () => true)
    identity.updateSession(session)
    service.updateSession(session)
    for (let ordinal = 0; ordinal < 2; ordinal++) {
      loseTaskAck = ordinal === 1
      const input = { requestId: randomUUID() }
      const result = await bounded(
        service.execute('create', input),
        'PRODUCTION_NATIVE_CREATION_TIMEOUT',
        45_000
      )
      assert.equal(result.ok, true, `PRODUCTION_NATIVE_CREATION_${result.code ?? 'FAILED'}`)
      assert.equal(result.tasks[0].registration, 'REGISTERED')
      assert.equal(result.tasks[0].runtimeQualified, false)
      assert(!JSON.stringify(result).includes('inference.fixture.invalid'))
      const owner = (await store.read()).find((value) => value.operationId === input.requestId)
      assert(owner?.nativeThreadId && owner.bootstrap?.receipt && owner.receipt)
      sources.push(owner)
      const recipient = await native.recipient(owner.nativeThreadId, owner.bootstrap)
      const scope = {
        operationId: randomUUID(),
        enterpriseId,
        subjectId: '42',
        sessionRef,
        executionInstanceId: proof.executionInstanceId,
        taskId: owner.receipt.taskId,
        nativeThreadId: owner.nativeThreadId,
        generation: '1',
        bindingId: randomUUID(),
        credentialId: randomUUID(),
        deliveryId: randomUUID(),
        leaseId: randomUUID(),
        expiresAt: new Date(Date.now() + 90_000).toISOString()
      }
      const bytes = Buffer.from(`sk-${randomUUID()}`)
      material.push(bytes)
      scopes.push({ recipient, scope })
      await recipient.assertReady(scope, new AbortController().signal)
      await recipient.consume(
        scope,
        {
          schemaVersion: 1,
          operationId: scope.operationId,
          fingerprint: sha(bytes),
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          executionAuthorized: false
        },
        bytes,
        new AbortController().signal
      )
      const read = await service.execute('read', { clientTaskId: owner.clientTaskId })
      assert.equal(read.ok, true)
      report.nativeHistoryObservations.push(read.tasks[0].nativeHistory)
      assert.deepEqual(await service.execute('create', input), result)
    }
    assert.equal(ownedPids().length, 2)
    assert.equal(new Set(ownedPids()).size, 2)
    assert.notEqual(sources[0].nativeThreadId, sources[1].nativeThreadId)
    assert.equal(counters.bootstrap, 2)
    assert.equal(counters.taskPost, 2)
    assert.equal(counters.recoveryGet, 1)
    report.checks.push(
      'Two production TaskService creations persist original intent/config/actual thread before signed metadata registration, use separate native processes and return no private configuration.'
    )
    report.checks.push(
      'The local authority verifies actual Main Ed25519 identity/task signatures. A lost task POST acknowledgment recovers the original receipt by one GET without duplicate POST or native start.'
    )
    report.checks.push(
      'Both original live production recipients authenticate the fixed helper and consume separate synthetic one-use Key bytes; no independent qualification or execution permission is claimed.'
    )
    if (exerciseTurn) {
      const original = sources[0],
        known = [],
        controller = new AbortController()
      // .invalid is the immutable HTTPS target from the explicit bootstrap fixture. No reachable provider is configured.
      const attempted = native.turn(original.nativeThreadId, original.bootstrap, {
        text: 'Synthetic native turn conformance check.',
        model: 'dw-model-1-r1-p1',
        signal: controller.signal,
        requireCurrent: () => {
          assert(identity.currentProof?.executionInstanceId === proof.executionInstanceId)
        },
        onKnownTurn: async (id) => {
          known.push(id)
          assert.match(id, /^[A-Za-z0-9._:-]{1,128}$/)
          controller.abort()
        },
        onTerminal: () => undefined
      })
      await assert.rejects(bounded(attempted, 'ORIGINAL_NATIVE_TURN_TIMEOUT', 45_000))
      assert.equal(known.length, 1, 'ACTUAL_NATIVE_TURN_ID_REQUIRED')
      await native.abortCreation(original.bootstrap)
      await assert.rejects(
        native.turn(original.nativeThreadId, original.bootstrap, {
          text: 'Must not restart.',
          model: 'dw-model-1-r1-p1',
          signal: controller.signal,
          requireCurrent: () => undefined,
          onKnownTurn: async () => assert.fail('REPLACEMENT_TURN'),
          onTerminal: () => undefined
        })
      )
      assert.equal(ownedPids().length, 2)
      report.actualTurn = {
        nativeTurnId: known[0],
        status: 'CANCELLED_AFTER_KNOWN_ID',
        nativeTerminalStatusObserved: false,
        knownIdPublications: known.length,
        replacementNativeProcesses: 0
      }
      report.checks.push(
        'The production original-connection typed turn entry obtains one actual pinned-native turn ID. The probe cancels it after observing the actual ID; the closed original connection refuses a replacement without another process.'
      )
      report.limitations[2] =
        'The actual pinned native binary starts one model turn against an unreachable HTTPS .invalid fixture and is cancelled after its actual ID is observed. No actual native terminal outcome is asserted. This is a negative protocol/lifecycle probe, not a successful model response, gateway admission, Main hold confirmation, upstream dispatch or production TaskService turn acceptance.'
    }
    loseBootstrap = true
    const lost = { requestId: randomUUID() },
      before = { ...counters }
    assert.deepEqual(await service.execute('create', lost), {
      ok: false,
      code: 'NATIVE_UNAVAILABLE'
    })
    assert.equal((await service.execute('create', lost)).ok, true)
    assert.equal(counters.bootstrap, before.bootstrap + 1)
    assert.equal(counters.taskPost, before.taskPost)
    assert.equal(ownedPids().length, 2)
    const lostOwner = (await store.read()).find((owner) => owner.operationId === lost.requestId)
    assert.equal(lostOwner.bootstrap.receipt, null)
    assert.equal(lostOwner.nativeThreadId, null)
    report.checks.push(
      'A lost bootstrap GET retains its original intent and remains unconfirmed; repeating the original create does not GET again, launch native or sign a task POST.'
    )
    for (const path of filesBelow(root)) {
      const bytes = readFileSync(path)
      for (const key of material) assert(!bytes.includes(key), 'SYNTHETIC_KEY_PERSISTED')
    }
    service.updateSession(null)
    identity.updateSession(null)
    await bounded(service.shutdown(), 'PRODUCTION_NATIVE_SHUTDOWN_TIMEOUT', 15_000)
    await waitFor(() => ownedPids().every((pid) => !alive(pid)))
    for (const { recipient, scope } of scopes)
      await assert.rejects(recipient.assertReady(scope, new AbortController().signal))
    report.nativeProcessesStarted = ownedPids().length
    report.nativeProcessesStopped = ownedPids().filter((pid) => !alive(pid)).length
    report.checks.push(
      'Logout closes both original private channels and awaits termination of both real native children. The retained original recipients reject any subsequent readiness check.'
    )
    assert.deepEqual(report.failures, [])
    report.authorityRequests = counters
    return report
  } finally {
    await service?.shutdown().catch(() => undefined)
    await identity?.shutdown().catch(() => undefined)
    await native?.shutdown().catch(() => undefined)
    if (authority) await close(authority)
    for (const bytes of material) bytes.fill(0)
    const remaining = ownedPids().filter(alive)
    assert.equal(remaining.length, 0, 'OWNED_NATIVE_CHILD_REMAINED_ALIVE')
    rmSync(scratch, { recursive: true, force: true })
  }
}
if (process.argv[1] && resolve(process.argv[1]) === here) {
  verifyEnterpriseNativeBootstrapHost({ exerciseTurn: process.argv.includes('--turn') })
    .then((report) => {
      const destination = process.argv[2]
      if (destination) writeFileSync(destination, JSON.stringify(report, null, 2) + '\n')
      console.log(
        JSON.stringify({
          checks: report.checks.length,
          failures: report.failures.length,
          nativeProcessesStarted: report.nativeProcessesStarted,
          nativeProcessesStopped: report.nativeProcessesStopped,
          paidProviderCalls: 0
        })
      )
    })
    .catch((error) => {
      console.error(
        error instanceof assert.AssertionError
          ? error.message.split('\n')[0]
          : 'BOOTSTRAP_HOST_VERIFICATION_FAILED'
      )
      process.exitCode = 1
    })
}
