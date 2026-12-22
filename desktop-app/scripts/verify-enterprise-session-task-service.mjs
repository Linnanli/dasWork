import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createServer } from 'node:https'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { createSidebarActionsProbe } from './verify-sidebar-actions.mjs'
import {
  binaryPath,
  bounded,
  listen,
  close,
  reply,
  filesBelow
} from './verify-native-provider-key-refresh.mjs'
import manifest from '../vendors/codex-app-server-client/protocol-manifest.json' with { type: 'json' }

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Opt-in current TaskService probe with actual native processes and a local TLS provider fixture. */
const here = fileURLToPath(import.meta.url),
  desktop = resolve(dirname(here), '..')
const sha = (value) => createHash('sha256').update(value).digest('hex')
const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'"
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    if (error.code === 'ESRCH') return false
    throw error
  }
}
const probeStarted = performance.now()
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'daswork-current-session-task-')))
const pidFile = join(scratch, 'native-pids')
const readPids = () =>
  existsSync(pidFile)
    ? readFileSync(pidFile, 'utf8').trim().split('\n').filter(Boolean).map(Number)
    : []
const selectedCase =
  process.argv.length === 4 && process.argv[2] === '--case' ? process.argv[3] : 'all'
const report = {
  selectedCase,
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  scope:
    'production-current-task-service-owner-reader-helper-native-host-pinned-app-server-local-tls-model-fixture',
  checks: [],
  failures: [],
  actualThreads: [],
  actualTurns: [],
  observedNativeMethods: [],
  productionTaskServiceUsed: true,
  productionNativeHostUsed: true,
  productionOwnerJournalUsed: false,
  productionUnifiedNativeDriverUsed: true,
  productionHelperUsed: true,
  javaServiceUsed: false,
  liteLlmUsed: false,
  rendererUsed: false,
  credentialProfile: 'LITELLM_SESSION_V1',
  legacyControlCalls: 0,
  bootstrapReads: 0,
  nativeTurnStarts: 0,
  fixtureModelRequests: 0,
  paidProviderCalls: 0,
  paidProviderCost: '0.00',
  currency: 'CNY',
  originalCnyCap: '1.00',
  capReset: false,
  resourcesClosed: false,
  processExitAudit: [],
  scratchRemoved: false,
  runtimeQualified: false,
  executionAuthorized: false,
  secretStorageFixture: 'EPHEMERAL_AES_256_GCM_NOT_OS_KEYCHAIN',
  limitations: [
    'Uses actual production Main TaskService, owner store, unified native driver, helper and pinned app-server. Java login, model catalog and TLS inference are isolated local fixtures; no actual LiteLLM, upstream paid model or Renderer acceptance.',
    'Tests current new dialogs, same-thread continuation, model switch, native Stop isolation, one-shot ephemeral Git generation and cold observation. Goal, approvals/tools, compression, legacy V1 adoption and long-duration execution are not qualified by this probe.',
    'Temporary native launcher trusts an ephemeral local CA. AES fixture storage is not OS secure storage. PID exit audit does not qualify packaged distribution, independent peer attestation or production TLS deployment.'
  ]
}
if (selectedCase === 'terminal-recovery')
  report.limitations[1] =
    'Selected case covers only local 422 failure, cold V2 UNKNOWN recovery and same-Key/thread next input. Stop, Goal, approvals, tools and UI are covered by separate scoped unit checks, not by this native probe.'
if (selectedCase === 'sidebar-actions')
  report.limitations[1] =
    'Selected case uses production project resolution, native workspace-write settings and disposable file markers. Thread and turn IDs are shortened SHA-256 fingerprints. Temporary directories may also be writable by default. UI, denied writes outside the sandbox and active subagent deletion are outside this probe.'
