# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: enterprise-session.e2e.ts >> real enterprise login keeps the original 24-hour session across restart and fails closed without native Key service
- Location: tests/e2e/enterprise-session.e2e.ts:14:5

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: "0"
Received: "3"
```

# Test source

```ts
  82  |       ) as Record<string, unknown>[]
  83  |     let page = await launch()
  84  |     await login(page)
  85  |     const original = await state(page)
  86  |     expect(original.ok).toBe(true)
  87  |     expect(original.state).toMatchObject({
  88  |       status: 'authenticated',
  89  |       modelCredential: {
  90  |         state: 'UNAVAILABLE',
  91  |         expiresAt: null,
  92  |         reasonCode: 'NATIVE_CREDENTIAL_RUNTIME_UNAVAILABLE'
  93  |       }
  94  |     })
  95  |     expect(Object.keys(original.state).sort()).toEqual([
  96  |       'errorCode',
  97  |       'expiresAt',
  98  |       'modelCredential',
  99  |       'status',
  100 |       'user'
  101 |     ])
  102 |     expect(Object.keys(original.state.modelCredential!).sort()).toEqual([
  103 |       'expiresAt',
  104 |       'reasonCode',
  105 |       'state'
  106 |     ])
  107 |     const issued = await sessionRows()
  108 |     expect(issued).toHaveLength(1)
  109 |     expect(issued[0].duration).toBe(86400)
  110 |     expect(issued[0].revoked).toBe(false)
  111 |     expect(Date.parse(String(issued[0].expires_at))).toBe(Date.parse(original.state.expiresAt!))
  112 |     proof.defaultDurationSeconds = issued[0].duration
  113 |     const assertNoModelFallback = async (): Promise<void> => {
  114 |       const models = await page.evaluate(() => window.desktopApp.codex.listModels())
  115 |       expect(models.models).toEqual([])
  116 |       expect(models.selectedModelId).toBeUndefined()
  117 |       const rejected = await page.evaluate(async (baseUrl) => {
  118 |         try {
  119 |           await window.desktopApp.codex.addLocalModel({
  120 |             platform: 'custom',
  121 |             baseUrl,
  122 |             fullUrl: false,
  123 |             apiKey: 'sk-unreachable-canary',
  124 |             modelId: 'qwen3.7-plus',
  125 |             imageInput: 'unsupported',
  126 |             apiMode: 'responses'
  127 |           })
  128 |           return false
  129 |         } catch (error) {
  130 |           return (
  131 |             error instanceof Error && error.message.endsWith('模型由后台统一管理，请联系管理员。')
  132 |           )
  133 |         }
  134 |       }, canary.baseUrl)
  135 |       expect(rejected).toBe(true)
  136 |       await page
  137 |         .locator('.aui-composer-input [contenteditable="true"]')
  138 |         .fill('没有会话 Key 时不能发送')
  139 |       await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeDisabled()
  140 |       expect(canary.requests).toHaveLength(0)
  141 |     }
  142 |     await assertNoModelFallback()
  143 |     const encryption = await app!.evaluate(({ app, safeStorage }) => ({
  144 |       mockKeychain: app.commandLine.hasSwitch('use-mock-keychain'),
  145 |       passwordStore: app.commandLine.getSwitchValue('password-store'),
  146 |       available: safeStorage.isEncryptionAvailable()
  147 |     }))
  148 |     expect(encryption).toMatchObject({ mockKeychain: false, available: true })
  149 |     expect(encryption.passwordStore).not.toBe('basic')
  150 |     proof.encryption = encryption
  151 |     await app!.close()
  152 |     app = undefined
  153 |     page = await launch()
  154 |     await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
  155 |     expect((await state(page)).state).toEqual(original.state)
  156 |     expect(await sessionRows()).toEqual(issued)
  157 |     await assertNoModelFallback()
  158 |     proof.coldRestartPreservesOriginalSession = true
  159 |     await backend.restartWithDesktopSessionDuration(172800)
  160 |     expect((await state(page)).state).toEqual(original.state)
  161 |     expect(await sessionRows()).toEqual(issued)
  162 |     await assertNoModelFallback()
  163 |     proof.configurationChangeDoesNotExtendOriginalSession = true
  164 |     await page.getByRole('button', { name: '账户', exact: true }).click()
  165 |     await page.getByRole('button', { name: '退出登录', exact: true }).click()
  166 |     await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
  167 |     expect((await sessionRows())[0]).toMatchObject({ ...issued[0], revoked: true })
  168 |     await login(page)
  169 |     const renewed = await sessionRows()
  170 |     expect(renewed).toHaveLength(2)
  171 |     expect(renewed[1].duration).toBe(172800)
  172 |     expect(renewed[1].ref).not.toBe(issued[0].ref)
  173 |     await assertNoModelFallback()
  174 |     proof.newSessionUsesChangedDurationSeconds = renewed[1].duration
  175 |     for (const table of [
  176 |       'enterprise_ai_session_key',
  177 |       'enterprise_ai_execution_instance',
  178 |       'enterprise_ai_task',
  179 |       'enterprise_ai_generation',
  180 |       'enterprise_ai_binding',
  181 |       'enterprise_ai_binding_lease',
> 182 |       'enterprise_ai_native_credential'
      |                                                                  ^ Error: expect(received).toBe(expected) // Object.is equality
  183 |     ])
  184 |       expect(await backend.sql(`select count(*) from ${table}`)).toBe('0')
  185 |     expect(backend.requests).toContain('POST /desktop/ai/session-key:deliver')
  186 |     expect(backend.requests.some((path) => /\/instances|\/tasks|\/generations/.test(path))).toBe(
  187 |       false
  188 |     )
  189 |     proof.noLegacyNewWritesOrProviderFallback = true
  190 |     proof.realSessionKeyCompensationRouteReached = true
  191 |     proof.canaryRequests = canary.requests.length
  192 |     proof.assertionsPassed = true
  193 |   } finally {
  194 |     try {
  195 |       if (app) await app.close()
  196 |     } finally {
  197 |       try {
  198 |         await backend.stop()
  199 |       } finally {
  200 |         await canary.close()
  201 |         proof.cleanupConfirmed = backend.cleanupConfirmed
  202 |         await rm(root, { recursive: true, force: true })
  203 |         await writeFile(
  204 |           testInfo.outputPath('enterprise-session-proof.json'),
  205 |           JSON.stringify(proof, null, 2) + '\n'
  206 |         )
  207 |       }
  208 |     }
  209 |   }
  210 | })
  211 | 
```