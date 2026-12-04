import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID, X509Certificate } from 'node:crypto'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { type RequestListener, type Server } from 'node:http'
import { createServer as createTlsServer } from 'node:https'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)

export type MockSession = {
  baseUrl: string
  caPath: string
  nativeLauncher?: string
  nativeCommandPath: string
  close(): Promise<void>
}

/** Synthetic identity/catalog/provider only; Main, private helper and app-server remain real. */
export async function startMockSession(
  provider: RequestListener,
  capabilities: string[],
  modelApiBasePath: string
): Promise<MockSession> {
  const root = await mkdtemp(join(tmpdir(), 'daswork-e2e-session-'))
  const servers: Server[] = []
  let removeWindowsRoot: (() => Promise<void>) | undefined
  const close = async (): Promise<void> => {
    try {
      for (const server of servers) {
        server.closeAllConnections()
        if (!server.listening) continue
        await new Promise<void>((done, reject) =>
          server.close((error) => (error ? reject(error) : done()))
        )
      }
    } finally {
      try {
        await removeWindowsRoot?.()
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    }
  }
  try {
    const tlsModule = '../../../scripts/lib/primary-runtime-local-tls.mjs'
    const { createPrimaryRuntimeLocalTls } = await import(tlsModule)
    const tls = await createPrimaryRuntimeLocalTls(root)
    if (process.platform === 'win32' && process.env.DASWORK_E2E_TRUST_WINDOWS_LOOPBACK === '1') {
      removeWindowsRoot = await trustHostedWindowsLoopbackCa(tls.caPath)
    }
    const certificate = { key: await readFile(tls.keyPath), cert: await readFile(tls.certPath) }
    const key = 'sk-fixture-' + randomUUID()
    const gateway = createTlsServer(certificate, (request, response) => {
      if (request.headers.authorization !== 'Bearer ' + key) {
        response.writeHead(401).end()
        return
      }
      // Only this owned mock server handles Responses; no external model connection is made.
      if (request.url?.startsWith('/v1/'))
        request.url = modelApiBasePath + request.url.slice('/v1'.length)
      provider(request, response)
    })
    servers.push(gateway)
    gateway.listen(0, '127.0.0.1')
    await once(gateway, 'listening')
    const port = (gateway.address() as { port: number }).port
    const session = {
      token: randomUUID(),
      sessionRef: randomUUID(),
      enterpriseId: randomUUID(),
      purpose: 'NORMAL',
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      user: {
        id: '1',
        login: 'e2e.member',
        name: 'E2E member',
        role: 'EMPLOYEE',
        state: 'ACTIVE',
        version: 1
      },
      modelCredential: {
        contract: 'LITELLM_SESSION_V1',
        state: 'READY',
        key,
        expiresAt: new Date(Date.now() + 86_401_000).toISOString()
      }
    }
    const configurationCommandId = randomUUID()
    const authority = createTlsServer(certificate, (request, response) => {
      const url = new URL(request.url ?? '/', 'https://127.0.0.1')
      const reply = (data: unknown): void => {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ code: 200, msg: 'OK', data }))
      }
      if (url.pathname === '/desktop/auth/login' && request.method === 'POST') {
        request.resume()
        reply(session)
        return
      }
      if (request.headers.authorization !== 'Bearer ' + session.token) {
        response.writeHead(401).end()
        return
      }
      if (url.pathname === '/desktop/auth/logout' && request.method === 'POST') {
        request.resume()
        reply({})
      } else if (url.pathname === '/desktop/auth/me') {
        reply({
          ...session.user,
          enterpriseId: session.enterpriseId,
          sessionRef: session.sessionRef,
          expiresAt: session.expiresAt,
          purpose: session.purpose
        })
      } else if (url.pathname === '/desktop/ai/models') {
        reply({
          schemaVersion: 2,
          enterpriseId: session.enterpriseId,
          policyEpoch: '1',
          catalogVersion: '1',
          organizationVersion: '1',
          defaultModelId: '1',
          reasonCodes: [],
          observedAt: new Date().toISOString(),
          runtimeQualified: false,
          models: [
            {
              id: '1',
              alias: 'qwen3.7-plus',
              displayName: 'qwen3.7-plus',
              revision: '1',
              configurationCommandId,
              route: 'dw-model-1',
              capabilityDigest: 'a'.repeat(64),
              capabilities: {
                inputTypes: capabilities.map((value) => value.toUpperCase()),
                requiredCapabilities: ['TOOLS'],
                contextTokens: 200000,
                maxOutputTokens: 16000
              }
            }
          ]
        })
      } else if (
        url.pathname === '/desktop/ai/native-bootstrap-config' &&
        url.searchParams.get('schemaVersion') === '3'
      ) {
        reply({
          schemaVersion: 3,
          profile: 'NATIVE_THREAD_BOOTSTRAP_CONFIG_V3',
          creationOperationId: url.searchParams.get('creationOperationId'),
          clientTaskId: url.searchParams.get('clientTaskId'),
          enterpriseId: session.enterpriseId,
          subjectId: session.user.id,
          sessionRef: session.sessionRef,
          sessionExpiresAt: session.expiresAt,
          authVersion: '1',
          serviceId: 'fixture',
          gatewayId: 'fixture',
          inferenceBaseUrl: 'https://127.0.0.1:' + port + '/v1',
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
        })
      } else {
        response.writeHead(404).end()
      }
    })
    servers.push(authority)
    authority.listen(0, '127.0.0.1')
    await once(authority, 'listening')
    const requireNative = createRequire(require.resolve('@openai/codex/package.json'))
    const windows = process.platform === 'win32'
    const target = {
      darwin: 'apple-darwin',
      linux: 'unknown-linux-musl',
      win32: 'pc-windows-msvc'
    }[process.platform as 'darwin' | 'linux' | 'win32']
    if (!target) throw new Error(`The app-server fixture is unavailable on ${process.platform}`)
    const architecture = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
    const native = await realpath(
      join(
        dirname(
          requireNative.resolve(`@openai/codex-${process.platform}-${process.arch}/package.json`)
        ),
        'vendor',
        `${architecture}-${target}`,
        'bin',
        windows ? 'codex.exe' : 'codex'
      )
    )
    const baseUrl = 'https://127.0.0.1:' + (authority.address() as { port: number }).port
    if (windows) {
      // The default CLI starts via cmd.exe. Enterprise creation adds arguments
      // and starts the pinned executable directly with system certificate roots.
      await writeFile(
        join(root, 'codex.cmd'),
        `@echo off\r\nset "SSL_CERT_FILE=%~dp0tls\\ca-cert.pem"\r\n"${native.replaceAll('%', '%%')}" %*\r\n`
      )
      return {
        baseUrl,
        caPath: tls.caPath,
        nativeCommandPath: [root, dirname(native)].join(delimiter),
        close
      }
    }
    const quote = (value: string): string => "'" + value.replaceAll("'", "'\\''") + "'"
    const nativeLauncher = join(root, 'native-app-server')
    await writeFile(
      nativeLauncher,
      '#!/bin/sh\nif [ "$1" = "--version" ]; then exec ' +
        quote(native) +
        ' --version; fi\nSSL_CERT_FILE=' +
        quote(tls.caPath) +
        ' exec ' +
        quote(native) +
        ' app-server "$@"\n',
      { mode: 0o700 }
    )
    // Callers that deliberately use the normal `codex app-server` command need
    // the same owned CA. Preserve its CLI arguments and execute the real binary.
    await writeFile(
      join(root, 'codex'),
      '#!/bin/sh\nSSL_CERT_FILE=' + quote(tls.caPath) + ' exec ' + quote(native) + ' "$@"\n',
      { mode: 0o700 }
    )
    return {
      baseUrl,
      caPath: tls.caPath,
      nativeLauncher,
      nativeCommandPath: root,
      close
    }
  } catch (error) {
    await close()
    throw error
  }
}

async function trustHostedWindowsLoopbackCa(caPath: string): Promise<() => Promise<void>> {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') {
    throw new Error('Windows E2E certificate installation requires a disposable GitHub runner.')
  }
  const systemRoot = process.env.SystemRoot ?? process.env.WINDIR
  if (!systemRoot) throw new Error('Windows E2E could not locate SystemRoot.')
  const certutil = join(systemRoot, 'System32', 'certutil.exe')
  const thumbprint = new X509Certificate(await readFile(caPath)).fingerprint.replaceAll(':', '')
  const options = { timeout: 10_000, windowsHide: true }
  await exec(certutil, ['-f', '-user', '-addstore', 'Root', caPath], options)
  return async () => {
    await exec(certutil, ['-user', '-delstore', 'Root', thumbprint], options)
  }
}