let tasks, host, identity, server, restore
const serviceInstances = []
try {
  assert(
    process.argv.length === 2 ||
      (process.argv.length === 4 &&
        ['terminal-recovery', 'sidebar-actions'].includes(selectedCase)),
    'Use no arguments or --case terminal-recovery|sidebar-actions; no credentials or endpoints'
  )
  assert.notEqual(process.platform, 'win32', 'Probe requires a POSIX launcher')
  const native = binaryPath()
  report.runtimeVersion = execFileSync(native, ['--version'], {
    encoding: 'utf8',
    timeout: 10000
  }).trim()
  assert.equal(report.runtimeVersion, 'codex-cli ' + manifest.schemaGenerator.version)
  report.binarySha256 = sha(readFileSync(native))
  report.verifierSha256 = sha(readFileSync(here))
  const helper = join(desktop, 'resources/enterprise-native/credential-helper.mjs')
  report.helperSha256 = sha(readFileSync(helper))
  const bundle = join(scratch, 'production.cjs')
  await build({
    stdin: {
      contents: [
        "export { TaskService } from './src/main/taskExecution/TaskService'",
        ...(selectedCase === 'sidebar-actions'
          ? [
              "export { workbenchHistory } from './src/main/taskExecution/workbenchHistory'",
              "export { ProjectStore } from './src/main/projects/ProjectStore'",
              "export { ProjectService } from './src/main/projects/ProjectService'",
              "export { ProjectApiService } from './src/main/projects/ProjectApiService'",
              "export { validateLocalRoot } from './src/main/projects/projectSources'",
              "export { localProjectDetails } from './src/shared/projects/projectDetails'",
              "export { ConversationActions, approvedEnvironment, withProjectEnvironmentChange } from './src/main/conversations/ConversationActions'",
              "export { startConversation, persistProjectAssignmentForThread } from './src/main/threads/startConversation'",
              "export { approvalSettingsForMode } from './src/main/codexChatRuntimeService'"
            ]
          : []),
        "export { createNativeCodexRunDriver } from './src/main/codexRun/CodexRunDriver'",
        "export { OwnerJournalFiles } from './src/main/taskExecution/OwnerJournalFiles'",
        "export { ThreadOwnerStore } from './src/main/taskExecution/ThreadOwnerStore'",
        "export { NativeThreadHost } from './src/main/taskExecution/NativeThreadHost'",
        "export { ExecutionIdentity } from './src/main/taskExecution/ExecutionIdentity'",
        "export { HostCodexConnection } from './src/main/codexRun/HostCodexConnection'"
      ].join('\n'),
      resolveDir: desktop,
      loader: 'ts'
    },
    outfile: bundle,
    external:
      selectedCase === 'sidebar-actions'
        ? [createRequire(import.meta.url).resolve('electron')]
        : [],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    logLevel: 'silent'
  })
  const production = createRequire(import.meta.url)(bundle)
  const sidebar =
    selectedCase === 'sidebar-actions'
      ? createSidebarActionsProbe({ production, report, scratch, sha })
      : undefined
  const {
    TaskService,
    createNativeCodexRunDriver,
    ThreadOwnerStore,
    OwnerJournalFiles,
    NativeThreadHost,
    ExecutionIdentity,
    HostCodexConnection
  } = production
  const acquire = HostCodexConnection.prototype.acquireLease
  HostCodexConnection.prototype.acquireLease = async function (...args) {
    const lease = await acquire.apply(this, args)
    if (sidebar) lease.client.onNotification('thread/settings/updated', sidebar.settings)
    const request = lease.client.request.bind(lease.client)
    lease.client.request = async (method, ...rest) => {
      report.observedNativeMethods.push(method)
      if (method === 'turn/start') report.nativeTurnStarts++
      const result = await request(method, ...rest)
      sidebar?.observe(method, result, rest[0])
      if (method === 'thread/read') {
        const value = result.thread
        report.nativeTailMetadata = {
          historyMode: value.historyMode,
          ephemeral: value.ephemeral,
          parentIsNull: value.parentThreadId === null,
          forkIsNull: value.forkedFromId === null,
          status: value.status?.type,
          environments: value.environments?.map((entry) => ({
            environmentId: entry.environmentId,
            ...(sidebar ? {} : { cwdIsExpected: entry.cwd === scratch }),
            workspaceRootCount: entry.runtimeWorkspaceRoots?.length,
            fields: Object.keys(entry).sort()
          }))
        }
      }
      return result
    }
    return lease
  }
  restore = () => {
    HostCodexConnection.prototype.acquireLease = acquire
  }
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
    `#!/bin/sh\nif [ "$1" = "--version" ]; then exec ${quote(native)} --version; fi\nprintf '%s\\n' "$$" >> ${quote(pidFile)}\nexec ${quote(native)} app-server "$@"\n`,
    { mode: 0o700 }
  )
  const session = {
    baseUrl: 'https://enterprise.fixture.invalid',
    token: 'private-' + randomUUID(),
    enterpriseId: randomUUID(),
    sessionRef: randomUUID(),
    purpose: 'NORMAL',
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
    user: {
      id: '42',
      login: 'fixture',
      name: 'Fixture',
      role: 'EMPLOYEE',
      state: 'ACTIVE',
      version: 1
    },
    modelCredential: {
      contract: 'LITELLM_SESSION_V1',
      state: 'READY',
      key: 'sk-' + randomUUID(),
      expiresAt: new Date(Date.now() + 86401000).toISOString()
    }
  }
  const requests = [],
    fixtureFailures = []
  let enteredPartial
  const partialSeen = new Promise((done) => {
    enteredPartial = done
  })
  let enteredStop, enteredOther, releaseOther
  const otherEntered = new Promise((done) => {
    enteredOther = done
  })
  const otherReleased = new Promise((done) => {
    releaseOther = done
  })
  const stopEntered = new Promise((done) => {
    enteredStop = done
  })
  server = createServer(
    { key: readFileSync(keyFile), cert: readFileSync(cert) },
    async (req, res) => {
      if (req.method !== 'POST' || req.url !== '/v1/responses') {
        res.writeHead(404).end()
        return // Native discovery may query other routes; only Responses is this model fixture.
      }
      try {
        assert.equal(req.method, 'POST')
        assert.equal(req.url, '/v1/responses')
        assert.equal(req.headers.authorization, 'Bearer ' + session.modelCredential.key)
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (!sidebar) assert(requests.length < 6, 'Unexpected model retry')
        const number = requests.length + 1
        requests.push({ model: body.model, keyFingerprint: sha(session.modelCredential.key) })
        report.fixtureModelRequests = requests.length
        if (selectedCase === 'terminal-recovery') {
          if (number === 1) {
            res.writeHead(422, { 'content-type': 'application/json' }).end(
              JSON.stringify({
                error: {
                  message: 'Local fixture budget exceeded',
                  type: 'budget_exceeded',
                  code: 'budget_exceeded'
                }
              })
            )
            return
          }
          assert.equal(number, 2, 'Uncertain input must not be replayed')
        } else if (sidebar) {
          reply(res, 'response-' + randomUUID(), sidebar.response(body))
          return
        } else {
          if (number === 2)
            assert(
              JSON.stringify(body).includes('answer-session-1'),
              'Continuation lost original history'
            )
          if (number === 3) {
            const event = (type, value) =>
              `event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`
            res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
            res.write(
              event('response.created', { response: { id: 'partial-response' } }) +
                event('response.output_item.added', {
                  output_index: 0,
                  item: {
                    id: 'partial-message',
                    type: 'message',
                    role: 'assistant',
                    content: []
                  }
                }) +
                event('response.output_text.delta', {
                  item_id: 'partial-message',
                  output_index: 0,
                  content_index: 0,
                  delta: 'fixture-partial-stop'
                })
            )
            enteredStop()
            return
          }
          if (number === 4) {
            enteredOther()
            await otherReleased
          }
        }
        const answer =
          number === 6 ? 'Use the session Key for Git generation' : 'answer-session-' + number
        reply(res, 'response-' + randomUUID(), {
          id: 'message-' + randomUUID(),
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: answer }]
        })
      } catch (error) {
        if (sidebar && error?.code === 'ERR_ASSERTION')
          report.sidebarProjects.fixtureFailure = String(error.message).split('\n')[0].slice(0, 120)
        fixtureFailures.push('TLS_MODEL_FIXTURE_CONTRACT_FAILED')
        res.writeHead(500).end()
      }
    }
  )
  const port = await listen(server)
  const inferenceBaseUrl = 'https://127.0.0.1:' + port + '/v1'
  const root = join(scratch, 'user-data')
  mkdirSync(root, { mode: 0o700 })
  const encryptionKey = randomBytes(32)
  const secrets = {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (value) => {
      const iv = randomBytes(12),
        cipher = createCipheriv('aes-256-gcm', encryptionKey, iv)
      const bytes = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), bytes])
    },
    decryptString: (bytes) => {
      const decipher = createDecipheriv('aes-256-gcm', encryptionKey, bytes.subarray(0, 12))
      decipher.setAuthTag(bytes.subarray(12, 28))
      return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')
    }
  }
  let selection = {
    schemaVersion: 2,
    modelId: '1',
    revision: '1',
    configurationCommandId: randomUUID(),
    route: 'dw-model-1',
    policyEpoch: '1',
    catalogVersion: '1',
    capabilityDigest: 'a'.repeat(64)
  }
  let store = new ThreadOwnerStore(root, secrets)
  report.productionOwnerJournalUsed = true
  const options = {
    allowLoopback: false,
    fetch: async (url, init) => {
      assert.equal(init.method, 'GET')
      assert.equal(init.headers.Authorization, 'Bearer ' + session.token)
      const query = new URL(url).searchParams
      assert.equal(query.get('schemaVersion'), '3')
      const owner = await new ThreadOwnerStore(root, secrets).readSessionOriginal(
        query.get('creationOperationId')
      )
      if (owner)
        assert(
          owner.workflow.bootstrap && !owner.workflow.bootstrap.receipt,
          'Missing durable pre-read intent'
        )
      const intent = owner?.workflow.bootstrap?.intent ?? {
        schemaVersion: 3,
        profile: 'NATIVE_THREAD_BOOTSTRAP_INTENT_V3',
        creationOperationId: query.get('creationOperationId'),
        clientTaskId: query.get('clientTaskId'),
        enterpriseId: session.enterpriseId,
        subjectId: session.user.id,
        sessionRef: session.sessionRef,
        sessionExpiresAt: session.expiresAt
      }
      report.bootstrapReads++
      return new Response(
        JSON.stringify({
          code: 200,
          msg: 'OK',
          data: {
            ...intent,
            profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V3',
            authVersion: '1',
            serviceId: 'fixture',
            gatewayId: 'fixture',
            inferenceBaseUrl,
            credentialContract: 'LITELLM_SESSION_V1',
            requestAdmissionProfile: 'LITELLM_SESSION_ADMISSION_V1',
            providerId: 'daswork_enterprise',
            wireApi: 'responses',
            requiresOpenaiAuth: false,
            supportsWebsockets: false,
            requestMaxRetries: 0,
            streamMaxRetries: 0,
            requiresExplicitModelAtTurnStart: true,
            issuedAt: new Date().toISOString(),
            expiresAt: new Date(Date.now() + 59000).toISOString(),
            runtimeQualified: false,
            executionAuthorized: false
          }
        })
      )
    }
  }
  const make = () => {
    host = new NativeThreadHost(
      root,
      {
        ...process.env,
        CODEX_APP_SERVER_BIN: wrapper,
        DASWORK_ENTERPRISE_INFERENCE_BASE_URL: inferenceBaseUrl
      },
      { helperPath: helper, nodeExecutable: process.execPath, localInferenceCaPath: ca }
    )
    identity = new ExecutionIdentity({
      allowLoopback: false,
      legacyMaintenanceOnly: true,
      fetch: async () => {
        report.legacyControlCalls++
        throw new Error('Unexpected legacy control call')
      }
    })
    identity.updateSession(session)
    tasks = new TaskService(
      store,
      host,
      identity,
      async () => true,
      { currentGenerationSelection: async () => selection },
      options
    )
    tasks.updateSession(session)
    serviceInstances.push({ tasks, identity })
  }
  make()
  const executeChat = async (request) => {
    const prior = request.workflowRequestId
      ? await store.readSessionOriginal(request.workflowRequestId)
      : undefined
    const driver = createNativeCodexRunDriver(
      { command: wrapper, args: [], displayBinary: wrapper },
      undefined,
      (input) => tasks.prepareNativeRun(input)
    )
    const result = await driver.start({
      request: {
        chatId: request.requestId,
        trigger: 'submit-message',
        messageId: request.requestId,
        messages: [
          { id: request.requestId, role: 'user', parts: [{ type: 'text', text: request.text }] }
        ]
      },
      modelId: selection.modelId,
      executionTarget: request.target ?? { cwd: scratch, runtimeWorkspaceRoots: [scratch] },
      approvalSettings: request.approvalSettings,
      abortSignal: AbortSignal.timeout(60_000),
      resumeThreadId: prior?.nativeThreadId,
      onThreadStarted: async ({ threadId }) => {
        const owner = (await store.readSessions()).find(
          (value) => value.nativeThreadId === threadId
        )
        assert(owner, 'Real thread identity must be durable before execution')
        request.requestId = owner.workflow.intent.requestId
        await request.onStarted?.(threadId)
      }
    })
    try {
      for await (const part of result.toUIMessageStream({
        onError: (error) => {
          report.streamFailure = {
            name: error?.name,
            issues: error?.issues?.map(({ code, path }) => ({ code, path }))
          }
          return 'Native stream failed'
        }
      })) {
        if (part.type === 'text-delta' && part.delta.includes('fixture-partial-stop'))
          enteredPartial()
        if (!request.expectFailure)
          assert.notEqual(part.type, 'error', 'Unified native stream failed')
      }
      return tasks.readNativeChat({ requestId: request.requestId })
    } finally {
      await driver.shutdown()
    }
  }
  const fresh = (text) => ({ requestId: randomUUID(), text })
  if (sidebar) {
    await sidebar.verify({
      root,
      executeChat,
      fresh,
      options,
      session: () => ({ store, tasks }),
      restart: async () => {
        await tasks.shutdown()
        await identity.shutdown()
        store = new ThreadOwnerStore(root, secrets)
        make()
      }
    })
    assert.deepEqual(fixtureFailures, [])
  } else if (selectedCase === 'terminal-recovery') {
    const first = { ...fresh('original-input-rejected-by-local-budget'), expectFailure: true }
    const failed = await bounded(executeChat(first), 'Local 422 turn timeout', 45000)
    assert.equal(failed.phase, 'FAILED')
    assert.equal(failed.closure, undefined)
    const original = (await store.readSessions())[0]
    const originalThread = original.nativeThreadId
    const originalTurn = original.workflow.turn.nativeTurnId
    assert(originalThread && originalTurn)
    assert.equal(await tasks.readWorkbenchExecution(originalThread), undefined)
    report.checks.push('native_failed_after_local_422_settles_without_closure_proof')
    await tasks.shutdown()
    await identity.shutdown()
    // Recreate an authentic V2 UNKNOWN page: the original exact turn was persisted,
    // but its native completion was not. Reads must not batch-rewrite old pages.
    const files = new OwnerJournalFiles(join(root, 'enterprise'), secrets, process.platform)
    const index = await files.read('thread-owners.json')
    const entry = index.owners[0]
    const page = `owner-journal/${entry.operationId}/active/${entry.revision}.json`
    const old = {
      ...original,
      schemaVersion: 2,
      source: 'MAIN_NATIVE_SESSION_THREAD_V1',
      workflow: {
        ...original.workflow,
        schemaVersion: 2,
        profile: 'MAIN_NATIVE_SESSION_WORKFLOW_V1',
        state: 'UNKNOWN',
        turn: { ...original.workflow.turn, nativeResult: null }
      }
    }
    delete old.environment
    await files.write(page, old)
    entry.format = 'SESSION_V2'
    await files.write('thread-owners.json', index)
    store = new ThreadOwnerStore(root, secrets)
    make()
    assert.equal(await tasks.readWorkbenchExecution(originalThread), undefined)
    const recovered = await store.readSessionOriginal(first.requestId)
    assert.equal(recovered.workflow.turn.nativeTurnId, originalTurn)
    assert.equal(recovered.workflow.turn.nativeResult, 'FAILED')
    assert.equal(recovered.workflow.state, undefined)
    assert.equal(requests.length, 1, 'Recovery must not replay original input')
    report.checks.push('cold_v2_unknown_exact_original_turn_recovers_without_replay')
    const next = {
      ...fresh('new-explicit-user-input-after-local-budget-restored'),
      workflowRequestId: first.requestId
    }
    const completed = await bounded(
      executeChat(next),
      'Same Key/thread continuation timeout',
      45000
    )
    assert.equal(completed.phase, 'COMPLETED')
    const head = (await store.readSessions())[0]
    assert.equal(head.nativeThreadId, originalThread)
    assert.notEqual(head.workflow.turn.nativeTurnId, originalTurn)
    assert.equal(requests.length, 2)
    assert.equal(report.nativeTurnStarts, 2)
    assert.equal(new Set(requests.map((request) => request.keyFingerprint)).size, 1)
    assert.equal(report.legacyControlCalls, 0)
    assert.deepEqual(fixtureFailures, [])
    report.actualThreads = [originalThread]
    report.actualTurns = [
      { nativeThreadId: originalThread, nativeTurnId: originalTurn, nativeResult: 'FAILED' },
      {
        nativeThreadId: originalThread,
        nativeTurnId: head.workflow.turn.nativeTurnId,
        nativeResult: 'COMPLETED'
      }
    ]
    report.checks.push('restored_local_fixture_accepts_next_input_on_same_key_and_thread')
  } else {
    const first = fresh('question-session-1')
    const a = await bounded(executeChat(first), 'First production TaskService turn timeout', 45000)
    assert.equal(a.phase, 'COMPLETED')
    const layout = (await store.readSessions())[0].layout
    const originalConfigPath = join(
      root,
      'enterprise/native-creations',
      first.requestId,
      'codex/config.toml'
    )
    const originalConfig = readFileSync(originalConfigPath)
    const second = { ...fresh('question-session-2'), workflowRequestId: first.requestId }
    const b = await bounded(executeChat(second), 'Production continuation timeout', 45000)
    assert.equal(b.phase, 'COMPLETED')
    assert.equal(b.clientTaskId, a.clientTaskId)
    assert.deepEqual((await store.readSessions())[0].layout, layout)
    assert(readFileSync(originalConfigPath).equals(originalConfig))
    const effects = [report.bootstrapReads, report.nativeTurnStarts, requests.length]
    assert.deepEqual(await tasks.readNativeChat(first), a)
    assert.deepEqual([report.bootstrapReads, report.nativeTurnStarts, requests.length], effects)
    report.checks.push(
      'current_entry_real_turn_and_same_thread_continuation_without_legacy_signing_or_key_rotation'
    )
    const stopInput = fresh('question-session-stop')
    const stopping = executeChat(stopInput)
    await bounded(stopEntered, 'Stop target did not reach native model request', 45000)
    await bounded(partialSeen, 'Original partial delta not observed', 15000)
    selection = {
      ...selection,
      modelId: '2',
      route: 'dw-model-2',
      configurationCommandId: randomUUID(),
      capabilityDigest: 'b'.repeat(64)
    }
    const otherInput = fresh('question-session-other')
    const otherRunning = executeChat(otherInput)
    await bounded(otherEntered, 'Parallel other dialog did not reach its native stream', 45000)
    const stopId = randomUUID()
    await tasks.stopNativeChat({ requestId: stopId, workflowRequestId: stopInput.requestId })
    const stopped = await bounded(stopping, 'Stopped original did not settle', 15000)
    assert.equal(stopped.phase, 'INTERRUPTED')
    const stoppedOwner = await store.readSessionOriginal(stopInput.requestId)
    const stoppedTail = await tasks.withWorkbenchHistory(stoppedOwner.nativeThreadId, (client) =>
      client.listTurns(stoppedOwner.nativeThreadId, { limit: 1, itemsView: 'full' })
    )
    const stoppedTurn = stoppedTail.data[0]
    report.interruptedNativeHistory = {
      status: stoppedTurn.status,
      itemTypes: stoppedTurn.items.map((item) => item.type),
      hasOriginalUser: stoppedTurn.items.some((item) => item.type === 'userMessage'),
      uncommittedDeltaPersisted: stoppedTurn.items.some(
        (item) => item.type === 'agentMessage' && item.text.includes('fixture-partial-stop')
      )
    }
    assert.equal(stoppedTurn.id, stopped.nativeTurnId)
    assert.equal(stoppedTurn.status, 'interrupted')
    assert.equal(report.interruptedNativeHistory.hasOriginalUser, true)
    releaseOther()
    const other = await bounded(otherRunning, 'Background completion timeout', 45000)
    assert.equal(other.phase, 'COMPLETED')
    for (let i = 0; i < 100; i++) {
      if ((await store.readSessionOriginal(stopId)).workflow.stop.localCacheState === 'CLEARED')
        break
      await pause(20)
    }
    assert.equal((await store.readSessionOriginal(stopId)).workflow.stop.localCacheState, 'CLEARED')
    const afterStop = {
      ...fresh('question-session-after-stop'),
      workflowRequestId: otherInput.requestId
    }
    assert.equal(
      (await bounded(executeChat(afterStop), 'Other continuation after Stop timeout', 45000)).phase,
      'COMPLETED'
    )
    report.checks.push(
      'native_stop_interrupts_original_turn_while_background_stream_completes_with_same_login_key'
    )
    const gitInput = fresh('Generate a concise Git subject for the session migration')
    const ownersBeforeGit = await store.readSessions()
    const methodsBeforeGit = report.observedNativeMethods.length
    const gitText = await bounded(
      tasks.generateTextOnce({ ...gitInput, signal: AbortSignal.timeout(30_000) }),
      'Git native turn timeout',
      35_000
    )
    assert(gitText.includes('Use the session Key for Git generation'))
    assert.deepEqual(await store.readSessions(), ownersBeforeGit)
    assert.equal(await store.readSessionOriginal(gitInput.requestId), undefined)
    assert(
      !report.observedNativeMethods
        .slice(methodsBeforeGit)
        .some((method) =>
          ['thread/resume', 'thread/read', 'thread/turns/list', 'thread/archive'].includes(method)
        )
    )
    report.checks.push(
      'git_uses_ephemeral_thread_same_login_key_without_workflow_history_archive_or_shared_revoke'
    )
    assert.equal(requests.length, 6)
    assert.equal(report.nativeTurnStarts, 6)
    assert.equal(new Set(requests.map((value) => value.keyFingerprint)).size, 1)
    assert.deepEqual(
      requests.map((value) => value.model),
      [1, 1, 1, 2, 2, 2].map((id) => 'dw-model-' + id)
    )
    assert.equal(report.legacyControlCalls, 0)
    assert.deepEqual(fixtureFailures, [])
    const heads = await store.readSessions()
    report.actualThreads = [...new Set(heads.map((owner) => owner.nativeThreadId))]
    for (const owner of heads) {
      const page = await store.readSessionHistoryPage(owner.operationId)
      for (const entry of page.entries)
        if (entry.workflow.turn?.nativeTurnId)
          report.actualTurns.push({
            requestId: entry.workflow.intent.requestId,
            nativeThreadId: entry.nativeThreadId,
            nativeTurnId: entry.workflow.turn.nativeTurnId,
            nativeResult: entry.workflow.turn.nativeResult
          })
    }
    await tasks.shutdown()
    await identity.shutdown()
    const beforeCold = [report.bootstrapReads, report.nativeTurnStarts, requests.length]
    store = new ThreadOwnerStore(root, secrets)
    make()
    assert.equal((await tasks.readNativeChat(second)).phase, 'COMPLETED')
    await tasks.listNativeChats()
    assert.deepEqual([report.bootstrapReads, report.nativeTurnStarts, requests.length], beforeCold)
    report.checks.push('cold_original_read_and_list_never_send_or_install_key_again')
  }
  const privateFiles = filesBelow(root)
  for (const file of privateFiles)
    for (const secret of [session.token, session.modelCredential.key])
      assert(!readFileSync(file).includes(Buffer.from(secret)), 'Private material persisted')
  report.scannedPrivateFiles = privateFiles.length
  assert(!JSON.stringify(await store.readSessions()).includes(session.modelCredential.key))
  report.checks.push(
    'private_login_and_model_keys_absent_from_configuration_history_and_durable_workflows'
  )
} catch (error) {
  const safeStack = error?.stack?.replaceAll(scratch, '<fixture>').replaceAll(desktop, '<desktop>')
  report.failures.push({
    category:
      error?.code && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'TASK_SESSION_PROBE_FAILED',
    checkpoint: report.checks.length,
    ...(selectedCase === 'sidebar-actions'
      ? {
          frames: safeStack
            ?.split('\n')
            .filter((line) => /^ +at /.test(line))
            .slice(0, 4)
        }
      : {}),
    assertion:
      error?.code === 'ERR_ASSERTION'
        ? String(error.message).split('\n')[0].slice(0, 240)
        : undefined
  })
} finally {
  const closed = await Promise.allSettled(
    serviceInstances.map(async (value) => {
      await value.tasks.shutdown()
      await value.identity.shutdown()
    })
  )
  report.resourcesClosed = closed.every((value) => value.status === 'fulfilled')
  restore?.()
  if (server) await close(server)
  for (const pid of readPids()) {
    for (let attempt = 0; attempt < 100 && alive(pid); attempt++) await pause(20)
    report.processExitAudit.push({ pid, exited: !alive(pid) })
  }
  if (report.processExitAudit.some((value) => !value.exited))
    report.failures.push({ category: 'NATIVE_PROCESS_SURVIVED_SHUTDOWN' })
  rmSync(scratch, { recursive: true, force: true })
  report.scratchRemoved = !existsSync(scratch)
}
report.ok =
  report.failures.length === 0 &&
  report.resourcesClosed &&
  report.scratchRemoved &&
  report.processExitAudit.length > 0 &&
  report.processExitAudit.every((value) => value.exited)
report.elapsedMs = Math.round(performance.now() - probeStarted)
process.stdout.write(JSON.stringify(report, null, 2) + '\n')
if (!report.ok) process.exitCode = 1
