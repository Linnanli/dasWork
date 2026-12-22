import { execFile } from 'node:child_process'
import { access, chmod, lstat, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import type { Readable } from 'node:stream'
import { promisify } from 'node:util'
import {
  _electron as electron,
  expect,
  type ElectronApplication,
  type Page,
  type TestInfo
} from '@playwright/test'
import electronExecutable from 'electron'
import { configureAppServerFixture } from './appServerFixture'
import type { MockBackend } from './mockBackend'

export const appRoot = resolve(__dirname, '..', '..', '..')
export const repoRoot = resolve(appRoot, '..')

export function e2eTempRoot(): string {
  // GitHub-hosted Windows runners expose a short D:\a\_temp root. Prefer it
  // so Runtime dependency paths remain below the Windows DLL loader limit.
  return process.env.RUNNER_TEMP?.trim() || tmpdir()
}

export type LaunchAppOptions = {
  /** Explicit real enterprise acceptance; no synthetic identity or model gateway. */
  enterprise?: { login: string; password: string; modelId: string }
  configureCodexHome?: (codexHomeDir: string) => Promise<void>
  userDataDir?: string
  codexHomeDir?: string
  preserveDataDirectories?: boolean
  executablePath?: string
  args?: string[]
  cwd?: string
  launchTimeoutMs?: number
  waitFor?: 'workbench' | 'chat'
  /** Extra environment values for an E2E launch. Undefined values remove inherited variables. */
  environment?: NodeJS.ProcessEnv
}

const exec = promisify(execFile)
const appTempDirs = new WeakMap<ElectronApplication, string[]>()
const applicationByContext = new WeakMap<ReturnType<Page['context']>, ElectronApplication>()

export function fixtureApplication(page: Page): ElectronApplication {
  const app = applicationByContext.get(page.context())
  if (!app) throw new Error('Project fixture requires the Electron test application')
  return app
}
const e2eLaunchCooldownMs = 1_500
let nextE2eLaunchAt = 0

// Keep the generated roots compact so Runtime-owned scripts (notably the
// Windows Python presentation lint path) stay below MAX_PATH after the
// version/target/plugin directories are appended.
const e2eUserDataPrefix = 'dsc-ud-'
const e2eCodexHomePrefix = 'dsc-ch-'

export type AppReadinessSnapshot = {
  bridgeReady: boolean
  modelCatalogReady: boolean
  composerMounted: boolean
  composerEditable: boolean
  sendButtonPresent: boolean
  stopButtonPresent: boolean
  probeError: string | null
}

export async function launchApp(
  backend: Pick<MockBackend, 'baseUrl'> &
    Partial<Pick<MockBackend, 'capabilities' | 'openSession'>>,
  logs: string[],
  options: LaunchAppOptions = {}
): Promise<ElectronApplication> {
  const userDataDir = options.userDataDir ?? (await mkdtemp(join(e2eTempRoot(), e2eUserDataPrefix)))
  const codexHomeDir =
    options.codexHomeDir ?? (await mkdtemp(join(e2eTempRoot(), e2eCodexHomePrefix)))
  const dataDirectories = [userDataDir, codexHomeDir]
  const documentsDir = join(userDataDir, 'Documents')
  let app: ElectronApplication | undefined

  try {
    await waitForE2eLaunchCooldown()
    await mkdir(documentsDir, { recursive: true })
    await options.configureCodexHome?.(codexHomeDir)
    if (!backend.openSession && !options.enterprise)
      throw new Error('Use an authenticated enterprise fixture for external model acceptance')
    const session = backend.openSession ? await backend.openSession(userDataDir) : undefined
    const configuredAppServer = await configureAppServerFixture(userDataDir, options.environment)
    const executablePath: unknown = options.executablePath ?? electronExecutable
    if (typeof executablePath !== 'string') throw new Error('Real Electron executable unavailable')
    const inherited = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'PATH')
    )
    app = await electron.launch({
      executablePath,
      args: options.args ?? ['.'],
      cwd: options.cwd ?? appRoot,
      env: Object.fromEntries(
        Object.entries({
          ...inherited,
          CODEX_ASP_DEBUG_PACKETS: '1',
          CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1',
          CODEX_HOME: codexHomeDir,
          DASWORK_E2E_DOCUMENTS_DIR: documentsDir,
          DASWORK_E2E_USER_DATA_DIR: userDataDir,
          ELECTRON_ENABLE_LOGGING: '1',
          TEMP: e2eTempRoot(),
          TMP: e2eTempRoot(),
          DASWORK_ENTERPRISE_API_BASE_URL: session?.baseUrl ?? backend.baseUrl,
          CODEX_APP_SERVER_BIN: undefined,
          NODE_EXTRA_CA_CERTS: session?.caPath ?? process.env.NODE_EXTRA_CA_CERTS,
          ...options.environment,
          ...(configuredAppServer ? { CODEX_APP_SERVER_BIN: configuredAppServer } : {}),
          PATH:
            (session ? session.nativeCommandPath + delimiter : '') +
            (options.environment?.PATH ?? process.env.PATH ?? '')
        }).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
      ),
      timeout: options.launchTimeoutMs ?? 30_000
    })
    appTempDirs.set(app, options.preserveDataDirectories ? [] : dataDirectories)
    collectMainProcessLogs(app.process().stdout, 'stdout', logs)
    collectMainProcessLogs(app.process().stderr, 'stderr', logs)
    const page = await app.firstWindow()
    applicationByContext.set(page.context(), app)
    await page.waitForFunction(() => Boolean(window.desktopApp?.enterprise))
    const state = await page.evaluate(() => window.desktopApp.enterprise.getState())
    if (state.state.status === 'unavailable') {
      throw new Error(`Enterprise test session unavailable (${state.state.errorCode})`)
    }
    if (state.state.status !== 'authenticated') {
      await page.getByLabel('账号', { exact: true }).fill(options.enterprise?.login ?? 'e2e.member')
      await page
        .getByLabel('密码', { exact: true })
        .fill(options.enterprise?.password ?? 'fixture-login-only')
      await page.getByRole('button', { name: '登录', exact: true }).click()
    }
    // The signed-in workbench also mounts the sidebar when the user has collapsed it.
    await expect(page.locator('[data-slot="codex-sidebar"]')).toBeAttached()
    if (options.waitFor === 'workbench') return app
    if (options.enterprise) {
      await expect
        .poll(async () => {
          const current = await page.evaluate(() => window.desktopApp.enterprise.getState())
          return current.state.modelCredential?.state
        })
        .toBe('READY')
    }
    await page.evaluate(async (modelId) => {
      await window.desktopApp.codex.listModels()
      await window.desktopApp.codex.setSelectedModel(modelId)
    }, options.enterprise?.modelId ?? '1')
    await page.reload()
    await expectAppReady(page)
  } catch (error) {
    if (app) await terminateElectronApp(app)
    else markE2eLaunchClosed()
    if (app) appTempDirs.delete(app)
    if (!options.preserveDataDirectories) await cleanupTempDirs(dataDirectories)
    throw error
  }

  return app
}

