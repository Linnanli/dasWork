import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto'
import { createServer as httpServer } from 'node:http'
import { createServer as tcpServer } from 'node:net'
import { createServer as httpsServer } from 'node:https'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Explicit local integration fixture, never a production authority. */
const sha = (value) => createHash('sha256').update(value).digest('hex')
const stamp = () => ({
  issuedAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 59_000).toISOString()
})
const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'"
const listen = async (server) => {
  await new Promise((done, fail) => {
    server.once('error', fail)
    server.listen(0, '127.0.0.1', done)
  })
  return server.address().port
}
const close = async (server) => {
  server?.closeAllConnections?.()
  if (server?.listening) await new Promise((done) => server.close(done))
}
const bodyOf = async (request) => {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    assert(size <= 4 * 1024 * 1024, 'FIXTURE_REQUEST_TOO_LARGE')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
const envelope = (response, data) =>
  response
    .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    .end(JSON.stringify({ code: 200, msg: 'OK', data }))

/** Real Main/identity/catalog/host/helper/native; account, business authority and TLS gateway are explicitly synthetic.
 * This fixture contains no license patch, production test mode, external provider or paid inference.
 */
export async function createWorkbenchNativeChatFixture({
  production: p,
  root,
  nativeBinary,
  scenario = 'success',
  multiTurn = false,
  steerProbe = false,
  queuedFollowUp = false,
  goalProbe = false,
  goalGeneration = 1,
  workbenchTools,
  autoCompact = false,
  workbenchMcp = false,
  verifyProviderBody,
  responseText,
  enableDesktopLogin = false,
  readOwners,
  javaControl
}) {
  assert(!(multiTurn && javaControl), 'MULTITURN_JAVA_AUTHORITY_NOT_IMPLEMENTED')
  assert(!steerProbe || (multiTurn && !javaControl), 'STEER_REQUIRES_LOCAL_MULTITURN_AUTHORITY')
  assert(
    !queuedFollowUp || (multiTurn && !steerProbe && !javaControl),
    'QUEUED_FOLLOW_UP_REQUIRES_SEPARATE_LOCAL_MULTITURN_AUTHORITY'
  )
  assert(
    !workbenchTools || (multiTurn && !steerProbe && !javaControl),
    'TOOLS_REQUIRE_SEPARATE_LOCAL_MULTITURN_AUTHORITY'
  )
  assert(!autoCompact || workbenchTools, 'AUTO_COMPACTION_REQUIRES_TOOL_CONTINUATION')
  const extraRequests = goalProbe
    ? 2
    : steerProbe
      ? 1
      : (workbenchTools || workbenchMcp ? 2 : 0) + Number(autoCompact)
  const expectedRequests = (generation, count) =>
    generation +
    (goalProbe
      ? generation > goalGeneration
        ? 2
        : generation === goalGeneration
          ? Math.min(count - generation, 2)
          : 0
      : Math.min(count - 1, extraRequests))
  let releaseFirstResponse
  const firstResponse = new Promise((done) => {
    releaseFirstResponse = done
  })
  assert(
    [
      'success',
      'git-model-unavailable',
      'git-cancel-before-send',
      'git-cancel-stream',
      'lost-confirm-ack',
      'wrong-turn',
      'authentication-failure',
      'deadline-before-http',
      'deadline-gateway-silent',
      'deadline-pending-hold'
    ].includes(scenario)
  )
  mkdirSync(root, { recursive: true, mode: 0o700 })
  assert.equal(typeof readOwners, 'function', 'PRODUCTION_MAIN_OWNER_READER_REQUIRED')
  const ca = join(root, 'ca.pem'),
    cert = join(root, 'server.pem'),
    key = join(root, 'server.key')
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=Daswork isolated integration CA',
      '-keyout',
      join(root, 'ca.key'),
      '-out',
      ca
    ],
    { stdio: 'ignore', timeout: 15_000 }
  )
  execFileSync(
    'openssl',
    [
      'req',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-subj',
      '/CN=127.0.0.1',
      '-keyout',
      key,
      '-out',
      join(root, 'server.csr')
    ],
    { stdio: 'ignore', timeout: 15_000 }
  )
  writeFileSync(
    join(root, 'server.ext'),
    'subjectAltName=IP:127.0.0.1,DNS:localhost\nextendedKeyUsage=serverAuth\n'
  )
  execFileSync(
    'openssl',
    [
      'x509',
      '-req',
      '-in',
      join(root, 'server.csr'),
      '-CA',
      ca,
      '-CAkey',
      join(root, 'ca.key'),
      '-CAcreateserial',
      '-days',
      '1',
      '-extfile',
      join(root, 'server.ext'),
      '-out',
      cert
    ],
    { stdio: 'ignore', timeout: 15_000 }
  )
  const pidFile = join(root, 'owned-native-pids'),
    wrapper = join(root, 'native-app-server')
  writeFileSync(pidFile, '', { mode: 0o600 })
  // Test-owned child only: validate this ephemeral TLS server through its CA. Never disable TLS validation.
  writeFileSync(
    wrapper,
    `#!/bin/sh\nif [ "$1" = "--version" ]; then exec ${quote(nativeBinary)} --version; fi\ncase "$CODEX_HOME" in */enterprise/native-creations/*) printf '%s\\n' "$$" >> ${quote(pidFile)} ;; esac\nSSL_CERT_FILE=${quote(ca)} exec ${quote(nativeBinary)} app-server "$@"\n`,
    { mode: 0o700 }
  )
  const stats = {
    registrationPosts: 0,
    taskPosts: 0,
    preparationPosts: 0,
    issuePosts: 0,
    claimPosts: 0,
    nativePosts: 0,
    nativeModelDiscoveryRequests: 0,
    confirmationPosts: 0,
    lifecyclePosts: 0,
    lifecycleGets: 0,
    lifecyclePendingGets: 0,
    cleanupPosts: 0,
    cleanupGets: 0,
    cleanupPendingGets: 0,
    closurePosts: 0,
    closureGets: 0,
    closurePendingGets: 0,
    upstreamCalls: 0,
    signatureChecks: 0,
    requestPromptExact: false
  }
  const failures = [],
    events = [],
    challenges = new Map(),
    receipts = new Map(),
    lifecycles = new Map(),
    closures = new Map(),
    cleanups = new Map(),
    credentials = new Map()
  if (javaControl) {
    assert.match(javaControl.session.baseUrl, /^http:\/\/127\.0\.0\.1:[0-9]+$/)
    assert.equal(javaControl.modelId, '200')
    assert.equal(javaControl.modelRoute, 'dw-model-200-r1-p2')
  }
  const enterpriseId = javaControl?.session.enterpriseId ?? randomUUID(),
    sessionRef = javaControl?.session.sessionRef ?? randomUUID(),
    token = javaControl?.session.token ?? `fixture-session-${randomUUID()}`
  let material = `sk-${randomUUID()}`
  let desktopLoggedOut = false
  const materials = new Set(),
    sessionExpires = javaControl?.session.expiresAt ?? new Date(Date.now() + 300_000).toISOString()
  const user = javaControl?.session.user ?? {
    id: '42',
    login: 'integration.employee',
    name: '隔离员工',
    role: 'EMPLOYEE',
    state: 'ACTIVE',
    version: 1
  }
  const authState = {
    status: 'authenticated',
    user,
    expiresAt: sessionExpires,
    errorCode: null
  }
  const catalogValue = {
    schemaVersion: 1,
    enterpriseId,
    policyEpoch: '1',
    catalogVersion: '1',
    organizationVersion: '1',
    defaultModelId: null,
    models: [
      {
        id: javaControl?.modelId ?? '42',
        alias: 'fixture-model',
        displayName: '隔离联调模型',
        revision: '1',
        priceRevision: javaControl ? '2' : '1',
        capabilityDigest: 'a'.repeat(64),
        capabilities: {
          inputTypes: ['TEXT'],
          requiredCapabilities: [],
          contextTokens: 8192,
          maxOutputTokens: 1024
        }
      }
    ],
    reasonCodes: [],
    observedAt: new Date().toISOString(),
    runtimeQualified: false
  }
  let session, publicKey, publicKeyText, registration, proof, task, prepared, hold, originalHold
  let gateway,
    provider,
    authority,
    closed = false,
    claimed = false
  const gatewaySockets = new Set()
  const deadlineObservation = {
    original: null,
    gatewayConnectedAt: null,
    gatewayClosedAt: null,
    pendingHoldEnteredAt: null,
    pendingHoldClosedAt: null
  }
  const waitForClose = async (response) => {
    if (!response.destroyed) await new Promise((done) => response.once('close', done))
  }
  const ownedPids = () =>
    readFileSync(pidFile, 'utf8').trim().split('\n').filter(Boolean).map(Number)
  let executionNativePids = null
  const owners = readOwners
  const journalOwner = async () => (await owners())[0]
  const assertLifecycleJournal = async (input) => {
    const local = await journalOwner(),
      entry = local.generationLifecycles.find(
        (value) => value.intent.operationId === input.operationId
      ),
      turn = local.nativeTurns.find(
        (value) => value.intent.preparationOperationId === prepared.operationId
      )
    assert(entry && entry.receipt === null, 'LIFECYCLE_INTENT_NOT_RETAINED_FIRST')
    assert.deepEqual(entry.intent, input)
    assert.equal(entry.sessionRef, sessionRef)
    assert.equal(input.taskId, task.taskId)
    assert.equal(input.executionInstanceId, proof.executionInstanceId)
    assert.equal(input.nativeThreadId, local.nativeThreadId)
    assert.equal(input.nativeTurnId, turn.nativeTurnId)
    if (input.action === 'STOP') {
      assert.equal(scenario, 'authentication-failure', 'UNEXPECTED_LOCAL_STOP')
      assert.equal(local.chatStop?.sessionRef, sessionRef)
      assert.equal(input.nativeResult, null)
    } else {
      assert.equal(input.action, 'NATIVE_TERMINAL')
      assert.equal(input.nativeResult, turn.state)
      assert(['COMPLETED', 'FAILED', 'INTERRUPTED'].includes(turn.state), 'GUESSED_TERMINAL_REPORT')
    }
    assert.equal(input.preparationOperationId, prepared.operationId)
    assert.equal(input.generation, prepared.preparation.generation)
  }
  const assertCleanupJournal = async (input) => {
    const local = await journalOwner(),
      entry = local.credentialCleanups.find(
        (value) => value.intent.operationId === input.operationId
      ),
      source = local.credentialOperations.find(
        (value) => value.intent.operationId === input.credentialOperationId
      )
    assert(entry && entry.receipt === null, 'CLEANUP_INTENT_NOT_RETAINED_FIRST')
    assert.deepEqual(entry.intent, input)
    if (local.chatWorkflow.gitCommitMessage) {
      assert.equal(input.credentialOperationId, local.chatWorkflow.issueOperationId)
      assert(
        local.chatStop ||
          ['COMPLETED', 'FAILED', 'INTERRUPTED', 'UNKNOWN'].includes(local.nativeTurns[0]?.state),
        'GIT_CLEANUP_BEFORE_ORIGINAL_SETTLEMENT'
      )
    } else {
      assert.equal(scenario, 'authentication-failure', 'UNEXPECTED_LOCAL_CLEANUP')
      assert.equal(local.chatStop?.cleanupOperationId, input.operationId)
      assert.equal(local.chatStop.sessionRef, sessionRef)
    }
    assert.equal(input.taskId, task.taskId)
    assert.equal(input.executionInstanceId, proof.executionInstanceId)
    assert.equal(source.intent.action, 'ISSUE')
    assert.equal(source.intent.preparationOperationId, prepared.operationId)
    assert.equal(source.receipt.credential.id, prepared.preparation.credentialId)
    return source
  }
  const assertClosureJournal = async (input) => {
    const local = await journalOwner(),
      turn = local.nativeTurns.find(
        (entry) => entry.intent.preparationOperationId === prepared.operationId
      ),
      entry = local.generationClosures.find(
        (value) => value.intent.operationId === input.operationId
      ),
      lifecycle = local.generationLifecycles.find(
        (value) => value.intent.operationId === input.lifecycleOperationId
      )
    assert(entry && entry.receipt === null, 'CLOSURE_INTENT_NOT_RETAINED_FIRST')
    assert.deepEqual(entry.intent, input)
    assert.equal(lifecycle?.receipt?.state, 'ACCEPTED')
    assert.equal(input.nativeTurnId, turn.nativeTurnId)
    assert.equal(input.nativeThreadId, local.nativeThreadId)
    assert.equal(input.nativeResult, turn.state)
    assert.deepEqual(input.activityEvidence, turn.activityEvidence)
    assert.equal(input.preparationOperationId, prepared.operationId)
    assert.equal(input.generation, prepared.preparation.generation)
    assert.equal(input.expectedVersion, task.version)
    assert.equal(input.taskId, task.taskId)
  }
  const challenge = (input, profile, path, hash, extras = {}) => {
    const result = {
      schemaVersion: 1,
      profile,
      method: 'POST',
      path,
      challengeId: randomUUID(),
      operationId: input.operationId,
      taskId: input.taskId,
      executionInstanceId: proof.executionInstanceId,
      enterpriseId,
      sessionRef,
      keyFingerprint: proof.keyFingerprint,
      bodyHash: hash(input),
      nonce: sha(randomUUID()),
      ...stamp(),
      ...extras
    }
    challenges.set(result.challengeId, result)
    return result
  }
  const signature = (body, payload, hash) => {
    const original = challenges.get(body.challengeId)
    assert(original, 'ORIGINAL_CHALLENGE_MISSING')
    const { signature: signed, challengeId: ignored, ...input } = body
    assert.equal(hash(input), original.bodyHash, 'ORIGINAL_INTENT_CHANGED')
    assert(
      verify(null, payload(original), publicKey, Buffer.from(signed, 'base64')),
      'MAIN_SIGNATURE_INVALID'
    )
    challenges.delete(ignored)
    stats.signatureChecks++
    return input
  }
  const fail = (response, error, route) => {
    const reason =
      error instanceof assert.AssertionError
        ? error.message.split('\n')[0]
        : 'FIXTURE_OPERATION_FAILED'
    failures.push(`${route}: ${reason}`)
    if (!response.destroyed && !response.headersSent)
      response.writeHead(400).end('FIXTURE_REJECTED')
    else response.destroy()
  }
  try {
    provider = httpServer(async (request, response) => {
      try {
        assert.equal(request.method, 'POST')
        assert.equal(request.url, '/v1/responses')
        const bytes = await bodyOf(request)
        assert.equal(claimed, true, 'UPSTREAM_BEFORE_SEND_CLAIM')
        assert.equal(hold.state, 'SEND_CLAIMED', 'UPSTREAM_BEFORE_CONFIRMATION')
        assert.equal(sha(bytes), hold.requestDigest, 'UPSTREAM_BODY_CHANGED')
        stats.upstreamCalls++
        const generation = Number(prepared.preparation.generation)
        await verifyProviderBody?.(JSON.parse(bytes.toString('utf8')), generation)
        assert.equal(
          stats.upstreamCalls,
          expectedRequests(generation, stats.upstreamCalls),
          'UPSTREAM_REQUEST_REPEATED'
        )
        if (queuedFollowUp && generation === 1) await firstResponse
        if (steerProbe && generation === 1) {
          assert(stats.upstreamCalls <= 2, 'STEER_CREATED_EXTRA_REQUEST')
          if (stats.upstreamCalls === 1) await firstResponse
          else
            assert(
              bytes.toString('utf8').includes('Main native steer addition'),
              'STEER_INPUT_MISSING'
            )
        }
        if (multiTurn) {
          const prompt = bytes.toString('utf8')
          for (let previous = 1; previous < Number(prepared.preparation.generation); previous++)
            assert(
              prompt.includes('fixture-answer-round-' + previous),
              'ORIGINAL_ASSISTANT_HISTORY_MISSING'
            )
        }
        const event = (type, value) =>
          `event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`
        let output = {
          type: 'message',
          role: 'assistant',
          id: `message-${randomUUID()}`,
          content: [
            {
              type: 'output_text',
              text:
                responseText ??
                (multiTurn
                  ? 'fixture-answer-round-' + prepared.preparation.generation
                  : '**真实原生联调回复**\n\n`local_fixture`')
            }
          ]
        }
        if (goalProbe && generation === goalGeneration) {
          const data = JSON.parse(bytes)
          assert(
            data.tools.some((value) => value.name === 'update_goal'),
            'GOAL_TOOL_MISSING'
          )
          if (stats.upstreamCalls === goalGeneration + 1)
            output = {
              type: 'function_call',
              call_id: 'complete-fixture-goal',
              name: 'update_goal',
              arguments: JSON.stringify({ status: 'complete' })
            }
        }
        const compactionRequest = autoCompact && generation === 1 && stats.upstreamCalls === 2
        if (compactionRequest) {
          const data = JSON.parse(bytes)
          assert.equal(data.tools?.length ?? 0, 0, 'AUTOMATIC_COMPACTION_HAS_TOOLS')
          output.content[0].text =
            'The approved fixture command completed. Continue updating notes.txt.'
        }
        if (workbenchTools && generation === 1 && !compactionRequest) {
          const toolRequest = stats.upstreamCalls - (autoCompact && stats.upstreamCalls > 2 ? 1 : 0)
          const data = JSON.parse(bytes),
            tool = data.tools.find((value) =>
              ['shell_command', 'shell', 'exec_command'].includes(value.name)
            )
          assert(tool, 'WORKBENCH_SHELL_TOOL_MISSING')
          const commandOutput = (data.input ?? [])
            .filter((value) => value.type === 'function_call_output')
            .map((value) => String(value.output))
            .join('\n')
          if (toolRequest > 1) {
            assert.equal(
              readFileSync(join(workbenchTools.cwd, 'command-marker.txt'), 'utf8'),
              'WORKBENCH_COMMAND_APPROVED\n',
              'APPROVED_COMMAND_DID_NOT_EXECUTE'
            )
            if (!autoCompact) {
              assert(commandOutput.includes('WORKBENCH_COMMAND_APPROVED'), 'COMMAND_OUTPUT_MISSING')
              assert(commandOutput.includes(workbenchTools.cwd), 'COMMAND_CWD_CHANGED')
            }
          }
          if (toolRequest <= 2) {
            const command =
                toolRequest === 1
                  ? "printf 'WORKBENCH_COMMAND_APPROVED\\n' > command-marker.txt; cat command-marker.txt; pwd"
                  : "apply_patch <<'PATCH'\n*** Begin Patch\n*** Update File: notes.txt\n@@\n-before\n+after from workbench\n*** End Patch\nPATCH",
              properties = tool.parameters?.properties ?? {},
              args =
                tool.name === 'exec_command'
                  ? { cmd: command, login: false, max_output_tokens: 1000 }
                  : {
                      command:
                        properties.command?.type === 'array' ? ['/bin/sh', '-c', command] : command
                    }
            if ('workdir' in properties) args.workdir = workbenchTools.cwd
            if (toolRequest === 1) {
              args.sandbox_permissions = 'require_escalated'
              args.justification =
                'Verify one approved command in the disposable workbench project.'
            }
            output = {
              type: 'function_call',
              call_id: `workbench-tool-${toolRequest}`,
              name: tool.name,
              arguments: JSON.stringify(args)
            }
          } else {
            assert.equal(
              readFileSync(join(workbenchTools.cwd, 'notes.txt'), 'utf8'),
              'after from workbench\n',
              'NATIVE_PATCH_NOT_APPLIED'
            )
          }
        }
        if (workbenchMcp && generation === 1) {
          const data = JSON.parse(bytes)
          const markers = ['workbench_plugin', 'workbench_account']
          if (stats.upstreamCalls <= 2) {
            const marker = markers[stats.upstreamCalls - 1]
            const tool = data.tools.find((value) => value.name?.includes(marker))
            assert(tool, 'WORKBENCH_MCP_TOOL_MISSING_' + marker)
            const callable =
              tool.type === 'namespace' ? tool.tools.find((value) => value.name === 'probe') : tool
            assert(callable, 'WORKBENCH_MCP_CALLABLE_MISSING_' + marker)
            output = {
              type: 'function_call',
              call_id: 'mcp-probe-' + marker,
              name: callable.name,
              ...(tool.type === 'namespace' ? { namespace: tool.name } : {}),
              arguments: '{}'
            }
          }
          for (const marker of markers.slice(0, Math.min(stats.upstreamCalls - 1, 2)))
            assert(
              (data.input ?? []).some(
                (item) =>
                  item.type === 'function_call_output' &&
                  JSON.stringify(item.output).includes('MCP_RESULT_' + marker)
              ),
              'MCP_RESULT_MISSING_' + marker
            )
        }
        response.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-store'
        })
        if (scenario === 'git-cancel-stream') {
          response.write(
            event('response.created', { response: { id: 'response-local-fixture' } }) +
              event('response.output_item.added', {
                output_index: 0,
                item: { ...output, content: [] }
              }) +
              event('response.content_part.added', {
                item_id: output.id,
                output_index: 0,
                content_index: 0,
                part: { type: 'output_text', text: '', annotations: [] }
              }) +
              event('response.output_text.delta', {
                item_id: output.id,
                output_index: 0,
                content_index: 0,
                delta: 'Partial subject'
              })
          )
          await waitForClose(response)
          return
        }
        response.end(
          event('response.created', { response: { id: 'response-local-fixture' } }) +
            event('response.output_item.done', { item: output }) +
            event('response.completed', {
              response: {
                id: 'response-local-fixture',
                // A synthetic large usage count triggers the native automatic
                // compaction threshold without changing production config.
                usage:
                  autoCompact && generation === 1 && stats.upstreamCalls === 1
                    ? { input_tokens: 2_000_000, output_tokens: 5, total_tokens: 2_000_005 }
                    : { input_tokens: 20, output_tokens: 5, total_tokens: 25 }
              }
            })
        )
      } catch (error) {
        fail(response, error, 'LOCAL_PROVIDER')
      }
    })
    const providerPort = await listen(provider)
    gateway = httpsServer(
      { key: readFileSync(key), cert: readFileSync(cert) },
      async (request, response) => {
        try {
          // Native startup may probe its own metadata endpoint. The employee catalog remains Java/Main-owned.
          if (
            request.method === 'GET' &&
            new URL(request.url, 'https://127.0.0.1').pathname === '/v1/models'
          ) {
            stats.nativeModelDiscoveryRequests++
            response.writeHead(404, { 'content-type': 'application/json' }).end('{}')
            return
          }
          assert.equal(request.method, 'POST', 'UNEXPECTED_GATEWAY_METHOD')
          assert.equal(request.url, '/v1/responses', 'UNEXPECTED_GATEWAY_PATH')
          const bytes = await bodyOf(request),
            body = JSON.parse(bytes),
            metadata = JSON.parse(body.client_metadata?.['x-codex-turn-metadata'] ?? '{}')
          stats.nativePosts++
          assert.equal(
            request.headers.authorization,
            `Bearer ${material}`,
            'ACTUAL_HELPER_KEY_NOT_ADOPTED'
          )
          assert.equal(body.model, javaControl?.modelRoute ?? 'dw-model-42-r1-p1')
          assert.equal(metadata.thread_id, task.nativeThreadId)
          assert.match(metadata.turn_id, /^[A-Za-z0-9._:-]{1,128}$/)
          const input = body.input
            .filter((item) => item.role === 'user')
            .flatMap((item) =>
              typeof item.content === 'string'
                ? [item.content]
                : item.content.map((part) => part.text ?? '')
            )
            .join('\n')
          stats.requestPromptExact = input.includes('联调第一行\n\n第二行')
          events.push('AUTHENTICATED_NATIVE_REQUEST')
          if (scenario === 'deadline-gateway-silent') {
            await waitForClose(response)
            return
          }
          if (scenario === 'authentication-failure') {
            response.writeHead(400, { 'content-type': 'application/json' }).end(
              JSON.stringify({
                error: {
                  code: 'NATIVE_AUTHENTICATION_TERMINATED',
                  message: 'NATIVE_AUTHENTICATION_TERMINATED'
                }
              })
            )
            return
          }
          const generation = Number(prepared.preparation.generation)
          assert.equal(
            stats.nativePosts,
            expectedRequests(generation, stats.nativePosts),
            'ORIGINAL_HTTP_REQUEST_REPEATED'
          )
          if ((steerProbe || workbenchTools || workbenchMcp || goalProbe) && hold) {
            assert.equal(hold.state, 'UPSTREAM_FINISHED', 'PREVIOUS_REQUEST_NOT_FINISHED')
            claimed = false
          }
          const created = Date.now(),
            scope = prepared.preparation
          const owner = {
            enterpriseId,
            credentialId: scope.credentialId,
            logicalRequestId: randomUUID(),
            taskId: task.taskId,
            generation: scope.generation,
            taskVersion: task.version,
            authVersion: '1',
            policyEpoch: '1',
            bindingId: scope.bindingId,
            leaseId: scope.lease.id,
            leaseSequence: '1',
            sessionRef,
            executionInstanceId: proof.executionInstanceId,
            processGeneration: null,
            nativeThreadId: metadata.thread_id,
            nativeKeyFingerprint: sha(material),
            proofKeyFingerprint: proof.keyFingerprint,
            publicKey: publicKeyText,
            expiresAt: new Date(created + 45_000).toISOString()
          }
          hold = p.nativeRequestHoldSchema.parse({
            schemaVersion: 1,
            profile: 'NATIVE_REQUEST_HOLD_STORE_V1',
            id: randomUUID(),
            serviceId: 'local-fixture',
            gatewayId: 'local-gateway-fixture',
            owner,
            nativeTurnId: scenario === 'wrong-turn' ? randomUUID() : metadata.turn_id,
            requestDigest: sha(bytes),
            ownerHash: p.nativeRequestHoldOwnerHash(owner),
            nonce: sha(randomUUID()),
            issuedAt: new Date(created).toISOString(),
            expiresAt: new Date(created + 9000).toISOString(),
            state: 'HELD',
            version: '1',
            confirmationHash: null,
            sendClaimedAt: null
          })
          originalHold = structuredClone(hold)
          events.push('HELD')
          const deadline = Date.now() + 9500
          while (hold.state === 'HELD' && !response.destroyed && Date.now() < deadline)
            await new Promise((done) => setTimeout(done, 10))
          if (response.destroyed) return
          if (hold.state !== 'CONFIRMED') {
            response.writeHead(409).end('{}')
            return
          }
          assert.equal(claimed, false, 'SEND_CLAIM_REPEATED')
          claimed = true
          hold = {
            ...hold,
            state: 'SEND_CLAIMED',
            version: '3',
            sendClaimedAt: new Date().toISOString()
          }
          events.push('SEND_CLAIMED')
          const upstreamController = new AbortController()
          if (scenario === 'git-cancel-stream')
            response.once('close', () => upstreamController.abort())
          const upstream = await fetch(`http://127.0.0.1:${providerPort}/v1/responses`, {
            method: 'POST',
            body: bytes,
            redirect: 'error',
            signal: AbortSignal.any([
              upstreamController.signal,
              AbortSignal.timeout(steerProbe || scenario === 'git-cancel-stream' ? 20_000 : 5000)
            ]),
            headers: { 'content-type': 'application/json' }
          })
          assert.equal(upstream.status, 200, 'LOCAL_PROVIDER_FAILED')
          response.writeHead(200, {
            'content-type': 'text/event-stream',
            'cache-control': 'no-store'
          })
          if (scenario === 'git-cancel-stream') {
            for await (const chunk of upstream.body) {
              response.write(chunk)
              stats.streamChunksForwarded = (stats.streamChunksForwarded ?? 0) + 1
            }
            response.end()
          } else response.end(Buffer.from(await upstream.arrayBuffer()))
          hold = { ...hold, state: 'UPSTREAM_FINISHED', version: '4' }
          events.push('LOCAL_RESPONSE_FINISHED')
        } catch (error) {
          if (scenario === 'git-cancel-stream' && response.destroyed) return
          fail(
            response,
            error,
            request.method + ' ' + new URL(request.url, 'http://127.0.0.1').pathname
          )
        }
      }
    )
    if (scenario === 'deadline-before-http') {
      // Explicit network fault: accept TCP but send no TLS handshake bytes. The real native process waits before HTTP.
      gateway = tcpServer((socket) => socket.on('data', () => undefined))
    }
    gateway.on('connection', (socket) => {
      gatewaySockets.add(socket)
      deadlineObservation.gatewayConnectedAt ??= new Date().toISOString()
      socket.once('close', () => {
        gatewaySockets.delete(socket)
        deadlineObservation.gatewayClosedAt = new Date().toISOString()
      })
    })
    const gatewayPort = await listen(gateway)
    authority = httpServer(async (request, response) => {
      try {
        const authPath = new URL(request.url, 'http://127.0.0.1').pathname
        if (enableDesktopLogin && authPath.startsWith('/desktop/auth/')) {
          if (authPath === '/desktop/auth/login') {
            assert.equal(request.method, 'POST')
            const login = JSON.parse(await bodyOf(request))
            assert.equal(login.login, user.login)
            assert.equal(login.password, 'fixture-login-only')
            desktopLoggedOut = false
            envelope(response, {
              token,
              sessionRef,
              enterpriseId,
              purpose: 'NORMAL',
              expiresAt: sessionExpires,
              user
            })
          } else {
            assert.equal(request.headers.authorization, `Bearer ${token}`, 'SESSION_MISSING')
            assert(!desktopLoggedOut, 'SESSION_ALREADY_LOGGED_OUT')
            if (authPath === '/desktop/auth/me')
              envelope(response, {
                ...user,
                purpose: 'NORMAL',
                expiresAt: sessionExpires,
                sessionRef,
                enterpriseId
              })
            else if (authPath === '/desktop/auth/logout') {
              desktopLoggedOut = true
              envelope(response, {})
            } else assert.fail('UNEXPECTED_FIXTURE_AUTH_ROUTE')
          }
          return
        }
        assert.equal(request.headers.authorization, `Bearer ${token}`, 'SESSION_MISSING')
        const url = new URL(request.url, 'http://127.0.0.1'),
          path = url.pathname,
          bytes = await bodyOf(request),
          body = bytes.length ? JSON.parse(bytes) : undefined
        let data
        // Opt-in test adapter: only these control routes go to actual Java controllers/PG.
        // Bootstrap, credential material, holds and inference remain explicit local fixtures.
        const javaRoute = [
          /^\/desktop\/ai\/models$/,
          /^\/desktop\/ai\/instances\/(challenges|registrations)$/,
          /^\/desktop\/ai\/tasks(?:\/challenges|\/[0-9a-f-]{36}(?:\/generations(?:\/challenges|\/[1-9][0-9]*\/(?:lifecycle|closure)(?:\/challenges)?)?)?)?$/,
          /^\/desktop\/ai\/tasks\/[0-9a-f-]{36}\/execution-deadline$/,
          /^\/desktop\/ai\/(operations|generation-lifecycle-operations|generation-closure-operations)\/[0-9a-f-]{36}$/
        ].some((pattern) => pattern.test(path))
        if (javaControl && javaRoute) {
          const lifecycleRead = path.startsWith('/desktop/ai/generation-lifecycle-operations/'),
            lifecyclePost = request.method === 'POST' && path.endsWith('/lifecycle'),
            lifecycleChallenge =
              request.method === 'POST' && path.endsWith('/lifecycle/challenges'),
            closureRead = path.startsWith('/desktop/ai/generation-closure-operations/'),
            closurePost = request.method === 'POST' && path.endsWith('/closure'),
            closureChallenge = request.method === 'POST' && path.endsWith('/closure/challenges')
          if (path === '/desktop/ai/instances/challenges') {
            publicKeyText = body.publicKey
            publicKey = createPublicKey({
              key: Buffer.from(publicKeyText, 'base64'),
              type: 'spki',
              format: 'der'
            })
          }
          if (lifecyclePost || lifecycleChallenge)
            await assertLifecycleJournal(lifecyclePost ? body.intent : body)
          if (closurePost || closureChallenge)
            await assertClosureJournal(closurePost ? body.intent : body)
          if (closureRead) stats.closureGets++
          if (closurePost) stats.closurePosts++
          if (lifecycleRead) stats.lifecycleGets++
          const forwarded = await fetch(javaControl.session.baseUrl + path + url.search, {
            method: request.method,
            headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
            body: bytes.length ? bytes : undefined,
            redirect: 'error',
            signal: AbortSignal.timeout(20_000)
          })
          const result = await forwarded.json()
          if (path.endsWith('/execution-deadline')) deadlineObservation.original = result.data
          if (closurePost) {
            // The fixture credential has no actual Java send/activation provenance. Its real rejection is retained.
            assert.equal(forwarded.status, 409)
            assert.equal(result.code, 409)
            response
              .writeHead(409, { 'content-type': 'application/json', 'cache-control': 'no-store' })
              .end(JSON.stringify(result))
            return
          }
          if (closureRead && forwarded.status === 404) {
            const operationId = path.split('/').at(-1),
              local = await journalOwner()
            assert(
              local.generationClosures.some(
                (entry) => entry.intent.operationId === operationId && entry.receipt === null
              )
            )
            stats.closurePendingGets++
            response
              .writeHead(404, { 'content-type': 'application/json', 'cache-control': 'no-store' })
              .end(JSON.stringify(result))
            return
          }
          if (lifecycleRead && forwarded.status === 404) {
            const local = await journalOwner(),
              operationId = path.split('/').at(-1)
            assert(
              local.generationLifecycles.some(
                (entry) => entry.intent.operationId === operationId && entry.receipt === null
              )
            )
            stats.lifecyclePendingGets++
            response
              .writeHead(404, { 'content-type': 'application/json', 'cache-control': 'no-store' })
              .end(JSON.stringify(result))
            return
          }
          if (lifecyclePost && forwarded.status === 409) {
            assert.equal(scenario, 'authentication-failure')
            assert.equal(result.code, 409)
            assert.equal(result.data?.operationId, body.intent.operationId)
            assert(!lifecycles.has(body.intent.operationId), 'LIFECYCLE_SIGNED_POST_REPEATED')
            lifecycles.set(body.intent.operationId, result)
            stats.lifecyclePosts++
            // Preserve the real Java business refusal. Main must read this original operation.
            response
              .writeHead(409, { 'content-type': 'application/json', 'cache-control': 'no-store' })
              .end(JSON.stringify(result))
            return
          }
          assert.equal(
            forwarded.status,
            200,
            `JAVA_CONTROL_REFUSED ${path}: ${JSON.stringify(result)}`
          )
          assert.equal(result.code, 200)
          data = result.data
          assert(data, 'JAVA_ORIGINAL_METADATA_MISSING')
          if (path === '/desktop/ai/instances/registrations') {
            proof = data
            stats.registrationPosts++
          } else if (path === '/desktop/ai/tasks' && request.method === 'POST') {
            task = data
            stats.taskPosts++
          } else if (
            path === `/desktop/ai/tasks/${task?.taskId}/generations` &&
            request.method === 'POST'
          ) {
            prepared = data
            assert.equal(body.selection.modelId, javaControl.modelId)
            stats.preparationPosts++
            task = { ...task, version: data.version }
          }
          if (lifecyclePost) {
            assert.equal(data.state, 'ACCEPTED')
            assert(!lifecycles.has(body.intent.operationId), 'LIFECYCLE_SIGNED_POST_REPEATED')
            lifecycles.set(body.intent.operationId, data)
            stats.lifecyclePosts++
            // Java has committed the real receipt. Lose only the proxy's acknowledgment.
            response.destroy()
            return
          }
          envelope(response, data)
          return
        }
        if (path === '/desktop/ai/models') {
          assert.equal(request.method, 'GET')
          data = catalogValue
        } else if (path === '/desktop/ai/instances/challenges') {
          publicKeyText = body.publicKey
          publicKey = createPublicKey({
            key: Buffer.from(publicKeyText, 'base64'),
            type: 'spki',
            format: 'der'
          })
          registration = {
            schemaVersion: 1,
            profile: 'EXECUTION_PROOF_V1',
            method: 'POST',
            path: '/desktop/ai/instances/registrations',
            challengeId: randomUUID(),
            requestId: body.requestId,
            executionInstanceId: randomUUID(),
            sessionRef,
            enterpriseId,
            keyFingerprint: sha(publicKey.export({ type: 'spki', format: 'der' })),
            nonce: sha(randomUUID()),
            ...stamp()
          }
          registration.bodyHash = p.executionRegistrationBodyHash(registration.challengeId)
          data = registration
        } else if (path === '/desktop/ai/instances/registrations') {
          assert.equal(body.challengeId, registration.challengeId)
          assert(
            verify(
              null,
              p.executionProofPayload(registration),
              publicKey,
              Buffer.from(body.signature, 'base64')
            )
          )
          stats.registrationPosts++
          stats.signatureChecks++
          data = proof = {
            schemaVersion: 1,
            executionInstanceId: registration.executionInstanceId,
            sessionRef,
            enterpriseId,
            keyFingerprint: registration.keyFingerprint,
            registeredAt: new Date().toISOString(),
            expiresAt: sessionExpires,
            proofStatus: 'VERIFIED',
            runtimeQualified: false
          }
        } else if (path === '/desktop/ai/native-bootstrap-config') {
          const local = await journalOwner()
          const requestId = url.searchParams.get('creationOperationId')
          const source =
            requestId === local.operationId
              ? local.bootstrap
              : local.chatContinuations?.find((entry) => entry.workflow.requestId === requestId)
                  ?.bootstrap
          assert(source && source.receipt === null)
          if (requestId === local.operationId) {
            assert.equal(local.nativeThreadId, null)
            assert.equal(ownedPids().length, 0, 'NATIVE_EFFECT_BEFORE_BOOTSTRAP')
          } else {
            assert(multiTurn)
            assert.equal(task.state, 'CLOSED', 'CONTINUATION_BEFORE_CLOSURE')
            assert.equal(local.chatContinuations.at(-1).workflow.requestId, requestId)
          }
          data = {
            ...source.intent,
            profile:
              source.intent.schemaVersion === 2
                ? 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V2'
                : 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V1',
            // This local authority exercises the retained V1 hold contract. V2
            // bootstrap identity does not imply an atomic-admission fixture.
            ...(source.intent.schemaVersion === 2
              ? { requestAdmissionProfile: 'NATIVE_REQUEST_HOLD_STORE_V1' }
              : {}),
            authVersion: '1',
            serviceId: 'local-fixture',
            gatewayId: 'local-gateway-fixture',
            inferenceBaseUrl: `https://127.0.0.1:${gatewayPort}/v1`,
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
          const local = await journalOwner()
          assert.equal(local.nativeThreadId, body.nativeThreadId)
          data = challenge(
            { ...body, taskId: randomUUID() },
            'DESKTOP_TASK_CREATE_V1',
            '/desktop/ai/tasks',
            () => p.desktopTaskBodyHash(body)
          )
        } else if (path === '/desktop/ai/tasks') {
          const original = challenges.get(body.challengeId),
            input = signature(body, p.desktopTaskPayload, p.desktopTaskBodyHash)
          stats.taskPosts++
          data = task = {
            schemaVersion: 1,
            taskId: original.taskId,
            operationId: input.operationId,
            clientTaskId: input.clientTaskId,
            nativeThreadId: input.nativeThreadId,
            enterpriseId,
            createdSessionRef: sessionRef,
            createdInstanceId: proof.executionInstanceId,
            version: '1',
            state: 'READY',
            runtimeQualified: false
          }
          receipts.set(input.operationId, data)
        } else if (path === `/desktop/ai/tasks/${task?.taskId}`) {
          assert.equal(request.method, 'GET')
          data = task
        } else if (path === `/desktop/ai/tasks/${task?.taskId}/execution-deadline`) {
          assert.equal(request.method, 'GET')
          data = {
            schemaVersion: 1,
            profile: 'DESKTOP_TASK_EXECUTION_DEADLINE_V1',
            taskId: task.taskId,
            taskVersion: task.version,
            generation: prepared.preparation.generation,
            preparationOperationId: prepared.operationId,
            nativeThreadId: task.nativeThreadId,
            enterpriseId,
            sessionRef,
            executionInstanceId: proof.executionInstanceId,
            observedAt: new Date().toISOString(),
            expiresAt: new Date(Date.parse(prepared.createdAt) + 120_000).toISOString(),
            runtimeQualified: false,
            executionAuthorized: false
          }
          deadlineObservation.original = structuredClone(data)
        } else if (path === `/desktop/ai/tasks/${task?.taskId}/generations/challenges`) {
          data = challenge(
            body,
            'DESKTOP_GENERATION_CREATE_V1',
            path.replace('/challenges', ''),
            p.desktopGenerationBodyHash
          )
        } else if (path === `/desktop/ai/tasks/${task?.taskId}/generations`) {
          const input = signature(body, p.desktopGenerationPayload, p.desktopGenerationBodyHash),
            now = Date.now()
          assert.equal(input.selection.modelId, '42')
          assert.equal(input.expectedVersion, task.version)
          const previous = [...closures.values()].at(-1)
          assert.equal(input.resumeFromGeneration, prepared?.preparation.generation ?? null)
          if (input.resumeFromGeneration) {
            assert(multiTurn && previous?.state === 'ACCEPTED')
            assert.equal(task.state, 'CLOSED')
            assert.equal(task.version, previous.version)
          }
          const local = await journalOwner()
          assert.equal(local.generationOperations.at(-1).intent.operationId, input.operationId)
          stats.preparationPosts++
          data = prepared = {
            schemaVersion: 1,
            profile: 'DESKTOP_GENERATION_CREATE_V1',
            operationId: input.operationId,
            taskId: task.taskId,
            enterpriseId,
            sessionRef,
            executionInstanceId: proof.executionInstanceId,
            version: (BigInt(input.expectedVersion) + 1n).toString(),
            expectedVersion: input.expectedVersion,
            nativeThreadId: task.nativeThreadId,
            bodyHash: p.desktopGenerationBodyHash(input),
            state: 'PREPARED',
            errorCode: null,
            httpStatus: 200,
            createdAt: new Date().toISOString(),
            runtimeQualified: false,
            executionAuthorized: false,
            preparation: {
              generation: String(stats.preparationPosts),
              ...(input.resumeFromGeneration
                ? { predecessorClosureOperationId: previous.operationId }
                : {}),
              bindingId: randomUUID(),
              credentialId: randomUUID(),
              credentialDeliveryId: randomUUID(),
              credentialState: 'ISSUING',
              lease: {
                id: randomUUID(),
                sequence: '1',
                issuedAt: new Date(now).toISOString(),
                expiresAt: new Date(now + 300_000).toISOString()
              }
            }
          }
          receipts.set(input.operationId, data)
          task = { ...task, state: 'READY', version: prepared.version }
          hold = undefined
          originalHold = undefined
          claimed = false
        } else if (
          path ===
          `/desktop/ai/tasks/${task?.taskId}/generations/${prepared?.preparation.generation}/lifecycle/challenges`
        ) {
          assert.equal(request.method, 'POST')
          const local = await journalOwner(),
            entry = local.generationLifecycles.find(
              (value) => value.intent.operationId === body.operationId
            )
          assert(entry && entry.receipt === null, 'LIFECYCLE_INTENT_NOT_RETAINED_FIRST')
          assert.deepEqual(entry.intent, body)
          data = challenge(
            body,
            p.generationLifecycleProfile,
            p.generationLifecyclePath(body.taskId, body.generation),
            p.generationLifecycleBodyHash,
            { generation: body.generation }
          )
        } else if (path.endsWith('/lifecycle')) {
          assert.equal(request.method, 'POST')
          assert.deepEqual(Object.keys(body).sort(), ['challengeId', 'intent', 'signature'])
          const input = signature(
            { ...body.intent, challengeId: body.challengeId, signature: body.signature },
            p.generationLifecyclePayload,
            p.generationLifecycleBodyHash
          )
          await assertLifecycleJournal(input)
          data = {
            ...input,
            profile: p.generationLifecycleProfile,
            enterpriseId,
            sessionRef,
            bodyHash: p.generationLifecycleBodyHash(input),
            state: 'ACCEPTED',
            errorCode: null,
            createdAt: new Date().toISOString(),
            fenceRecorded: true,
            nativeResultSource: input.action === 'STOP' ? null : 'MAIN_REPORT',
            taskClosureState: 'UNCONFIRMED',
            upstreamStopState: 'UNKNOWN',
            costSettlementState: 'UNKNOWN',
            runtimeQualified: false,
            executionAuthorized: false
          }
          assert(!lifecycles.has(input.operationId), 'LIFECYCLE_SIGNED_POST_REPEATED')
          lifecycles.set(input.operationId, data)
          stats.lifecyclePosts++
          // Deliberately lose the committed acknowledgment. Main must GET the same operation.
          response.destroy()
          return
        } else if (path.startsWith('/desktop/ai/generation-lifecycle-operations/')) {
          assert.equal(request.method, 'GET')
          stats.lifecycleGets++
          const operationId = path.split('/').at(-1)
          data = lifecycles.get(operationId)
          if (!data) {
            const local = await journalOwner()
            assert(
              local?.generationLifecycles?.some(
                (entry) => entry.intent.operationId === operationId && entry.receipt === null
              ),
              'UNKNOWN_LIFECYCLE_READ'
            )
            // Employee status polling may observe the durable reservation before the signed POST.
            stats.lifecyclePendingGets++
            response
              .writeHead(404, { 'content-type': 'application/json', 'cache-control': 'no-store' })
              .end(JSON.stringify({ code: 404, msg: 'NOT_FOUND', data: null }))
            return
          }
        } else if (path.endsWith('/closure/challenges')) {
          assert.equal(request.method, 'POST')
          await assertClosureJournal(body)
          data = challenge(
            body,
            p.generationClosureProfile,
            p.generationClosurePath(body.taskId, body.generation),
            p.generationClosureBodyHash,
            { generation: body.generation }
          )
        } else if (path.endsWith('/closure')) {
          assert.equal(request.method, 'POST')
          assert.deepEqual(Object.keys(body).sort(), ['challengeId', 'intent', 'signature'])
          const input = signature(
            { ...body.intent, challengeId: body.challengeId, signature: body.signature },
            p.generationClosurePayload,
            p.generationClosureBodyHash
          )
          await assertClosureJournal(input)
          assert(!closures.has(input.operationId), 'CLOSURE_SIGNED_POST_REPEATED')
          const createdAt = new Date().toISOString()
          data = {
            ...Object.fromEntries(
              Object.entries(input).filter(([key]) => key !== 'activityEvidence')
            ),
            profile: p.generationClosureProfile,
            enterpriseId,
            sessionRef,
            bodyHash: p.generationClosureBodyHash(input),
            state: 'ACCEPTED',
            errorCode: null,
            createdAt,
            generationClosureState: 'CLOSED',
            taskClosureState: 'CLOSED',
            closedAt: createdAt,
            version: (BigInt(input.expectedVersion) + 1n).toString(),
            nativeResultSource: 'MAIN_REPORT',
            activitySource: input.activityEvidence.profile,
            upstreamStopState: 'UNKNOWN',
            costSettlementState: 'UNKNOWN',
            runtimeQualified: false,
            executionAuthorized: false
          }
          closures.set(input.operationId, data)
          task = { ...task, state: 'CLOSED', version: data.version }
          stats.closurePosts++
          // Explicit local authority fixture only. Lose its acknowledgment to exercise original GET recovery.
          response.destroy()
          return
        } else if (path.startsWith('/desktop/ai/generation-closure-operations/')) {
          assert.equal(request.method, 'GET')
          stats.closureGets++
          const operationId = path.split('/').at(-1)
          data = closures.get(operationId)
          if (!data) {
            const local = await journalOwner()
            assert(
              local.generationClosures.some(
                (entry) => entry.intent.operationId === operationId && entry.receipt === null
              ),
              'UNKNOWN_CLOSURE_READ'
            )
            stats.closurePendingGets++
            response
              .writeHead(404, { 'content-type': 'application/json', 'cache-control': 'no-store' })
              .end(JSON.stringify({ code: 404, msg: 'NOT_FOUND', data: null }))
            return
          }
        } else if (path === `/desktop/ai/tasks/${task?.taskId}/credential-challenges`) {
          data = challenge(
            body,
            p.desktopCredentialProfile(body.action),
            p.desktopCredentialPath(body.taskId, body.action),
            p.desktopCredentialBodyHash,
            { action: body.action }
          )
        } else if (
          path === `/desktop/ai/tasks/${task?.taskId}/credentials:issue` ||
          path === `/desktop/ai/tasks/${task?.taskId}/credentials:claim`
        ) {
          const input = signature(body, p.desktopCredentialPayload, p.desktopCredentialBodyHash),
            prep = prepared.preparation
          assert.equal(input.preparationOperationId, prepared.operationId)
          const local = await journalOwner()
          assert(
            local.credentialOperations.some(
              (entry) => entry.intent.operationId === input.operationId && entry.receipt === null
            )
          )
          data = {
            ...input,
            profile: p.desktopCredentialProfile(input.action),
            enterpriseId,
            sessionRef,
            version: prepared.version,
            bodyHash: p.desktopCredentialBodyHash(input),
            createdAt: new Date().toISOString(),
            executionAuthorized: false,
            state: 'ACCEPTED',
            errorCode: null,
            httpStatus: 200,
            credential: {
              id: prep.credentialId,
              deliveryId: prep.credentialDeliveryId,
              state: 'ACTIVE',
              version: '1',
              cleanupState: 'NOT_REQUESTED'
            }
          }
          credentials.set(input.operationId, data)
          if (input.action === 'ISSUE') {
            stats.issuePosts++
            material = `sk-${randomUUID()}`
            materials.add(material)
          } else {
            stats.claimPosts++
            if (!multiTurn) {
              assert.equal(executionNativePids, null, 'EXECUTION_PROCESS_CAPTURE_REPEATED')
              executionNativePids = ownedPids()
              assert.equal(executionNativePids.length, 1, 'EXECUTION_PROCESS_NOT_UNIQUE_AT_CLAIM')
            }
            const metadata = {
              schemaVersion: 1,
              operationId: input.operationId,
              fingerprint: sha(material),
              expiresAt: new Date(Date.now() + 90_000).toISOString(),
              executionAuthorized: false
            }
            response
              .writeHead(200, {
                'content-type': 'application/json',
                'cache-control': 'no-store',
                pragma: 'no-cache',
                'x-content-type-options': 'nosniff'
              })
              .end(JSON.stringify({ code: 200, msg: 'OK', data: { ...metadata, key: material } }))
            return
          }
        } else if (path === `/desktop/ai/tasks/${task?.taskId}/credential-cleanup-challenges`) {
          assert.equal(request.method, 'POST')
          await assertCleanupJournal(body)
          data = challenge(
            body,
            p.desktopCredentialCleanupProfile,
            p.desktopCredentialCleanupPath(body.taskId),
            p.desktopCredentialCleanupBodyHash,
            { credentialOperationId: body.credentialOperationId }
          )
        } else if (path === `/desktop/ai/tasks/${task?.taskId}/credentials:revoke`) {
          assert.equal(request.method, 'POST')
          const input = signature(
              body,
              p.desktopCredentialCleanupPayload,
              p.desktopCredentialCleanupBodyHash
            ),
            source = await assertCleanupJournal(input)
          assert(!cleanups.has(input.operationId), 'CLEANUP_SIGNED_POST_REPEATED')
          data = p.desktopCredentialCleanupReceiptSchema.parse({
            ...input,
            profile: p.desktopCredentialCleanupProfile,
            enterpriseId,
            sessionRef,
            bodyHash: p.desktopCredentialCleanupBodyHash(input),
            createdAt: new Date().toISOString(),
            state: 'ACCEPTED',
            errorCode: null,
            httpStatus: 200,
            executionAuthorized: false,
            credential: {
              id: source.receipt.credential.id,
              deliveryId: source.receipt.credential.deliveryId,
              state: 'REVOKED',
              version: '2',
              cleanupState: (await journalOwner()).chatWorkflow.gitCommitMessage
                ? 'CONFIRMED'
                : 'PENDING'
            }
          })
          cleanups.set(input.operationId, data)
          stats.cleanupPosts++
          // Explicit local credential projection only, including in javaControl scenarios.
          // It never claims that Java issued or revoked this fixture's Key.
          response.destroy()
          return
        } else if (path.startsWith('/desktop/ai/credential-cleanups/')) {
          assert.equal(request.method, 'GET')
          stats.cleanupGets++
          const operationId = path.split('/').at(-1)
          data = cleanups.get(operationId)
          if (!data) {
            const local = await journalOwner()
            assert(
              local.credentialCleanups.some(
                (entry) => entry.intent.operationId === operationId && entry.receipt === null
              ),
              'UNKNOWN_CLEANUP_READ'
            )
            stats.cleanupPendingGets++
            response
              .writeHead(404, { 'content-type': 'application/json', 'cache-control': 'no-store' })
              .end(JSON.stringify({ code: 404, msg: 'NOT_FOUND', data: null }))
            return
          }
        } else if (path.startsWith('/desktop/ai/credential-operations/'))
          data = credentials.get(path.split('/').at(-1))
        else if (path.startsWith('/desktop/ai/operations/'))
          data = receipts.get(path.split('/').at(-1))
        else if (path === '/desktop/ai/native-request-holds') {
          assert.equal(request.method, 'GET')
          if (scenario === 'deadline-pending-hold') {
            deadlineObservation.pendingHoldEnteredAt = new Date().toISOString()
            await waitForClose(response)
            deadlineObservation.pendingHoldClosedAt = new Date().toISOString()
            return
          }
          const matches =
            hold?.state === 'HELD' &&
            (scenario === 'wrong-turn' ||
              hold.nativeTurnId === url.searchParams.get('nativeTurnId'))
          data = {
            schemaVersion: 1,
            profile: 'NATIVE_REQUEST_HOLD_DISCOVERY_V1',
            holds: matches ? [hold] : []
          }
        } else if (path === `/desktop/ai/native-request-holds/${hold?.id}`) {
          assert.equal(request.method, 'GET')
          data = hold
        } else if (path === `/desktop/ai/native-request-holds/${hold?.id}:confirm`) {
          assert.equal(request.method, 'POST')
          assert.equal(hold.state, 'HELD')
          const local = await journalOwner(),
            turn = local.nativeTurns.find(
              (entry) => entry.intent.preparationOperationId === prepared.operationId
            ),
            kept = turn.confirmations.find((entry) => entry.original.id === hold.id)
          assert.equal(turn.nativeTurnId, hold.nativeTurnId, 'ACTUAL_TURN_NOT_RETAINED')
          assert.deepEqual(kept.original, originalHold, 'ORIGINAL_HOLD_NOT_RETAINED')
          assert.equal(
            kept.confirmationHash,
            sha(Buffer.from(body.signature, 'ascii')),
            'SIGNATURE_HASH_NOT_PERSISTED_FIRST'
          )
          assert(
            verify(
              null,
              p.nativeRequestHoldConfirmationPayload(hold),
              publicKey,
              Buffer.from(body.signature, 'base64')
            ),
            'HOLD_SIGNATURE_INVALID'
          )
          if (scenario === 'git-cancel-before-send') {
            stats.confirmationRequestsHeld = (stats.confirmationRequestsHeld ?? 0) + 1
            await waitForClose(response)
            return
          }
          stats.confirmationPosts++
          stats.signatureChecks++
          events.push('MAIN_SIGNED_REAL_TURN')
          hold = {
            ...hold,
            state: 'CONFIRMED',
            version: '2',
            confirmationHash: kept.confirmationHash
          }
          if (!javaControl)
            task = {
              ...task,
              state: 'RUNNING',
              version: (BigInt(prepared.version) + 1n).toString()
            }
          if (scenario === 'lost-confirm-ack') {
            response.destroy()
            return
          }
          data = hold
        } else assert.fail('UNEXPECTED_AUTHORITY_ROUTE')
        assert(data, 'ORIGINAL_METADATA_MISSING')
        envelope(response, data)
      } catch (error) {
        fail(
          response,
          error,
          request.method + ' ' + new URL(request.url, 'http://127.0.0.1').pathname
        )
      }
    })
    const port = await listen(authority)
    session = {
      baseUrl: `http://127.0.0.1:${port}`,
      token,
      sessionRef,
      enterpriseId,
      user,
      purpose: 'NORMAL',
      expiresAt: sessionExpires
    }
    return {
      authState,
      desktopLaunchEnvironment() {
        assert(enableDesktopLogin, 'DESKTOP_LOGIN_FIXTURE_NOT_ENABLED')
        return { DASWORK_ENTERPRISE_API_BASE_URL: session.baseUrl, CODEX_APP_SERVER_BIN: wrapper }
      },
      rejectCurrentModel() {
        assert(!javaControl, 'LOCAL_AUTHORITY_ONLY')
        catalogValue.models = []
      },
      releaseFirstResponse() {
        releaseFirstResponse()
      },
      ownedNativePids() {
        return ownedPids()
      },
      async observe() {
        const owner = await journalOwner(),
          turn = multiTurn ? owner?.nativeTurns?.at(-1) : owner?.nativeTurns?.[0]
        return {
          scenario,
          javaControl: !!javaControl,
          serverTaskId: owner?.receipt?.taskId ?? null,
          nativeThreadId: owner?.nativeThreadId ?? null,
          preparation: owner?.generationOperations?.[0]?.receipt ?? null,
          proof,
          stats: { ...stats },
          events: [...events],
          failures: [...failures],
          nativePids: ownedPids(),
          executionNativePids: executionNativePids ? [...executionNativePids] : [],
          executionNativeProcessCount: executionNativePids?.length ?? 0,
          ownerCount: (await owners()).length,
          workflowCount: owner ? 1 + (owner.chatContinuations?.length ?? 0) : 0,
          workflowDiagnostic: owner
            ? {
                continuationCount: owner.chatContinuations?.length ?? 0,
                stopRequested: Boolean(owner.chatStop),
                nativeStates: owner.nativeTurns?.map((entry) => entry.state),
                closures: owner.generationClosures?.map((entry) => entry.receipt?.state)
              }
            : null,
          distinctFixtureKeys: materials.size,
          nativeTurnId: turn?.nativeTurnId ?? null,
          nativeState: turn?.state ?? null,
          turnExpiresAt: turn?.intent.expiresAt ?? null,
          deadlineObservation: structuredClone(deadlineObservation),
          gatewayOpenConnections: gatewaySockets.size,
          activityEvidence: turn?.activityEvidence ?? null,
          activitySnapshot: turn?.activitySnapshot ?? null,
          confirmations: turn?.confirmations.length ?? 0,
          lifecycles: owner?.generationLifecycles ?? [],
          credentialCleanups: owner?.credentialCleanups ?? [],
          chatStop: owner?.chatStop ?? null,
          cleanupProjection: 'LOCAL_FIXTURE_ONLY',
          closures: owner?.generationClosures ?? [],
          holdState: hold?.state ?? null,
          runtimeQualified: proof?.runtimeQualified ?? false,
          processGeneration: hold?.owner.processGeneration ?? null,
          journalContainsKey: [...materials].some((value) => JSON.stringify(owner).includes(value))
        }
      },
      async shutdown() {
        if (closed) return
        closed = true
        releaseFirstResponse()
        await close(authority)
        await close(provider)
        for (const socket of gatewaySockets) socket.destroy()
        await close(gateway)
      }
    }
  } catch (error) {
    await close(authority)
    await close(provider)
    for (const socket of gatewaySockets) socket.destroy()
    await close(gateway)
    throw error
  }
}
