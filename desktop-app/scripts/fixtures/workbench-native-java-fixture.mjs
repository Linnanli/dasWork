import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Disposable network adapter; production Main, preload and App remain unchanged. */
const quote = (text) => "'" + text.replaceAll("'", "'\\''") + "'"

/** Real Java/PG controls behind fixture login transport. No production IPC handler is replaced. */
export async function createWorkbenchNativeJavaFixture({ root, nativeBinary, config, readOwners }) {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const pidFile = join(root, 'owned-native-pids'),
    wrapper = join(root, 'native-app-server')
  writeFileSync(pidFile, '', { mode: 0o600 })
  writeFileSync(
    wrapper,
    [
      '#!/bin/sh',
      'if [ "$1" = "--version" ]; then exec ' + quote(nativeBinary) + ' --version; fi',
      'printf \'%s\\n\' "$$" >> ' + quote(pidFile),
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
    stats = { issuePosts: 0, claimPosts: 0, lifecyclePosts: 0, lifecycleGets: 0 },
    failures = []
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
      if (lifecyclePost) stats.lifecyclePosts++
      if (path.startsWith('/desktop/ai/generation-lifecycle-operations/')) stats.lifecycleGets++
      const upstream = await fetch(session.baseUrl + request.url, {
        method: request.method,
        headers: { authorization: `Bearer ${session.token}`, 'content-type': 'application/json' },
        ...(bytes.length ? { body: bytes } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(30_000)
      })
      const content = Buffer.from(await upstream.arrayBuffer())
      if (path === '/desktop/ai/instances/registrations' && upstream.ok)
        proof = JSON.parse(content).data
      if (path.endsWith('/credentials:issue')) {
        stats.issuePosts++
        issueReceipt = JSON.parse(content).data
        // Keep the workbench execution active after the actual Java refusal commits.
        // The original visible Stop button can then fence the same generation.
        await issueResponse
      }
      if (path.endsWith('/credentials:claim')) stats.claimPosts++
      response
        .writeHead(upstream.status, {
          'content-type': 'application/json',
          'cache-control': 'no-store'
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
    ownedNativePids() {
      return readFileSync(pidFile, 'utf8').trim().split('\n').filter(Boolean).map(Number)
    },
    async observe() {
      const owners = await readOwners(),
        owner = owners[0]
      return {
        ownerCount: owners.length,
        nativePids: readFileSync(pidFile, 'utf8').trim().split('\n').filter(Boolean).map(Number),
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
        nativeTurns: (owner?.nativeTurns ?? []).map((turn) => ({
          state: turn.state,
          nativeTurnId: turn.nativeTurnId
        })),
        proof,
        stats: { ...stats },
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