/**
 * Waits for the renderer, public preload API, model catalog, and composer to
 * agree that the application is ready for an E2E interaction.
 */
export async function expectAppReady(page: Page): Promise<void> {
  await page.waitForLoadState('domcontentloaded')
  await expect
    .poll(() => page.evaluate(collectAppReadinessSnapshot, 3_000), { timeout: 20_000 })
    .toEqual({
      bridgeReady: true,
      modelCatalogReady: true,
      composerMounted: true,
      composerEditable: true,
      sendButtonPresent: true,
      stopButtonPresent: false,
      probeError: null
    })
}

/**
 * Browser-side readiness probe. Keep this closure-free so Playwright can
 * serialize it for both the ready gate and captured diagnostics.
 */
export async function collectAppReadinessSnapshot(
  probeTimeoutMs = 3_000
): Promise<AppReadinessSnapshot> {
  const composerState = {
    composerMounted: Boolean(
      document.querySelector('.aui-composer-root') && document.querySelector('.aui-lexical-input')
    ),
    composerEditable: Boolean(document.querySelector('.aui-lexical-input[contenteditable="true"]')),
    sendButtonPresent: Boolean(
      document.querySelector(
        '[role="button"][aria-label="发送消息"], button[aria-label="发送消息"]'
      )
    ),
    stopButtonPresent: Boolean(
      document.querySelector(
        '[role="button"][aria-label="停止生成"], button[aria-label="停止生成"]'
      )
    )
  }
  const codex = window.desktopApp?.codex
  if (!codex) {
    return {
      bridgeReady: false,
      modelCatalogReady: false,
      ...composerState,
      probeError: 'Desktop Codex API is unavailable'
    }
  }

  const withDeadline = async <T>(operation: Promise<T>): Promise<T> => {
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        operation,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error('E2E readiness probe timed out')),
            probeTimeoutMs
          )
        })
      ])
    } finally {
      if (timeout) clearTimeout(timeout)
    }
  }

  try {
    const catalog = await withDeadline(codex.listModels())
    const selectedModelExists = catalog.selectedModelId
      ? catalog.models.some((model) => model.id === catalog.selectedModelId)
      : catalog.models.length === 1
    return {
      bridgeReady: true,
      modelCatalogReady: catalog.models.length > 0 && selectedModelExists,
      ...composerState,
      probeError: null
    }
  } catch (error) {
    return {
      bridgeReady: false,
      modelCatalogReady: false,
      ...composerState,
      probeError: error instanceof Error ? error.message : String(error)
    }
  }
}

