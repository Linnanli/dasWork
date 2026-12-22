import { execFile as execFileCallback } from 'node:child_process'
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

import { expect, test, type Page, type TestInfo } from '@playwright/test'
import type { ElectronApplication } from '@playwright/test'
import {
  readRealModelSmokeConfig,
  withoutRealModelSmokeCredentials
} from '../../scripts/lib/real-model-smoke-config.mjs'

import {
  appRoot,
  attachReleaseDiagnostics,
  cleanupTempDirs,
  closeApp,
  collectRendererLogs,
  launchApp
} from './support/app'
import { openBrowserPair } from './support/browserFixture'
import { createLocalProject, sendComposerMessage } from './support/chatActions'

const realModelRuntime = resolveRealModelRuntime()
const isReleaseRuntime = realModelRuntime === 'release'
const realModelSmokeEnabled = isReleaseRuntime
  ? process.env['DASWORK_RELEASE_LLM_SMOKE'] === '1'
  : process.env['DASWORK_DEV_LLM_SMOKE'] === '1'
const packagedExecutable = process.env['DASWORK_RELEASE_PACKAGED_APP_EXECUTABLE']
const realModelAssertionTimeoutMs = 120_000
const realModelTestTimeoutMs = 180_000
const execFile = promisify(execFileCallback)

// Login inputs must never enter a retained trace or screenshot.
test.use({ trace: 'off', screenshot: 'off' })

type RuntimeExpectation = { expectedBinary: string }

type ReleaseContext = {
  app: ElectronApplication
  page: Page
  logs: string[]
  runtime: RuntimeExpectation
}

type ReleaseAppOptions = {
  configureCodexHome?: (codexHomeDir: string) => Promise<void>
}

