import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { build } from 'esbuild'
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

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Executable production-channel/native conformance probe. */
const here = fileURLToPath(import.meta.url),
  desktopRoot = resolve(dirname(here), '..')
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const run = promisify(execFile)
const clean = 'DASWORK_CREDENTIAL_ENV_CLEAN',
  present = 'DASWORK_CREDENTIAL_ENV_PRESENT'
const command = `if [ -z "\${DASWORK_NATIVE_CREDENTIAL_KEY-}" ] && [ -z "\${DASWORK_NATIVE_CREDENTIAL_CHANNEL-}" ]; then printf '${clean}'; else printf '${present}'; fi`

/** Real production credential delivery and pinned app-server; authority, Key and upstream are fixtures. */
export async function verifyEnterpriseNativeCredentialChannel({
  credentialProfile = 'TASK_CREDENTIAL_V1',
  holdMs = 0
} = {}) {
  assert(['TASK_CREDENTIAL_V1', 'LITELLM_SESSION_V1'].includes(credentialProfile))
  assert(holdMs === 0 || (credentialProfile === 'LITELLM_SESSION_V1' && holdMs === 301_000))
  const usesSessionKey = credentialProfile === 'LITELLM_SESSION_V1'
  const scratch = mkdtempSync(join(tmpdir(), 'daswork-native-private-credential-'))
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    scope:
      credentialProfile === 'LITELLM_SESSION_V1'
        ? 'session-key-production-native-account-real-native-local-conformance'
        : 'production-main-credential-channel-real-native-local-conformance',
    credentialProfile,
    holdMs,
    checks: [],
    exchanges: [],
    nativeProcessCloseEvents: [],
    failures: [],
    productionChannelUsed: !usesSessionKey,
    productionHelperUsed: !usesSessionKey,
    productionSessionCredentialUsed: usesSessionKey,
    productionNativeHostWired: false,
    independentProcessAttestation: false,
    runtimeQualified: false,
    executionAuthorized: false,
    paidProviderCalls: 0,
    paidProviderCost: '0.00',
    currency: 'CNY',
    userCredentialRead: false,
    limitations: [
      'Production Main credential delivery is bundled directly from source. This probe does not qualify production TaskService/NativeThreadHost wiring or any Renderer entry.',
      'Login/claim authority, Key and counted Responses upstream are explicit local fixtures; no real enterprise service, PostgreSQL, LiteLLM, licensed runtime, price or budget acceptance.',
      'A helper handshake proves possession of Main launch material, not independent device/process provenance or native adoption. Actual native Authorization fingerprints separately demonstrate adoption only for the measured turns.',
      'The measured native shell environment excludes channel secrets. MCP, plugins, auxiliary/subagent/realtime/model-list paths and arbitrary host process inspection are not qualified.',
      'Resource content hashes are checked; signed installed-package provenance and the separate AT-PIPE/AT-BUNDLE public release gates remain open.'
    ]
  }
  const contexts = [],
    tokens = []
  const session = {
    enterpriseId: randomUUID(),
    subjectId: '42',
    sessionRef: randomUUID()
  }
  const sessionKey = `sk-${randomUUID()}`
  let upstream
  try {
    const bundle = join(scratch, 'channel.mjs')
    await build({
      stdin: {
        contents: [
          "export * from './src/main/taskExecution/NativeCredentialChannel'",
          "export { NativeSessionCredential } from './src/main/taskExecution/NativeSessionCredential'",
          "export { nativeEnterpriseProviderConfig } from './src/main/taskExecution/NativeCreation'"
        ].join('\n'),
        resolveDir: desktopRoot,
        loader: 'ts'
      },
      outfile: bundle,
      platform: 'node',
      format: 'esm',
      bundle: true,
      logLevel: 'silent'
    })
    const {
      NativeCredentialChannel,
      NativeSessionCredential,
      nativeEnterpriseProviderConfig,
      verifyNativeCredentialHelper,
      nativeCredentialShellEnvironmentPolicy
    } = await import(pathToFileURL(bundle).href)
    const helper = usesSessionKey
      ? undefined
      : await verifyNativeCredentialHelper(
          join(desktopRoot, 'resources/enterprise-native/credential-helper.mjs')
        )
    const native = binaryPath()
    report.binarySha256 = sha(readFileSync(native))
    if (helper) report.helperSha256 = sha(readFileSync(helper))
    report.verifierSha256 = sha(readFileSync(here))
    const bareEnvironment = {
      PATH: process.env.PATH,
      HOME: scratch,
      USERPROFILE: scratch,
      TMPDIR: scratch,
      SystemRoot: process.env.SystemRoot,
      WINDIR: process.env.WINDIR,
      CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1',
      NO_PROXY: '127.0.0.1,localhost,::1',
      no_proxy: '127.0.0.1,localhost,::1',
      RUST_LOG: 'error'
    }
    report.runtimeVersion = execFileSync(native, ['--version'], {
      env: bareEnvironment,
      encoding: 'utf8',
      timeout: 10_000
    }).trim()
    assert.equal(report.runtimeVersion, `codex-cli ${protocolManifest.schemaGenerator.version}`)
    upstream = createServer(async (request, response) => {
      try {
        const context = contexts.find((value) => request.url === `/v1/${value.owner}/responses`)
        assert(context && request.method === 'POST', 'SYNTHETIC_UPSTREAM_SCOPE')
        let body = ''
        for await (const part of request) {
          body += part
          assert(body.length <= 4 * 1024 * 1024)
        }
        const data = JSON.parse(body)
        assert.equal(
          request.headers.authorization,
          `Bearer ${context.token}`,
          'NATIVE_ADOPTED_WRONG_CREDENTIAL'
        )
        assert.equal(data.model, context.route, 'NATIVE_SELECTED_WRONG_MODEL')
        report.exchanges.push({
          owner: context.owner,
          model: data.model,
          credentialFingerprint: sha(Buffer.from(request.headers.authorization.slice(7))),
          at: new Date().toISOString()
        })
        context.posts++
        if (context.posts === 1) {
          const tool = data.tools.find((value) =>
            ['shell_command', 'shell', 'exec_command'].includes(value.name)
          )
          assert(tool, 'NATIVE_SHELL_TOOL_UNAVAILABLE')
          context.shellTool = tool.name
          const properties = tool.parameters?.properties ?? {}
          const args =
            tool.name === 'exec_command'
              ? { cmd: command, login: false, max_output_tokens: 1000 }
              : {
                  command:
                    properties.command?.type === 'array' ? ['/bin/sh', '-c', command] : command
                }
          if ('workdir' in properties) args.workdir = context.workspace
          reply(response, `response-${randomUUID()}`, {
            type: 'function_call',
            call_id: `call-${context.owner}`,
            name: tool.name,
            arguments: JSON.stringify(args)
          })
        } else {
          assert(
            context.posts === 2 ||
              (credentialProfile === 'LITELLM_SESSION_V1' && context.posts === 3),
            'UNEXPECTED_NATIVE_RETRY'
          )
          if (context.posts === 2) {
            const output = data.input
              .filter((value) => value.type === 'function_call_output')
              .map((value) => String(value.output))
              .join('\n')
            assert(output.includes(clean), 'NATIVE_SHELL_SECRET_EXCLUSION_NOT_OBSERVED')
            assert(!output.includes(present), 'NATIVE_SHELL_INHERITED_CHANNEL_SECRET')
            context.shellClean = true
          }
          assert(context.shellClean)
          assert(!body.includes(context.token), 'NATIVE_BODY_CONTAINS_KEY')
          const launchSecret = context.env.DASWORK_NATIVE_CREDENTIAL_KEY
          assert(
            !launchSecret || !body.includes(launchSecret),
            'NATIVE_BODY_CONTAINS_CHANNEL_SECRET'
          )
          reply(response, `response-${randomUUID()}`, {
            type: 'message',
            role: 'assistant',
            id: `message-${randomUUID()}`,
            content: [{ type: 'output_text', text: 'Private native credential fixture completed.' }]
          })
        }
      } catch (error) {
        report.failures.push(
          error instanceof assert.AssertionError
            ? error.message.split('\n')[0]
            : 'SYNTHETIC_UPSTREAM_ERROR'
        )
        if (!response.writableEnded) {
          response.writeHead(400, { 'content-type': 'application/json' }).end(
            JSON.stringify({
              error: { message: 'SYNTHETIC_TERMINAL_ERROR', type: 'invalid_request_error' }
            })
          )
        }
      }
    })
    const port = await listen(upstream)
    for (let ordinal = 0; ordinal < 2; ordinal++) {
      const owner = randomUUID(),
        root = join(scratch, owner),
        codexHome = join(root, 'codex'),
        workspace = join(root, 'workspace'),
        provider = 'daswork_enterprise',
        inferenceBaseUrl = `http://127.0.0.1:${port}/v1/${owner}`
      for (const path of [root, codexHome, workspace]) mkdirSync(path, { mode: 0o700 })
      writeFileSync(
        join(codexHome, 'config.toml'),
        usesSessionKey
          ? nativeEnterpriseProviderConfig({
              providerId: provider,
              wireApi: 'responses',
              inferenceBaseUrl
            })
          : '[features]\nrespect_system_proxy = false\n[analytics]\nenabled = false\n[feedback]\nenabled = false\n',
        { mode: 0o600 }
      )
      const source = new AbortController(),
        expiresAt = new Date(
          Date.now() + (credentialProfile === 'LITELLM_SESSION_V1' ? 86_400_000 : 120_000)
        ).toISOString()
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
      const context = {
        owner,
        workspace,
        token: credentialProfile === 'LITELLM_SESSION_V1' ? sessionKey : `sk-${randomUUID()}`,
        route: `dw-model-${ordinal + 1}-r1-p1`,
        posts: 0,
        source,
        env: {},
        disconnected: false,
        cacheStopped: false
      }
      contexts.push(context)
      tokens.push(context.token)
      let closedResolve
      context.closed = new Promise((done) => {
        closedResolve = done
      })
      const options = {
        authorityExpiresAt: expiresAt,
        signal: source.signal,
        requireCurrent: () => assert(!source.signal.aborted, 'SYNTHETIC_AUTHORITY_REVOKED'),
        onInvalidated: async () => {
          if (context.client && !context.disconnected) {
            context.disconnected = true
            try {
              if (usesSessionKey) await context.channel.clearKey()
            } finally {
              await context.client.disconnect()
              await bounded(context.closed, 'NATIVE_CACHE_CLOSE_TIMEOUT', 10_000)
              context.cacheStopped = true
            }
          }
        }
      }
      if (usesSessionKey) {
        context.channel = new NativeSessionCredential(session, options)
      } else {
        context.channel = await NativeCredentialChannel.create({ ...options, intent })
        context.env = context.channel.launchEnvironment()
        const probe = await run(process.execPath, [helper, '--probe'], {
          env: { ...bareEnvironment, ...context.env },
          timeout: 5000
        })
        assert.equal(probe.stdout, 'READY\n')
        assert.equal(probe.stderr, '')
      }
      const transport = new StdioTransport({
        command: native,
        args: ['app-server', '--listen', 'stdio://'],
        cwd: workspace,
        env: { ...bareEnvironment, ...context.env, CODEX_HOME: codexHome }
      })
      context.client = new AppServerClient(transport, { requestTimeoutMs: 30_000 })
      transport.on('close', (code, signal) => {
        report.nativeProcessCloseEvents.push({ owner, code, signal })
        closedResolve()
      })
      await context.client.connect()
      await context.client.request('initialize', {
        clientInfo: protocolManifest.initialize.clientInfo,
        capabilities: protocolManifest.initialize.capabilities
      })
      await context.client.notification('initialized')
      const started = await context.client.request('thread/start', {
        model: 'enterprise-unqualified',
        modelProvider: provider,
        cwd: workspace,
        ephemeral: false,
        approvalPolicy: 'never',
        sandbox: 'danger-full-access',
        baseInstructions: 'Use only the requested fixture shell command and then finish.',
        config: usesSessionKey
          ? { features: { unified_exec: false } }
          : {
              model_provider: provider,
              shell_environment_policy: nativeCredentialShellEnvironmentPolicy,
              features: { unified_exec: false },
              model_providers: {
                [provider]: {
                  name: provider,
                  base_url: inferenceBaseUrl,
                  wire_api: 'responses',
                  requires_openai_auth: false,
                  supports_websockets: false,
                  request_max_retries: 0,
                  stream_max_retries: 0,
                  auth: {
                    command: process.execPath,
                    args: [helper, '--get'],
                    cwd: workspace,
                    timeout_ms: 3000,
                    refresh_interval_ms: 0
                  }
                }
              }
            }
      })
      context.threadId = started.thread.id
      if (usesSessionKey) {
        await context.channel.install(
          {
            baseUrl: 'https://synthetic-enterprise.example',
            token: 'synthetic-business-token',
            enterpriseId: session.enterpriseId,
            sessionRef: session.sessionRef,
            purpose: 'NORMAL',
            expiresAt,
            user: {
              id: session.subjectId,
              login: 'fixture',
              name: 'Fixture',
              role: 'EMPLOYEE',
              state: 'ACTIVE',
              version: 1
            },
            modelCredential: {
              contract: 'LITELLM_SESSION_V1',
              state: 'READY',
              key: context.token,
              expiresAt: new Date(Date.parse(expiresAt) + 30_000).toISOString()
            }
          },
          source.signal,
          context.client
        )
      } else {
        context.channel.attachThread(context.threadId)
        const scope = {
          operationId: randomUUID(),
          enterpriseId: intent.enterpriseId,
          subjectId: intent.subjectId,
          sessionRef: intent.sessionRef,
          executionInstanceId: intent.executionInstanceId,
          taskId: randomUUID(),
          nativeThreadId: context.threadId,
          generation: '1',
          bindingId: randomUUID(),
          credentialId: randomUUID(),
          deliveryId: randomUUID(),
          leaseId: randomUUID(),
          expiresAt
        }
        await context.channel.assertReady(scope, source.signal)
        await context.channel.consume(
          scope,
          {
            schemaVersion: 1,
            operationId: scope.operationId,
            fingerprint: sha(Buffer.from(context.token)),
            expiresAt: new Date(Date.now() + 90_000).toISOString(),
            executionAuthorized: false
          },
          Buffer.from(context.token),
          source.signal
        )
      }
    }
    report.checks.push(
      'two-creation-scoped-native-processes-and-thread-configured-before-any-key-delivery'
    )
    await Promise.all(
      contexts.map(async (context) => {
        const completed = watch(
          context.client,
          'turn/completed',
          (params) => params.threadId === context.threadId
        )
        try {
          const result = await context.client.request('turn/start', {
            threadId: context.threadId,
            model: context.route,
            input: [
              { type: 'text', text: 'Run the fixture shell command and finish.', text_elements: [] }
            ]
          })
          context.turnId = result.turn.id
          const terminal = await bounded(completed.promise, 'NATIVE_CREDENTIAL_TURN_TIMEOUT')
          assert.equal(terminal.turn.status, 'completed', 'NATIVE_TURN_FAILED')
          assert.equal(context.posts, 2)
          assert(context.shellClean)
        } finally {
          completed.remove()
        }
      })
    )
    assert.equal(report.failures.length, 0)
    report.checks.push(
      'real-native-adopts-each-original-key-and-selected-route-without-cross-task-mixing',
      'real-native-shell-and-tool-continuation-exclude-both-channel-environment-values',
      'native-continuation-reuses-only-the-same-original-key-no-retry-or-refresh'
    )
    if (credentialProfile === 'LITELLM_SESSION_V1') {
      assert.equal(new Set(report.exchanges.map((entry) => entry.credentialFingerprint)).size, 1)
      assert.equal(new Set(report.exchanges.map((entry) => entry.model)).size, 2)
      const heldAt = Date.now()
      if (holdMs) await new Promise((done) => setTimeout(done, holdMs))
      report.heldMs = Date.now() - heldAt
      await contexts[0].channel.close()
      assert(contexts[0].cacheStopped)
      assert(!contexts[1].cacheStopped)
      const second = contexts[1]
      const completed = watch(
        second.client,
        'turn/completed',
        (params) => params.threadId === second.threadId
      )
      try {
        await second.client.request('turn/start', {
          threadId: second.threadId,
          model: second.route,
          input: [
            {
              type: 'text',
              text: 'Continue the fixture after another conversation stops.',
              text_elements: []
            }
          ]
        })
        const terminal = await bounded(completed.promise, 'SESSION_CONTINUATION_TIMEOUT')
        assert.equal(terminal.turn.status, 'completed')
        assert.equal(second.posts, 3)
      } finally {
        completed.remove()
      }
      report.checks.push(
        'one-session-key-adopted-across-two-native-conversations-and-models',
        'stopping-one-native-cache-does-not-revoke-the-other-conversation-key',
        ...(holdMs ? ['same-original-session-key-adopted-after-more-than-300-real-seconds'] : [])
      )
    }
    for (const context of contexts) {
      context.source.abort()
      await context.channel.close()
      assert(context.cacheStopped)
      if (helper)
        await assert.rejects(
          run(process.execPath, [helper, '--get'], {
            env: { ...bareEnvironment, ...context.env },
            timeout: 5000
          })
        )
    }
    report.checks.push('original-source-revocation-stops-each-real-native-credential-cache')
    for (const file of filesBelow(scratch)) {
      if (file === bundle) continue
      const bytes = readFileSync(file)
      for (const token of tokens)
        assert(!bytes.includes(Buffer.from(token)), 'PERSISTED_KEY_MATERIAL')
      for (const context of contexts) {
        const launchSecret = context.env.DASWORK_NATIVE_CREDENTIAL_KEY
        assert(
          !launchSecret || !bytes.includes(Buffer.from(launchSecret)),
          'PERSISTED_CHANNEL_SECRET'
        )
      }
    }
    report.checks.push('no-key-or-channel-secret-in-native-rollouts-configs-or-other-fixture-files')
    assert.equal(report.nativeProcessCloseEvents.length, 2)
    return report
  } finally {
    for (const context of contexts) {
      await context.channel?.close().catch(() => undefined)
      if (context.client && !context.disconnected) {
        context.disconnected = true
        await context.client.disconnect().catch(() => undefined)
      }
    }
    if (upstream?.listening) await close(upstream)
    rmSync(scratch, { recursive: true, force: true })
  }
}
if (process.argv[1] && resolve(process.argv[1]) === here) {
  verifyEnterpriseNativeCredentialChannel(
    process.argv.includes('--session')
      ? {
          credentialProfile: 'LITELLM_SESSION_V1',
          holdMs: process.argv.includes('--hold') ? 301_000 : 0
        }
      : {}
  )
    .then((report) => process.stdout.write(JSON.stringify(report, null, 2) + '\n'))
    .catch((error) => {
      process.stderr.write(
        (error instanceof Error ? error.stack : 'Native channel verification failed') + '\n'
      )
      process.exitCode = 1
    })
}