export async function closeApp(app: ElectronApplication | undefined): Promise<void> {
  if (!app) return
  const tempDirs = appTempDirs.get(app) ?? []
  await terminateElectronApp(app)
  appTempDirs.delete(app)
  await cleanupTempDirs(tempDirs)
}

/** Force-terminates Electron so restart tests cross a real crash boundary. */
export async function crashApp(
  app: ElectronApplication | undefined,
  scope: 'tree' | 'main' = 'tree'
): Promise<void> {
  if (!app) return
  const tempDirs = appTempDirs.get(app) ?? []
  const process = app.process()
  appTempDirs.delete(app)

  try {
    if (process.exitCode !== null || process.signalCode !== null) return
    if (scope === 'main') {
      const observed = observeChildProcessClose(process)
      if (!process.kill('SIGKILL')) throw new Error('Could not terminate Electron Main')
      await waitForChildProcessClose(observed.closed, 'Electron Main did not close after SIGKILL')
    } else {
      await killElectronProcessTree(process, 'Electron did not close after SIGKILL')
    }
  } finally {
    markE2eLaunchClosed()
    await cleanupTempDirs(tempDirs)
  }
}

export async function cleanupTempDirs(paths: string[]): Promise<void> {
  await Promise.all(
    paths.map(async (path) => {
      // Primary Runtime versions are deliberately published read-only. E2E owns
      // these temporary user-data roots, so restore write access before asking
      // Node to remove the tree. Do not follow symlinks while doing so.
      await makeTempTreeWritable(path)
      await rm(path, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100
      })
      await expectPathRemoved(path)
    })
  )
}

async function makeTempTreeWritable(path: string): Promise<void> {
  let details
  try {
    details = await lstat(path)
  } catch (error) {
    if (isMissingPathError(error)) return
    throw error
  }

  if (details.isSymbolicLink() || !details.isDirectory()) {
    if (details.isFile()) await chmod(path, 0o600)
    return
  }

  for (const entry of await readdir(path)) {
    await makeTempTreeWritable(join(path, entry))
  }
  await chmod(path, 0o700)
}

function isMissingPathError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')
}

async function terminateElectronApp(app: ElectronApplication): Promise<void> {
  const process = app.process()
  try {
    if (hasElectronExited(process)) {
      if (globalThis.process.platform === 'win32') releaseElectronPipes(process)
      return
    }

    const processClosed = observeChildProcessClose(process)
    await Promise.race([
      app.close().catch(() => undefined),
      new Promise<void>((resolveTimeout) => setTimeout(resolveTimeout, 5_000))
    ])
    if (!processClosed.hasClosed())
      await killElectronProcessTree(
        process,
        'Electron did not close after graceful shutdown or SIGKILL',
        processClosed
      )
  } finally {
    markE2eLaunchClosed()
  }
}

type ChildProcessCloseObserver = {
  hasClosed(): boolean
  closed: Promise<void>
}