test.describe('real-model smoke gate', () => {
  test.setTimeout(realModelTestTimeoutMs)
  test.skip(!realModelSmokeEnabled, 'Real-model smoke requires an explicit opt-in')
  test.skip(
    isReleaseRuntime && !packagedExecutable,
    'Run through npm run test:e2e:release-llm to verify the packaged app'
  )

  test('BROWSER-LIVE-P1 edits only the attached in-app tab and hands control back', async ({
    browserName
  }, testInfo) => {
    test.skip(
      browserName !== 'chromium' ||
        isReleaseRuntime ||
        process.env.DASWORK_DEV_BROWSER_SMOKE !== '1',
      'Development browser trial requires separate explicit opt-in'
    )
    await withReleaseApp(testInfo, async ({ page, app, runtime }) => {
      const pair = await openBrowserPair(app, page)
      try {
        await sendReleaseMessage(
          page,
          '只用内置浏览器操作我引用的标签页。先在聊天中逐字读出页面上的独有标记，再点击一次“核对”，在草稿末尾追加一次“已核对”。' +
            '最后用 append 操作，在 waitFor 看到“允许第二步”后才追加“第二步”，timeoutMs 设为 25000。'
        )
        await pair.tabs.nth(0).click()
        await expect(
          page
            .locator('[data-slot="assistant-render-text"]')
            .filter({ hasText: pair.marker })
            .first()
        ).toBeVisible({ timeout: realModelAssertionTimeoutMs })
        const expectedA = { id: 'A', value: '原稿A', clicks: '0', inputs: '0', busy: false }
        await expect
          .poll(pair.inspect, { timeout: realModelAssertionTimeoutMs })
          .toMatchObject([
            expectedA,
            { id: 'B', value: '原稿B已核对', clicks: '1', inputs: '1', busy: true }
          ])
        await page.getByRole('button', { name: '停止生成', exact: true }).click()
        await expect.poll(pair.inspect).toMatchObject([expectedA, { busy: false }])
        await pair.editAndRelease()
        await expectReleaseTerminal(page, 'aborted')
        await expectReleaseRuntime(page, runtime)
        await expect
          .poll(pair.inspect)
          .toMatchObject([
            expectedA,
            { id: 'B', value: '原稿B已核对人工', clicks: '1', inputs: '2', busy: false }
          ])
        expect(pair.loads()).toBe(2)
      } finally {
        pair.close()
      }
    })
  })

  test('BROWSER-LIVE-P2 discovers product prices and continues on the same retained page', async ({
    browserName
  }, testInfo) => {
    test.skip(
      browserName !== 'chromium' ||
        isReleaseRuntime ||
        process.env.DASWORK_DEV_BROWSER_SMOKE !== '1',
      'Development browser trial requires separate explicit opt-in'
    )
    test.setTimeout(realModelTestTimeoutMs * 2)
    await withReleaseApp(testInfo, async ({ page, app, runtime }) => {
      const pair = await openBrowserPair(app, page)
      try {
        await page.getByRole('button', { name: '移除标签页引用', exact: true }).click()
        await pair.allowCatalog()
        await sendReleaseMessage(
          page,
          '仅用内置浏览器从 ' +
            new URL('/catalog', pair.url).href +
            ' 查看蓝色背包和红色背包的详情。按这个顺序各用一行写出名称和页面原价。只保留蓝色背包详情供下一轮继续。'
        )
        await expectReleaseTurnSucceeded(page, runtime)
        expect(pair.detailsRead()).toEqual([true, true])
        const answer = await page.locator('[data-role="assistant"]').last().innerText()
        for (const [i, name] of ['蓝色背包', '红色背包'].entries()) {
          expect(
            answer.split('\n').some((line) => line.includes(name) && line.includes(pair.prices[i]))
          ).toBe(true)
        }
        // The fresh marker exists only in the previously retained DOM, never in the model prompt or a reload.
        const marker = await pair.markBluePage()
        await sendReleaseMessage(
          page,
          '回到刚才保留的蓝色背包详情页，不要刷新。只回复新出现的库存标记。'
        )
        await expect(page.locator('[data-role="assistant"]').last()).toContainText(marker, {
          timeout: realModelAssertionTimeoutMs
        })
        await expectReleaseTurnSucceeded(page, runtime)
        expect(await pair.inspect()).toMatchObject([
          { value: '原稿A', inputs: '0' },
          { value: '原稿B', inputs: '0' }
        ])
      } finally {
        pair.close()
      }
    })
  })

  test('R01 normal text reaches the real model through the desktop chain', async ({
    browserName
  }, testInfo) => {
    test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
    await withReleaseApp(testInfo, async ({ page, runtime }) => {
      await sendReleaseMessage(page, '请用两句话说明桌面端真实模型链路已就绪。')
      await expectReleaseTurnSucceeded(page, runtime)
    })
  })

  test('R02 visible output then steer is accepted by the real-model turn', async ({
    browserName
  }, testInfo) => {
    test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
    await withReleaseApp(testInfo, async ({ page, runtime }) => {
      await sendReleaseMessage(
        page,
        '请立即执行这项不涉及事实陈述的自动化串流测试，不要提问、不要解释、不要调用工具：' +
          '第一行完全输出 “RELEASE_STEER_READY”，接下来从 1 到 1500 每行只输出对应的十进制整数。'
      )
      await expect(
        page.locator('[data-role="assistant"]').filter({ hasText: 'RELEASE_STEER_READY' })
      ).toBeVisible({ timeout: realModelAssertionTimeoutMs })
      await expectReleaseActiveTurnBound(page)
      await queueAndSteer(page, '请停止清单，改为只用一句话总结当前任务。')
      await expectReleaseTurnSucceeded(page, runtime)
      await expect(
        page
          .locator('[data-role="user"]')
          .filter({ hasText: '请停止清单，改为只用一句话总结当前任务。' })
      ).toHaveCount(1)
    })
  })

  test('R03 reads a disposable workspace file through a real approved command', async ({
    browserName
  }, testInfo) => {
    test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
    await withDisposableReadOnlyWorkspace(async ({ root, filename, marker }) => {
      await withReleaseApp(
        testInfo,
        async ({ page, runtime }) => {
          await sendReleaseMessage(
            page,
            `请使用命令工具读取当前工作区的 ${filename}（只允许读取，不得修改任何文件）。` +
              `命令审批出现后等待用户批准。读取完成后在最终回答中包含文件中的标记 ${marker}。`
          )
          await approvePendingReadOnlyCommand(page, filename)
          await expectReleaseToolActivity(page)
          await expectReleaseTurnSucceeded(page, runtime)
          await expect(
            page.locator('[data-role="assistant"]').filter({ hasText: marker })
          ).toHaveCount(1)
          await expect(readFile(join(root, filename), 'utf8')).resolves.toBe(`${marker}\n`)
        },
        root,
        { configureCodexHome: configureReadCommandApprovalPolicy }
      )
    })
  })

  test('R04 steers while a real approved read-only command is running', async ({
    browserName
  }, testInfo) => {
    test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
    await withDisposableReadOnlyWorkspace(async ({ root, filename, marker }) => {
      const steer = `命令完成后，用一句话确认已读取 ${marker}。`
      await withReleaseApp(
        testInfo,
        async ({ page, runtime }) => {
          await sendReleaseMessage(
            page,
            `请使用命令工具执行 \`sh -c 'sleep 4; cat ${filename}'\` 读取当前工作区文件。` +
              `只允许读取，不得修改文件；命令审批出现后等待用户批准，完成后再回答。`
          )
          await approvePendingReadOnlyCommand(page, filename)
          await expectReleaseToolActivity(page)
          await expectReleaseActiveTurnBound(page)
          await queueAndSteer(page, steer)
          await expectReleaseTurnSucceeded(page, runtime)
          await expect(
            page.locator('[data-role="assistant"]').filter({ hasText: marker })
          ).toHaveCount(1)
          await expect(page.locator('[data-role="user"]').filter({ hasText: steer })).toHaveCount(1)
          await expect(readFile(join(root, filename), 'utf8')).resolves.toBe(`${marker}\n`)
        },
        root,
        { configureCodexHome: configureReadCommandApprovalPolicy }
      )
    })
  })

  test('R05 user stop produces an interrupted terminal in the desktop app', async ({
    browserName
  }, testInfo) => {
    test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
    const prompt = '逐行写 500 条不重复的桌面端测试建议；不要使用工具。'
    await withReleaseApp(testInfo, async ({ page, runtime }) => {
      await sendReleaseMessage(page, prompt)
      await expectReleaseActiveTurnBound(page)
      await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible({
        timeout: realModelAssertionTimeoutMs
      })
      await page.getByRole('button', { name: '停止生成', exact: true }).click()
      await expect(page.locator('[data-slot="aui_assistant-message-cancelled"]')).toHaveCount(1)
      await expectReleaseTerminal(page, 'aborted')
      await expectReleaseNoToolActivity(page)
      await expectReleaseRuntime(page, runtime)
      await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
      await expect(page.locator('[data-slot="aui_assistant-message-error"]')).toHaveCount(0)
      await expect(page.locator('[data-slot="server-request-panel"]')).toHaveCount(0)

      await page.reload()
      const sidebar = page.locator('[data-slot="codex-sidebar"]')
      await expect(
        sidebar.locator('[data-section="recent"]').getByText(prompt, { exact: true })
      ).toBeVisible()
      await sidebar.locator('[data-section="recent"]').getByText(prompt, { exact: true }).click()
      await expect(page.locator('[data-slot="aui_assistant-message-cancelled"]')).toHaveCount(1)
      await expect(page.locator('[data-slot="aui_assistant-message-error"]')).toHaveCount(0)
      await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
      await expectReleaseTerminal(page, 'aborted')
      await expectReleaseNoToolActivity(page)
    })
  })

  test('R06 reload preserves real-model answer and steer history', async ({
    browserName
  }, testInfo) => {
    test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
    const marker = `RELEASE_HISTORY_${Date.now().toString(36)}`
    const steer = `请在历史中保留这条引导：${marker}`
    const prompt =
      `请立即执行这项不涉及事实陈述的自动化串流与历史恢复测试，不要提问、不要解释、不要调用工具：` +
      `第一行完全输出标记 ${marker}，接下来从 1 到 1500 每行只输出对应的十进制整数。`
    await withReleaseApp(testInfo, async ({ page, runtime }) => {
      await sendReleaseMessage(page, prompt)
      await expect(page.locator('[data-role="assistant"]').filter({ hasText: marker })).toBeVisible(
        { timeout: realModelAssertionTimeoutMs }
      )
      await expectReleaseActiveTurnBound(page)
      await queueAndSteer(page, steer)
      await expectReleaseTurnSucceeded(page, runtime)
      await expectReleaseNoToolActivity(page)
      await page.reload()
      const sidebar = page.locator('[data-slot="codex-sidebar"]')
      await expect(
        sidebar.locator('[data-section="recent"]').getByText(prompt, { exact: true })
      ).toBeVisible()
      await sidebar.locator('[data-section="recent"]').getByText(prompt, { exact: true }).click()
      await expect(
        page.locator('[data-role="assistant"]').filter({ hasText: marker }).first()
      ).toBeVisible()
      await expect(page.locator('[data-role="user"]').filter({ hasText: steer })).toHaveCount(1)
      await expectReleaseNoToolActivity(page)
      await expectReleaseRuntime(page, runtime)
    })
  })
})

