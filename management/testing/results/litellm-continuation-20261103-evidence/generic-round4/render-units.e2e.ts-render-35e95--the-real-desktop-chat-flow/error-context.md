# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: render-units.e2e.ts >> renders web search and exploration render units through the real desktop chat flow
- Location: tests/e2e/render-units.e2e.ts:185:5

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: locator('[data-slot="reasoning-group-trigger"]').last()
Expected substring: "已处理"
Timeout: 20000ms
Error: element(s) not found

Call log:
  - Expect "toContainText" with timeout 20000ms
  - waiting for locator('[data-slot="reasoning-group-trigger"]').last()

```

```yaml
- main:
  - text: C dasWork
  - button "隐藏侧栏"
  - complementary:
    - button "新对话"
    - button "插件"
    - region "Projects":
      - text: Projects
      - button "Open folder"
      - button "Select E2E Local Project": E2E Local Project
      - button "Collapse E2E Local Project" [expanded]
      - button "在 E2E Local Project 中新对话"
      - button "Remove E2E Local Project"
      - button "搜索 render unit parity，然后总结。": 搜索 render unit parity，然后总结。 2026/11/4 00:00:28
    - region "Quick chats":
      - text: Quick chats
      - button "New quick chat"
      - text: No quick chats
  - button "打开底部工作区"
  - button "打开工作区"
  - text: 搜索 render unit parity，然后总结。
  - button "切换置顶摘要"
  - text: 搜索 render unit parity，然后总结。
  - paragraph: Web search and exploration render units complete
  - button "复制"
  - textbox:
    - paragraph
  - text: 输入消息（@ 提及工具，/ 输入命令）
  - button "添加文件和更多"
  - button "审批类型：请求批准": 请求批准
  - combobox: qwen3.7-plus
  - button "发送消息"
  - region "Notifications alt+T"
  - status