function observeChildProcessClose(
  process: ReturnType<ElectronApplication['process']>
): ChildProcessCloseObserver {
  let hasClosed = false
  const closed = new Promise<void>((resolveClose) => {
    process.once('close', () => {
      hasClosed = true
      resolveClose()
    })
  })
  return { hasClosed: () => hasClosed, closed }
}

async function killElectronProcessTree(
  process: ReturnType<ElectronApplication['process']>,
  timeoutMessage: string,
  processClosed = observeChildProcessClose(process)
): Promise<void> {
  if (globalThis.process.platform === 'win32') {
    // Descendants can retain Playwright's pipes after the launched process
    // exits. Release the test's ends once that process has exited.
    const releasePipes = (): void => releaseElectronPipes(process)
    process.once('exit', releasePipes)
    if (hasElectronExited(process)) releasePipes()
    try {
      let taskkillError: unknown
      if (process.pid && !hasElectronExited(process)) {
        await exec('taskkill.exe', ['/PID', String(process.pid), '/T', '/F'], {
          timeout: 5_000,
          windowsHide: true
        }).catch((error: unknown) => {
          taskkillError = error
        })
      }
      await waitForChildProcessClose(processClosed.closed, timeoutMessage).catch(
        (error: unknown) => {
          throw taskkillError ?? error
        }
      )
    } finally {
      process.off('exit', releasePipes)
    }
    return
  }

  if (process.pid && !processClosed.hasClosed()) {
    try {
      // Playwright launches the Unix Electron process as a group leader.
      globalThis.process.kill(-process.pid, 'SIGKILL')
    } catch (error) {
      if (
        !processClosed.hasClosed() &&
        (!(error instanceof Error) || !('code' in error) || error.code !== 'ESRCH')
      ) {
        throw error
      }
    }
  }

  await waitForChildProcessClose(processClosed.closed, timeoutMessage)
}

function hasElectronExited(process: ReturnType<ElectronApplication['process']>): boolean {
  return process.exitCode !== null || process.signalCode !== null
}

function releaseElectronPipes(process: ReturnType<ElectronApplication['process']>): void {
  // Playwright opens two extra descriptors beyond stdin, stdout and stderr.
  for (const pipe of process.stdio) pipe?.destroy()
}

async function waitForChildProcessClose(
  closed: Promise<void>,
  timeoutMessage: string
): Promise<void> {
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      closed,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error(timeoutMessage)), 10_000)
      })
    ])
  } finally {
    if (timeout) clearTimeout(timeout)
  }
}

async function waitForE2eLaunchCooldown(): Promise<void> {
  const waitMs = nextE2eLaunchAt - Date.now()
  if (waitMs <= 0) return
  await new Promise<void>((resolveWait) => setTimeout(resolveWait, waitMs))
}

function markE2eLaunchClosed(): void {
  nextE2eLaunchAt = Date.now() + e2eLaunchCooldownMs
}

export function collectMainProcessLogs(
  stream: Readable | null | undefined,
  channel: 'stdout' | 'stderr',
  logs: string[]
): void {
  if (!stream) return
  let pending = ''
  stream.setEncoding('utf8')
  stream.on('data', (chunk: string) => {
    pending += chunk
    let boundary = pending.indexOf('\n')
    while (boundary >= 0) {
      const line = pending.slice(0, boundary).replace(/\r$/u, '')
      if (line) logs.push(`[main:${channel}] ${line}`)
      pending = pending.slice(boundary + 1)
      boundary = pending.indexOf('\n')
    }
  })
  stream.on('end', () => {
    if (pending) logs.push(`[main:${channel}] ${pending}`)
  })
}

export function collectRendererLogs(page: Page, logs: string[]): void {
  page.on('console', (message) => {
    logs.push(`[renderer:${message.type()}] ${message.text()}`)
  })
  page.on('pageerror', (error) => {
    logs.push(`[renderer:pageerror] ${error.stack ?? error.message}`)
  })
}