async function withReleaseApp(
  testInfo: TestInfo,
  run: (context: ReleaseContext) => Promise<void>,
  workspaceRoot = appRoot,
  options: ReleaseAppOptions = {}
): Promise<void> {
  const enterprise = readRealModelSmokeConfig(process.env, realModelRuntime)
  if (isReleaseRuntime && !packagedExecutable) throw new Error('A packaged executable is required')
  if (isReleaseRuntime && process.env['CODEX_APP_SERVER_BIN']) {
    throw new Error('CODEX_APP_SERVER_BIN is forbidden in the packaged release gate')
  }
  const logs: string[] = []
  const root = await mkdtemp(join(tmpdir(), 'daswork-real-model-'))
  const profile = join(root, 'profile')
  const codexHome = join(root, 'codex')
  await Promise.all([profile, codexHome].map((path) => mkdir(path)))
  let app: ElectronApplication | undefined
  let acceptanceError: unknown
  let cleanupError: unknown
  let cleanupCode: string | null = null
  let logoutConfirmed = false
  try {
    app = await launchApp({ baseUrl: enterprise.baseUrl }, logs, {
      cwd: appRoot,
      userDataDir: profile,
      codexHomeDir: codexHome,
      preserveDataDirectories: true,
      configureCodexHome: options.configureCodexHome,
      enterprise,
      environment: {
        CODEX_APP_SERVER_BIN: undefined,
        CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: undefined,
        ...withoutDirectPrimaryRuntimeOverrides(),
        ...withoutRealModelSmokeCredentials(),
        CODEX_ASP_DEBUG_PACKETS: undefined
      },
      executablePath: isReleaseRuntime ? packagedExecutable : undefined,
      args: isReleaseRuntime ? [] : undefined
    })
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    const catalog = await page.evaluate(() => window.desktopApp.codex.listModels())
    expect(catalog.selectedModelId).toBe(enterprise.modelId)
    const selected = catalog.models.find((model) => model.id === enterprise.modelId)
    expect(selected).toBeDefined()
    await expect(page.locator('[data-slot="model-selector-trigger"]')).toContainText(
      selected!.displayName
    )
    await createLocalProject(page, 'Release LLM smoke project', workspaceRoot)
    const runtimeInfo = await app.evaluate(({ app: electronApp }) => ({
      isPackaged: electronApp.isPackaged,
      resourcesPath: process.resourcesPath
    }))
    expect(runtimeInfo.isPackaged).toBe(isReleaseRuntime)
    if (isReleaseRuntime) {
      await expectNoBundledAppServerResources(runtimeInfo.resourcesPath)
    }
    const runtime: RuntimeExpectation = {
      expectedBinary: 'codex app-server --listen stdio://'
    }
    await run({ app, page, logs, runtime })
  } catch (error) {
    acceptanceError = error
  } finally {
    try {
      if (app) {
        const result = await (
          await app.firstWindow()
        ).evaluate(() => window.desktopApp.enterprise.logout())
        logoutConfirmed = result.ok && result.state.status === 'signed-out'
        cleanupCode = result.ok ? null : result.error.code
      }
      if (!logoutConfirmed) {
        cleanupCode ??= app ? 'LOGOUT_NOT_CONFIRMED' : 'LAUNCH_NOT_COMPLETED'
        cleanupError = new Error(
          'Enterprise logout was not confirmed; encrypted profile retained for cleanup.'
        )
      }
    } catch {
      cleanupCode = 'LOGOUT_CALL_FAILED'
      cleanupError = new Error('Enterprise logout failed; encrypted profile retained for cleanup.')
    }
    try {
      await attachReleaseDiagnostics(testInfo, logs, app)
    } finally {
      await closeApp(app)
      if (logoutConfirmed) await cleanupTempDirs([root])
      await testInfo.attach('real-model-session-cleanup.json', {
        contentType: 'application/json',
        body: Buffer.from(
          JSON.stringify({
            checkpoint: 'enterprise-session-cleanup',
            logoutConfirmed,
            failureCode: cleanupCode,
            retainedRoot: logoutConfirmed ? null : root
          })
        )
      })
    }
  }
  if (acceptanceError && cleanupError) throw new AggregateError([acceptanceError, cleanupError])
  if (acceptanceError) throw acceptanceError
  if (cleanupError) throw cleanupError
}

