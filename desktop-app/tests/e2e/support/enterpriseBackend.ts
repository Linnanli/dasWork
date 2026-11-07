import { spawn } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { resolve } from 'node:path'
import { expect } from '@playwright/test'

export function field(data: Record<string, unknown>, key: string): string {
  if (typeof data[key] !== 'string') throw new Error(`Missing enterprise fixture field: ${key}`)
  return data[key]
}

/** Real Java/PG/Redis, isolated by a unique Compose project. Never touches an existing deployment. */
export class EnterpriseBackend {
  readonly project = `daswork-desktop-auth-${randomUUID().slice(0, 8)}`
  private readonly env: NodeJS.ProcessEnv
  private readonly composeFiles = ['../deployments/daswork/compose.yaml', 'testing/compose.yml']
  baseUrl = ''
  private proxy?: Server
  private held?: { arrived(): void; release: Promise<void> }
  private heldTask?: { arrived(): void; release: Promise<void> }
  private heldGeneration?: { arrived(): void; release: Promise<void> }
  private heldCatalog?: { arrived(): void; release: Promise<void> }
  private logoutUnavailable = false
  readonly requests: string[] = []
  cleanupConfirmed = false

  constructor() {
    this.env = {
      ...process.env,
      DASWORK_SOURCE_ROOT: resolve(__dirname, '../../../../'),
      MANAGEMENT_TEST_RUN_ID: this.project,
      TEST_TASK_MAX_CALLS: '3',
      TEST_TASK_MAX_ACTIVE_SECONDS: '120',
      TEST_TASK_MAX_CONSECUTIVE_FAILURES: '2',
      TEST_SERVICE_PASSWORD: randomBytes(32).toString('hex'),
      TEST_JWT_SECRET: randomBytes(48).toString('hex'),
      TEST_DELIVERY_KEY: randomBytes(32).toString('base64'),
      TEST_COMMAND_KEY_ID: 'test-command-v1',
      TEST_COMMAND_KEYS: `test-command-v1:${randomBytes(32).toString('base64')}`,
      TEST_SECRET_ENCRYPTION_KEYS: `test-secret-encryption-v1:${randomBytes(32).toString('base64')}`,
      TEST_SECRET_FINGERPRINT_KEY_ID: 'test-secret-fingerprint-v1',
      TEST_SECRET_FINGERPRINT_KEYS: `test-secret-fingerprint-v1:${randomBytes(32).toString('base64')}`
    }
    Object.assign(this.env, {
      ENTERPRISE_POSTGRES_PASSWORD: this.env.TEST_SERVICE_PASSWORD,
      ENTERPRISE_REDIS_PASSWORD: this.env.TEST_SERVICE_PASSWORD,
      ENTERPRISE_DELIVERY_REDIS_PASSWORD: this.env.TEST_SERVICE_PASSWORD,
      ENTERPRISE_JWT_SECRET: this.env.TEST_JWT_SECRET,
      ENTERPRISE_DELIVERY_KEY: this.env.TEST_DELIVERY_KEY
    })
  }