export async function attachDiagnostics(
  testInfo: TestInfo,
  logs: string[],
  backend: MockBackend,
  app: ElectronApplication | undefined
): Promise<void> {
  let status: unknown = undefined
  let renderedMessages: unknown = undefined
  let visibleState: unknown = undefined
  if (app) {
    const windows = app.windows()
    const page = windows[0]
    if (page) {
      status = await withDiagnosticTimeout(
        page.evaluate(async () => window.desktopApp?.codex?.getStatus?.()),
        'status'
      ).catch((error: unknown) => `status unavailable: ${errorMessage(error)}`)
      renderedMessages = await withDiagnosticTimeout(
        page.locator('[data-role="user"], [data-role="assistant"]').evaluateAll((nodes) =>
          nodes.map((node) => ({
            role: node.getAttribute('data-role'),
            text: node.textContent
          }))
        ),
        'rendered messages'
      ).catch((error: unknown) => `rendered messages unavailable: ${errorMessage(error)}`)
      visibleState = await withDiagnosticTimeout(captureVisibleState(page), 'visible state').catch(
        (error: unknown) => `visible state unavailable: ${errorMessage(error)}`
      )
    }
  }

  const diagnosticsPath = testInfo.outputPath('desktop-chat-diagnostics.json')
  await writeFile(
    diagnosticsPath,
    serializeDiagnosticData({
      status,
      visibleState,
      renderedMessages,
      backendRequests: backend.requests,
      gatewayStages: [...backend.gatewayStages],
      logs
    })
  )
  await testInfo.attach('desktop-chat-diagnostics.json', {
    contentType: 'application/json',
    path: diagnosticsPath
  })
}

export async function attachReleaseDiagnostics(
  testInfo: TestInfo,
  logs: string[],
  app: ElectronApplication | undefined
): Promise<void> {
  let status: unknown = undefined
  let modelCatalog: unknown = undefined
  let visibleState: unknown = undefined
  if (app) {
    const page = app.windows()[0]
    if (page) {
      status = await withDiagnosticTimeout(
        page.evaluate(async () => window.desktopApp?.codex?.getStatus?.()),
        'release status'
      ).catch((error: unknown) => `status unavailable: ${errorMessage(error)}`)
      modelCatalog = await withDiagnosticTimeout(
        page.evaluate(async () => window.desktopApp?.codex?.listModels()),
        'release model catalog'
      ).catch((error: unknown) => `model catalog unavailable: ${errorMessage(error)}`)
      visibleState = await withDiagnosticTimeout(
        captureVisibleState(page),
        'release visible state'
      ).catch((error: unknown) => `visible state unavailable: ${errorMessage(error)}`)
    }
  }

  const diagnosticsPath = testInfo.outputPath('release-llm-diagnostics.json')
  await writeFile(
    diagnosticsPath,
    serializeDiagnosticData({ status, modelCatalog, visibleState, logs })
  )
  await testInfo.attach('release-llm-diagnostics.json', {
    contentType: 'application/json',
    path: diagnosticsPath
  })
}

/**
 * The snapshot uses only public renderer/preload contracts so it is safe to
 * attach for every test without a production-only diagnostics bridge.
 */