async function configureReadCommandApprovalPolicy(codexHomeDir: string): Promise<void> {
  const rulesDir = join(codexHomeDir, 'rules')
  await mkdir(rulesDir, { recursive: true })
  await writeFile(
    join(rulesDir, 'real-model-read-approval.rules'),
    [
      'prefix_rule(pattern = ["cat"], decision = "prompt")',
      'prefix_rule(pattern = ["head"], decision = "prompt")',
      'prefix_rule(pattern = ["tail"], decision = "prompt")',
      'prefix_rule(pattern = ["sed"], decision = "prompt")',
      'prefix_rule(pattern = ["awk"], decision = "prompt")',
      'prefix_rule(pattern = ["grep"], decision = "prompt")',
      'prefix_rule(pattern = ["rg"], decision = "prompt")',
      'prefix_rule(pattern = ["sh"], decision = "prompt")'
    ].join('\n'),
    'utf8'
  )
}

async function sendReleaseMessage(page: Page, message: string): Promise<void> {
  await sendComposerMessage(page, message)
}

async function withDisposableReadOnlyWorkspace(
  run: (workspace: { root: string; filename: string; marker: string }) => Promise<void>
): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'daswork-release-readonly-'))
  const filename = 'release-readonly-fixture.txt'
  const marker = `RELEASE_READONLY_${Date.now().toString(36)}`
  try {
    await writeFile(join(root, filename), `${marker}\n`, 'utf8')
    await run({ root, filename, marker })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

async function queueAndSteer(page: Page, text: string): Promise<void> {
  const input = page.locator('.aui-lexical-input[contenteditable="true"]').last()
  await input.fill(text)
  await page.getByRole('button', { name: '将追问加入队列' }).click()
  const queuedSteer = page.locator('[data-slot="queued-follow-up-row"]').filter({ hasText: text })
  await expect(queuedSteer).toHaveCount(1)
  await queuedSteer.getByRole('button', { name: /引导第 \d+ 条排队消息/u }).click()
  await expect(queuedSteer).toHaveCount(0)
}

async function expectReleaseTurnSucceeded(page: Page, runtime: RuntimeExpectation): Promise<void> {
  await expect
    .poll(
      async () =>
        (await page.locator('[data-role="assistant"]').last().textContent())?.trim().length ?? 0,
      { timeout: realModelAssertionTimeoutMs }
    )
    .toBeGreaterThan(0)
  await expectReleaseTerminal(page, 'finish')
  await expect(page.locator('[data-slot="aui_assistant-message-error"]')).toHaveCount(0)
  await expect(page.locator('[data-slot="aui_assistant-message-cancelled"]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, {
    timeout: realModelAssertionTimeoutMs
  })
  await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeVisible()
  await expectReleaseRuntime(page, runtime)
}

async function expectReleaseTerminal(page: Page, terminal: 'finish' | 'aborted'): Promise<void> {
  if (terminal === 'aborted') {
    await expect(page.locator('[data-slot="aui_assistant-message-cancelled"]')).toHaveCount(1)
  } else {
    await expect(page.locator('[data-slot="aui_assistant-message-error"]')).toHaveCount(0)
    await expect(page.locator('[data-slot="aui_assistant-message-cancelled"]')).toHaveCount(0)
  }
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toHaveCount(0, {
    timeout: realModelAssertionTimeoutMs
  })
  await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeEnabled()
}

async function expectReleaseActiveTurnBound(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: '停止生成', exact: true })).toBeVisible({
    timeout: realModelAssertionTimeoutMs
  })
}

