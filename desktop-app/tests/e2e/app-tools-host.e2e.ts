import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { promisify } from 'node:util'

import { expect, test } from '@playwright/test'
import type { ElectronApplication } from '@playwright/test'
import JSZip from 'jszip'

import {
  attachDiagnostics,
  closeApp,
  cleanupTempDirs,
  collectRendererLogs,
  launchApp,
  repoRoot
} from './support/app'
import {
  browserCall,
  browserLaunchOptions,
  openBrowserPair,
  reattachBrowserChat
} from './support/browserFixture'
import { ensureLocalProjectSelected, sendComposerMessage, sendMessage } from './support/chatActions'
import { outboundCodexRequestParams } from './support/codexPackets'
import {
  assistantMessageResponse,
  dynamicFunctionCallResponse,
  deferred,
  functionCallOutputCount,
  functionCallOutputText,
  providerResponseBodies,
  startMockBackend
} from './support/mockBackend'

test('BROWSER-P1 references the original B, stops a pending edit and never replays on attach', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  const start = deferred()
  let snapshot = ''
  let field = ''
  const backend = await startMockBackend({
    responses: [
      { ...browserCall('read', { action: 'snapshot' }), beforeResponse: () => start.promise },
      (request) => {
        snapshot = functionCallOutputText(JSON.parse(request.body), 'browser-read') ?? ''
        const button = snapshot.match(/@(e\d+) \[button\]/)?.[1]
        field = snapshot.match(/@(e\d+) \[textbox\]/)?.[1] ?? ''
        return browserCall('click', { action: 'click', ref: button })
      },
      () => browserCall('edit', { action: 'append', ref: field, text: '已核对' }),
      () =>
        browserCall('held', {
          action: 'append',
          ref: field,
          text: '迟到',
          waitFor: '允许第二步',
          timeoutMs: 25000
        }),
      assistantMessageResponse('resp-browser-final', 'msg-browser-final', 'unexpected completion')
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  let pair: Awaited<ReturnType<typeof openBrowserPair>> | undefined
  try {
    app = await launchApp(backend, logs, browserLaunchOptions)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await ensureLocalProjectSelected(page)
    pair = await openBrowserPair(app, page)
    const prompt = '读出标记，点核对，在草稿末尾加已核对，然后等第二步。'
    await sendComposerMessage(page, prompt)
    await pair.tabs.nth(0).click()
    const address = page.getByRole('textbox', { name: 'Browser address' })
    await address.focus()
    await expect(address).toHaveValue(pair.url)
    start.resolve()
    await expect.poll(() => snapshot).not.toBe('')
    expect(snapshot).toContain(pair.marker)
    expect(snapshot).not.toContain('A-private')
    expect(snapshot).toContain('原稿B')
    await expect(page.locator('[data-slot="browser-reference"]')).toHaveCount(0)
    await expect.poll(() => providerResponseBodies(backend).length).toBe(4)
    const expectedA = { id: 'A', value: '原稿A', clicks: '0', inputs: '0', busy: false }
    await expect
      .poll(pair.inspect)
      .toMatchObject([
        expectedA,
        { id: 'B', value: '原稿B已核对', clicks: '1', inputs: '1', busy: true }
      ])
    const run = await page.evaluate(async () => (await window.desktopApp.chat.getActiveRuns!())[0])
    const turnId = await reattachBrowserChat(page, run.conversationId)
    expect(turnId).toBeTruthy()
    await page.getByRole('button', { name: '停止生成', exact: true }).click()
    await expect.poll(pair.inspect).toMatchObject([expectedA, { busy: false }])
    await expect
      .poll(() =>
        page.evaluate(
          async (id) => (await window.desktopApp.chat.getActiveRun!(id))?.state,
          run.conversationId
        )
      )
      .toBe('terminal')
    expect(await reattachBrowserChat(page, run.conversationId, true)).toBe('interrupted:' + turnId)
    await pair.editAndRelease()
    await expect
      .poll(pair.inspect)
      .toMatchObject([
        expectedA,
        { id: 'B', value: '原稿B已核对人工', clicks: '1', inputs: '2', busy: false }
      ])
    expect(pair.loads()).toBe(2)
    expect(outboundCodexRequestParams(logs, 'turn/interrupt')).toHaveLength(1)
    const turns = outboundCodexRequestParams(logs, 'turn/start')
    expect(turns).toHaveLength(1)
    const initial = providerResponseBodies(backend)[0]
    expect(initial).toMatchObject({
      input: expect.arrayContaining([
        expect.objectContaining({
          role: 'user',
          content: [{ type: 'input_text', text: prompt }]
        }),
        expect.objectContaining({
          role: 'developer',
          content: [
            {
              type: 'input_text',
              text: expect.stringContaining('仅本轮用户引用了 DasWork 内置浏览器标签页')
            }
          ]
        })
      ])
    })
    expect(JSON.stringify(initial)).not.toContain(pair.url)
    expect(providerResponseBodies(backend)).toHaveLength(4)
    expect(dynamicToolNames(outboundCodexRequestParams(logs, 'thread/start').at(-1))).toContain(
      'browser_use'
    )
  } finally {
    start.resolve()
    pair?.close()
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})

test('BROWSER-P2-REFS waits for a form, rejects stale refs and rediscovers both tabs on the next turn', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  const rebuilt = deferred()
  let button = ''
  let field = ''
  const backend = await startMockBackend({
    responses: [
      browserCall('form', { action: 'snapshot', waitFor: '表单已就绪' }),
      (request) => {
        const form = functionCallOutputText(JSON.parse(request.body), 'browser-form') ?? ''
        field = form.match(/@(e\d+) \[textbox\]/)?.[1] ?? ''
        button = form.match(/@(e\d+) \[button\]/)?.[1] ?? ''
        return browserCall('scroll', { action: 'scroll', ref: field })
      },
      () => browserCall('verify', { action: 'click', ref: button }),
      () => browserCall('append', { action: 'append', ref: field, text: '已核对' }),
      () => ({
        ...browserCall('stale', { action: 'fill', ref: field, text: '不能写入' }),
        beforeResponse: () => rebuilt.promise
      }),
      browserCall('capture', { action: 'screenshot' }),
      assistantMessageResponse('resp-rebuilt', 'msg-rebuilt', '请手动接管'),
      browserCall('rediscover', { action: 'list' }),
      (request) => {
        const result =
          functionCallOutputText(JSON.parse(request.body), 'browser-rediscover') ?? '{}'
        const { tabs } = JSON.parse(result)
        expect(tabs).toHaveLength(2)
        expect(tabs[0].tabId).not.toBe(tabs[1].tabId)
        expect(result).not.toContain('viewId')
        return browserCall('select-a', { action: 'selectTab', tabId: tabs[0].tabId })
      },
      browserCall('query-a', {
        action: 'evaluateAll',
        locator: { css: 'textarea' },
        expression: 'rows => rows.map(row => row.value)'
      }),
      browserCall('blocked-query', {
        action: 'evaluate',
        expression: 'document.querySelector("textarea").value = "错误"'
      }),
      browserCall('read-a', { action: 'snapshot' }),
      () => browserCall('stale-turn', { action: 'append', ref: field, text: '不能重放' }),
      assistantMessageResponse('resp-done', 'msg-done', '普通聊天可继续')
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  let pair: Awaited<ReturnType<typeof openBrowserPair>> | undefined
  try {
    app = await launchApp(backend, logs, browserLaunchOptions)
    const page = await app.firstWindow()
    await ensureLocalProjectSelected(page)
    pair = await openBrowserPair(app, page)
    await pair.evaluateB('document.querySelector("label").hidden = true')
    await sendComposerMessage(page, '等表单加载后，滚动到草稿并核对。')
    await expect.poll(async () => (await pair!.inspect())[1].busy).toBe(true)
    await pair.evaluateB(
      'document.querySelector("label").hidden = false;' +
        'document.body.style.paddingTop = "300vh"; document.querySelector("output").textContent = "表单已就绪"'
    )
    await expect.poll(() => providerResponseBodies(backend).length).toBe(5)
    expect(await pair.evaluateB('scrollY')).toBeGreaterThan(0)
    await pair.evaluateB(
      'const field = document.querySelector("textarea"); field.replaceWith(field.cloneNode(true));' +
        'document.body.append(Object.assign(document.createElement("input"), { type: "password" }));'
    )
    rebuilt.resolve()
    await expect(page.locator('[data-role="assistant"]')).toContainText('请手动接管')
    const bodies = providerResponseBodies(backend)
    expect(functionCallOutputText(bodies[5], 'browser-stale')).toContain('stale_ref')
    expect(functionCallOutputText(bodies[6], 'browser-capture')).toContain('user_required')
    expect(JSON.stringify(bodies[6])).not.toContain('data:image/jpeg;base64')
    await sendComposerMessage(page, '下一轮普通对话')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('普通聊天可继续')
    const nextTurn = providerResponseBodies(backend)
    expect(functionCallOutputText(nextTurn.at(-4), 'browser-query-a')).toContain('原稿A')
    expect(functionCallOutputText(nextTurn.at(-3), 'browser-blocked-query')).toContain(
      'readonly_violation'
    )
    expect(functionCallOutputText(nextTurn.at(-2), 'browser-read-a')).toContain('原稿A')
    expect(functionCallOutputText(nextTurn.at(-1), 'browser-stale-turn')).toContain('stale_ref')
    const turns = outboundCodexRequestParams(logs, 'turn/start')
    expect(turns).toHaveLength(2)
    expect(turns[1]).not.toHaveProperty('additionalContext')
    expect(await pair.inspect()).toMatchObject([
      { id: 'A', value: '原稿A', clicks: '0', inputs: '0', busy: false },
      { id: 'B', value: '原稿B已核对', clicks: '1', inputs: '1', busy: false }
    ])
    expect(pair.loads()).toBe(2)
    for (const method of ['thread/start', 'thread/resume']) {
      const params = outboundCodexRequestParams(logs, method).at(-1)
      expect(params).toMatchObject({ sandbox: 'workspace-write', approvalPolicy: 'on-request' })
      if (process.platform === 'win32')
        expect(params?.config).toMatchObject({ windows: { sandbox: 'unelevated' } })
    }
  } finally {
    rebuilt.resolve()
    pair?.close()
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})

test('BROWSER-P2-COMPARE follows unknown links, selects a popup and expires a one-turn handoff', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  test.setTimeout(120_000)
  let pair: Awaited<ReturnType<typeof openBrowserPair>> | undefined
  let original = ''
  let popup = ''
  let firstRef = ''
  const read = (body: string, name: string): string =>
    functionCallOutputText(JSON.parse(body), 'browser-' + name) ?? ''
  const link = (text: string, name: string): string =>
    text
      .split('\n')
      .find((line) => line.includes(name))
      ?.match(/@e\d+/)?.[0] ?? ''
  const backend = await startMockBackend({
    responses: [
      () => browserCall('catalog', { action: 'new', url: new URL('/catalog', pair!.url).href }),
      (request) => {
        original = JSON.parse(read(request.body, 'catalog')).tabId
        return browserCall('links', { action: 'snapshot' })
      },
      (request) => {
        firstRef = link(read(request.body, 'links'), '蓝色背包')
        return browserCall('blue', { action: 'click', ref: firstRef })
      },
      browserCall('blue-price', { action: 'snapshot' }),
      () => browserCall('old-link', { action: 'click', ref: firstRef }),
      browserCall('return', { action: 'back' }),
      browserCall('fresh', { action: 'snapshot' }),
      (request) =>
        browserCall('red', { action: 'click', ref: link(read(request.body, 'fresh'), '红色背包') }),
      browserCall('popups', { action: 'list' }),
      (request) => {
        const tabs = JSON.parse(read(request.body, 'popups')).tabs as {
          tabId: string
          url: string
        }[]
        popup = tabs.find((tab) => tab.url.includes('/item/'))?.tabId ?? ''
        return browserCall('choose-popup', { action: 'selectTab', tabId: popup })
      },
      browserCall('red-price', { action: 'snapshot' }),
      browserCall('done-popup', { action: 'close' }),
      () => browserCall('original', { action: 'selectTab', tabId: original }),
      browserCall('forward', { action: 'forward' }),
      browserCall('reload', { action: 'reload' }),
      browserCall('again', { action: 'snapshot' }),
      browserCall('keep', { action: 'retain', status: 'handoff' }),
      assistantMessageResponse('resp-compare', 'msg-compare', '已核对两款背包'),
      browserCall('continuation', { action: 'list' }),
      (request) => {
        const tabs = JSON.parse(read(request.body, 'continuation')).tabs as { tabId: string }[]
        return browserCall('continue', {
          action: 'selectTab',
          tabId: tabs.find((tab) => tab.tabId === original)?.tabId
        })
      },
      browserCall('continued', { action: 'snapshot' }),
      assistantMessageResponse('resp-continued', 'msg-continued', '已读续办页')
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  try {
    app = await launchApp(backend, logs, browserLaunchOptions)
    const page = await app.firstWindow()
    await ensureLocalProjectSelected(page)
    pair = await openBrowserPair(app, page)
    await page.getByRole('button', { name: '移除标签页引用', exact: true }).click()
    await pair.allowCatalog()
    await sendComposerMessage(
      page,
      '从 ' + new URL('/catalog', pair.url).href + ' 比较蓝色背包和红色背包，留蓝色的下轮继续。'
    )
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('已核对两款背包', {
      timeout: 60000
    })
    const result = (name: string): string | undefined =>
      providerResponseBodies(backend)
        .map((body) => functionCallOutputText(body, 'browser-' + name))
        .find((text) => text !== undefined)
    expect(original).toBeTruthy()
    expect(firstRef).toBeTruthy()
    // Report the individual dispatch results when both visits are missing.
    // Do not print page contents, headers or the full mock conversation.
    const dispatchResult = (name: string): string =>
      result(name)?.match(/^[a-z_]+/i)?.[0] ?? 'no_result'
    expect(
      pair.detailsRead(),
      'blue=' + dispatchResult('blue') + ', red=' + dispatchResult('red')
    ).toEqual([true, true])
    expect(result('blue-price')).toContain(pair.prices[0])
    expect(result('old-link')).toContain('stale_ref')
    expect(result('fresh')).toContain('背包目录')
    expect(popup, result('popups')).toBeTruthy()
    expect(popup).not.toBe(original)
    expect(result('red-price')).toContain(pair.prices[1])
    expect(result('done-popup')).toContain('closed')
    expect(result('forward')).toContain('navigated')
    expect(result('reload')).toContain('navigated')
    expect(result('again')).toContain(pair.prices[0])
    await expect(pair.tabs).toHaveCount(3)
    await expect(pair.tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
    await sendComposerMessage(page, '再读一次蓝色背包的价格。')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('已读续办页')
    expect(result('continued')).toContain(pair.prices[0])
    await expect(pair.tabs).toHaveCount(2)
    expect(await app.evaluate(() => Reflect.get(globalThis, 'fixtureSitePrompts'))).toBe(1)
    expect(pair.loads()).toBe(2)
    expect(await pair.inspect()).toMatchObject([
      { id: 'A', value: '原稿A' },
      { id: 'B', value: '原稿B' }
    ])
  } finally {
    pair?.close()
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})

test('BROWSER-P2 returns the latest frame of B in a different tab, collapsed panel and hidden window', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  const versions = ['red', 'lime', 'blue']
  // The Linux test-plan runner uses xvfb-run without a window manager.
  // Keep all three hidden-surface checks there and require minimize on desktops.
  if (process.platform === 'linux' && process.env.XAUTHORITY?.includes('/xvfb-run.')) {
    testInfo.annotations.push({ type: '未验证', description: 'Xvfb 无桌面窗口最小化证据' })
  } else {
    versions.push('red')
  }
  const gates = versions.map(() => deferred())
  const backend = await startMockBackend({
    responses: [
      ...gates.map((gate, index) => ({
        ...dynamicFunctionCallResponse(
          'resp-shot-' + index,
          'shot-' + index,
          'browser_use',
          { action: 'screenshot' },
          { namespace: 'daswork_app' }
        ),
        beforeResponse: () => gate.promise
      })),
      assistantMessageResponse('resp-shot-last', 'msg-shot-last', '检查完毕')
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  let pair: Awaited<ReturnType<typeof openBrowserPair>> | undefined
  try {
    app = await launchApp(backend, logs, browserLaunchOptions)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await ensureLocalProjectSelected(page)
    // Start the desktop cases in a normal window. AppKit can restore a window
    // while leaving fullscreen and Openbox ignores minimize while fullscreen.
    if (versions.length === 4) {
      await app.evaluate(async ({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows()[0]
        if (window.isFullScreen()) {
          await new Promise<void>((resolve) => {
            window.once('leave-full-screen', () => resolve())
            window.setFullScreen(false)
          })
        }
      })
    }
    pair = await openBrowserPair(app, page)
    await sendComposerMessage(page, '按顺序检查引用页面的每个版本。')
    for (const [index, color] of versions.entries()) {
      if (index === 0) await pair.tabs.nth(0).click()
      if (index === 1) {
        await pair.tabs.nth(1).click()
        await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
        await expect(page.getByRole('button', { name: '打开工作区', exact: true })).toBeVisible()
      }
      if (index === 2)
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].hide())
      if (index === 3) {
        await app.evaluate(({ BrowserWindow }) => {
          const window = BrowserWindow.getAllWindows()[0]
          window.show()
          window.minimize()
        })
        await expect
          .poll(() =>
            app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())
          )
          .toBe(true)
      }
      await pair.evaluateB(
        'document.documentElement.style.backgroundColor=' + JSON.stringify(color)
      )
      gates[index].resolve()
      await expect.poll(() => providerResponseBodies(backend).length).toBeGreaterThan(index + 1)
      const body = providerResponseBodies(backend)[index + 1]
      const image = JSON.stringify(body)
        .match(/data:image\/jpeg;base64,[a-zA-Z0-9+/=]+/g)
        ?.at(-1)
      expect(
        Boolean(image),
        functionCallOutputText(body, 'shot-' + index) ?? 'Missing image at ' + color
      ).toBe(true)
      // Chromium may color-manage the bitmap. The dominant RGB channel is
      // unambiguous, and a blank/previous/different page never passes.
      const { width, height, channels } = await app.evaluate(({ nativeImage }, data) => {
        const frame = nativeImage.createFromDataURL(data)
        const bitmap = frame.toBitmap()
        return { ...frame.getSize(), channels: [bitmap[2], bitmap[1], bitmap[0]] }
      }, image!)
      expect(width, color + ' frame width').toBeGreaterThan(150)
      expect(height, color + ' frame height').toBeGreaterThan(150)
      expect(channels[index % 3]).toBeGreaterThan(190)
      expect(Math.max(...channels.filter((_, i) => i !== index % 3))).toBeLessThan(160)
      if (index === 0) await expect(pair.tabs.nth(0)).toHaveAttribute('aria-selected', 'true')
      if (index === 1)
        await expect(page.getByRole('button', { name: '打开工作区', exact: true })).toBeVisible()
      if (index === 3)
        expect(
          await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())
        ).toBe(true)
      if (index === 2)
        expect(
          await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())
        ).toBe(false)
    }
    expect(pair.loads()).toBe(2)
    expect(await pair.inspect()).toMatchObject([
      { id: 'A', value: '原稿A', inputs: '0' },
      { id: 'B', value: '原稿B', inputs: '0' }
    ])
  } finally {
    gates.forEach((gate) => gate.resolve())
    pair?.close()
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})

test('APP-TOOLS-PROTOCOL routes a real app-server dynamic tool call through the desktop registry', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')

  const runtimeRoot = await createRuntimeFixture()
  const callId = 'call-load-workspace-dependencies'
  const backend = await startMockBackend({
    responses: [
      dynamicFunctionCallResponse(
        'resp-app-tools-call',
        callId,
        'load_workspace_dependencies',
        {},
        { namespace: 'daswork_app' }
      ),
      assistantMessageResponse(
        'resp-app-tools-final',
        'msg-app-tools-final',
        'Desktop runtime dependencies were loaded through the app tool.'
      )
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined

  try {
    app = await launchApp(backend, logs, {
      environment: {
        // This is deliberately empty. The production app must launch its
        // normal `codex app-server --listen stdio://` command, not a test RPC
        // implementation.
        CODEX_APP_SERVER_BIN: undefined,
        NODE_ENV: 'test',
        DASWORK_PRIMARY_RUNTIME_ROOT: runtimeRoot,
        DASWORK_PRIMARY_RUNTIME_ALLOW_SYNTHETIC_TEST_RUNTIME: '1'
      }
    })
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    expect(await app.evaluate(({ app }) => app.getName())).toBe('DasWork')

    await sendMessage(page, 'Load the local workspace dependencies now.')

    await expect(page.locator('[data-role="assistant"]')).toContainText(
      'Desktop runtime dependencies were loaded through the app tool.'
    )

    const providerBodies = providerResponseBodies(backend)
    expect(providerBodies).toHaveLength(2)
    expect(functionCallOutputCount(providerBodies, callId)).toBe(1)
    const resultText = functionCallOutputText(providerBodies[1], callId)
    expect(resultText).toBeTruthy()
    expect(resultText).toContain('Use only the following verified Primary Runtime paths.')
    expect(resultText).toContain(
      `Runtime Node: ${join(runtimeRoot, 'dependencies', 'node', 'bin', 'node')}`
    )
    expect(resultText).toContain(
      `Runtime Node modules: ${join(runtimeRoot, 'dependencies', 'node', 'node_modules')}`
    )
    expect(resultText).not.toContain('Primary Runtime root:')
    expect(resultText).not.toContain('nodePackages')

    const firstRequest = providerBodies[0] as {
      tools?: Array<{ name?: string; tools?: unknown[] }>
    }
    expect(firstRequest.tools).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'daswork_app',
          tools: expect.arrayContaining([
            expect.objectContaining({
              name: 'load_workspace_dependencies',
              parameters: expect.objectContaining({ type: 'object' })
            })
          ])
        })
      ])
    )
    expect(firstRequest.tools?.some((tool) => tool.name === 'codex_app')).toBe(false)
    const toolGroup = page.locator('[data-slot="tool-group-unit"][data-tool-group-kind="dynamic"]')
    await expect(toolGroup).toContainText('已加载工作区依赖')
    await toolGroup.locator('[data-slot="tool-group-trigger"]').click()
    await toolGroup.locator('[data-slot="tool-fallback-trigger"]').click()
    await expect(toolGroup.locator('[data-slot="tool-fallback-args"]')).toContainText('{}')
    await expect(toolGroup.locator('[data-slot="tool-fallback-result"]')).toContainText(
      'Runtime Node modules:'
    )
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await rm(runtimeRoot, { recursive: true, force: true })
  }
})

test('APP-TOOLS-PROTOCOL keeps a resumed thread on its original capability snapshot', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')

  const initialRuntimeRoot = await createRuntimeFixture()
  const changedRuntimeRoot = await mkdtemp(join(tmpdir(), 'daswork-app-tools-runtime-missing-'))
  const userDataDir = await mkdtemp(join(tmpdir(), 'daswork-app-tools-user-data-'))
  const codexHomeDir = await mkdtemp(join(tmpdir(), 'daswork-app-tools-codex-home-'))
  const backend = await startMockBackend({
    responses: [
      assistantMessageResponse(
        'resp-first-thread',
        'msg-first-thread',
        'Initial thread completed.'
      ),
      assistantMessageResponse(
        'resp-resumed-thread',
        'msg-resumed-thread',
        'Resumed thread completed.'
      ),
      assistantMessageResponse('resp-new-thread', 'msg-new-thread', 'New thread completed.')
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined

  try {
    app = await launchApp(backend, logs, {
      userDataDir,
      codexHomeDir,
      preserveDataDirectories: true,
      environment: {
        CODEX_APP_SERVER_BIN: undefined,
        NODE_ENV: 'test',
        DASWORK_PRIMARY_RUNTIME_ROOT: initialRuntimeRoot,
        DASWORK_PRIMARY_RUNTIME_ALLOW_SYNTHETIC_TEST_RUNTIME: '1'
      }
    })
    let page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await sendMessage(page, 'Create the thread with the initial desktop capability snapshot.')
    await expect(page.locator('[data-role="assistant"]')).toContainText('Initial thread completed.')

    const initialThread = outboundCodexRequestParams(logs, 'thread/start').at(-1)
    expect(dynamicToolNames(initialThread)).toContain('load_workspace_dependencies')
    const originalThreadId = await conversationId(page)
    expect(originalThreadId).toBeTruthy()

    await closeApp(app)
    app = undefined

    app = await launchApp(backend, logs, {
      userDataDir,
      codexHomeDir,
      preserveDataDirectories: true,
      environment: {
        CODEX_APP_SERVER_BIN: undefined,
        NODE_ENV: 'test',
        DASWORK_PRIMARY_RUNTIME_ROOT: changedRuntimeRoot
      }
    })
    page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await openPersistedConversation(page, originalThreadId!)
    await sendComposerMessage(page, 'Resume the original thread after the runtime changed.')
    await expect(
      page.locator('[data-role="assistant"]').filter({ hasText: 'Resumed thread completed.' })
    ).toHaveCount(1)

    const resumeParams = outboundCodexRequestParams(logs, 'thread/resume').at(-1)
    expect(resumeParams).toBeDefined()
    expect(resumeParams).not.toHaveProperty('dynamicTools')
    // Enterprise resume restores Main-owned instructions and reconnects its
    // bridge. Native tool publication remains the original thread snapshot.
    const continuedRequests = providerResponseBodies(backend) as Array<{ tools?: unknown[] }>
    expect(continuedRequests).toHaveLength(2)
    expect(continuedRequests[0].tools).toBeDefined()
    expect(continuedRequests[1].tools).toEqual(continuedRequests[0].tools)

    await page
      .locator('[data-slot="codex-sidebar"]')
      .getByRole('button', { name: '新对话', exact: true })
      .click()
    await sendComposerMessage(page, 'Start a new thread after the runtime changed.')
    await expect(
      page.locator('[data-role="assistant"]').filter({ hasText: 'New thread completed.' })
    ).toHaveCount(1)

    const newThreadParams = outboundCodexRequestParams(logs, 'thread/start').at(-1)
    expect(newThreadParams).toBeDefined()
    expect(dynamicToolNames(newThreadParams)).toContain('read_thread_terminal')
    expect(dynamicToolNames(newThreadParams)).toContain('load_workspace_dependencies')
  } finally {
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
    await cleanupTempDirs([initialRuntimeRoot, changedRuntimeRoot, userDataDir, codexHomeDir])
  }
})

async function createRuntimeFixture(): Promise<string> {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'daswork-app-tools-runtime-')))
  const buildRoot = join(root, 'synthetic-build')
  try {
    await promisify(execFile)(process.execPath, [
      join(repoRoot, 'primary-runtime', 'scripts', 'build-synthetic-runtime.mjs'),
      '--output',
      buildRoot
    ])
    const target = `${process.platform}-${process.arch}`
    const archive = join(buildRoot, 'targets', target, 'primary-runtime.zip')
    const zip = await JSZip.loadAsync(await readFile(archive))
    for (const entry of Object.values(zip.files)) {
      if (entry.dir) continue
      const output = join(root, entry.name)
      await mkdir(dirname(output), { recursive: true })
      const mode = typeof entry.unixPermissions === 'number' ? entry.unixPermissions & 0o777 : 0o600
      await writeFile(output, await entry.async('nodebuffer'), { mode })
    }
    await rm(buildRoot, { recursive: true, force: true })
    return root
  } catch (error) {
    await rm(root, { recursive: true, force: true })
    throw error
  }
}

async function conversationId(
  page: Awaited<ReturnType<ElectronApplication['firstWindow']>>
): Promise<string | undefined> {
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const result = await window.desktopApp.conversations.getConversationList()
        return result.conversations.at(0)?.threadId ?? result.conversations.at(0)?.id
      })
    )
    .toBeTruthy()
  return page.evaluate(async () => {
    const result = await window.desktopApp.conversations.getConversationList()
    return result.conversations.at(0)?.threadId ?? result.conversations.at(0)?.id
  })
}

async function openPersistedConversation(
  page: Awaited<ReturnType<ElectronApplication['firstWindow']>>,
  conversationId: string
): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(async (id) => {
        const result = await window.desktopApp.conversations.getConversationList()
        return result.conversations.find(
          (conversation) => conversation.id === id || conversation.threadId === id
        )?.title
      }, conversationId)
    )
    .toBeTruthy()
  const title = await page.evaluate(async (id) => {
    const result = await window.desktopApp.conversations.getConversationList()
    return result.conversations.find(
      (conversation) => conversation.id === id || conversation.threadId === id
    )?.title
  }, conversationId)
  expect(title).toBeTruthy()
  await page
    .locator('[data-slot="codex-sidebar"]')
    .locator('[data-section="recent"]')
    .getByRole('button', { name: title!, exact: true })
    .click()
}