  private docker(args: string[], input?: string): Promise<string> {
    return new Promise((resolveResult, reject) => {
      const child = spawn(process.env.DASWORK_E2E_DOCKER_BIN?.trim() || 'docker', args, {
        cwd: resolve(__dirname, '../../../../management'),
        env: this.env,
        stdio: ['pipe', 'pipe', 'pipe']
      })
      let output = '',
        errors = ''
      child.stdout.on('data', (chunk) => {
        output += chunk.toString()
      })
      child.stderr.on('data', (chunk) => {
        errors += chunk.toString()
      })
      const timer = setTimeout(() => {
        child.kill('SIGTERM')
        reject(new Error('Owned enterprise fixture Docker operation timed out'))
      }, 240_000)
      child.on('error', (error) => {
        clearTimeout(timer)
        reject(
          new Error(
            `Isolated enterprise Docker fixture could not start (${(error as NodeJS.ErrnoException).code ?? 'unknown'})`
          )
        )
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        for (const [key, value] of Object.entries(this.env))
          if (key.startsWith('TEST_') && !key.startsWith('TEST_TASK_') && value)
            errors = errors.replaceAll(value, '[REDACTED]')
        if (code === 0) resolveResult(output.trim())
        else
          reject(
            new Error(`Owned enterprise Docker operation failed (${code}): ${errors.slice(-2500)}`)
          )
      })
      child.stdin.end(input)
    })
  }
  private compose(args: string[], input?: string): Promise<string> {
    return this.docker(
      [
        'compose',
        '--project-directory',
        resolve(__dirname, '../../../../management/testing'),
        '--env-file',
        '/dev/null',
        '--project-name',
        this.project,
        ...this.composeFiles.flatMap((file) => ['-f', file]),
        ...args
      ],
      input
    )
  }
  async start(): Promise<void> {
    await this.compose(['up', '--detach', '--build', 'backend'])
    this.baseUrl = `http://${await this.compose(['port', 'backend', '8080'])}`
    await this.waitReady()
    const migrationRoot = resolve(
      __dirname,
      '../../../../management/database/enterprise/migrations'
    )
    const migrations = (await readdir(migrationRoot))
      .filter((name) => /^V[0-9]+__[a-z0-9_]+\.sql$/.test(name))
      .sort()
    expect(migrations.length).toBeGreaterThan(0)
    const expected = await Promise.all(
      migrations.map(async (name) => {
        const checksum = createHash('sha256')
          .update(await readFile(resolve(migrationRoot, name)))
          .digest('hex')
        return `${name.split('__')[0]}:${checksum}`
      })
    )
    expect(
      await this.sql(
        "select version||':'||checksum from enterprise_schema_history order by version"
      )
    ).toBe(expected.join('\n'))
  }
  /** Reconfigure only this fixture's backend; PG/Redis and existing session rows survive. */
  async restartWithDesktopSessionDuration(seconds: number): Promise<void> {
    if (!Number.isSafeInteger(seconds) || seconds <= 0) throw new Error('Invalid fixture duration')
    this.env.TEST_DESKTOP_SESSION_DURATION_SECONDS = String(seconds)
    if (!this.composeFiles.includes('testing/compose.desktop-session.yml'))
      this.composeFiles.push('testing/compose.desktop-session.yml')
    await this.compose(['up', '--detach', '--no-deps', '--force-recreate', 'backend'])
    this.baseUrl = `http://${await this.compose(['port', 'backend', '8080'])}`
    await this.waitReady()
  }
  private async waitReady(): Promise<void> {
    await expect
      .poll(
        async () => {
          try {
            return (
              await fetch(`${this.baseUrl}/enterprise/setup/status`, {
                signal: AbortSignal.timeout(3000)
              })
            ).status
          } catch {
            return 0
          }
        },
        { timeout: 120_000, message: 'Real isolated Java enterprise service becomes ready' }
      )
      .toBe(200)
      .catch(async (error: unknown) => {
        let logs = await this.compose(['logs', '--no-color', '--tail', '120', 'backend']).catch(
          () => 'Isolated backend logs unavailable'
        )
        for (const [key, value] of Object.entries(this.env))
          if (key.startsWith('TEST_') && !key.startsWith('TEST_TASK_') && value)
            logs = logs.replaceAll(value, '[REDACTED]')
        throw new Error(`Isolated backend did not become ready:\n${logs.slice(-12_000)}`, {
          cause: error
        })
      })
  }
  sql(statement: string): Promise<string> {
    return this.compose(
      [
        'exec',
        '-T',
        'postgres',
        'psql',
        '-X',
        '-v',
        'ON_ERROR_STOP=1',
        '-U',
        'enterprise_test',
        '-d',
        'enterprise_test',
        '-At'
      ],
      statement
    )
  }
  async api(
    path: string,
    body?: Record<string, unknown>,
    token?: string,
    method = body ? 'POST' : 'GET'
  ): Promise<Record<string, unknown>> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    })
    // Never include successful auth data or submitted credentials in assertion diffs.
    if (response.status !== 200)
      throw new Error(`Enterprise fixture ${method} ${path} failed (${response.status})`)
    const envelope = (await response.json()) as { code?: unknown; data?: unknown }
    if (envelope.code !== 200 || typeof envelope.data !== 'object' || !envelope.data)
      throw new Error('Invalid enterprise fixture response')
    return envelope.data as Record<string, unknown>
  }
  async identityProxy(): Promise<string> {
    this.proxy = createServer(async (request, response) => {
      const path = request.url ?? ''
      this.requests.push(`${request.method} ${path}`)
      const authRoute =
        /^\/desktop\/auth\/(?:login|reset-login|me|change-password|own-password|logout)$/.test(path)
      const proofRoute =
        (request.method === 'POST' &&
          ['/desktop/ai/instances/challenges', '/desktop/ai/instances/registrations'].includes(
            path
          )) ||
        (request.method === 'GET' && /^\/desktop\/ai\/instances\/[0-9a-f-]{36}$/.test(path))
      const taskRoute =
        (request.method === 'POST' &&
          ['/desktop/ai/tasks/challenges', '/desktop/ai/tasks'].includes(path)) ||
        (request.method === 'GET' &&
          /^\/desktop\/ai\/(?:tasks|operations)\/[0-9a-f-]{36}$/.test(path))
      const catalogRoute = request.method === 'GET' && path === '/desktop/ai/models'
      const sessionKeyRoute =
        request.method === 'POST' && path === '/desktop/ai/session-key:deliver'
      const generationRoute =
        request.method === 'POST' &&
        /^\/desktop\/ai\/tasks\/[0-9a-f-]{36}\/generations(?:\/challenges)?$/.test(path)
      if (
        !authRoute &&
        !proofRoute &&
        !taskRoute &&
        !catalogRoute &&
        !generationRoute &&
        !sessionKeyRoute
      ) {
        response.writeHead(403).end()
        return
      }
      if (path === '/desktop/auth/logout' && this.logoutUnavailable) {
        response.writeHead(503, { 'Content-Type': 'application/json' }).end('{}')
        return
      }
      try {
        const chunks: Buffer[] = []
        for await (const chunk of request) chunks.push(Buffer.from(chunk))
        const upstream = await fetch(`${this.baseUrl}${path}`, {
          method: request.method,
          redirect: 'error',
          signal: AbortSignal.timeout(20_000),
          headers: {
            'Content-Type': 'application/json',
            ...(typeof request.headers['x-daswork-ai-contract'] === 'string'
              ? { 'X-Daswork-AI-Contract': request.headers['x-daswork-ai-contract'] }
              : {}),
            ...(request.headers.authorization
              ? { Authorization: request.headers.authorization }
              : {})
          },
          ...(request.method === 'POST' ? { body: Buffer.concat(chunks) } : {})
        })
        const content = Buffer.from(await upstream.arrayBuffer())
        if (path === '/desktop/auth/me' && this.held) {
          const held = this.held
          this.held = undefined
          held.arrived()
          await held.release
        }
        if (path === '/desktop/ai/tasks' && upstream.status === 200 && this.heldTask) {
          const held = this.heldTask
          this.heldTask = undefined
          held.arrived()
          await held.release
        }
        if (path === '/desktop/ai/models' && upstream.status === 200 && this.heldCatalog) {
          const held = this.heldCatalog
          this.heldCatalog = undefined
          held.arrived()
          await held.release
        }
        if (
          request.method === 'POST' &&
          /^\/desktop\/ai\/tasks\/[0-9a-f-]{36}\/generations$/.test(path) &&
          upstream.status === 409 &&
          this.heldGeneration
        ) {
          const held = this.heldGeneration
          this.heldGeneration = undefined
          held.arrived()
          await held.release
        }
        response.writeHead(upstream.status, { 'Content-Type': 'application/json' })
        response.end(content)
      } catch {
        response.writeHead(503).end('{}')
      }
    })
    await new Promise<void>((resolveReady) => this.proxy!.listen(0, '127.0.0.1', resolveReady))
    const address = this.proxy.address()
    if (!address || typeof address === 'string')
      throw new Error('Identity fixture proxy failed to bind')
    return `http://127.0.0.1:${address.port}`
  }
  holdNextMe(): { arrived: Promise<void>; release(): void } {
    let arrived!: () => void, release!: () => void
    const arrival = new Promise<void>((resolveArrival) => {
      arrived = resolveArrival
    })
    const hold = new Promise<void>((resolveHold) => {
      release = resolveHold
    })
    this.held = { arrived, release: hold }
    return { arrived: arrival, release }
  }
  setLogoutUnavailable(value: boolean): void {
    this.logoutUnavailable = value
  }
  holdNextCatalog(): { arrived: Promise<void>; release(): void } {
    let arrived!: () => void, release!: () => void
    const arrival = new Promise<void>((resolve) => {
      arrived = resolve
    })
    const hold = new Promise<void>((resolve) => {
      release = resolve
    })
    this.heldCatalog = { arrived, release: hold }
    return { arrived: arrival, release }
  }
  holdNextCommittedTask(): { arrived: Promise<void>; release(): void } {
    let arrived!: () => void, release!: () => void
    const arrival = new Promise<void>((resolveArrival) => {
      arrived = resolveArrival
    })
    const hold = new Promise<void>((resolveHold) => {
      release = resolveHold
    })
    this.heldTask = { arrived, release: hold }
    return { arrived: arrival, release }
  }
  async stop(): Promise<void> {
    if (this.proxy) {
      this.proxy.closeAllConnections()
      await new Promise<void>((resolveClose, reject) =>
        this.proxy!.close((error) => (error ? reject(error) : resolveClose()))
      )
    }
    await this.compose(['down', '--volumes', '--remove-orphans', '--rmi', 'local'])
    const remaining = await this.docker([
      'ps',
      '-a',
      '--filter',
      `label=com.docker.compose.project=${this.project}`,
      '--format',
      '{{.ID}}'
    ])
    expect(remaining).toBe('')
    this.cleanupConfirmed = true
  }
  holdNextCommittedGeneration(): { arrived: Promise<void>; release(): void } {
    let arrived!: () => void, release!: () => void
    const arrival = new Promise<void>((resolve) => {
      arrived = resolve
    })
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    this.heldGeneration = { arrived, release: held }
    return { arrived: arrival, release }
  }
}
