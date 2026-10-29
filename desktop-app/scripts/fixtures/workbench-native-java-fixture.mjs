import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Disposable network adapter; production Main, preload and App remain unchanged. */
const quote = (text) => "'" + text.replaceAll("'", "'\\''") + "'"

/** Real Java/PG controls behind fixture login transport. No production IPC handler is replaced. */
export async function createWorkbenchNativeJavaFixture({ root, nativeBinary, config, readOwners }) {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const pidFile = join(root, 'owned-native-pids'),
    launchFile = join(root, 'owned-native-launches'),
    wrapper = join(root, 'native-app-server')
  writeFileSync(pidFile, '', { mode: 0o600 })
  writeFileSync(launchFile, '', { mode: 0o600 })
  writeFileSync(
    wrapper,
    [
      '#!/bin/sh',
      'if [ "$1" = "--version" ]; then exec ' + quote(nativeBinary) + ' --version; fi',
      'printf \'%s\\n\' "$$" >> ' + quote(pidFile),
      'printf \'%s\\t%s\\n\' "$$" "$CODEX_HOME" >> ' + quote(launchFile),
      'SSL_CERT_FILE=' + quote(config.caFile) + ' exec ' + quote(nativeBinary) + ' app-server "$@"',
      ''
    ].join('\n'),
    { mode: 0o700 }
  )
  const { session } = config
  assert.match(session.baseUrl, /^http:\/\/127\.0\.0\.1:[0-9]+$/)
  let proof,
    issueReceipt,
    releaseIssue,
    loggedOut = false
  const issueResponse = new Promise((done) => {
      releaseIssue = done
    }),
    stats = {
      registrationPosts: 0,
      registrationChallengePosts: 0,
      controlMutationPosts: 0,
      issuePosts: 0,
      claimPosts: 0,
      lifecyclePosts: 0,
      lifecycleGets: 0,
      renewalPosts: 0,
      replacementIssuePosts: 0,
      replacementClaimPosts: 0
    },
    failures = [],
    holdObservations = [],
    registrationObservations = [],
    credentialObservations = [],
    deadlineObservations = [],
    controlHttpObservations = []
  const server = createServer(async (request, response) => {
    try {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const bytes = Buffer.concat(chunks),
        path = new URL(request.url, 'http://127.0.0.1').pathname
      const envelope = (data) =>
        response
          .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
          .end(JSON.stringify({ code: 200, msg: 'OK', data }))
      if (path === '/desktop/auth/login') {
        const input = JSON.parse(bytes)
        assert.equal(input.login, session.user.login)
        assert.equal(input.password, 'fixture-login-only')
        loggedOut = false
        envelope({
          token: session.token,
          sessionRef: session.sessionRef,
          enterpriseId: session.enterpriseId,
          purpose: 'NORMAL',
          expiresAt: session.expiresAt,
          user: session.user
        })
        return
      }
      assert.equal(request.headers.authorization, `Bearer ${session.token}`)
      assert(!loggedOut, 'SESSION_ALREADY_LOGGED_OUT')
      if (path === '/desktop/auth/me') {
        if (config.entry === 'server-logout') {
          const current = await fetch(session.baseUrl + '/fixture/session-state', {
            headers: { authorization: `Bearer ${session.token}` },
            signal: AbortSignal.timeout(10_000)
          })
          if (current.status === 401) {
            response
              .writeHead(401, { 'content-type': 'application/json' })
              .end(JSON.stringify({ errorCode: 'AUTH_REVOKED' }))
            return
          }
          assert.equal(current.status, 204)
        }
        envelope({
          ...session.user,
          purpose: 'NORMAL',
          expiresAt: session.expiresAt,
          sessionRef: session.sessionRef,
          enterpriseId: session.enterpriseId
        })
        return
      }
      if (path === '/desktop/auth/logout') {
        loggedOut = true
        envelope({})
        return
      }
      const lifecyclePost = path.endsWith('/lifecycle') && request.method === 'POST'
      if (request.method === 'POST') {
        if (path === '/desktop/ai/instances/registrations') stats.registrationPosts++
        else if (path === '/desktop/ai/instances/challenges') stats.registrationChallengePosts++
        else stats.controlMutationPosts++
      }
      if (lifecyclePost) stats.lifecyclePosts++
      if (request.method === 'POST') {
        if (path === '/desktop/ai/tasks') stats.taskPosts = (stats.taskPosts ?? 0) + 1
        if (path.endsWith('/generations'))
          stats.preparationPosts = (stats.preparationPosts ?? 0) + 1
        if (path.startsWith('/desktop/ai/native-request-registrations/') && path.endsWith(':prove'))
          stats.proofPosts = (stats.proofPosts ?? 0) + 1
      }
      if (path.startsWith('/desktop/ai/generation-lifecycle-operations/')) stats.lifecycleGets++
      const startedAt = Date.now()
      const upstream = await fetch(session.baseUrl + request.url, {
        method: request.method,
        headers: { authorization: `Bearer ${session.token}`, 'content-type': 'application/json' },
        ...(bytes.length ? { body: bytes } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(30_000)
      })
      const content = Buffer.from(await upstream.arrayBuffer())
      const httpObservation = {
        method: request.method,
        path,
        status: upstream.status,
        durationMillis: Date.now() - startedAt,
        noStore: upstream.headers.get('cache-control') === 'no-store',
        noCache: upstream.headers.get('pragma') === 'no-cache',
        nosniff: upstream.headers.get('x-content-type-options') === 'nosniff'
      }
      // Only failed responses may be inspected for a fixed error code; no claim body is retained.
      if (!upstream.ok) {
        try {
          const { errorCode } = JSON.parse(content)
          if (typeof errorCode === 'string' && /^[A-Z][A-Z0-9_]{0,95}$/.test(errorCode))
            httpObservation.errorCode = errorCode
        } catch {
          httpObservation.errorCodeUnavailable = true
        }
      }
      controlHttpObservations.push(httpObservation)
      // These endpoints contain public control metadata only. Never retain credential claim bodies.
      if (config.positive && upstream.ok && path === '/desktop/ai/native-request-holds') {
        const observation = JSON.parse(content).data
        if (observation?.holds?.length) holdObservations.push(observation)
      }
      if (config.positive && upstream.ok && path === '/desktop/ai/native-request-registrations') {
        const observation = JSON.parse(content).data
        if (observation?.registrations?.length) registrationObservations.push(observation)
      }
      if (config.positive && upstream.ok && path.endsWith('/execution-deadline'))
        deadlineObservations.push(JSON.parse(content).data)
      if (config.positive && upstream.ok && path.startsWith('/desktop/ai/credential-operations/'))
        credentialObservations.push(JSON.parse(content).data)
      if (path === '/desktop/ai/instances/registrations' && upstream.ok)
        proof = JSON.parse(content).data
      if (path.endsWith('/credentials:issue')) {
        stats.issuePosts++
        issueReceipt = JSON.parse(content).data
        // Keep the workbench execution active after the actual Java refusal commits.
        // The original visible Stop button can then fence the same generation.
        if (!config.positive) await issueResponse
      }
      if (path.endsWith('/credentials:claim')) stats.claimPosts++
      if (request.method === 'POST' && path.endsWith('/credential-replacement'))
        stats.renewalPosts++
      if (path.endsWith('/replacement-key:issue')) stats.replacementIssuePosts++
      if (path.endsWith('/replacement-key:claim')) stats.replacementClaimPosts++
      response
        .writeHead(upstream.status, {
          'content-type': 'application/json',
          'cache-control': 'no-store',
          ...(upstream.headers.get('pragma') ? { pragma: upstream.headers.get('pragma') } : {}),
          ...(upstream.headers.get('x-content-type-options')
            ? { 'x-content-type-options': upstream.headers.get('x-content-type-options') }
            : {})
        })
        .end(content)
    } catch {
      // Java's fixture deliberately loses the first committed lifecycle acknowledgment.
      if (request.url.endsWith('/lifecycle') && stats.lifecyclePosts === 1) {
        response.destroy()
        return
      }
      if (!response.destroyed) {
        failures.push('JAVA_PROXY_REQUEST_FAILED')
        response.writeHead(502).end('{}')
      }
    }
  })
  await new Promise((done, fail) => {
    server.once('error', fail)
    server.listen(0, '127.0.0.1', done)
  })
  return {
    desktopLaunchEnvironment() {
      return {
        DASWORK_ENTERPRISE_API_BASE_URL: `http://127.0.0.1:${server.address().port}`,
        CODEX_APP_SERVER_BIN: wrapper
      }
    },
    releaseIssue() {
      releaseIssue()
    },
    releaseFirstResponse() {
      assert(config.entry && config.releaseFile, 'MANAGED_ENTRY_RESPONSE_GATE_UNAVAILABLE')
      writeFileSync(config.releaseFile, 'released\n', { mode: 0o600 })
    },
    async serverLogout() {
      assert.equal(config.entry, 'server-logout')
      const revoked = await fetch(session.baseUrl + '/fixture/server-logout', {
        method: 'POST',
        headers: { authorization: `Bearer ${session.token}` },
        signal: AbortSignal.timeout(10_000)
      })
      assert.equal(revoked.status, 204)
    },
    ownedNativePids() {
      return readFileSync(pidFile, 'utf8').trim().split('\n').filter(Boolean).map(Number)
    },
    async observe() {
      const owners = await readOwners(),
        owner = owners[0],
        turn = owner?.nativeTurns?.at(-1),
        providerObservation =
          config.entry && existsSync(config.providerObservationFile)
            ? JSON.parse(readFileSync(config.providerObservationFile, 'utf8'))
            : undefined
      return {
        ownerCount: owners.length,
        workflowCount: owner ? 1 + (owner.chatContinuations?.length ?? 0) : 0,
        nativePids: readFileSync(pidFile, 'utf8').trim().split('\n').filter(Boolean).map(Number),
        nativeLaunches: readFileSync(launchFile, 'utf8')
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((line) => {
            const [pid, codexHome] = line.split('\t')
            assert.match(pid, /^[0-9]+$/)
            assert(codexHome)
            return { pid: Number(pid), codexHome }
          }),
        nativeThreadId: owner?.nativeThreadId ?? null,
        serverTaskId: owner?.receipt?.taskId ?? null,
        preparation: owner?.generationOperations?.[0]?.receipt ?? null,
        credentials: (owner?.credentialOperations ?? []).map((op) => ({
          intent: op.intent,
          receipt: op.receipt,
          materialState: op.materialState ?? null
        })),
        chatStop: owner?.chatStop ?? null,
        lifecycles: owner?.generationLifecycles ?? [],
        credentialCleanups: owner?.credentialCleanups ?? [],
        credentialReplacements: owner?.credentialReplacements ?? [],
        replacementKeyOperations: (owner?.replacementKeyOperations ?? []).map((op) => ({
          intent: op.intent,
          receipt: op.receipt,
          materialState: op.materialState ?? null
        })),
        nativeTurns: (owner?.nativeTurns ?? []).map((turn) => ({
          intent: turn.intent,
          state: turn.state,
          nativeTurnId: turn.nativeTurnId,
          confirmations: turn.confirmations,
          registrations: turn.registrations ?? [],
          goalTurns: turn.goalTurns,
          activityEvidence: turn.activityEvidence,
          activitySnapshot: turn.activitySnapshot
        })),
        requestAdmissionProfile: config.requestAdmissionProfile ?? 'NATIVE_REQUEST_HOLD_STORE_V1',
        credentialObservations: [...credentialObservations],
        bootstrapObservation: {
          intentVersion: owner?.bootstrap?.intent.schemaVersion ?? null,
          subjectId: owner?.bootstrap?.intent.subjectId ?? null,
          sessionRef: owner?.bootstrap?.intent.sessionRef ?? null,
          executionInstanceId: owner?.bootstrap?.intent.executionInstanceId ?? null,
          proofExpiresAt: proof?.expiresAt ?? null,
          sessionExpiresAt: session.expiresAt,
          configurationExpiresAt: owner?.bootstrap?.receipt?.expiresAt ?? null
        },
        holdObservations: [...holdObservations],
        registrationObservations: [...registrationObservations],
        deadlineObservations: [...deadlineObservations],
        controlHttpObservations: [...controlHttpObservations],
        nativeState: owner?.nativeTurns?.at(-1)?.state ?? null,
        activityEvidence: turn?.activityEvidence ?? null,
        activitySnapshot: turn?.activitySnapshot ?? null,
        closures: owner?.generationClosures ?? [],
        proof,
        stats: {
          ...stats,
          ...(config.entry ? { upstreamCalls: providerObservation?.upstreamCalls ?? 0 } : {})
        },
        failures: [...failures],
        issueReceipt,
        runtimeQualified: false
      }
    },
    async shutdown() {
      releaseIssue()
      server.closeAllConnections()
      if (server.listening) await new Promise((done) => server.close(done))
    }
  }
}