async function expectReleaseNoToolActivity(page: Page): Promise<void> {
  await expect(page.locator('[data-slot="tool-group-unit"]')).toHaveCount(0)
  await expect(page.locator('[data-slot="server-request-panel"] article')).toHaveCount(0)
}

async function approvePendingReadOnlyCommand(page: Page, filename: string): Promise<void> {
  const panel = page.locator('[data-slot="server-request-panel"]')
  await expect(panel).toContainText('是否允许执行以下命令？', {
    timeout: realModelAssertionTimeoutMs
  })
  const command = (await panel.textContent()) ?? ''
  expect(command, 'the approval must name the disposable fixture being read').toContain(filename)
  expect(command, 'the release smoke test only approves a read-only command').toMatch(
    /\b(?:cat|head|tail|sed|awk|grep|rg)\b/u
  )
  expect(
    command,
    'the release smoke test must refuse a command with write-like operations'
  ).not.toMatch(
    /(?:\b(?:rm|mv|cp|touch|mkdir|chmod|chown|tee|dd|truncate|install)\b|>>?|\b(?:apply_patch|git\s+(?:add|commit|reset|checkout|restore|clean))\b)/u
  )
  await panel.getByRole('button', { name: '允许一次', exact: true }).click()
  await expect(panel).toHaveCount(0)
}