async function captureVisibleState(page: Page): Promise<unknown> {
  const readiness = await page.evaluate(collectAppReadinessSnapshot, 3_000).catch(
    (error: unknown): AppReadinessSnapshot => ({
      bridgeReady: false,
      modelCatalogReady: false,
      composerMounted: false,
      composerEditable: false,
      sendButtonPresent: false,
      stopButtonPresent: false,
      probeError: `E2E readiness snapshot unavailable: ${errorMessage(error)}`
    })
  )
  return page.evaluate(
    async ({ readinessSnapshot }) => {
      const queueRoots = [...document.querySelectorAll('[data-slot="queued-follow-up-list"]')]
      const queueStates = await Promise.all(
        queueRoots.map(async (root) => {
          const conversationKey = root.getAttribute('data-conversation-key')
          if (!conversationKey) return { conversationKey: null, state: 'unavailable' }
          try {
            return {
              conversationKey,
              state: await window.desktopApp.followUps.getState(conversationKey)
            }
          } catch (error) {
            return {
              conversationKey,
              state: `unavailable: ${error instanceof Error ? error.message : String(error)}`
            }
          }
        })
      )
      const queueDelivery = queueStates.reduce(
        (counts, queue) => {
          if (!queue.state || typeof queue.state !== 'object') return counts
          const items =
            'items' in queue.state && Array.isArray(queue.state.items) ? queue.state.items : []
          counts.leasedItemCount += items.filter((item) => item.lease).length
          counts.inFlightItemCount += items.filter(
            (item) => item.status === 'sending' || item.status === 'steering'
          ).length
          return counts
        },
        { leasedItemCount: 0, inFlightItemCount: 0 }
      )
      return {
        ...readinessSnapshot,
        queueStates,
        queueDelivery,
        errorCardCount: document.querySelectorAll('[data-slot="aui_assistant-message-error"]')
          .length,
        cancelledCardCount: document.querySelectorAll(
          '[data-slot="aui_assistant-message-cancelled"]'
        ).length,
        pendingApprovalCount: document.querySelectorAll(
          '[data-slot="server-request-panel"] article'
        ).length,
        pendingApprovalRequestIds: [
          ...document.querySelectorAll('[data-slot="server-request-panel"] article')
        ]
          .map((card) => card.getAttribute('data-request-id'))
          .filter((requestId): requestId is string => Boolean(requestId))
      }
    },
    { readinessSnapshot: readiness }
  )
}

export function redactDiagnosticData(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactDiagnosticData)
  if (typeof value === 'string') return redactSensitiveText(value)
  if (!value || typeof value !== 'object') return value

  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      isSensitiveDiagnosticKey(key) ? '[redacted]' : redactDiagnosticData(entry)
    ])
  )
}

export function serializeDiagnosticData(value: unknown): string {
  const serialized = JSON.stringify(redactDiagnosticData(value), null, 2)
  assertDiagnosticTextIsSafe(serialized)
  return serialized
}

function isSensitiveDiagnosticKey(key: string): boolean {
  const normalized = key.replace(/[-_\s]/gu, '').toLowerCase()
  return (
    normalized.includes('authorization') ||
    normalized.includes('token') ||
    normalized.includes('secret') ||
    normalized.includes('credential') ||
    normalized.includes('password') ||
    normalized.includes('cookie') ||
    normalized.includes('providerheaders') ||
    (normalized.includes('api') && normalized.includes('key'))
  )
}

function redactSensitiveText(value: string): string {
  const parsed = parseStructuredDiagnosticText(value)
  if (parsed !== undefined) return JSON.stringify(redactDiagnosticData(parsed))

  return value
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[redacted]')
    .replace(
      /(["']?(?:api[_-]?key|authorization|proxy[_-]?authorization|[a-z0-9_-]*token|[a-z0-9_-]*secret|credential|password|cookie|provider[_-]?headers?)["']?\s*[:=]\s*["']?)[^"',&\s;}]+/gi,
      '$1[redacted]'
    )
}

function parseStructuredDiagnosticText(value: string): object | undefined {
  const trimmed = value.trim()
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return undefined
  try {
    const parsed: unknown = JSON.parse(trimmed)
    return parsed && typeof parsed === 'object' ? parsed : undefined
  } catch {
    return undefined
  }
}

function assertDiagnosticTextIsSafe(value: string): void {
  const unsafeCredential = [
    /\bBearer\s+(?!\[redacted\])\S+/iu,
    /\bsk-[A-Za-z0-9_-]{8,}\b/u,
    /(?:api[_-]?key|authorization|proxy[_-]?authorization|[a-z0-9_-]*token|[a-z0-9_-]*secret|credential|password|cookie|provider[_-]?headers?)[\\"']*\s*[:=]\s*[\\"']?(?!\[redacted\])[^\\"',&\s;}]+/iu
  ].find((pattern) => pattern.test(value))
  if (unsafeCredential) {
    throw new Error('Refusing to attach diagnostics because credential redaction was incomplete')
  }
}

function withDiagnosticTimeout<T>(task: Promise<T>, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`${label} timed out`)), 2_000)
    task.then(resolve, reject).finally(() => clearTimeout(timeout))
  })
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function expectPathRemoved(path: string): Promise<void> {
  try {
    await access(path)
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return
    throw error
  }
  throw new Error(`E2E temporary directory was not removed: ${path}`)
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error
}