- button "账户"
```

# Test source

```ts
  126 |       let ordinaryText = textWalker?.nextNode()
  127 |       while (
  128 |         ordinaryText &&
  129 |         (token.contains(ordinaryText.parentElement) ||
  130 |           !ordinaryText.textContent?.includes('普通文字'))
  131 |       ) {
  132 |         ordinaryText = textWalker?.nextNode()
  133 |       }
  134 |       const labelText = label?.firstChild
  135 | 
  136 |       if (!content || !icon || !label || !ordinaryText || !labelText) return undefined
  137 | 
  138 |       const ordinaryRange = document.createRange()
  139 |       ordinaryRange.selectNodeContents(ordinaryText)
  140 |       const labelRange = document.createRange()
  141 |       labelRange.selectNodeContents(labelText)
  142 |       const iconRect = icon.getBoundingClientRect()
  143 |       const labelRect = label.getBoundingClientRect()
  144 |       const ordinaryTextRect = ordinaryRange.getBoundingClientRect()
  145 |       const labelTextRect = labelRange.getBoundingClientRect()
  146 | 
  147 |       return {
  148 |         iconCenter: iconRect.top + iconRect.height / 2,
  149 |         labelCenter: labelRect.top + labelRect.height / 2,
  150 |         labelTextBottom: labelTextRect.bottom,
  151 |         ordinaryTextBottom: ordinaryTextRect.bottom
  152 |       }
  153 |     })
  154 |     if (!inlineAlignment) throw new Error('Expected measurable inline reference geometry')
  155 |     expect(Math.abs(inlineAlignment.iconCenter - inlineAlignment.labelCenter)).toBeLessThanOrEqual(
  156 |       1
  157 |     )
  158 |     expect(
  159 |       Math.abs(inlineAlignment.labelTextBottom - inlineAlignment.ordinaryTextBottom)
  160 |     ).toBeLessThanOrEqual(1)
  161 | 
  162 |     const externalLink = assistant.locator('a[data-inline-reference-kind="external-url"]')
  163 |     await expect(externalLink).toHaveAttribute('href', 'https://example.test/docs')
  164 |     const resourceToken = assistant.locator('[data-inline-reference-kind="mcp-resource"]')
  165 |     await expect(resourceToken).toHaveAttribute('data-interactive', 'false')
  166 |     expect(await resourceToken.getAttribute('tabindex')).toBeNull()
  167 |     await expect(assistant.locator('a[href^="javascript:"]')).toHaveCount(0)
  168 | 
  169 |     await appToken.hover()
  170 |     await expect(page.getByRole('tooltip')).toContainText('app://github')
  171 | 
  172 |     await fileToken.focus()
  173 |     await expect(
  174 |       page
  175 |         .locator('[role="tooltip"]')
  176 |         .filter({ hasText: 'desktop-app/src/renderer/src/App.tsx:42' })
  177 |     ).toContainText('desktop-app/src/renderer/src/App.tsx:42')
  178 |   } finally {
  179 |     await attachDiagnostics(testInfo, logs, backend, app)
  180 |     await closeApp(app)
  181 |     await backend.close()
  182 |   }
  183 | })
  184 | 
  185 | test('renders web search and exploration render units through the real desktop chat flow', async ({
  186 |   browserName
  187 | }, testInfo) => {
  188 |   test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  189 | 
  190 |   const query = 'render unit parity e2e'
  191 |   const backend = await startMockBackend({
  192 |     modelApiBasePath: '/api/codex',
  193 |     responses: [
  194 |       webSearchResponse('resp-web-search-tool', 'web-run-1', query),
  195 |       shellCommandResponse('resp-exploration-tool', 'call-read-package', {
  196 |         command: 'cat package.json',
  197 |         timeout_ms: 5000
  198 |       }),
  199 |       assistantMessageResponse(
  200 |         'resp-render-unit-final',
  201 |         'msg-render-unit-final',
  202 |         'Web search and exploration render units complete'
  203 |       )
  204 |     ],
  205 |     searchResponses: [{ encrypted_output: 'ciphertext', output: 'Search result' }]
  206 |   })
  207 |   const logs: string[] = []
  208 |   let app: ElectronApplication | undefined
  209 | 
  210 |   try {
  211 |     app = await launchApp(backend, logs, {
  212 |       configureCodexHome: async (codexHomeDir) => {
  213 |         await writeStandaloneWebSearchConfig(codexHomeDir, backend)
  214 |         await writeFakeChatGptAuth(codexHomeDir)
  215 |       }
  216 |     })
  217 |     const page = await app.firstWindow()
  218 |     collectRendererLogs(page, logs)
  219 | 
  220 |     await sendMessage(page, '搜索 render unit parity，然后总结。')
  221 | 
  222 |     await expect(page.locator('[data-role="assistant"]')).toContainText(
  223 |       'Web search and exploration render units complete'
  224 |     )
  225 |     const completedReasoningTrigger = page.locator('[data-slot="reasoning-group-trigger"]').last()
> 226 |     await expect(completedReasoningTrigger).toContainText('已处理')
      |                                             ^ Error: expect(locator).toContainText(expected) failed
  227 |     await completedReasoningTrigger.click()
  228 | 
  229 |     const activityGroup = page.locator(
  230 |       '[data-slot="tool-group-unit"][data-tool-group-kind="composite"]'
  231 |     )
  232 |     await expect(activityGroup).toBeVisible()
  233 |     await expect(activityGroup).toContainText('已搜索')
  234 |     await expect(activityGroup).toContainText('已读取')
  235 | 
  236 |     await activityGroup.locator('[data-slot="tool-group-trigger"]').click()
  237 |     await expect(page.locator('[data-slot="web-search-details"]')).toContainText(query)
  238 |     await expect(page.locator('[data-slot="web-search-details"]')).toContainText('已搜索网页')
  239 |     await expect(activityGroup).toContainText('package.json')
  240 |     const searchRequest = backend.requests.find(
  241 |       (request) => request.method === 'POST' && request.url === '/api/codex/alpha/search'
  242 |     )
  243 |     expect(searchRequest).toBeDefined()
  244 |     if (!searchRequest) throw new Error('Expected standalone web search request')
  245 | 
  246 |     const searchBody = JSON.parse(searchRequest.body) as {
  247 |       commands?: { search_query?: Array<{ q?: string }> }
  248 |     }
  249 |     expect(searchBody.commands?.search_query?.[0]?.q).toBe(query)
  250 |     expect(
  251 |       backend.requests.filter((request) => request.method === 'POST' && isResponsesUrl(request.url))
  252 |     ).toHaveLength(3)
  253 |   } finally {
  254 |     await attachDiagnostics(testInfo, logs, backend, app)
  255 |     await closeApp(app)
  256 |     await backend.close()
  257 |   }
  258 | })
  259 | 
  260 | test('renders live turn status and a completed turn-diff card through the desktop chat flow', async ({
  261 |   browserName
  262 | }, testInfo) => {
  263 |   test.skip(browserName !== 'chromium', 'Electron E2E runs through Chromium')
  264 | 
  265 |   const projectRoot = await mkdtemp(join(tmpdir(), 'daswork-e2e-turn-diff-'))
  266 |   await writeFile(join(projectRoot, 'notes.txt'), 'before\n', 'utf8')
  267 | 
  268 |   const patch = `*** Begin Patch
  269 | *** Update File: notes.txt
  270 | @@
  271 | -before
  272 | +after from e2e
  273 | *** End Patch
  274 | `
  275 |   const releaseFinalResponse = deferred()
  276 |   const backend = await startMockBackend({
  277 |     responses: [
  278 |       applyPatchResponse('resp-turn-diff-patch', 'call-turn-diff-patch', patch),
  279 |       {
  280 |         ...assistantMessageResponse(
  281 |           'resp-turn-diff-final',
  282 |           'msg-turn-diff-final',
  283 |           'Turn diff render unit complete'
  284 |         ),
  285 |         beforeResponse: () => releaseFinalResponse.promise
  286 |       }
  287 |     ]
  288 |   })
  289 |   const logs: string[] = []
  290 |   let app: ElectronApplication | undefined
  291 | 
  292 |   try {
  293 |     app = await launchApp(backend, logs)
  294 |     const page = await app.firstWindow()
  295 |     collectRendererLogs(page, logs)
  296 | 
  297 |     await expect(page.locator('body')).toContainText('qwen3.7-plus')
  298 |     const projectName = `E2E Turn Diff ${Date.now().toString(36)}`
  299 |     await createLocalProject(page, projectName, projectRoot)
  300 |     await expect(page.locator('[data-slot="composer-project-card"]')).toContainText(projectName)
  301 | 
  302 |     await sendComposerMessage(page, '更新 notes.txt，并展示这次文件变更。')
  303 | 
  304 |     const panel = page.locator('[data-slot="server-request-panel"]')
  305 |     const approvalAppeared = await panel
  306 |       .waitFor({ state: 'visible', timeout: 10_000 })
  307 |       .then(() => true)
  308 |       .catch(() => false)
  309 |     if (approvalAppeared) {
  310 |       await expect(panel).toContainText('是否允许 ChatGPT 编辑以下文件？')
  311 |       await expect(panel).toContainText('notes.txt')
  312 |       await panel.getByRole('button', { name: '允许一次', exact: true }).click()
  313 |       await expect(panel).toBeHidden()
  314 |     }
  315 | 
  316 |     const statusCard = page.locator('[data-slot="composer-turn-status-card"]')
  317 |     await expect(statusCard).toBeVisible()
  318 |     await expect(statusCard).toContainText('1 个文件已更改')
  319 |     await expect(statusCard).toContainText('+1')
  320 |     await expect(statusCard).toContainText('-1')
  321 |     await expect(page.locator('[data-slot="turn-diff-entry-unit"]')).toHaveCount(0)
  322 | 
  323 |     const composer = page.locator('[data-slot="aui_composer-shell"]')
  324 |     const [statusBox, composerBox] = await Promise.all([
  325 |       statusCard.boundingBox(),
  326 |       composer.boundingBox()
```