async function expectReleaseToolActivity(page: Page): Promise<void> {
  await expect
    .poll(() => page.locator('[data-slot="tool-group-unit"]').count(), {
      timeout: realModelAssertionTimeoutMs
    })
    .toBeGreaterThan(0)
  await expect(page.locator('[data-slot="server-request-panel"] article')).toHaveCount(0)
}

async function expectReleaseRuntime(page: Page, runtime: RuntimeExpectation): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => window.desktopApp.codex.getStatus()))
    .toMatchObject({ state: 'ready' })
  const status = await page.evaluate(() => window.desktopApp.codex.getStatus())
  expect(status.binary).toBe(runtime.expectedBinary)
  expect(status.binary).not.toMatch(/(?:^|\s)cargo(?:\s|$)/u)
}

function withoutDirectPrimaryRuntimeOverrides(): NodeJS.ProcessEnv {
  return {
    DASWORK_PRIMARY_RUNTIME_ROOT: undefined,
    DASWORK_PRIMARY_RUNTIME_VERSION: undefined,
    DASWORK_PRIMARY_RUNTIME_ARCHIVE_URL: undefined,
    DASWORK_PRIMARY_RUNTIME_ARCHIVE_SHA256: undefined,
    DASWORK_PRIMARY_RUNTIME_ARCHIVE_SIZE_BYTES: undefined,
    DASWORK_PRIMARY_RUNTIME_ALLOWED_ORIGINS: undefined,
    DASWORK_PRIMARY_RUNTIME_MANIFEST_URL: undefined,
    DASWORK_PRIMARY_RUNTIME_MANIFEST_ALLOWED_ORIGINS: undefined,
    DASWORK_PRIMARY_RUNTIME_MANIFEST_CHANNEL: undefined
  }
}

async function expectNoBundledAppServerResources(resourcesPath: string): Promise<void> {
  await expect(
    access(join(resourcesPath, 'codex-app-server')),
    'packaged app must not include a bundled codex-app-server resource'
  ).rejects.toThrow()
  const appAsarPath = join(resourcesPath, 'app.asar')
  const { stdout } = await execFile('npx', ['asar', 'list', appAsarPath])
  const archiveEntries = stdout.split(/\r?\n/u)
  const bundledAppServerExecutables = archiveEntries.filter((entry) =>
    /(?:^|\/)(?:codex|codex-app-server)(?:\.exe)?(?:\/|$)/u.test(entry)
  )
  expect(bundledAppServerExecutables).toEqual([])
  expect(
    archiveEntries.filter((entry) => /(?:^|\/)ai-sdk-provider-codex-asp(?:\/|$)/u.test(entry)),
    'the AI SDK compatibility provider must not ship in the desktop production package'
  ).toEqual([])
}

function resolveRealModelRuntime(): 'development' | 'release' {
  const requestedRuntime = process.env['DASWORK_REAL_LLM_RUNTIME']
  if (requestedRuntime === 'development' || requestedRuntime === 'release') {
    return requestedRuntime
  }
  return 'release'
}