function dynamicToolNames(params: Record<string, unknown> | undefined): string[] {
  const dynamicTools = params?.dynamicTools
  if (!Array.isArray(dynamicTools)) return []
  return dynamicTools.flatMap((namespace) => {
    if (!namespace || typeof namespace !== 'object' || Array.isArray(namespace)) return []
    const tools = (namespace as { tools?: unknown }).tools
    if (!Array.isArray(tools)) return []
    return tools.flatMap((tool) =>
      tool &&
      typeof tool === 'object' &&
      !Array.isArray(tool) &&
      typeof (tool as { name?: unknown }).name === 'string'
        ? [(tool as { name: string }).name]
        : []
    )
  })
}

expect.extend({
  toBeInsideRuntime(received: unknown, root: string) {
    if (typeof received !== 'string') {
      return { pass: false, message: () => `Expected a runtime path, received ${String(received)}` }
    }
    const difference = relative(root, received)
    const pass = difference === '' || (!difference.startsWith('..') && !difference.startsWith('/'))
    return {
      pass,
      message: () => `Expected ${received} to be inside ${root}`
    }
  }
})

declare module '@playwright/test' {
  interface Matchers<R, T> {
    toBeInsideRuntime(root: string): T extends string ? R : R
  }
}

test('BROWSER-P2-BACKGROUND loads privately, reveals the same view and reclaims only temporary work', async ({
  browserName
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  let address = ''
  let field = ''
  const start = deferred()
  const show = deferred()
  const backend = await startMockBackend({
    responses: [
      { ...browserCall('bg-open', { action: 'snapshot' }), beforeResponse: () => start.promise },
      () => browserCall('bg-next', { action: 'navigate', url: address + '/next' }),
      browserCall('bg-result', { action: 'snapshot' }),
      (request) => {
        const result = functionCallOutputText(JSON.parse(request.body), 'browser-bg-result') ?? ''
        field = result.match(/@(e\d+) \[textbox\]/)?.[1] ?? ''
        return browserCall('bg-scroll', { action: 'scroll', ref: field })
      },
      () => browserCall('bg-write', { action: 'append', ref: field, text: '已查' }),
      { ...browserCall('bg-show', { action: 'show' }), beforeResponse: () => show.promise },
      assistantMessageResponse('resp-kept', 'msg-kept', '已展示原页'),
      browserCall('bg-2', { action: 'snapshot' }),
      browserCall('bg-keep', { action: 'retain', status: 'handoff' }),
      browserCall('bg-discard', { action: 'retain', status: 'temporary' }),
      assistantMessageResponse('resp-discard', 'msg-discard', '已结束查询'),
      browserCall('bg-hidden', { action: 'screenshot' }),
      browserCall('bg-retain', { action: 'retain', status: 'deliverable' }),
      assistantMessageResponse('resp-hidden', 'msg-hidden', '已保留后台页')
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  let pair: Awaited<ReturnType<typeof openBrowserPair>> | undefined
  try {
    app = await launchApp(backend, logs, browserLaunchOptions)
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await ensureLocalProjectSelected(page)
    pair = await openBrowserPair(app, page)
    address = new URL(pair.url).origin
    const search = async (): Promise<void> => {
      await page.getByRole('textbox', { name: 'Browser address' }).fill(address + '/search')
      await page.getByRole('button', { name: '浏览器设置、历史和下载' }).click()
      await page.getByRole('button', { name: '后台查询此地址' }).click()
      await expect(page.locator('[data-slot="browser-reference"]')).toContainText('后台查询')
    }
    // macOS reports isFocused() as false for every tab when the OS has
    // deactivated the app. Electron's focus/blur events track changes of
    // first responder inside the window, including a transient loss of focus.
    const watchFocus = async (from: number, to: number): Promise<() => Promise<void>> => {
      const events = await app!.evaluateHandle(
        ({ webContents }, { from, to }) => {
          webContents.fromId(from)!.focus()
          const owner = webContents.fromId(to)!
          const changes: string[] = []
          owner.once('focus', () => changes.push('focus'))
          owner.once('blur', () => changes.push('blur'))
          owner.focus()
          return changes
        },
        { from, to }
      )
      await expect.poll(() => events.jsonValue()).toEqual(['focus'])
      return async () => {
        expect(await events.jsonValue()).toEqual(['focus'])
        await events.dispose()
      }
    }
    await search()
    await sendComposerMessage(page, '后台查询后展示原页')
    await expect.poll(() => providerResponseBodies(backend).length).toBe(1)
    const activeId = await app.evaluate(async ({ webContents }, url) => {
      for (const contents of webContents.getAllWebContents()) {
        if (contents.getURL() !== url) continue
        if ((await contents.executeJavaScript('document.body.dataset.id')) !== 'B') continue
        return contents.id
      }
      throw new Error('Missing active browser tab')
    }, pair.url)
    const mainId = await app.evaluate(
      ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.id
    )
    const checkTabFocus = await watchFocus(mainId, activeId)
    start.resolve()
    await expect.poll(() => providerResponseBodies(backend).length).toBe(6)
    const bodies = providerResponseBodies(backend)
    expect(JSON.stringify(bodies[0])).not.toContain(address)
    expect(functionCallOutputText(bodies[1], 'browser-bg-open')).toContain('搜索')
    expect(functionCallOutputText(bodies[2], 'browser-bg-next')).toContain('navigated')
    expect(functionCallOutputText(bodies[5], 'browser-bg-write')).toBe('edited')
    await expect(pair.tabs).toHaveCount(2)
    await expect(pair.tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
    const inspect = (): Promise<{ id: number; y: number; text: string }> =>
      app!.evaluate(async ({ webContents }, url) => {
        const contents = webContents.getAllWebContents().find((wc) => wc.getURL() === url)!
        return {
          id: contents.id,
          ...(await contents.executeJavaScript(
            '({y:scrollY,text:document.querySelector("textarea").value})'
          ))
        }
      }, address + '/next')
    const before = await inspect()
    await checkTabFocus()
    expect(before.y).toBeGreaterThan(500)
    expect(before.text).toBe('后台原稿已查')
    show.resolve()
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('已展示原页')
    await expect(pair.tabs).toHaveCount(3)
    const addressBar = page.getByRole('textbox', { name: 'Browser address' })
    await addressBar.focus()
    await expect(addressBar).toHaveValue(address + '/next')
    // The detached layout must give way to the user's actual workspace width.
    const width = await page
      .locator('[data-workspace-browser-surface]')
      .evaluate((el) => el.clientWidth)
    await expect
      .poll(() =>
        app!.evaluate(
          ({ webContents }, id) => webContents.fromId(id)!.executeJavaScript('innerWidth'),
          before.id
        )
      )
      .toBeCloseTo(width, -1)
    expect(await inspect()).toEqual(before)
    await search()
    await sendComposerMessage(page, '再查一次，最后不保留')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('已结束查询')
    expect(
      functionCallOutputText(providerResponseBodies(backend).at(-1), 'browser-bg-discard')
    ).toContain('temporary')
    await expect
      .poll(() =>
        app!.evaluate(
          ({ webContents }, url) =>
            webContents.getAllWebContents().some((wc) => wc.getURL() === url),
          address + '/search'
        )
      )
      .toBe(false)
    expect(await inspect()).toEqual(before)
    expect(pair.loads()).toBe(2)
    await search()
    const checkChatFocus = await watchFocus(before.id, mainId)
    await sendComposerMessage(page, '在后台核对画面，保留标签但不要切换')
    await expect(page.locator('[data-role="assistant"]').last()).toContainText('已保留后台页')
    await expect(pair.tabs).toHaveCount(4)
    await expect(pair.tabs.nth(2)).toHaveAttribute('aria-selected', 'true')
    await checkChatFocus()
    const hidden = providerResponseBodies(backend).at(-2)
    const shot = JSON.stringify(hidden)
      .match(/data:image\/jpeg;base64,[a-zA-Z0-9+/=]+/g)
      ?.at(-1)
    expect(shot, functionCallOutputText(hidden, 'browser-bg-hidden')).toBeTruthy()
    expect(
      await app.evaluate(({ nativeImage }, data) => {
        const frame = nativeImage.createFromDataURL(data)
        const [blue, green, red] = frame.toBitmap()
        return frame.getSize().height > 150 && green > 190 && red < 160 && blue < 160
      }, shot!)
    ).toBe(true)
    await page.evaluate(async (url) => {
      const { workspace, conversations } = window.desktopApp
      const { views } = await workspace.browser.list({ version: 1 })
      const result = views.find((item) => item.url === url && item.state === 'ready')
      if (!result?.workspaceId.startsWith('conversation:')) throw new Error('Missing result tab')
      await conversations.archiveConversation({
        conversationId: result.workspaceId.slice('conversation:'.length)
      })
    }, address + '/next')
    await expect.poll(() => pair!.inspect()).toEqual([])
    await expect
      .poll(() =>
        app!.evaluate(
          ({ webContents }, id) => webContents.getAllWebContents().some((wc) => wc.id === id),
          before.id
        )
      )
      .toBe(false)
  } finally {
    start.resolve()
    show.resolve()
    pair?.close()
    await attachDiagnostics(testInfo, logs, backend, app)
    await closeApp(app)
    await backend.close()
  }
})
