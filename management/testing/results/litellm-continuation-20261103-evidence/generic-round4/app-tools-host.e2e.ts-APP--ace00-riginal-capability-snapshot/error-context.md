# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: app-tools-host.e2e.ts >> APP-TOOLS-PROTOCOL keeps a resumed thread on its original capability snapshot
- Location: tests/e2e/app-tools-host.e2e.ts:116:5

# Error details

```
Error: expect(received).not.toHaveProperty(path)

Expected path: not "developerInstructions"

Received value: "[redacted]"
```

# Test source

```ts
  86  |     expect(firstRequest.tools).toEqual(
  87  |       expect.arrayContaining([
  88  |         expect.objectContaining({
  89  |           name: 'daswork_app',
  90  |           tools: expect.arrayContaining([
  91  |             expect.objectContaining({
  92  |               name: 'load_workspace_dependencies',
  93  |               parameters: expect.objectContaining({ type: 'object' })
  94  |             })
  95  |           ])
  96  |         })
  97  |       ])
  98  |     )
  99  |     expect(firstRequest.tools?.some((tool) => tool.name === 'codex_app')).toBe(false)
  100 |     const toolGroup = page.locator('[data-slot="tool-group-unit"][data-tool-group-kind="dynamic"]')
  101 |     await expect(toolGroup).toContainText('已加载工作区依赖')
  102 |     await toolGroup.locator('[data-slot="tool-group-trigger"]').click()
  103 |     await toolGroup.locator('[data-slot="tool-fallback-trigger"]').click()
  104 |     await expect(toolGroup.locator('[data-slot="tool-fallback-args"]')).toContainText('{}')
  105 |     await expect(toolGroup.locator('[data-slot="tool-fallback-result"]')).toContainText(
  106 |       'Runtime Node modules:'
  107 |     )
  108 |   } finally {
  109 |     await attachDiagnostics(testInfo, logs, backend, app)
  110 |     await closeApp(app)
  111 |     await backend.close()
  112 |     await rm(runtimeRoot, { recursive: true, force: true })
  113 |   }
  114 | })
  115 | 
  116 | test('APP-TOOLS-PROTOCOL keeps a resumed thread on its original capability snapshot', async ({
  117 |   browserName
  118 | }, testInfo) => {
  119 |   test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  120 | 
  121 |   const initialRuntimeRoot = await createRuntimeFixture()
  122 |   const changedRuntimeRoot = await mkdtemp(join(tmpdir(), 'daswork-app-tools-runtime-missing-'))
  123 |   const userDataDir = await mkdtemp(join(tmpdir(), 'daswork-app-tools-user-data-'))
  124 |   const codexHomeDir = await mkdtemp(join(tmpdir(), 'daswork-app-tools-codex-home-'))
  125 |   const backend = await startMockBackend({
  126 |     responses: [
  127 |       assistantMessageResponse(
  128 |         'resp-first-thread',
  129 |         'msg-first-thread',
  130 |         'Initial thread completed.'
  131 |       ),
  132 |       assistantMessageResponse(
  133 |         'resp-resumed-thread',
  134 |         'msg-resumed-thread',
  135 |         'Resumed thread completed.'
  136 |       ),
  137 |       assistantMessageResponse('resp-new-thread', 'msg-new-thread', 'New thread completed.')
  138 |     ]
  139 |   })
  140 |   const logs: string[] = []
  141 |   let app: ElectronApplication | undefined
  142 | 
  143 |   try {
  144 |     app = await launchApp(backend, logs, {
  145 |       userDataDir,
  146 |       codexHomeDir,
  147 |       preserveDataDirectories: true,
  148 |       environment: {
  149 |         CODEX_APP_SERVER_BIN: undefined,
  150 |         NODE_ENV: 'test',
  151 |         DASWORK_PRIMARY_RUNTIME_ROOT: initialRuntimeRoot
  152 |       }
  153 |     })
  154 |     let page = await app.firstWindow()
  155 |     collectRendererLogs(page, logs)
  156 |     await sendMessage(page, 'Create the thread with the initial desktop capability snapshot.')
  157 |     await expect(page.locator('[data-role="assistant"]')).toContainText('Initial thread completed.')
  158 | 
  159 |     const originalThreadId = await conversationId(page)
  160 |     expect(originalThreadId).toBeTruthy()
  161 | 
  162 |     await closeApp(app)
  163 |     app = undefined
  164 | 
  165 |     app = await launchApp(backend, logs, {
  166 |       userDataDir,
  167 |       codexHomeDir,
  168 |       preserveDataDirectories: true,
  169 |       environment: {
  170 |         CODEX_APP_SERVER_BIN: undefined,
  171 |         NODE_ENV: 'test',
  172 |         DASWORK_PRIMARY_RUNTIME_ROOT: changedRuntimeRoot
  173 |       }
  174 |     })
  175 |     page = await app.firstWindow()
  176 |     collectRendererLogs(page, logs)
  177 |     await openPersistedConversation(page, originalThreadId!)
  178 |     await sendComposerMessage(page, 'Resume the original thread after the runtime changed.')
  179 |     await expect(
  180 |       page.locator('[data-role="assistant"]').filter({ hasText: 'Resumed thread completed.' })
  181 |     ).toHaveCount(1)
  182 | 
  183 |     const resumeParams = outboundRequestParams(logs, 'thread/resume').at(-1)
  184 |     expect(resumeParams).toBeDefined()
  185 |     expect(resumeParams).not.toHaveProperty('dynamicTools')
> 186 |     expect(resumeParams).not.toHaveProperty('developerInstructions')
      |                              ^ Error: expect(received).not.toHaveProperty(path)
  187 |     expect(resumeParams?.config).not.toHaveProperty('mcp_servers')
  188 | 
  189 |     await page
  190 |       .locator('[data-slot="codex-sidebar"]')
  191 |       .getByRole('button', { name: '新对话', exact: true })
  192 |       .click()
  193 |     await sendComposerMessage(page, 'Start a new thread after the runtime changed.')
  194 |     await expect(
  195 |       page.locator('[data-role="assistant"]').filter({ hasText: 'New thread completed.' })
  196 |     ).toHaveCount(1)
  197 | 
  198 |     const newThreadParams = outboundRequestParams(logs, 'thread/start').at(-1)
  199 |     expect(newThreadParams).toBeDefined()
  200 |     expect(dynamicToolNames(newThreadParams)).toContain('read_thread_terminal')
  201 |     expect(dynamicToolNames(newThreadParams)).toContain('load_workspace_dependencies')
  202 |   } finally {
  203 |     await attachDiagnostics(testInfo, logs, backend, app)
  204 |     await closeApp(app)
  205 |     await backend.close()
  206 |     await cleanupTempDirs([initialRuntimeRoot, changedRuntimeRoot, userDataDir, codexHomeDir])
  207 |   }
  208 | })
  209 | 
  210 | async function createRuntimeFixture(): Promise<string> {
  211 |   // This intentionally minimal directory proves only the app-server-to-registry
  212 |   // protocol. It is never evidence for AT-E2E-01, which requires a signed Feed
  213 |   // and a provenance-verified Primary Runtime archive.
  214 |   const root = await mkdtemp(join(tmpdir(), 'daswork-app-tools-runtime-'))
  215 |   await mkdir(join(root, 'bin'), { recursive: true })
  216 |   await mkdir(join(root, 'node_modules', 'pptxgenjs'), { recursive: true })
  217 |   await writeFile(join(root, 'bin', 'node'), '#!/bin/sh\n')
  218 |   await writeFile(join(root, 'node_modules', 'pptxgenjs', 'index.js'), 'export {}\n')
  219 |   await writeFile(
  220 |     join(root, 'node_modules', 'pptxgenjs', 'package.json'),
  221 |     JSON.stringify({ name: 'pptxgenjs', version: '4.0.1', main: './index.js' })
  222 |   )
  223 |   await writeFile(
  224 |     join(root, 'runtime.json'),
  225 |     JSON.stringify({
  226 |       bundleFormatVersion: 2,
  227 |       bundleVersion: 'e2e-fixture',
  228 |       target: { platform: process.platform, arch: process.arch },
  229 |       node: { path: 'bin/node', version: '22.0.0' },
  230 |       nodePackages: [
  231 |         {
  232 |           name: 'pptxgenjs',
  233 |           version: '4.0.1',
  234 |           path: 'node_modules/pptxgenjs'
  235 |         }
  236 |       ]
  237 |     })
  238 |   )
  239 |   await chmod(join(root, 'bin', 'node'), 0o755)
  240 |   return realpath(root)
  241 | }
  242 | 
  243 | async function conversationId(
  244 |   page: Awaited<ReturnType<ElectronApplication['firstWindow']>>
  245 | ): Promise<string | undefined> {
  246 |   await expect
  247 |     .poll(() =>
  248 |       page.evaluate(async () => {
  249 |         const result = await window.desktopApp.conversations.getConversationList()
  250 |         return result.conversations.at(0)?.threadId ?? result.conversations.at(0)?.id
  251 |       })
  252 |     )
  253 |     .toBeTruthy()
  254 |   return page.evaluate(async () => {
  255 |     const result = await window.desktopApp.conversations.getConversationList()
  256 |     return result.conversations.at(0)?.threadId ?? result.conversations.at(0)?.id
  257 |   })
  258 | }
  259 | 
  260 | async function openPersistedConversation(
  261 |   page: Awaited<ReturnType<ElectronApplication['firstWindow']>>,
  262 |   conversationId: string
  263 | ): Promise<void> {
  264 |   await expect
  265 |     .poll(() =>
  266 |       page.evaluate(async (id) => {
  267 |         const result = await window.desktopApp.conversations.getConversationList()
  268 |         return result.conversations.find(
  269 |           (conversation) => conversation.id === id || conversation.threadId === id
  270 |         )?.title
  271 |       }, conversationId)
  272 |     )
  273 |     .toBeTruthy()
  274 |   const title = await page.evaluate(async (id) => {
  275 |     const result = await window.desktopApp.conversations.getConversationList()
  276 |     return result.conversations.find(
  277 |       (conversation) => conversation.id === id || conversation.threadId === id
  278 |     )?.title
  279 |   }, conversationId)
  280 |   expect(title).toBeTruthy()
  281 |   await page
  282 |     .locator('[data-slot="codex-sidebar"]')
  283 |     .getByRole('button', { name: title!, exact: true })
  284 |     .click()
  285 | }
  286 | 
```