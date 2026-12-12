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
import { openBrowserPair, reattachBrowserChat } from './support/browserFixture'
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

function browserCall(
  id: string,
  args: Record<string, unknown>
): ReturnType<typeof dynamicFunctionCallResponse> {
  return dynamicFunctionCallResponse('resp-browser-' + id, 'browser-' + id, 'browser_use', args, {
    namespace: 'daswork_app'
  })
}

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
    app = await launchApp(backend, logs, {
      environment: { CODEX_APP_SERVER_BIN: undefined, NODE_ENV: 'test' }
    })
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await ensureLocalProjectSelected(page)
    pair = await openBrowserPair(app, page)
    const prompt = '读出标记，点核对，在草稿末尾加已核对，然后等第二步。'
    await sendComposerMessage(page, prompt)
    await pair.tabs.nth(0).click()
    await expect(page.getByRole('textbox', { name: 'Browser address' })).toHaveValue(pair.url)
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

test('BROWSER-P2-REFS waits for a form, rejects a rebuilt control and expires access after this turn', async ({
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
      browserCall('unattached', { action: 'snapshot' }),
      assistantMessageResponse('resp-done', 'msg-done', '普通聊天可继续')
    ]
  })
  const logs: string[] = []
  let app: ElectronApplication | undefined
  let pair: Awaited<ReturnType<typeof openBrowserPair>> | undefined
  try {
    app = await launchApp(backend, logs, {
      environment: { CODEX_APP_SERVER_BIN: undefined, NODE_ENV: 'test' }
    })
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
    const denied = functionCallOutputText(
      providerResponseBodies(backend).at(-1),
      'browser-unattached'
    )
    expect(denied).toContain('No browser tab attached')
    const turns = outboundCodexRequestParams(logs, 'turn/start')
    expect(turns).toHaveLength(2)
    expect(turns[1]).not.toHaveProperty('additionalContext')
    expect(await pair.inspect()).toMatchObject([
      { id: 'A', value: '原稿A', clicks: '0', inputs: '0', busy: false },
      { id: 'B', value: '原稿B已核对', clicks: '1', inputs: '1', busy: false }
    ])
    expect(pair.loads()).toBe(2)
  } finally {
    rebuilt.resolve()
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
  const versions = ['red', 'lime', 'blue'] as const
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
    app = await launchApp(backend, logs, {
      environment: { CODEX_APP_SERVER_BIN: undefined, NODE_ENV: 'test' }
    })
    const page = await app.firstWindow()
    collectRendererLogs(page, logs)
    await ensureLocalProjectSelected(page)
    pair = await openBrowserPair(app, page)
    await sendComposerMessage(page, '按顺序检查引用页面的三个版本。')
    for (const [index, color] of versions.entries()) {
      if (index === 0) await pair.tabs.nth(0).click()
      if (index === 1) {
        await pair.tabs.nth(1).click()
        await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
        await expect(page.getByRole('button', { name: '打开工作区', exact: true })).toBeVisible()
      }
      if (index === 2)
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].hide())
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
      expect(channels[index]).toBeGreaterThan(190)
      expect(Math.max(...channels.filter((_, i) => i !== index))).toBeLessThan(160)
      if (index === 0) await expect(pair.tabs.nth(0)).toHaveAttribute('aria-selected', 'true')
      if (index === 1)
        await expect(page.getByRole('button', { name: '打开工作区', exact: true })).toBeVisible()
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
